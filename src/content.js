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

  function updateScene(res, hasText) {
    if (res.weather === 'clear') scene.weather = null;
    else if (res.weather) scene.weather = res.weather;
    if (res.place) scene.place = res.place;
    if (res.time) scene.time = res.time;
    if (hasText) scene.mood = res.mood || null;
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
  const processed = new WeakMap(); // 블록 → 마지막으로 읽은 글
  const seenText = new Set(); // 이미 읽은 글(스크롤로 다시 그려진 옛 메시지를 거른다)

  // 바뀐 블록에서 새로 생긴 글만 모은다. 글이 흘러나오며 길어지면 늘어난 부분만 읽는다.
  function readNew() {
    const action = [];
    const dialogue = [];
    let changed = null;
    for (const [block, nodes] of collect()) {
      const raw = norm(nodes.map((x) => x.nodeValue).join(''));
      if (!raw) continue;
      const prev = processed.get(block);
      if (prev && prev.raw === raw) continue;
      let a = '';
      let d = '';
      for (const x of nodes) {
        if (isAction(x.parentElement)) a += x.nodeValue + ' ';
        else d += x.nodeValue + ' ';
      }
      a = norm(a);
      d = norm(d);
      let da = a;
      let dd = d;
      if (prev && raw.startsWith(prev.raw)) {
        da = a.startsWith(prev.a) ? a.slice(prev.a.length) : a;
        dd = d.startsWith(prev.d) ? d.slice(prev.d.length) : d;
      } else if (seenText.has(raw)) {
        processed.set(block, { raw, a, d });
        continue;
      }
      processed.set(block, { raw, a, d });
      seenText.add(raw);
      if (norm(da)) action.push(norm(da));
      if (norm(dd)) dialogue.push(norm(dd));
      changed = block;
    }
    return { action, dialogue, block: changed };
  }

  // 지문·내레이션만 읽는다. 대사 속 「비 오면 좋겠다」 같은 말로 장면이 바뀌지 않게 하려는 것.
  // 기울임 글씨를 전혀 안 쓰는 캐릭터는 긴 글일 때만 대사 쪽을 읽는다.
  function textToRead(batch) {
    if (batch.action.length) return batch.action.join('\n');
    const d = batch.dialogue.join('\n');
    return d.length >= 80 ? d : '';
  }

  // 옛 대화를 훑어보는 중인지. 위로 스크롤하면 제타가 옛 메시지를 더 불러오는데,
  // 이걸 새 메시지로 착각해 소리를 내면 안 된다(12-05 실기에서 발견). 맨 아래에 있을 때만 연출한다.
  function scrollBoxOf(el) {
    for (let cur = el; cur && cur !== document.body; cur = cur.parentElement) {
      const oy = getComputedStyle(cur).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && cur.scrollHeight > cur.clientHeight + 10) return cur;
    }
    return document.scrollingElement;
  }
  function browsingHistory(sample) {
    const jump = document.querySelector('[data-testid="chat-jump-to-latest"]');
    if (jump && jump.getClientRects().length && getComputedStyle(jump).visibility !== 'hidden') return true;
    if (!sample) return false;
    const box = scrollBoxOf(sample);
    return !!box && box.scrollHeight - box.scrollTop - box.clientHeight > 200;
  }

  let primed = false;
  let lastBlock = null;
  function scan() {
    fx.ensureMounted();
    const batch = readNew();
    const text = textToRead(batch);
    if (batch.block) lastBlock = batch.block;
    if (!primed) {
      // 처음 열었을 때: 옛 메시지로는 효과음을 내지 않고, 최근 글로 장면만 맞춘다.
      primed = true;
      const recent = text.slice(-1500);
      updateScene(analyze(recent), !!recent);
      return;
    }
    if (!text) return;
    if (browsingHistory(lastBlock)) return; // 읽은 것으로만 표시하고 연출은 하지 않는다
    const res = analyze(text);
    updateScene(res, true);
    if (res.events.length) lastEvents = res.events;
    playEvents(res.events);
  }

  // 글이 다 흘러나온 뒤(변화가 잠시 멈춘 뒤)에 읽는다.
  let timer = 0;
  let firstWait = true;
  const observer = new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      firstWait = false;
      scan();
    }, firstWait ? 2000 : 900);
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  timer = setTimeout(() => {
    firstWait = false;
    scan();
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
      updateScene(res, true);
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
      reply({ type: 'probe', blocks, scene: { ...scene }, layers: audio.activeLayers(), played: playedLog.slice(), last: lastEvents.map((x) => x.id + ':' + x.text), browsing: browsingHistory(lastBlock), audio: audio.ctx ? audio.ctx.state : 'none' });
    }
  });
})();
