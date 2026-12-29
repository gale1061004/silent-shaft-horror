/**
 * Procedural horror score + sound design.
 *
 * Everything is synthesised at runtime: convolution reverb with a generated
 * impulse response, layered drones, a dissonant string cluster that rises with
 * the threat level, a heartbeat that speeds up, and one-shot foley. The score
 * reacts to the game state instead of looping a single track.
 */

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.enabled = true;
    this.threat = 0;
    this.targetThreat = 0;
    this.listenerPos = { x: 0, y: 0, z: 0 };
    this.listenerRight = { x: 1, y: 0, z: 0 };
    this._heartTimer = 0;
    this._ambientTimer = 8;
    this._breathTimer = 0;
    this._whisperTimer = 20;
    this._noise = null;
    this.volume = 0.85;
  }

  start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC({ latencyHint: 'interactive' });
    this.ctx = ctx;

    // ---- master chain: bus -> compressor -> limiter-ish -> out
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;

    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -22;
    this.comp.knee.value = 24;
    this.comp.ratio.value = 3.2;
    this.comp.attack.value = 0.006;
    this.comp.release.value = 0.28;

    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -4;
    this.limiter.knee.value = 0;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.002;
    this.limiter.release.value = 0.12;

    this.master.connect(this.comp);
    this.comp.connect(this.limiter);
    this.limiter.connect(ctx.destination);

    // ---- reverb
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this._impulse(2.9, 2.4);
    this.reverbGain = ctx.createGain();
    this.reverbGain.gain.value = 0.5;
    this.reverb.connect(this.reverbGain);
    this.reverbGain.connect(this.master);

    // ---- buses
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.85;
    this.musicBus.connect(this.master);

    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = 0.9;
    this.sfxBus.connect(this.master);

    this.sfxSend = ctx.createGain();
    this.sfxSend.gain.value = 0.32;
    this.sfxSend.connect(this.reverb);

    this.noiseBuffer = this._makeNoise(3.0);
    this._noise = this.noiseBuffer;

    this._buildScore();
    this.ready = true;
    // never block the caller on the autoplay policy; resume when allowed
    ctx.resume().catch(() => {});
  }

  setVolume(v) {
    this.volume = clamp(v, 0, 1);
    if (this.master) this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
  }

  /* ---------------- buffers ---------------- */

  _makeNoise(seconds = 2) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        // slightly brown-ish noise reads as "room" rather than "hiss"
        last = (last + white * 0.04) * 0.996;
        d[i] = white * 0.72 + last * 3.2;
      }
    }
    return buf;
  }

  /** Generated impulse response: dense tail with a few early reflections. */
  _impulse(seconds = 3, decay = 2.2) {
    const ctx = this.ctx;
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buf = ctx.createBuffer(2, len, rate);
    for (let c = 0; c < 2; c++) {
      const ch = buf.getChannelData(c);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, decay);
        ch[i] = (Math.random() * 2 - 1) * env * 0.8;
      }
      // early reflections (concrete room)
      const taps = [0.011, 0.019, 0.031, 0.047, 0.071, 0.104];
      taps.forEach((tp, i) => {
        const idx = Math.floor(tp * rate * (1 + c * 0.03));
        if (idx < len) ch[idx] += (0.55 - i * 0.07) * (i % 2 ? -1 : 1);
      });
      // low-pass the tail a bit so it sounds like stone, not white noise
      let prev = 0;
      for (let i = 0; i < len; i++) {
        prev = prev * 0.55 + ch[i] * 0.45;
        ch[i] = prev;
      }
    }
    return buf;
  }

  /* ---------------- score ---------------- */

  _buildScore() {
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const layer = (gainValue = 0) => {
      const g = ctx.createGain();
      g.gain.value = gainValue;
      g.connect(this.musicBus);
      return g;
    };

    // Layer 1 — sub drone (D1 + A1 beating slowly)
    this.droneGain = layer(0.13);
    this.drones = [];
    [36.71, 55.0, 73.42].forEach((f, i) => {
      const osc = ctx.createOscillator();
      osc.type = i === 2 ? 'triangle' : 'sine';
      osc.frequency.value = f;
      const detune = ctx.createOscillator();
      detune.frequency.value = 0.05 + i * 0.013;
      const detuneAmt = ctx.createGain();
      detuneAmt.gain.value = 3.5 + i * 2;
      detune.connect(detuneAmt);
      detuneAmt.connect(osc.detune);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 180;
      const g = ctx.createGain();
      g.gain.value = i === 0 ? 0.9 : i === 1 ? 0.4 : 0.22;
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.droneGain);
      osc.start(now);
      detune.start(now);
      this.drones.push(osc, detune);
    });

    // Layer 2 — dissonant pad (A2 / C3 / Eb3 / E3: semitone rub)
    this.padGain = layer(0.0);
    this.padFilter = ctx.createBiquadFilter();
    this.padFilter.type = 'lowpass';
    this.padFilter.frequency.value = 520;
    this.padFilter.Q.value = 0.8;
    this.padFilter.connect(this.padGain);
    const padLfo = ctx.createOscillator();
    padLfo.frequency.value = 0.06;
    const padLfoGain = ctx.createGain();
    padLfoGain.gain.value = 140;
    padLfo.connect(padLfoGain);
    padLfoGain.connect(this.padFilter.frequency);
    padLfo.start(now);

    [110, 130.81, 155.56, 164.81].forEach((f, i) => {
      const osc = ctx.createOscillator();
      osc.type = i % 2 ? 'triangle' : 'sine';
      osc.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = 0.16 / (1 + i * 0.15);
      osc.connect(g);
      g.connect(this.padFilter);
      osc.start(now);
      this.drones.push(osc);
    });
    this.padGain.gain.setValueAtTime(0.001, now);
    this.padGain.gain.setTargetAtTime(0.06, now + 0.5, 3.0);

    // Layer 3 — tense string cluster (only when the monster is close)
    this.stringsGain = layer(0.0);
    this.stringsFilter = ctx.createBiquadFilter();
    this.stringsFilter.type = 'bandpass';
    this.stringsFilter.frequency.value = 900;
    this.stringsFilter.Q.value = 2.2;
    this.stringsFilter.connect(this.stringsGain);
    this.strings = [];
    [466.16, 493.88, 698.46].forEach((f, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = f;
      const vib = ctx.createOscillator();
      vib.frequency.value = 5.2 + i * 0.7;
      const vibGain = ctx.createGain();
      vibGain.gain.value = 4 + i * 2;
      vib.connect(vibGain);
      vibGain.connect(osc.detune);
      const g = ctx.createGain();
      g.gain.value = 0.1;
      osc.connect(g);
      g.connect(this.stringsFilter);
      osc.start(now);
      vib.start(now);
      this.strings.push(osc, vib);
      this.drones.push(osc, vib);
    });

    // Layer 4 — chase pulse (filtered noise, 8th notes)
    this.chaseGain = layer(0.0);
    this.chaseFilter = ctx.createBiquadFilter();
    this.chaseFilter.type = 'bandpass';
    this.chaseFilter.frequency.value = 240;
    this.chaseFilter.Q.value = 1.6;
    this.chaseFilter.connect(this.chaseGain);
    this._chaseStep = 0;
    this._chaseTimer = 0;

    // Layer 5 — air / room tone
    this.airGain = layer(0.05);
    const air = ctx.createBufferSource();
    air.buffer = this.noiseBuffer;
    air.loop = true;
    const airFilter = ctx.createBiquadFilter();
    airFilter.type = 'lowpass';
    airFilter.frequency.value = 420;
    const airGain2 = ctx.createGain();
    airGain2.gain.value = 0.5;
    air.connect(airFilter);
    airFilter.connect(airGain2);
    airGain2.connect(this.airGain);
    air.start(now);
    this.air = air;
  }

  /** Update spatial reference from the camera. */
  updateListener(camera) {
    const p = camera.position;
    this.listenerPos = { x: p.x, y: p.y, z: p.z };
    const e = camera.matrixWorld.elements;
    this.listenerRight = { x: e[0], y: e[1], z: e[2] };
  }

  setThreat(v) {
    this.targetThreat = clamp(v, 0, 1);
  }

  /** Called every frame. Handles smoothing, heartbeat and chase rhythm. */
  update(dt) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;

    this.threat += (this.targetThreat - this.threat) * Math.min(1, dt * 1.6);
    const th = this.threat;

    this.droneGain.gain.setTargetAtTime(lerp(0.1, 0.2, th), t, 0.6);
    this.padGain.gain.setTargetAtTime(lerp(0.05, 0.13, th), t, 1.2);
    this.stringsGain.gain.setTargetAtTime(Math.pow(clamp((th - 0.35) / 0.65, 0, 1), 1.5) * 0.22, t, 0.8);
    this.chaseGain.gain.setTargetAtTime(Math.pow(clamp((th - 0.62) / 0.38, 0, 1), 1.4) * 0.2, t, 0.5);
    this.stringsFilter.frequency.setTargetAtTime(lerp(700, 2200, th), t, 1.0);
    this.padFilter.frequency.setTargetAtTime(lerp(420, 780, th), t, 2.0);

    // heartbeat
    const bpm = lerp(58, 138, Math.pow(th, 0.8));
    this._heartTimer -= dt;
    if (this._heartTimer <= 0 && th > 0.06) {
      this._heartTimer = 60 / bpm;
      const v = 0.12 + th * 0.5;
      this.heartbeat(v);
    }

    // chase rhythm
    if (th > 0.62) {
      this._chaseTimer -= dt;
      if (this._chaseTimer <= 0) {
        this._chaseTimer = 0.145;
        this.chaseHit(this._chaseStep);
        this._chaseStep = (this._chaseStep + 1) % 8;
      }
    }

    // rare ambience
    this._ambientTimer -= dt;
    if (this._ambientTimer <= 0) {
      this._ambientTimer = 9 + Math.random() * 16;
      const r = Math.random();
      if (r < 0.34) this.drip();
      else if (r < 0.66) this.creak();
      else this.bang();
    }

    this._whisperTimer -= dt;
    if (this._whisperTimer <= 0) {
      this._whisperTimer = 22 + Math.random() * 34;
      if (th > 0.2) this.whisper();
    }

    if (th > 0.55) {
      this._breathTimer -= dt;
      if (this._breathTimer <= 0) {
        this._breathTimer = 2.1 + Math.random() * 0.8;
        this.breath(0.06 + th * 0.08);
      }
    }
  }

  /* ---------------- primitives ---------------- */

  _env(gainNode, t0, attack, decay, peak, sustain = 0.0001) {
    const g = gainNode.gain;
    g.cancelScheduledValues(t0);
    g.setValueAtTime(0.0001, t0);
    g.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + attack);
    g.exponentialRampToValueAtTime(Math.max(0.0001, sustain), t0 + attack + decay);
  }

  _noiseSource(loop = false) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = loop;
    return src;
  }

  _out(pan = 0, gain = 1, reverb = 0.3) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.value = gain;
    let node = g;
    if (pan !== 0 && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(pan, -1, 1);
      g.connect(p);
      node = p;
    }
    const send = ctx.createGain();
    send.gain.value = reverb;
    node.connect(this.sfxBus);
    node.connect(send);
    send.connect(this.reverb);
    return g;
  }

  /** Convert a world position to {gain, pan} relative to the camera. */
  spatial(pos) {
    if (!pos) return { gain: 1, pan: 0 };
    const dx = pos.x - this.listenerPos.x;
    const dy = pos.y - this.listenerPos.y;
    const dz = pos.z - this.listenerPos.z;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const gain = clamp(1 / (1 + dist * 0.32), 0, 1);
    const pan = clamp((dx * this.listenerRight.x + dz * this.listenerRight.z) * 0.4, -0.9, 0.9);
    return { gain, pan, dist };
  }

  /* ---------------- foley ---------------- */

  footstep(intensity = 1, surface = 'stone') {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.001;
    const out = this._out((Math.random() - 0.5) * 0.2, 0.34 * intensity, 0.22);

    const src = this._noiseSource();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = surface === 'metal' ? 1600 + Math.random() * 500 : 520 + Math.random() * 260;
    bp.Q.value = 1.1;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    const g = ctx.createGain();
    this._env(g, t, 0.004, 0.09 + Math.random() * 0.05, 0.5 * intensity);
    src.connect(bp);
    bp.connect(lp);
    lp.connect(g);
    g.connect(out);
    src.start(t, Math.random() * 2, 0.3);

    // low thump body
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(105, t);
    osc.frequency.exponentialRampToValueAtTime(44, t + 0.11);
    const og = ctx.createGain();
    this._env(og, t, 0.003, 0.1, 0.32 * intensity);
    osc.connect(og);
    og.connect(out);
    osc.start(t);
    osc.stop(t + 0.24);
  }

  gearRattle(intensity = 1) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this._out(0, 0.1 * intensity, 0.25);
    for (let i = 0; i < 3; i++) {
      const src = this._noiseSource();
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2400 + Math.random() * 2600;
      bp.Q.value = 6;
      const g = ctx.createGain();
      this._env(g, t + i * 0.035, 0.002, 0.05, 0.3);
      src.connect(bp);
      bp.connect(g);
      g.connect(out);
      src.start(t + i * 0.035, Math.random(), 0.12);
    }
  }

  heartbeat(v = 0.4) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this._out(0, v, 0.15);
    const beat = (start, amp, f0, f1) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f0, start);
      osc.frequency.exponentialRampToValueAtTime(f1, start + 0.16);
      const g = ctx.createGain();
      this._env(g, start, 0.012, 0.16, amp);
      osc.connect(g);
      g.connect(out);
      osc.start(start);
      osc.stop(start + 0.3);
    };
    beat(t, 0.55, 82, 38);
    beat(t + 0.19, 0.3, 64, 33);
  }

  breath(v = 0.08) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this._out((Math.random() - 0.5) * 0.3, v, 0.2);
    const src = this._noiseSource();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(680, t);
    bp.frequency.linearRampToValueAtTime(1150, t + 0.5);
    bp.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.55, t + 0.42);
    g.gain.linearRampToValueAtTime(0.0001, t + 0.95);
    src.connect(bp);
    bp.connect(g);
    g.connect(out);
    src.start(t, Math.random(), 1.0);
  }

  whisper() {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const pan = Math.random() * 1.6 - 0.8;
    const out = this._out(pan, 0.15, 0.5);
    const src = this._noiseSource();
    const bp1 = ctx.createBiquadFilter();
    bp1.type = 'bandpass';
    bp1.frequency.value = 780 + Math.random() * 300;
    bp1.Q.value = 7;
    const bp2 = ctx.createBiquadFilter();
    bp2.type = 'bandpass';
    bp2.frequency.value = 1900 + Math.random() * 700;
    bp2.Q.value = 9;
    const g = ctx.createGain();
    const dur = 0.9 + Math.random() * 0.9;
    g.gain.setValueAtTime(0.0001, t);
    // syllable-ish amplitude wobble
    for (let i = 0; i < 6; i++) {
      const st = t + (i / 6) * dur;
      g.gain.linearRampToValueAtTime(0.18 + Math.random() * 0.3, st + 0.03);
      g.gain.linearRampToValueAtTime(0.02, st + dur / 6 - 0.02);
    }
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    src.connect(bp1);
    src.connect(bp2);
    bp1.connect(g);
    bp2.connect(g);
    g.connect(out);
    src.start(t, Math.random(), dur + 0.1);
  }

  drip() {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this._out(Math.random() * 1.4 - 0.7, 0.18, 0.75);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const f = 900 + Math.random() * 900;
    osc.frequency.setValueAtTime(f, t);
    osc.frequency.exponentialRampToValueAtTime(f * 0.45, t + 0.09);
    const g = ctx.createGain();
    this._env(g, t, 0.002, 0.12, 0.35);
    osc.connect(g);
    g.connect(out);
    osc.start(t);
    osc.stop(t + 0.2);
  }

  creak() {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this._out(Math.random() * 1.5 - 0.75, 0.2, 0.6);
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const f = 120 + Math.random() * 180;
    osc.frequency.setValueAtTime(f, t);
    osc.frequency.linearRampToValueAtTime(f * (0.6 + Math.random() * 0.6), t + 1.1);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 620;
    bp.Q.value = 4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.25);
    g.gain.linearRampToValueAtTime(0.0001, t + 1.25);
    osc.connect(bp);
    bp.connect(g);
    g.connect(out);
    osc.start(t);
    osc.stop(t + 1.4);
  }

  bang() {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this._out(Math.random() * 1.6 - 0.8, 0.24, 0.85);
    const src = this._noiseSource();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 380;
    const g = ctx.createGain();
    this._env(g, t, 0.004, 0.4, 0.5);
    src.connect(lp);
    lp.connect(g);
    g.connect(out);
    src.start(t, Math.random(), 0.5);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(70, t);
    osc.frequency.exponentialRampToValueAtTime(30, t + 0.3);
    const og = ctx.createGain();
    this._env(og, t, 0.005, 0.35, 0.4);
    osc.connect(og);
    og.connect(out);
    osc.start(t);
    osc.stop(t + 0.5);
  }

  pickup() {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this._out(0, 0.5, 0.5);
    [880, 1320, 1760].forEach((f, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = f;
      const g = ctx.createGain();
      this._env(g, t + i * 0.03, 0.004, 0.45, 0.14);
      osc.connect(g);
      g.connect(out);
      osc.start(t + i * 0.03);
      osc.stop(t + 0.6);
    });
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, t);
    osc.frequency.exponentialRampToValueAtTime(60, t + 0.25);
    const g = ctx.createGain();
    this._env(g, t, 0.005, 0.28, 0.4);
    osc.connect(g);
    g.connect(out);
    osc.start(t);
    osc.stop(t + 0.4);
  }

  click() {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this._out(0.1, 0.25, 0.15);
    const src = this._noiseSource();
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1800;
    const g = ctx.createGain();
    this._env(g, t, 0.001, 0.045, 0.5);
    src.connect(hp);
    hp.connect(g);
    g.connect(out);
    src.start(t, Math.random(), 0.08);
  }

  stinger(power = 1) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this._out(0, 0.8 * power, 0.85);
    // dissonant brass-like cluster sweeping up
    [196, 207.65, 311.13, 466.16].forEach((f, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f * 0.5, t);
      osc.frequency.exponentialRampToValueAtTime(f, t + 0.22);
      const bp = ctx.createBiquadFilter();
      bp.type = 'lowpass';
      bp.frequency.setValueAtTime(600, t);
      bp.frequency.exponentialRampToValueAtTime(5200, t + 0.25);
      const g = ctx.createGain();
      this._env(g, t, 0.008, 0.9 - i * 0.1, 0.15);
      osc.connect(bp);
      bp.connect(g);
      g.connect(out);
      osc.start(t);
      osc.stop(t + 1.2);
    });
    // noise impact
    const src = this._noiseSource();
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 400;
    const g = ctx.createGain();
    this._env(g, t, 0.002, 0.55, 0.5 * power);
    src.connect(hp);
    hp.connect(g);
    g.connect(out);
    src.start(t, Math.random(), 0.9);

    // sub boom
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(90, t);
    osc.frequency.exponentialRampToValueAtTime(26, t + 0.8);
    const og = ctx.createGain();
    this._env(og, t, 0.004, 0.9, 0.6);
    osc.connect(og);
    og.connect(out);
    osc.start(t);
    osc.stop(t + 1.1);
  }

  scream(power = 1) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this._out(0, 0.75 * power, 0.9);
    const base = 300 + Math.random() * 120;
    for (let i = 0; i < 4; i++) {
      const osc = ctx.createOscillator();
      osc.type = i % 2 ? 'sawtooth' : 'square';
      const f = base * (1 + i * 0.31);
      osc.frequency.setValueAtTime(f * 0.7, t);
      osc.frequency.exponentialRampToValueAtTime(f * 1.28, t + 0.18);
      osc.frequency.exponentialRampToValueAtTime(f * 0.62, t + 1.15);
      const vib = ctx.createOscillator();
      vib.frequency.value = 9 + i * 3;
      const vg = ctx.createGain();
      vg.gain.value = 30;
      vib.connect(vg);
      vg.connect(osc.detune);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 900 + i * 400;
      bp.Q.value = 3.2;
      const g = ctx.createGain();
      this._env(g, t, 0.02, 1.15, 0.18);
      osc.connect(bp);
      bp.connect(g);
      g.connect(out);
      osc.start(t);
      vib.start(t);
      osc.stop(t + 1.3);
      vib.stop(t + 1.3);
    }
    const src = this._noiseSource();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1400, t);
    bp.frequency.exponentialRampToValueAtTime(3200, t + 0.9);
    bp.Q.value = 1.2;
    const g = ctx.createGain();
    this._env(g, t, 0.02, 1.0, 0.28);
    src.connect(bp);
    bp.connect(g);
    g.connect(out);
    src.start(t, Math.random(), 1.2);
  }

  monsterBreath(pos) {
    if (!this.ready) return;
    const { gain, pan } = this.spatial(pos);
    if (gain < 0.05) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this._out(pan, 0.5 * gain, 0.6);
    const src = this._noiseSource();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(240, t);
    bp.frequency.linearRampToValueAtTime(620, t + 0.55);
    bp.Q.value = 2.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.5, t + 0.4);
    g.gain.linearRampToValueAtTime(0.0001, t + 1.1);
    src.connect(bp);
    bp.connect(g);
    g.connect(out);
    src.start(t, Math.random(), 1.2);
  }

  chaseHit(step) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this._out(0, 0.3, 0.35);
    const heavy = step % 4 === 0;
    const src = this._noiseSource();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = heavy ? 180 : 3200 + Math.random() * 900;
    bp.Q.value = heavy ? 1.0 : 3.5;
    const g = ctx.createGain();
    this._env(g, t, 0.002, heavy ? 0.2 : 0.07, heavy ? 0.55 : 0.16);
    src.connect(bp);
    bp.connect(g);
    g.connect(out);
    src.start(t, Math.random(), 0.25);
  }

  radioStatic(duration = 1.4) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this._out(0.15, 0.22, 0.2);
    const src = this._noiseSource();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2200;
    bp.Q.value = 1.1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    for (let i = 0; i < 8; i++) {
      g.gain.linearRampToValueAtTime(0.15 + Math.random() * 0.25, t + (i / 8) * duration + 0.02);
      g.gain.linearRampToValueAtTime(0.04, t + ((i + 1) / 8) * duration - 0.02);
    }
    g.gain.linearRampToValueAtTime(0.0001, t + duration);
    src.connect(bp);
    bp.connect(g);
    g.connect(out);
    src.start(t, Math.random(), duration + 0.1);
  }

  tapePlay() {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this._out(0, 0.2, 0.35);
    // motor hum
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = 62;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.14, t + 0.12);
    g.gain.setValueAtTime(0.14, t + 1.0);
    g.gain.linearRampToValueAtTime(0.0001, t + 1.5);
    osc.connect(g);
    g.connect(out);
    osc.start(t);
    osc.stop(t + 1.6);
    this.radioStatic(1.2);
  }

  uiHover() {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const out = this._out(0, 0.12, 0.1);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 1200;
    const g = ctx.createGain();
    this._env(g, t, 0.002, 0.05, 0.3);
    osc.connect(g);
    g.connect(out);
    osc.start(t);
    osc.stop(t + 0.1);
  }
}

export const audio = new AudioEngine();
