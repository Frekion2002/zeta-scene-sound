// 제타 대화 화면(frame.pingpong.ai iframe) 안에서 새 메시지를 읽고 소리와 화면 연출을 붙인다.
(function () {
  'use strict';
  if (window.__zslLoaded) return;
  // 제타는 대화 화면을 zeta-scene-<runId> 라는 iframe 에 그린다. 미리 띄워 두는 warm 프레임에서는 돌지 않는다.
  const isScene = /^zeta-scene-(?!warm)/.test(window.name) || /[#&]run=/.test(location.hash) || window.ZSL_FORCE;
  if (!isScene || /warm\.html$/.test(location.pathname)) return;
  window.__zslLoaded = true;

  const { analyze } = window.ZSL_RULES;
  const audio = new window.ZSL_Audio();
  const fx = new window.ZSL_Fx(document);

  // ---- 설정 ----
  const DEFAULTS = { enabled: true, sound: true, visual: true, intensity: 2, ambVol: 0.35, sfxVol: 0.55 };
  let settings = { ...DEFAULTS };
  const store = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync ? chrome.storage.sync : null;

  function applySettings() {
    const on = settings.enabled;
    audio.setVolumes({ amb: settings.ambVol, sfx: settings.sfxVol, intensity: settings.intensity, muted: !on || !settings.sound });
    fx.setIntensity(settings.intensity);
    fx.setVisual(on && settings.visual);
    fx.setHidden(!on);
    fx.setMuted(!settings.sound);
  }
  function saveSettings(patch) {
    settings = { ...settings, ...patch };
    applySettings();
    if (store) store.set(patch);
  }
  if (store) {
    store.get(DEFAULTS, (v) => {
      settings = { ...DEFAULTS, ...v };
      applySettings();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;
      for (const [k, c] of Object.entries(changes)) settings[k] = c.newValue;
      applySettings();
    });
  }
  applySettings();

  // ---- 장면 상태 ----
  const scene = { weather: null, place: null, time: null, mood: null };
  let lastEvents = [];

  // 날씨·장소·시간은 새로 언급될 때만 바뀐다. 분위기(scene.mood)는 부르는 쪽에서 정한다.
  function updateScene(res) {
    if (res.weather === 'clear') scene.weather = null;
    else if (res.weather) scene.weather = res.weather;
    if (res.place) scene.place = res.place;
    if (res.time) scene.time = res.time;
    audio.setScene(scene);
    fx.setScene(scene);
    fx.setLabel(scene, audio.running || !settings.sound ? null : '화면을 한 번 누르면 소리가 켜집니다');
  }

  // 같은 소리가 연달아 나지 않게 간격을 두고, 한 번에 세 개까지만 낸다.
  const lastPlayed = new Map();
  const playedLog = []; // 시험용: 실제로 낸 효과음 기록
  const COOLDOWN = 12000;
  // 연애 장면에서는 심장 표현이 거의 매번 나온다. 매번 울리면 피곤해서 더 길게 쉰다.
  const COOLDOWN_BY_ID = { heartbeat: 40000 };
  function playEvents(list, force = false) {
    if (!settings.enabled) return;
    const now = Date.now();
    let i = 0;
    for (const e of list) {
      if (i >= 3) break;
      if (!force && now - (lastPlayed.get(e.id) || 0) < (COOLDOWN_BY_ID[e.id] || COOLDOWN)) continue;
      lastPlayed.set(e.id, now);
      const delay = i * 0.7;
      audio.play(e.sfx, delay);
      playedLog.push(e.id);
      if (playedLog.length > 30) playedLog.shift();
      if (e.fx) setTimeout(() => fx.trigger(e.fx), delay * 1000 + 30);
      i++;
    }
  }

  // ---- 메시지 읽기 ----
  const BLOCK_SEL = 'p,li,blockquote,h1,h2,h3,h4,h5,h6';
  const SKIP_SEL = [
    'input', 'textarea', 'select', 'button', '[contenteditable=""]', '[contenteditable="true"]',
    '[role="button"]', '[role="dialog"]', '[aria-modal="true"]', 'header', 'nav', 'script', 'style',
    '[data-testid^="chat-header"]', '[data-testid="composer-input-box"]', '[data-testid^="action-panel"]',
    '[data-testid^="plugin-"]', '[data-testid="chat-bottom-dock"]', '[data-testid="bottom-panel-slot"]', '#zsl-root',
  ].join(',');

  function blockOf(el) {
    const b = el.closest(BLOCK_SEL);
    if (b) return b;
    let cur = el;
    while (cur.parentElement && getComputedStyle(cur).display.startsWith('inline')) cur = cur.parentElement;
    return cur;
  }

  function isAction(el) {
    // 제타는 *지문* 을 <em> 으로 그린다. 혹시 바뀌어도 기울임 글씨면 지문으로 본다.
    return !!el.closest('em,i') || getComputedStyle(el).fontStyle === 'italic';
  }

  function collect() {
    const map = new Map();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
    });
    let n;
    while ((n = walker.nextNode())) {
      const el = n.parentElement;
      if (!el || el.closest(SKIP_SEL)) continue;
      const b = blockOf(el);
      if (!map.has(b)) map.set(b, []);
      map.get(b).push(n);
    }
    return map;
  }

  const norm = (s) => s.replace(/\s+/g, ' ').trim();
  // 블록 → { raw, a(지문), d(대사), done(지문 중 이미 읽은 길이), doneD, live(새 메시지인가) }
  const processed = new WeakMap();
  const seenText = new Set(); // 이미 읽은 글(스크롤로 다시 그려진 옛 메시지를 거른다)

  // 문장 끝: 마침표·느낌표·물음표·말줄임표(+닫는 따옴표) 뒤에 공백이나 글 끝
  const TERM = /[.!?…]["'」』”’)]*(?=\s|$)/g;
  function lastTerm(s) {
    let m;
    let last = -1;
    TERM.lastIndex = 0;
    while ((m = TERM.exec(s))) last = m.index + m[0].length;
    return last;
  }

  // 화면의 글 블록을 읽어, 바뀐 블록의 지문(a)·대사(d)와 「완성된 지문의 끝(cut)」을 구한다.
  // 제타는 *지문* 을 닫는 별표가 와야 기울임 글씨로 그리므로, 기울임 글씨는 대개 이미 완성된 지문이다.
  // 그래도 혹시 기울임 글씨가 한 글자씩 자라면, 마지막 덩어리는 문장이 끝난 곳까지만 완성으로 본다.
  function readBlocks() {
    const out = [];
    let oldBottom = -Infinity; // 이미 읽은 블록 가운데 화면에서 가장 아래에 있는 위치
    for (const [block, nodes] of collect()) {
      const raw = norm(nodes.map((x) => x.nodeValue).join(''));
      if (!raw) continue;
      const prev = processed.get(block);
      if (prev && prev.raw === raw) {
        oldBottom = Math.max(oldBottom, block.getBoundingClientRect().top);
        out.push({ block, prev, same: true });
        continue;
      }
      let a = '';
      let d = '';
      let cut = 0;
      nodes.forEach((x, i) => {
        const t = x.nodeValue.replace(/\s+/g, ' ');
        if (isAction(x.parentElement)) {
          const start = a.length;
          a += t + ' ';
          if (i < nodes.length - 1) cut = a.length;
          else {
            const k = lastTerm(t);
            if (k >= 0) cut = start + k;
          }
        } else d += t + ' ';
      });
      out.push({ block, prev, raw, a, d, cut, top: block.getBoundingClientRect().top });
    }
    return { out, oldBottom };
  }

  // 새 메시지인지 옛 메시지인지 가른다. 위로 스크롤하면 제타가 옛 메시지를 더 불러오는데, 이걸
  // 새 메시지로 착각하면 엉뚱한 소리가 난다. 스크롤 위치로 가르려던 첫 시도는 제타 대화창 구조와
  // 맞지 않아 새 메시지까지 막았다(12-05 실기). 지금은 「처음 보는 글이 기존 글보다 아래에 생겼는가」
  // (새 답은 아래에, 불러온 옛 메시지는 위에 붙는다)와 「흘러나오며 길어지는 글인가」로 가른다.
  // (처음에는 「사용자가 보낸 직후」도 조건으로 넣었으나, 제타의 보내기 동작이 대화 iframe 에서 잡히지
  // 않아 새 답을 모두 막았다(12-05 실기). 지금은 위치만 본다. lastUserAction 은 기록용으로만 남긴다.)
  let lastUserAction = 0;
  const recentLive = []; // 최근 새 메시지 블록 상태(블록을 다시 그렸을 때 이어 붙이기용)
  const stats = { passes: 0, grew: 0, cont: 0, seen: 0, below: 0, above: 0 };
  let msgHadAction = false; // 이번 답에서 지문을 읽었는지(지문을 안 쓰는 캐릭터 대비)
  let msgMood = null;
  let dialogueTail = '';
  function markAction(e) {
    if (e.type === 'keydown' && e.key !== 'Enter') return;
    if (e.type === 'pointerdown') {
      const b = e.target && e.target.closest && e.target.closest('button,[role="button"]');
      if (!b || b.closest('nav,header,#zsl-root')) return;
    }
    lastUserAction = Date.now();
    msgHadAction = false;
    msgMood = null;
    dialogueTail = '';
  }
  document.addEventListener('keydown', markAction, true);
  document.addEventListener('pointerdown', markAction, true);

  // 처음 열었을 때: 불러온 대화를 옛 글부터 차례로 읽어, 마지막으로 언급된 장소·날씨·시간을 이어받는다.
  // 옛 메시지로는 효과음을 내지 않는다.
  function prime() {
    const { out } = readBlocks();
    const items = out.filter((it) => !it.same).sort((x, y) => x.top - y.top);
    const res = { weather: null, place: null, time: null, mood: null, events: [] };
    for (const it of items) {
      processed.set(it.block, { raw: it.raw, a: it.a, d: it.d, done: it.a.length, doneD: it.d.length, live: false });
      seenText.add(it.raw);
      const t = norm(it.a) || (norm(it.d).length >= 80 ? norm(it.d) : '');
      if (!t) continue;
      const r = analyze(t);
      if (r.weather === 'clear') res.weather = 'clear';
      else if (r.weather) res.weather = r.weather;
      if (r.place) res.place = r.place;
      if (r.time) res.time = r.time;
      res.mood = r.mood;
    }
    scene.mood = res.mood;
    updateScene(res);
  }

  // 한 번 읽기. final=false 는 글이 흘러나오는 중(완성된 지문만), final=true 는 답이 끝난 뒤(남은 것 전부).
  function pass(final) {
    fx.ensureMounted();
    const { out, oldBottom } = readBlocks();
    stats.passes++;
    const chunks = [];
    for (const it of out) {
      let st;
      if (it.same) {
        st = it.prev;
        if (!(final && st.live && (st.done < st.a.length || st.doneD < st.d.length))) continue;
      } else {
        const grew = !!it.prev && it.raw.startsWith(it.prev.raw);
        // 제타가 글이 늘 때마다 블록을 새로 그려도, 앞부분이 같은 최근 글이면 이어지는 글로 본다.
        const cont = grew ? null : recentLive.find((r) => it.raw.startsWith(r.raw) && r.raw.length >= 6);
        if (grew) {
          st = { ...it.prev, raw: it.raw, a: it.a, d: it.d, live: true };
          stats.grew++;
        } else if (cont) {
          st = { raw: it.raw, a: it.a, d: it.d, done: Math.min(cont.done, it.a.length), doneD: Math.min(cont.doneD, it.d.length), live: true };
          stats.cont++;
        } else if (seenText.has(it.raw)) {
          st = { raw: it.raw, a: it.a, d: it.d, done: it.a.length, doneD: it.d.length, live: false };
          stats.seen++;
        } else if (it.top >= oldBottom - 1) {
          st = { raw: it.raw, a: it.a, d: it.d, done: 0, doneD: 0, live: true }; // 아래에 생긴 처음 보는 글 = 새 메시지
          stats.below++;
        } else {
          st = { raw: it.raw, a: it.a, d: it.d, done: it.a.length, doneD: it.d.length, live: false }; // 위에 생긴 글 = 불러온 옛 메시지
          stats.above++;
        }
        seenText.add(it.raw);
        if (st.live) {
          recentLive.unshift(st);
          if (recentLive.length > 12) recentLive.pop();
        }
      }
      if (st.live) {
        const end = final ? st.a.length : Math.max(it.same ? st.done : it.cut, st.done);
        const piece = norm(st.a.slice(st.done, end));
        if (piece) chunks.push({ top: it.top ?? it.block.getBoundingClientRect().top, text: piece });
        st.done = end;
        if (final) {
          dialogueTail += ' ' + st.d.slice(st.doneD);
          st.doneD = st.d.length;
        }
      }
      processed.set(it.block, st);
    }
    chunks.sort((x, y) => x.top - y.top);
    let text = chunks.map((c) => c.text).join('\n');
    if (text) msgHadAction = true;
    // 지문을 전혀 안 쓰는 캐릭터: 답이 끝난 뒤 긴 대사만 읽는다
    if (final && !msgHadAction && norm(dialogueTail).length >= 80) text = norm(dialogueTail);
    if (final) dialogueTail = '';
    if (text) {
      const res = analyze(text);
      if (res.mood) msgMood = res.mood;
      scene.mood = msgMood;
      updateScene(res);
      if (res.events.length) lastEvents = res.events;
      playEvents(res.events);
    }
    if (final) {
      msgHadAction = false;
      msgMood = null;
    }
  }

  // 글이 흘러나오는 동안 0.2초마다 완성된 지문을 읽고, 변화가 0.9초 멈추면 남은 것을 마저 읽는다.
  let primed = false;
  let quietTimer = 0;
  let liveTimer = 0;
  const observer = new MutationObserver(() => {
    if (!primed) {
      clearTimeout(quietTimer);
      quietTimer = setTimeout(() => {
        primed = true;
        prime();
      }, 2000);
      return;
    }
    if (!liveTimer) {
      liveTimer = setTimeout(() => {
        liveTimer = 0;
        pass(false);
      }, 200);
    }
    clearTimeout(quietTimer);
    quietTimer = setTimeout(() => pass(true), 900);
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  quietTimer = setTimeout(() => {
    if (!primed) {
      primed = true;
      prime();
    }
  }, 2500);

  // ---- 소리 켜기(브라우저는 사용자가 한 번 누르거나 입력해야 소리를 낸다) ----
  const unlock = () => {
    audio.unlock().then((ok) => {
      if (ok) {
        audio.setScene(scene);
        applySettings();
        fx.setLabel(scene);
      }
    });
  };
  document.addEventListener('pointerdown', unlock, true);
  document.addEventListener('keydown', unlock, true);
  unlock();

  // ---- 작은 띠의 버튼 ----
  fx.muteBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    saveSettings({ sound: !settings.sound });
  });
  fx.replayBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    unlock();
    playEvents(lastEvents, true);
  });

  // ---- 공식 BGM 이 켜져 있으면 환경음을 줄인다 ----
  setInterval(() => {
    audio.setDuck(!!document.querySelector('[data-playing="true"]'));
  }, 2000);

  // ---- 시험용 통로: 메시지를 보내지 않고 연출을 확인한다 ----
  // window.postMessage({ zslTest: '지문 글' }) → 그 글로 연출, { zslProbe: true } → 읽은 블록 요약
  window.addEventListener('message', (e) => {
    const data = e.data;
    if (!data || typeof data !== 'object') return;
    if (e.source !== window && e.source !== window.parent) return;
    const reply = (payload) => {
      try {
        e.source.postMessage({ zslReply: payload }, '*');
      } catch (err) {
        /* 응답 실패는 무시 */
      }
    };
    if (typeof data.zslTest === 'string') {
      unlock();
      const res = analyze(data.zslTest);
      scene.mood = res.mood;
      updateScene(res);
      if (res.events.length) lastEvents = res.events;
      playEvents(res.events, true);
      reply({ type: 'test', res, scene: { ...scene }, layers: audio.activeLayers(), audio: audio.ctx ? audio.ctx.state : 'none' });
    } else if (data.zslScene && typeof data.zslScene === 'object') {
      // 장면을 직접 정한다(소리 비교·시연용). 예: { weather: 'rain', place: null, time: 'night' }
      unlock();
      for (const k of ['weather', 'place', 'time', 'mood']) if (k in data.zslScene) scene[k] = data.zslScene[k];
      audio.setScene(scene);
      fx.setScene(scene);
      fx.setLabel(scene);
      reply({ type: 'scene', scene: { ...scene }, layers: audio.activeLayers() });
    } else if (data.zslProbe) {
      const blocks = [...collect()].slice(-8).map(([b, nodes]) => ({
        tag: b.tagName.toLowerCase(),
        parts: nodes.map((x) => (isAction(x.parentElement) ? 'A:' : 'D:') + x.nodeValue.trim().slice(0, 24)),
      }));
      reply({ type: 'probe', blocks, scene: { ...scene }, layers: audio.activeLayers(), played: playedLog.slice(), last: lastEvents.map((x) => x.id + ':' + x.text), liveAgo: lastUserAction ? Math.round((Date.now() - lastUserAction) / 1000) : null, stats: { ...stats }, audio: audio.ctx ? audio.ctx.state : 'none' });
    }
  });
})();
