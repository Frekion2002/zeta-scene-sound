// 소리 엔진: 음원 파일 없이 Web Audio 로 환경음과 효과음을 합성한다.
// 저작권 걱정이 없고 저장소가 가볍다. 노트북 스피커는 저음을 거의 못 내므로
// 쿵 하는 소리에도 중음(잡음 성분)을 섞어 들리게 한다.
(function (global) {
  'use strict';

  const rand = (a, b) => a + Math.random() * (b - a);

  class SceneAudio {
    constructor(opts = {}) {
      this.ctx = opts.ctx || null;
      this.layers = new Map();
      this.timers = new Set();
      this.vol = { amb: 0.35, sfx: 0.55, k: 1, duck: 1, muted: false };
      if (this.ctx) this._build();
    }

    // ---- 준비 ----
    ensure() {
      if (this.ctx) return this.ctx;
      const AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this._build();
      return this.ctx;
    }

    _build() {
      const ctx = this.ctx;
      this.master = ctx.createGain();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 6;
      this.master.connect(comp).connect(ctx.destination);
      this.ambBus = ctx.createGain();
      this.ambBus.connect(this.master);
      this.sfxBus = ctx.createGain();
      this.sfxBus.connect(this.master);
      // 효과음에 약한 울림을 더한다.
      const verb = ctx.createConvolver();
      verb.buffer = this._impulse(1.4, 2.6);
      const send = ctx.createGain();
      send.gain.value = 0.16;
      this.sfxBus.connect(send).connect(verb).connect(this.master);
      this.noise = { white: this._noise('white'), pink: this._noise('pink'), brown: this._noise('brown') };
      this.applyVolumes();
    }

    get running() {
      return !!this.ctx && this.ctx.state === 'running';
    }

    async unlock() {
      const ctx = this.ensure();
      if (ctx && ctx.state === 'suspended') {
        try {
          await ctx.resume();
        } catch (e) {
          /* 사용자 동작 전에는 실패할 수 있다 */
        }
      }
      return this.running;
    }

    setVolumes({ amb, sfx, intensity, muted } = {}) {
      if (amb != null) this.vol.amb = amb;
      if (sfx != null) this.vol.sfx = sfx;
      if (intensity != null) this.vol.k = [0, 0.6, 1, 1.35][intensity] ?? 1;
      if (muted != null) this.vol.muted = muted;
      this.applyVolumes();
    }

    setDuck(on) {
      const d = on ? 0.45 : 1;
      if (d === this.vol.duck) return;
      this.vol.duck = d;
      this.applyVolumes();
    }

    applyVolumes() {
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      const off = this.vol.muted ? 0 : 1;
      this.ambBus.gain.setTargetAtTime(off * this.vol.amb * this.vol.k * this.vol.duck, t, 0.3);
      this.sfxBus.gain.setTargetAtTime(off * this.vol.sfx * this.vol.k, t, 0.05);
    }

    // ---- 재료 ----
    _noise(kind) {
      const ctx = this.ctx;
      const len = ctx.sampleRate * 4;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        if (kind === 'white') d[i] = w * 0.5;
        else if (kind === 'pink') {
          b0 = 0.99886 * b0 + w * 0.0555179;
          b1 = 0.99332 * b1 + w * 0.0750759;
          b2 = 0.969 * b2 + w * 0.153852;
          b3 = 0.8665 * b3 + w * 0.3104856;
          b4 = 0.55 * b4 + w * 0.5329522;
          b5 = -0.7616 * b5 - w * 0.016898;
          d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
          b6 = w * 0.115926;
        } else {
          last = (last + 0.02 * w) / 1.02;
          d[i] = last * 3.5;
        }
      }
      return buf;
    }

    _impulse(seconds, decay) {
      const ctx = this.ctx;
      const len = Math.floor(ctx.sampleRate * seconds);
      const buf = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let c = 0; c < 2; c++) {
        const d = buf.getChannelData(c);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
      return buf;
    }

    _filter(type, freq, q = 0.7) {
      const f = this.ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      return f;
    }

    _gain(v = 1) {
      const g = this.ctx.createGain();
      g.gain.value = v;
      return g;
    }

    _loop(kind) {
      const s = this.ctx.createBufferSource();
      s.buffer = this.noise[kind];
      s.loop = true;
      s.start(0, rand(0, 3.5));
      return s;
    }

    _lfo(freq, depth, target) {
      const o = this.ctx.createOscillator();
      o.frequency.value = freq;
      const g = this._gain(depth);
      o.connect(g).connect(target);
      o.start();
      return o;
    }

    _chain(...nodes) {
      for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
      return nodes[nodes.length - 1];
    }

    // 정해진 순간에 잡음을 짧게 낸다.
    _burst(t, kind, filters, peak, attack, decay, out) {
      const ctx = this.ctx;
      const s = ctx.createBufferSource();
      s.buffer = this.noise[kind];
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(peak, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
      this._chain(s, ...filters, g, out);
      s.start(t, rand(0, 3));
      s.stop(t + attack + decay + 0.05);
    }

    _tone(t, type, f0, f1, peak, attack, decay, out) {
      const ctx = this.ctx;
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f0, t);
      if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + attack + decay);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(peak, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + attack + decay + 0.05);
    }

    // 정해진 간격으로 계속 반복하는 작은 소리(빗방울·장작 튀는 소리·새·풀벌레).
    _every(layer, minMs, maxMs, fn) {
      const tick = () => {
        if (layer.stopped) return;
        if (this.running) fn(this.ctx.currentTime + 0.02);
        const id = setTimeout(tick, rand(minMs, maxMs));
        layer.timers.add(id);
      };
      tick();
    }

    // ---- 환경음 ----
    // scene: {weather, place, time}. 필요한 층만 켜고 나머지는 천천히 끈다.
    setScene(scene) {
      if (!this.ctx) return;
      const want = new Set();
      const indoor = scene.place === 'indoor' || scene.place === 'cafe' || scene.place === 'crowd';
      const wet = scene.weather === 'rain' || scene.weather === 'heavyRain' || scene.weather === 'storm';
      if (wet) want.add(`rain:${scene.weather === 'rain' ? 0 : 1}:${indoor ? 1 : 0}`);
      if (scene.weather === 'snow') want.add('snow');
      if (scene.weather === 'wind') want.add('wind');
      if (scene.place) want.add(scene.place === 'crowd' ? 'cafe' : scene.place);
      if (scene.time === 'night' && !indoor && !wet && scene.weather !== 'snow') want.add('crickets');
      for (const [key, layer] of this.layers) {
        if (!want.has(key)) this._stopLayer(key, layer);
      }
      for (const key of want) {
        if (!this.layers.has(key)) this._startLayer(key);
      }
    }

    activeLayers() {
      return [...this.layers.keys()];
    }

    _startLayer(key) {
      const layer = { out: this._gain(0), nodes: [], timers: new Set(), stopped: false };
      layer.out.connect(this.ambBus);
      const [name, a, b] = key.split(':');
      const build = this['_amb_' + name];
      if (!build) return;
      build.call(this, layer, a === '1', b === '1');
      const t = this.ctx.currentTime;
      layer.out.gain.setValueAtTime(0, t);
      layer.out.gain.linearRampToValueAtTime(1, t + 2.5);
      this.layers.set(key, layer);
    }

    _stopLayer(key, layer) {
      layer.stopped = true;
      for (const id of layer.timers) clearTimeout(id);
      const t = this.ctx.currentTime;
      layer.out.gain.cancelScheduledValues(t);
      layer.out.gain.setValueAtTime(layer.out.gain.value, t);
      layer.out.gain.linearRampToValueAtTime(0, t + 2);
      setTimeout(() => {
        for (const n of layer.nodes) {
          try {
            n.stop();
          } catch (e) {
            /* 이미 멈춤 */
          }
        }
        layer.out.disconnect();
      }, 2200);
      this.layers.delete(key);
    }

    _amb_rain(layer, heavy, indoor) {
      const src = this._loop('white');
      layer.nodes.push(src);
      this._chain(src, this._filter('highpass', 500), this._filter('lowpass', indoor ? 1300 : heavy ? 7000 : 5000), this._gain(heavy ? 0.34 : 0.2), layer.out);
      if (heavy) {
        const low = this._loop('brown');
        layer.nodes.push(low);
        this._chain(low, this._filter('lowpass', 400), this._gain(0.28), layer.out);
      }
      // 빗방울: 창문이나 땅에 떨어지는 소리
      this._every(layer, heavy ? 35 : 70, heavy ? 120 : 260, (t) => {
        const f = indoor ? rand(1200, 2600) : rand(2000, 5200);
        this._burst(t, 'white', [this._filter('bandpass', f, 5)], rand(0.04, indoor ? 0.1 : 0.14), 0.001, rand(0.015, 0.04), layer.out);
      });
    }

    _amb_wind(layer, soft) {
      const src = this._loop('brown');
      layer.nodes.push(src);
      const bp = this._filter('bandpass', 380, 0.8);
      const g = this._gain(soft ? 0.12 : 0.3);
      this._chain(src, bp, g, layer.out);
      layer.nodes.push(this._lfo(0.07, 260, bp.frequency));
      layer.nodes.push(this._lfo(0.11, soft ? 0.06 : 0.16, g.gain));
      if (!soft) {
        const hiss = this._loop('white');
        layer.nodes.push(hiss);
        const hg = this._gain(0.025);
        this._chain(hiss, this._filter('highpass', 3200), hg, layer.out);
        layer.nodes.push(this._lfo(0.09, 0.02, hg.gain));
      }
    }

    _amb_snow(layer) {
      // 눈 오는 날은 조용하다. 아주 약한 바람만.
      this._amb_wind(layer, true);
    }

    _amb_sea(layer) {
      const src = this._loop('brown');
      layer.nodes.push(src);
      const g = this._gain(0.16);
      this._chain(src, this._filter('lowpass', 650), g, layer.out);
      const foam = this._loop('white');
      layer.nodes.push(foam);
      const fg = this._gain(0.035);
      this._chain(foam, this._filter('highpass', 1500), this._filter('lowpass', 6000), fg, layer.out);
      // 파도: 7~8초에 한 번 밀려오고 빠진다
      const o = this.ctx.createOscillator();
      o.frequency.value = 0.13;
      o.connect(this._gain(0.13)).connect(g.gain);
      o.connect(this._gain(0.03)).connect(fg.gain);
      o.start();
      layer.nodes.push(o);
    }

    _amb_forest(layer) {
      this._amb_wind(layer, true);
      // 새소리: 몇 초에 한 번 짧게 지저귄다
      this._every(layer, 1800, 5200, (t) => {
        const base = rand(2600, 4400);
        const notes = Math.floor(rand(2, 5));
        for (let i = 0; i < notes; i++) {
          const s = t + i * rand(0.09, 0.14);
          this._tone(s, 'sine', base, base + rand(-900, 900), 0.035, 0.01, rand(0.06, 0.12), layer.out);
        }
      });
    }

    _amb_fire(layer) {
      const src = this._loop('brown');
      layer.nodes.push(src);
      const g = this._gain(0.22);
      this._chain(src, this._filter('lowpass', 380), g, layer.out);
      layer.nodes.push(this._lfo(0.3, 0.05, g.gain));
      // 장작이 타닥 튀는 소리
      this._every(layer, 30, 260, (t) => {
        const p = Math.pow(Math.random(), 2.2);
        this._burst(t, 'white', [this._filter('highpass', rand(1500, 4000))], 0.04 + p * 0.3, 0.0005, rand(0.004, 0.02), layer.out);
      });
    }

    _amb_cafe(layer) {
      // 낮은 실내 공기
      const room = this._loop('brown');
      layer.nodes.push(room);
      this._chain(room, this._filter('lowpass', 260), this._gain(0.08), layer.out);
      // 멀리서 여러 사람이 말하는 소리. 잡음을 통째로 흔들면 바람처럼 들리므로(실기 확인 12-05),
      // 사람마다 말소리 높이(포먼트) 두 개를 두고 음절 단위로 끊어 짧은 말을 하게 한다.
      const muffle = this._filter('lowpass', 2600);
      muffle.connect(layer.out);
      for (let v = 0; v < 5; v++) {
        const src = this._loop('pink');
        layer.nodes.push(src);
        const f1 = this._filter('bandpass', rand(450, 900), 2.4);
        const f2 = this._filter('bandpass', rand(1200, 2300), 3);
        const g = this._gain(0);
        src.connect(f1).connect(g);
        src.connect(f2).connect(this._gain(0.5)).connect(g);
        g.connect(muffle);
        const level = rand(0.18, 0.34);
        const speak = () => {
          if (layer.stopped) return;
          let s = this.ctx.currentTime + 0.05;
          const n = Math.floor(rand(3, 10));
          for (let i = 0; i < n; i++) {
            const d = rand(0.09, 0.22);
            f1.frequency.setValueAtTime(rand(420, 950), s);
            f2.frequency.setValueAtTime(rand(1100, 2400), s);
            g.gain.setTargetAtTime(level * rand(0.6, 1), s, 0.02);
            g.gain.setTargetAtTime(0, s + d * 0.75, 0.03);
            s += d + rand(0.01, 0.06);
          }
          const wait = (s - this.ctx.currentTime + rand(0.4, 2.2)) * 1000;
          layer.timers.add(setTimeout(speak, wait));
        };
        layer.timers.add(setTimeout(speak, rand(0, 1500)));
      }
      // 잔이나 식기 부딪히는 소리
      this._every(layer, 1800, 6000, (t) => {
        for (const f of [rand(2200, 2600), rand(3600, 4000)]) this._tone(t, 'sine', f, f, 0.02, 0.001, 0.4, layer.out);
      });
    }

    _amb_city(layer) {
      const src = this._loop('brown');
      layer.nodes.push(src);
      const g = this._gain(0.22);
      this._chain(src, this._filter('lowpass', 230), g, layer.out);
      layer.nodes.push(this._lfo(0.05, 0.06, g.gain));
      // 멀리서 차가 지나가는 소리
      this._every(layer, 5000, 12000, (t) => {
        const s = this.ctx.createBufferSource();
        s.buffer = this.noise.pink;
        const bp = this._filter('bandpass', 300, 1.5);
        const cg = this.ctx.createGain();
        cg.gain.setValueAtTime(0, t);
        cg.gain.linearRampToValueAtTime(0.09, t + 1.5);
        cg.gain.linearRampToValueAtTime(0, t + 3.2);
        bp.frequency.setValueAtTime(300, t);
        bp.frequency.linearRampToValueAtTime(900, t + 1.5);
        bp.frequency.linearRampToValueAtTime(320, t + 3.2);
        this._chain(s, bp, cg, layer.out);
        s.start(t, rand(0, 0.5));
        s.stop(t + 3.3);
      });
    }

    _amb_indoor(layer) {
      // 방 안의 낮은 공기 소리. 너무 작으면 무음처럼 느껴져서(12-05 실기) 은은하게 들릴 만큼 둔다.
      const src = this._loop('brown');
      layer.nodes.push(src);
      this._chain(src, this._filter('lowpass', 220), this._gain(0.16), layer.out);
      const air = this._loop('pink');
      layer.nodes.push(air);
      this._chain(air, this._filter('bandpass', 450, 0.5), this._gain(0.025), layer.out);
    }

    _amb_crickets(layer) {
      const pan = (v) => {
        if (!this.ctx.createStereoPanner) return this._gain(1);
        const p = this.ctx.createStereoPanner();
        p.pan.value = v;
        return p;
      };
      const left = pan(-0.5);
      const right = pan(0.6);
      left.connect(layer.out);
      right.connect(layer.out);
      const chirp = (t, f, out) => {
        for (let i = 0; i < 3; i++) {
          for (let k = 0; k < 4; k++) this._tone(t + i * 0.07 + k * 0.012, 'sine', f, f, 0.012, 0.002, 0.008, out);
        }
      };
      this._every(layer, 700, 1400, (t) => chirp(t, rand(4300, 4500), left));
      this._every(layer, 900, 1700, (t) => chirp(t, rand(4650, 4850), right));
    }

    // ---- 효과음 ----
    play(name, delay = 0) {
      if (!this.running) return false;
      const fn = this['_sfx_' + name];
      if (!fn) return false;
      fn.call(this, this.ctx.currentTime + 0.03 + delay, this.sfxBus);
      return true;
    }

    _sfx_knock(t, out) {
      for (let i = 0; i < 3; i++) {
        const s = t + i * 0.19;
        this._tone(s, 'sine', 190, 140, 0.45, 0.002, 0.09, out);
        this._burst(s, 'white', [this._filter('bandpass', 900, 1.2)], 0.4, 0.001, 0.05, out);
      }
    }

    _sfx_door(t, out) {
      this._burst(t, 'white', [this._filter('highpass', 2500)], 0.28, 0.001, 0.015, out);
      this._burst(t + 0.06, 'white', [this._filter('highpass', 1800)], 0.2, 0.001, 0.02, out);
      this._tone(t + 0.38, 'sine', 110, 65, 0.35, 0.004, 0.25, out);
      this._burst(t + 0.38, 'brown', [this._filter('lowpass', 600)], 0.35, 0.004, 0.22, out);
    }

    _sfx_slam(t, out) {
      this._tone(t, 'sine', 90, 45, 0.9, 0.003, 0.5, out);
      this._burst(t, 'white', [this._filter('lowpass', 1000)], 0.7, 0.002, 0.35, out);
      this._burst(t, 'white', [this._filter('highpass', 2000)], 0.18, 0.001, 0.05, out);
    }

    _sfx_thunder(t, out) {
      this._burst(t, 'white', [this._filter('highpass', 1200)], 0.45, 0.002, 0.3, out);
      this._burst(t + 0.05, 'brown', [this._filter('lowpass', 500)], 0.95, 0.25, 3.6, out);
      this._burst(t + 0.4, 'brown', [this._filter('lowpass', 900)], 0.4, 0.4, 2.4, out);
    }

    _sfx_boom(t, out) {
      this._tone(t, 'sine', 80, 28, 1.0, 0.005, 1.4, out);
      this._burst(t, 'brown', [this._filter('lowpass', 900)], 0.95, 0.005, 1.7, out);
      this._burst(t, 'white', [this._filter('lowpass', 3500)], 0.45, 0.002, 0.35, out);
    }

    _sfx_gunshot(t, out) {
      this._burst(t, 'white', [this._filter('bandpass', 1600, 0.7)], 1.7, 0.001, 0.12, out);
      this._tone(t, 'sine', 160, 60, 0.6, 0.001, 0.12, out);
      this._burst(t + 0.02, 'white', [this._filter('lowpass', 1300)], 0.14, 0.01, 0.7, out);
    }

    _sfx_shatter(t, out) {
      this._burst(t, 'white', [this._filter('highpass', 3000)], 0.45, 0.001, 0.25, out);
      for (let i = 0; i < 18; i++) {
        const f = rand(2500, 7000);
        this._tone(t + Math.random() * 0.6, 'sine', f, f, rand(0.04, 0.13), 0.001, rand(0.1, 0.4), out);
      }
    }

    _sfx_blade(t, out) {
      this._burst(t, 'white', [this._filter('bandpass', 3500, 3)], 0.25, 0.05, 0.22, out);
      for (const [f, d] of [[1340, 1.2], [2010, 1.0], [3170, 0.8], [4820, 0.6], [6100, 0.4]]) this._tone(t + 0.15, 'sine', f, f, 0.1, 0.002, d, out);
    }

    _sfx_clink(t, out) {
      for (const [dt, base] of [[0, 1], [0.05, 1.04]]) {
        for (const f of [2350, 3720, 5180]) {
          this._tone(t + dt, 'sine', f * base, f * base, 0.1, 0.001, 0.7, out);
          this._tone(t + dt, 'sine', f * base + 7, f * base + 7, 0.06, 0.001, 0.6, out);
        }
      }
    }

    _sfx_heartbeat(t, out) {
      for (let k = 0; k < 3; k++) {
        const s = t + k * 0.85;
        // 노트북 스피커에서도 들리도록 기본음보다 높은 성분과 잡음을 섞는다
        this._tone(s, 'sine', 95, 55, 0.55, 0.01, 0.16, out);
        this._burst(s, 'brown', [this._filter('lowpass', 350)], 0.4, 0.008, 0.12, out);
        this._tone(s + 0.22, 'sine', 85, 50, 0.38, 0.01, 0.14, out);
        this._burst(s + 0.22, 'brown', [this._filter('lowpass', 300)], 0.28, 0.008, 0.1, out);
      }
    }

    _sfx_buzz(t, out) {
      for (let i = 0; i < 2; i++) {
        const s = t + i * 0.7;
        const o = this.ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = 160;
        const lp = this._filter('lowpass', 450);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0, s);
        g.gain.linearRampToValueAtTime(0.22, s + 0.01);
        g.gain.setValueAtTime(0.22, s + 0.44);
        g.gain.linearRampToValueAtTime(0, s + 0.46);
        this._chain(o, lp, g, out);
        o.start(s);
        o.stop(s + 0.5);
      }
    }

    _sfx_faint(t, out) {
      this._tone(t, 'sine', 220, 55, 0.25, 0.4, 1.6, out);
      this._tone(t + 0.2, 'sine', 5200, 5200, 0.025, 0.5, 2.0, out);
      // 정신을 잃는 동안 주변 소리를 먹먹하게 줄였다가 되돌린다
      const g = this.ambBus.gain;
      const base = g.value;
      g.cancelScheduledValues(t);
      g.setValueAtTime(base, t);
      g.linearRampToValueAtTime(base * 0.15, t + 0.6);
      g.setValueAtTime(base * 0.15, t + 2.2);
      g.linearRampToValueAtTime(base, t + 3.4);
    }

    _sfx_slap(t, out) {
      this._burst(t, 'white', [this._filter('highpass', 1800)], 0.7, 0.001, 0.07, out);
      this._tone(t, 'sine', 350, 200, 0.3, 0.001, 0.06, out);
    }

    _sfx_bell(t, out) {
      // 초인종: 딩(미) - 동(도)
      for (const [dt, f] of [[0, 659], [0.55, 523]]) {
        this._tone(t + dt, 'sine', f, f, 0.32, 0.005, 1.3, out);
        this._tone(t + dt, 'sine', f * 2, f * 2, 0.08, 0.005, 0.8, out);
        this._tone(t + dt, 'sine', f * 3.01, f * 3.01, 0.04, 0.005, 0.5, out);
      }
    }

    _sfx_ding(t, out) {
      // 메시지 알림음: 짧고 맑은 두 음
      this._tone(t, 'sine', 1568, 1568, 0.16, 0.003, 0.35, out);
      this._tone(t + 0.09, 'sine', 2093, 2093, 0.14, 0.003, 0.45, out);
    }

    _sfx_tap(t, out) {
      // 잔이나 물건을 탁 내려놓는 소리
      this._burst(t, 'white', [this._filter('bandpass', 1300, 1.5)], 0.45, 0.001, 0.04, out);
      this._tone(t, 'sine', 420, 260, 0.25, 0.001, 0.05, out);
    }

    _sfx_shutter(t, out) {
      // 카메라 셔터: 찰-칵
      this._burst(t, 'white', [this._filter('highpass', 2500)], 0.4, 0.001, 0.02, out);
      this._burst(t + 0.07, 'white', [this._filter('bandpass', 1800, 2)], 0.35, 0.001, 0.03, out);
      this._tone(t + 0.07, 'square', 900, 600, 0.04, 0.001, 0.02, out);
    }

    _sfx_steps(t, out) {
      for (let i = 0; i < 4; i++) {
        const s = t + i * rand(0.44, 0.52);
        const v = rand(0.8, 1);
        this._burst(s, 'brown', [this._filter('lowpass', 900)], 0.85 * v, 0.003, 0.09, out);
        this._burst(s + 0.01, 'white', [this._filter('bandpass', 2500, 2)], 0.16 * v, 0.001, 0.03, out);
      }
    }
  }

  SceneAudio.SFX = ['knock', 'door', 'slam', 'thunder', 'boom', 'gunshot', 'shatter', 'blade', 'clink', 'heartbeat', 'buzz', 'faint', 'slap', 'steps', 'bell', 'ding', 'tap', 'shutter'];
  SceneAudio.LAYERS = ['rain:0:0', 'rain:1:0', 'rain:0:1', 'snow', 'wind', 'sea', 'forest', 'fire', 'cafe', 'city', 'indoor', 'crickets'];
  if (typeof module !== 'undefined' && module.exports) module.exports = SceneAudio;
  global.ZSL_Audio = SceneAudio;
})(typeof window !== 'undefined' ? window : globalThis);
