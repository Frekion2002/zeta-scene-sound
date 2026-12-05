// 화면 연출: 대화 화면 위에 덮개를 하나 얹어 시간대 색, 비·눈, 흔들림·번쩍임·암전을 그린다.
// 덮개는 클릭을 막지 않고(pointer-events: none), 글을 읽는 데 방해되지 않도록 옅게 둔다.
(function (global) {
  'use strict';

  const LABEL = {
    weather: { rain: '비', heavyRain: '폭우', storm: '뇌우', snow: '눈', wind: '바람' },
    place: { sea: '바다', forest: '숲', fire: '모닥불', cafe: '가게 안', crowd: '북적임', city: '거리', indoor: '실내' },
    time: { night: '밤', dawn: '새벽', sunset: '노을', day: '낮' },
  };

  const SPEAKER = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M4 9v6h4l5 4V5L8 9H4z"/><path class="zsl-wave" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12"/></svg>';

  class SceneFx {
    constructor(doc) {
      this.doc = doc;
      this.k = 1;
      this.visual = true;
      this.reduced = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)').matches : false;
      this.particles = [];
      this.mode = null;
      this.raf = 0;
      this._mount();
    }

    _mount() {
      const d = this.doc;
      const root = (this.root = d.createElement('div'));
      root.id = 'zsl-root';
      root.innerHTML = `
        <div class="zsl-layer zsl-time zsl-time-night"></div>
        <div class="zsl-layer zsl-time zsl-time-dawn"></div>
        <div class="zsl-layer zsl-time zsl-time-sunset"></div>
        <div class="zsl-layer zsl-time zsl-time-day"></div>
        <div class="zsl-layer zsl-mood zsl-mood-tense"></div>
        <div class="zsl-layer zsl-mood zsl-mood-warm"></div>
        <canvas class="zsl-layer zsl-canvas"></canvas>
        <div class="zsl-layer zsl-pulse"></div>
        <div class="zsl-layer zsl-flash"></div>
        <div class="zsl-layer zsl-black"></div>
        <div class="zsl-pill" role="status" aria-live="polite">
          <button class="zsl-mute" type="button" title="소리 끄기/켜기">${SPEAKER}</button>
          <span class="zsl-label">장면 소리</span>
          <button class="zsl-replay" type="button" title="마지막 장면 다시 연출">다시</button>
        </div>`;
      (d.body || d.documentElement).appendChild(root);
      this.canvas = root.querySelector('.zsl-canvas');
      this.pill = root.querySelector('.zsl-pill');
      this.label = root.querySelector('.zsl-label');
      this.muteBtn = root.querySelector('.zsl-mute');
      this.replayBtn = root.querySelector('.zsl-replay');
      this._resize = () => {
        const dpr = global.devicePixelRatio || 1;
        this.canvas.width = Math.floor(root.clientWidth * dpr);
        this.canvas.height = Math.floor(root.clientHeight * dpr);
      };
      global.addEventListener('resize', this._resize);
      this._resize();
      this.pill.addEventListener('mouseenter', () => this.pill.classList.add('zsl-awake'));
      this.pill.addEventListener('mouseleave', () => this._sleepSoon());
    }

    // React 가 body 를 다시 그려 덮개가 빠지면 다시 붙인다.
    ensureMounted() {
      if (!this.root.isConnected) (this.doc.body || this.doc.documentElement).appendChild(this.root);
    }

    setIntensity(level) {
      this.k = [0, 0.6, 1, 1.35][level] ?? 1;
      this.root.style.setProperty('--zsl-k', String(this.k));
    }

    setVisual(on) {
      this.visual = on;
      this.root.classList.toggle('zsl-novisual', !on);
      if (!on) this._particles(null);
      else this._particles(this.mode);
    }

    setHidden(hidden) {
      this.root.style.display = hidden ? 'none' : '';
    }

    setScene(scene) {
      for (const el of this.root.querySelectorAll('.zsl-time')) el.classList.toggle('zsl-on', el.classList.contains('zsl-time-' + scene.time));
      for (const el of this.root.querySelectorAll('.zsl-mood')) el.classList.toggle('zsl-on', el.classList.contains('zsl-mood-' + scene.mood));
      const w = scene.weather;
      this.indoor = scene.place === 'indoor' || scene.place === 'cafe' || scene.place === 'crowd';
      this.mode = w === 'rain' || w === 'heavyRain' || w === 'storm' || w === 'snow' ? w : null;
      if (this.visual) this._particles(this.mode);
    }

    setLabel(scene, note) {
      const parts = [LABEL.weather[scene.weather], LABEL.place[scene.place], LABEL.time[scene.time]].filter(Boolean);
      this.label.textContent = note || (parts.length ? parts.join(' · ') : '장면 소리');
      this.pill.classList.add('zsl-awake');
      this._sleepSoon();
    }

    setMuted(muted) {
      this.muteBtn.classList.toggle('zsl-muted', muted);
      this.muteBtn.setAttribute('aria-pressed', String(muted));
    }

    _sleepSoon() {
      clearTimeout(this._sleepTimer);
      this._sleepTimer = setTimeout(() => this.pill.classList.remove('zsl-awake'), 4000);
    }

    // ---- 순간 연출 ----
    trigger(kind) {
      if (!this.visual || !kind) return;
      const k = this.k;
      const flash = this.root.querySelector('.zsl-flash');
      const black = this.root.querySelector('.zsl-black');
      const pulse = this.root.querySelector('.zsl-pulse');
      const anim = (el, frames, ms) => el.animate(frames.map((o) => ({ opacity: Math.min(1, o * k) })), { duration: ms, easing: 'ease-out' });
      switch (kind) {
        case 'flash':
          return anim(flash, [0, 0.5, 0], 260);
        case 'flashSmall':
          return anim(flash, [0, 0.22, 0], 180);
        case 'lightning':
          return anim(flash, [0, 0.65, 0.05, 0.45, 0], 650);
        case 'blackout':
          return black.animate([{ opacity: 0 }, { opacity: 0.92, offset: 0.25 }, { opacity: 0.92, offset: 0.65 }, { opacity: 0 }], { duration: 3200, easing: 'ease-in-out' });
        case 'pulse':
          return anim(pulse, [0, 0.7, 0.15, 0.6, 0.1, 0.5, 0], 2500);
        case 'shake':
          return this._shake(9, 520);
        case 'shakeSmall':
          return this._shake(4, 300);
        default:
          return null;
      }
    }

    _shake(px, ms) {
      if (this.reduced) return null;
      const body = this.doc.body;
      if (!body) return null;
      const a = px * this.k;
      const frames = [0, 1, -1, 0.8, -0.6, 0.4, -0.2, 0].map((s, i) => ({ transform: `translate(${(i % 2 ? -1 : 1) * s * a * 0.6}px, ${s * a}px)` }));
      return body.animate(frames, { duration: ms, easing: 'ease-out' });
    }

    // ---- 비·눈 ----
    _particles(mode) {
      cancelAnimationFrame(this.raf);
      const ctx = this.canvas.getContext('2d');
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      if (!mode || this.reduced) return;
      const W = () => this.canvas.width;
      const Hh = () => this.canvas.height;
      const dpr = global.devicePixelRatio || 1;
      const snow = mode === 'snow';
      const count = snow ? 70 : mode === 'rain' ? 70 : 150;
      this.particles = Array.from({ length: count }, () => ({
        x: Math.random() * W(),
        y: Math.random() * Hh(),
        v: snow ? (0.4 + Math.random() * 0.8) * dpr : (9 + Math.random() * 8) * dpr * (mode === 'rain' ? 1 : 1.3),
        r: snow ? (1 + Math.random() * 1.8) * dpr : (10 + Math.random() * 14) * dpr,
        p: Math.random() * Math.PI * 2,
      }));
      const draw = () => {
        const w = W();
        const h = Hh();
        ctx.clearRect(0, 0, w, h);
        // 실내 장면이면 창밖 비처럼 옅게 그린다
        const alpha = Math.min(1, (snow ? 0.55 : 0.22) * this.k * (this.indoor ? 0.45 : 1));
        ctx.strokeStyle = `rgba(190,205,255,${alpha})`;
        ctx.fillStyle = `rgba(255,255,255,${alpha})`;
        ctx.lineWidth = dpr;
        ctx.beginPath();
        for (const q of this.particles) {
          if (snow) {
            q.p += 0.01;
            q.x += Math.sin(q.p) * 0.4 * dpr;
            q.y += q.v;
            ctx.moveTo(q.x + q.r, q.y);
            ctx.arc(q.x, q.y, q.r, 0, Math.PI * 2);
          } else {
            q.x -= q.v * 0.12;
            q.y += q.v;
            ctx.moveTo(q.x, q.y);
            ctx.lineTo(q.x + q.r * 0.12, q.y - q.r);
          }
          if (q.y > h + 20) {
            q.y = -20;
            q.x = Math.random() * w;
          }
          if (q.x < -20) q.x = w + 10;
        }
        if (snow) ctx.fill();
        else ctx.stroke();
        this.raf = requestAnimationFrame(draw);
      };
      draw();
    }
  }

  SceneFx.LABEL = LABEL;
  global.ZSL_Fx = SceneFx;
})(typeof window !== 'undefined' ? window : globalThis);
