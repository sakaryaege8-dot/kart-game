import { F, goTime, clamp, vehicleOf } from '/shared/sim.js';

export const isStalled = k => k.startResult === 'blown' && (k.startClock < goTime() || k.stallTimer > 0);

/* =====================================================================
   AUDIO — WebAudio ile kodda üretilen sesler (dosya yok).
   Yalnızca durum ve olayları okur; simülasyona dokunmaz.
   ===================================================================== */
const AUDIO_KEY = 'kartProto.audio.v1';
export function createAudio() {
  const prefs = { volume: 0.6, muted: false };
  try {
    const saved = JSON.parse(localStorage.getItem(AUDIO_KEY));
    if (saved && Number.isFinite(saved.volume)) { prefs.volume = clamp(saved.volume, 0, 1); prefs.muted = !!saved.muted; }
  } catch (e) { /* varsayılanlar */ }
  const save = () => { try { localStorage.setItem(AUDIO_KEY, JSON.stringify(prefs)); } catch (e) { /* yoksay */ } };

  let ctx = null, master, noiseBuf, engines, screech, jet;

  function engineVoice() {
    const a = ctx.createOscillator(), b = ctx.createOscillator();
    const filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    a.type = 'sawtooth'; b.type = 'square';
    filter.type = 'lowpass'; filter.frequency.value = 500;
    gain.gain.value = 0;
    a.connect(filter); b.connect(filter); filter.connect(gain); gain.connect(master);
    a.start(); b.start();
    return { a, b, filter, gain };
  }
  function noiseLoop(type, freq, q) {
    const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    src.buffer = noiseBuf; src.loop = true;
    filter.type = type; filter.frequency.value = freq; filter.Q.value = q;
    gain.gain.value = 0;
    src.connect(filter); filter.connect(gain); gain.connect(master);
    src.start();
    return { filter, gain };
  }
  const smooth = (param, value, tc = 0.05) => param.setTargetAtTime(value, ctx.currentTime, tc);
  const level = () => prefs.muted ? 0 : prefs.volume;

  // tek seferlik sesler
  function tone(freq, dur, { type = 'square', vol = 0.2, to = freq, delay = 0 } = {}) {
    if (!ctx) return;
    const t = ctx.currentTime + delay, osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g); g.connect(master);
    osc.start(t); osc.stop(t + dur + 0.02);
  }
  function burst(dur, freq, { vol = 0.4, to = freq, type = 'lowpass', q = 0.7 } = {}) {
    if (!ctx) return;
    const t = ctx.currentTime, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noiseBuf; src.loop = true;
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, to), t + dur);
    g.gain.setValueAtTime(Math.max(0.0002, vol), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t); src.stop(t + dur + 0.02);
  }

  return {
    prefs,
    get state() { return ctx ? ctx.state : 'locked'; },
    get gainValue() { return master ? master.gain.value : 0; },
    unlock() {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!ctx) {
        ctx = new AC();
        master = ctx.createGain(); master.gain.value = level();
        const limiter = ctx.createDynamicsCompressor();
        master.connect(limiter); limiter.connect(ctx.destination);
        noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        engines = [engineVoice(), engineVoice(), engineVoice()]; // oyuncu + en yakın 2 bot
        screech = noiseLoop('bandpass', 1900, 7);
        jet = noiseLoop('lowpass', 900, 1);
      }
      ctx.resume();
    },
    setHidden(hidden) { if (ctx) { if (hidden) ctx.suspend(); else ctx.resume(); } },
    setVolume(v) { prefs.volume = clamp(v, 0, 1); prefs.muted = false; save(); if (ctx) smooth(master.gain, level(), 0.02); },
    toggleMute() { prefs.muted = !prefs.muted; save(); if (ctx) smooth(master.gain, level(), 0.02); },

    update(cars, player, input, running) {
      if (!ctx) return;
      const me = player.kart;
      const near = cars.filter(c => c !== player)
        .map(c => ({ k: c.kart, d: Math.hypot(c.kart.x - me.x, c.kart.z - me.z) }))
        .sort((a, b) => a.d - b.d).slice(0, 2);
      const voices = [{ k: me, vol: 0.11, gas: input.throttle }];
      for (const o of near) voices.push({ k: o.k, vol: 0.05 * clamp(1 - o.d / 45, 0, 1), gas: false });
      engines.forEach((e, i) => {
        const v = voices[i];
        if (!v || !running) { smooth(e.gain.gain, 0); return; }
        const speedN = Math.abs(v.k.speed) / 28;
        const gear = (Math.min(speedN, 0.999) * 3) % 1;       // vites hissi
        let f = 48 + speedN * 70 + gear * 35 + v.k.boostExtra * 60 + i * 4;
        if (v.k.startClock < goTime() && v.gas) f = 120;      // geri sayımda gaz
        f *= vehicleOf(v.k.vehicle).pitch;
        let vol = v.vol * (v.gas || speedN > 0.3 ? 1 : 0.6);
        if (isStalled(v.k)) { f = 38; vol *= Math.random() < 0.5 ? 1 : 0.15; }
        smooth(e.a.frequency, f); smooth(e.b.frequency, f * 0.5);
        smooth(e.filter.frequency, 250 + f * 5);
        smooth(e.gain.gain, vol, 0.04);
      });
      const sliding = running && me.drifting && Math.abs(me.slip) > F.slipThreshold;
      smooth(screech.gain.gain, sliding ? 0.05 + Math.min(0.09, Math.abs(me.slip) * 0.2) : 0);
      smooth(screech.filter.frequency, me.filling ? 2300 : 1800);
      smooth(jet.gain.gain, running && me.bigActive ? 0.3 : 0);
      smooth(jet.filter.frequency, me.bigActive ? 1400 : 600, 0.2);
    },

    beep() { tone(440, 0.22, { vol: 0.22 }); },
    warn() { if (ctx) tone(1250, 0.07, { type: 'square', vol: 0.11, to: 1150 }); },
    // kum fırtınasının uğultusu (kısa aralıklarla yinelenir)
    gust(level) { if (ctx && level > 0.02) burst(0.55, 420 + Math.random() * 260, { vol: 0.22 * level, to: 900, type: 'bandpass', q: 0.7 }); },
    // hemzemin geçit zili ve tren düdüğü; near: 0 uzak … 1 dibinde
    bell(near) { if (ctx) { tone(988, 0.22, { type: 'triangle', vol: 0.16 * near }); tone(1976, 0.12, { vol: 0.07 * near }); } },
    horn(near) { if (ctx) for (const delay of [0, 0.55]) for (const f of [233, 294, 370]) tone(f, 0.45, { type: 'sawtooth', vol: 0.07 * near, delay }); },
    go() { tone(880, 0.5, { vol: 0.25 }); },
    /* ---------- Bomba Parkı ---------- */
    tick(urgent) { if (ctx) tone(urgent ? 1650 : 1250, 0.05, { type: 'square', vol: urgent ? 0.13 : 0.08, to: urgent ? 1500 : 1100 }); },
    boom(mine) {
      if (!ctx) return;
      burst(1.1, 1800, { vol: mine ? 0.8 : 0.4, to: 50 });
      tone(80, 0.9, { type: 'sine', vol: mine ? 0.5 : 0.25, to: 24 });
      tone(220, 0.5, { type: 'sawtooth', vol: mine ? 0.16 : 0.07, to: 40 });
    },
    pass(gotIt) {
      if (!ctx) return;
      if (gotIt) [880, 660, 440].forEach((f, i) => tone(f, 0.1, { type: 'square', vol: 0.14, delay: i * 0.07 }));
      else [520, 780, 1040].forEach((f, i) => tone(f, 0.09, { type: 'triangle', vol: 0.16, delay: i * 0.06 }));
    },
    warp() { if (ctx) { tone(240, 0.45, { type: 'triangle', vol: 0.2, to: 1300 }); burst(0.4, 1800, { vol: 0.12, to: 5000, type: 'bandpass', q: 2 }); } },
    boing(v) { if (ctx) { tone(160, 0.25, { type: 'sine', vol: 0.28 * v, to: 520 }); tone(320, 0.18, { type: 'triangle', vol: 0.1 * v, to: 900, delay: 0.04 }); } },
    hop() { if (ctx) tone(200, 0.3, { type: 'square', vol: 0.1, to: 620 }); },
    /* ---------- İz Arenası ---------- */
    // arkadaki nabız: beat sırayla artar; tension 0 (kalabalık) … 1 (son iki)
    pulse(beat, tension) {
      if (!ctx) return;
      const bass = [55, 55, 65.4, 55, 73.4, 55, 65.4, 49][beat % 8];
      tone(bass, 0.22, { type: 'triangle', vol: 0.09 + tension * 0.05, to: bass * 0.96 });
      if (beat % 2) burst(0.05, 7000, { vol: 0.025 + tension * 0.035, to: 5000, type: 'highpass' });
      if (tension > 0.6 && beat % 4 === 0) tone(bass * 8, 0.12, { type: 'square', vol: 0.025, to: bass * 8 });
    },
    // bir izin dibinden geçiş
    near() { if (ctx) { burst(0.22, 2600, { vol: 0.2, to: 6500, type: 'bandpass', q: 3 }); tone(900, 0.14, { type: 'sine', vol: 0.09, to: 1700 }); } },
    shrink() { if (ctx) { for (const delay of [0, 0.3, 0.6]) tone(330, 0.24, { type: 'sawtooth', vol: 0.12, to: 220, delay }); burst(1.2, 200, { vol: 0.25, to: 900 }); } },
    lastTwo() { if (ctx) for (const delay of [0, 0.18]) tone(587, 0.14, { type: 'square', vol: 0.13, to: 587, delay }); },
    // tur sonu: kazanınca yükselen, kaybedince alçalan kısa ezgi; maç sonu: fanfar
    roundEnd(won) { if (ctx) (won ? [523, 659, 784, 1047] : [392, 330, 262]).forEach((f, i) => tone(f, 0.22, { type: 'triangle', vol: 0.2, to: f, delay: 0.35 + i * 0.13 })); },
    fanfare() { if (ctx) [[523, 0], [523, 0.16], [523, 0.32], [698, 0.48], [880, 0.75], [1047, 0.95]].forEach(([f, delay], i) => tone(f, i === 5 ? 0.8 : 0.2, { type: 'square', vol: 0.12, to: f, delay })); },
    onEvent(ev, mine) {
      if (!ctx) return;
      if (ev.type === 'out') {                       // arenada elenme: patlama + elektrik boşalması
        burst(0.7, 2400, { vol: mine ? 0.65 : 0.25, to: 70 }); tone(640, 0.5, { type: 'sawtooth', vol: mine ? 0.24 : 0.09, to: 45 });
        tone(95, 0.55, { type: 'sine', vol: mine ? 0.4 : 0.14, to: 28 });
        [2200, 1400, 1900].forEach((f, i) => tone(f, 0.05, { type: 'square', vol: mine ? 0.1 : 0.04, to: f * 0.6, delay: 0.05 + i * 0.07 }));
        return;
      }
      if (ev.type === 'box') { if (mine) [700, 880, 1180, 1560].forEach((f, i) => tone(f, 0.09, { type: 'triangle', vol: 0.17, delay: i * 0.055 })); return; }
      if (ev.type === 'shield') { burst(0.4, 5000, { vol: mine ? 0.4 : 0.15, to: 600, type: 'bandpass', q: 2 }); tone(1300, 0.35, { type: 'sine', vol: mine ? 0.25 : 0.08, to: 260 }); return; }
      if (ev.type === 'power') {
        const v = mine ? 1 : 0.35;
        if (ev.power === 'ghost') tone(500, 0.6, { type: 'sine', vol: 0.22 * v, to: 1500 });
        else if (ev.power === 'wipe') { burst(0.7, 6000, { vol: 0.45 * v, to: 200 }); tone(900, 0.5, { type: 'sawtooth', vol: 0.15 * v, to: 60 }); }
        else if (ev.power === 'giant') { tone(110, 0.7, { type: 'sawtooth', vol: 0.22 * v, to: 330 }); burst(0.5, 300, { vol: 0.25 * v, to: 1200 }); }
        else if (ev.power === 'jump') tone(180, 0.5, { type: 'square', vol: 0.14 * v, to: 800 });
        return;
      }
      if (ev.type === 'itemUse' && ev.item === 'lightning') [1200, 900, 1400].forEach((f, i) => tone(f, 0.12, { type: 'sawtooth', vol: 0.14, delay: i * 0.1, to: f * 0.7 }));
      if (ev.type === 'itemBoom' && mine) { burst(0.5, 900, { vol: 0.45, to: 70 }); tone(120, 0.4, { type: 'sine', vol: 0.3, to: 30 }); }
      if (mine) {
        if (ev.type === 'itemGet') [700, 880, 1180].forEach((f, i) => tone(f, 0.08, { type: 'triangle', vol: 0.15, delay: i * 0.06 }));
        if (ev.type === 'itemUse') {
          if (ev.item === 'hammer') tone(160, 0.25, { type: 'square', vol: 0.16, to: 320 });
          else if (ev.item === 'shrink') tone(1400, 0.35, { type: 'sine', vol: 0.2, to: 300 });
          else if (ev.item === 'portal') tone(240, 0.5, { type: 'triangle', vol: 0.22, to: 960 });
          else if (ev.item === 'blackhole') tone(300, 0.7, { type: 'sawtooth', vol: 0.16, to: 45 });
          else if (ev.item === 'reverse') { tone(900, 0.25, { type: 'triangle', vol: 0.18, to: 250 }); tone(250, 0.25, { type: 'triangle', vol: 0.18, to: 900, delay: 0.2 }); }
          else if (ev.item === 'glitch') [1600, 320, 2100, 180, 1200].forEach((f, i) => tone(f, 0.05, { type: 'square', vol: 0.11, delay: i * 0.05 }));
          else if (ev.item === 'bomb') tone(300, 0.3, { type: 'square', vol: 0.16, to: 120 });
          else if (ev.item === 'trampoline') tone(150, 0.6, { type: 'sine', vol: 0.3, to: 700 });
          else if (ev.item === 'missile') { burst(0.7, 400, { vol: 0.35, to: 2800, type: 'bandpass', q: 1.2 }); tone(130, 0.5, { type: 'sawtooth', vol: 0.14, to: 520 }); }
          else if (ev.item === 'fake') tone(420, 0.12, { type: 'triangle', vol: 0.16, to: 260 });
        }
        if (ev.type === 'itemSwing') { burst(0.2, 400, { vol: 0.3, to: 1800, type: 'bandpass', q: 2 }); }
        if (ev.type === 'itemHit') {
          if (ev.item === 'lightning') { burst(0.35, 5000, { vol: 0.4, to: 300 }); tone(900, 0.25, { type: 'sawtooth', vol: 0.2, to: 80 }); }
          else if (ev.item === 'glitch') [140, 1900, 90, 1400].forEach((f, i) => tone(f, 0.07, { type: 'square', vol: 0.16, delay: i * 0.06 }));
          else if (ev.item === 'reverse') tone(700, 0.45, { type: 'sawtooth', vol: 0.18, to: 120 });
          else if (ev.item === 'trampoline') tone(200, 0.5, { type: 'sine', vol: 0.25, to: 600 });
          else { burst(0.25, 600, { vol: 0.45, to: 90 }); tone(140, 0.3, { type: 'square', vol: 0.22, to: 50 }); }
        }
        if (ev.type === 'itemTeleport') { burst(0.5, 300, { vol: 0.25, to: 4000, type: 'bandpass', q: 3 }); tone(900, 0.4, { type: 'sine', vol: 0.2, to: 200 }); }
      }
      if (ev.type === 'blowup') { burst(0.8, 1600, { vol: mine ? 0.6 : 0.2, to: 80 }); tone(180, 0.6, { type: 'sawtooth', vol: mine ? 0.25 : 0.08, to: 35 }); }
      if (!mine) return;
      if (ev.type === 'bounce') { tone(260, 0.3, { type: 'sine', vol: 0.3, to: 780 }); tone(520, 0.18, { type: 'triangle', vol: 0.1, to: 1200 }); }
      if (ev.type === 'fall') { tone(620, 0.55, { type: 'sine', vol: 0.22, to: 70 }); burst(0.6, 1400, { vol: 0.4, to: 120 }); }
      if (ev.type === 'gumball') { tone(190, 0.35, { type: 'sine', vol: 0.4, to: 520 }); burst(0.18, 900, { vol: 0.3, to: 200 }); }
      if (ev.type === 'ice') { tone(1500, 0.3, { type: 'triangle', vol: 0.12, to: 2300 }); burst(0.45, 5000, { vol: 0.16, to: 1800, type: 'bandpass', q: 4 }); }
      if (ev.type === 'snow') { burst(0.45, 1800, { vol: 0.45, to: 150 }); tone(130, 0.3, { type: 'sine', vol: 0.3, to: 55 }); }
      if (ev.type === 'lava') { burst(0.7, 500, { vol: 0.5, to: 2200, type: 'bandpass', q: 0.8 }); tone(90, 0.5, { type: 'sawtooth', vol: 0.25, to: 40 }); tone(300, 0.35, { type: 'sine', vol: 0.2, to: 900 }); }
      if (ev.type === 'ramp') { tone(220, 0.4, { type: 'sawtooth', vol: 0.14, to: 660 }); burst(0.5, 700, { vol: 0.3, to: 2600, type: 'bandpass', q: 1 }); }
      if (ev.type === 'ramp' && ev.space) { tone(90, 2.2, { type: 'sine', vol: 0.22, to: 190 }); tone(180, 2.2, { type: 'triangle', vol: 0.08, to: 380 }); burst(2.1, 300, { vol: 0.2, to: 1100, type: 'bandpass', q: 1.4 }); }
      if (ev.type === 'ring') { [660, 990, 1320, 1760].forEach((f, i) => tone(f, 0.18, { type: 'triangle', vol: 0.2, delay: i * 0.05 })); burst(0.5, 1200, { vol: 0.3, to: 5000, type: 'bandpass', q: 2 }); }
      if (ev.type === 'leap') { tone(520, 0.25, { type: 'triangle', vol: 0.2, to: 1040 }); burst(0.3, 800, { vol: 0.25, to: 200 }); }
      if (ev.type === 'rock') { burst(0.5, 900, { vol: 0.55, to: 60 }); tone(75, 0.45, { type: 'square', vol: 0.28, to: 32 }); }
      if (ev.type === 'spring') { tone(170, 0.45, { type: 'square', vol: 0.12, to: 760 }); tone(340, 0.4, { type: 'sine', vol: 0.28, to: 1100 }); }
      if (ev.type === 'train') { burst(0.6, 1400, { vol: 0.6, to: 80 }); tone(90, 0.5, { type: 'square', vol: 0.3, to: 30 }); }
      if (ev.type === 'tornado') { burst(0.8, 300, { vol: 0.5, to: 2600, type: 'bandpass', q: 1.5 }); tone(180, 0.6, { type: 'sine', vol: 0.2, to: 700 }); }
      if (ev.type === 'laser') { tone(1400, 0.3, { type: 'sawtooth', vol: 0.18, to: 180 }); burst(0.35, 4200, { vol: 0.35, to: 900, type: 'bandpass', q: 2 }); }
      if (ev.type === 'domino') { burst(0.25, 2200, { vol: 0.45, to: 300 }); tone(210, 0.22, { type: 'square', vol: 0.24, to: 80 }); tone(150, 0.25, { type: 'square', vol: 0.2, to: 60, delay: 0.09 }); }
      if (ev.type === 'respawn') tone(440, 0.3, { type: 'triangle', vol: 0.18, to: 880 });
      if (ev.type === 'pad') { burst(0.35, 500, { vol: 0.28, to: 3200, type: 'bandpass', q: 2.5 }); tone(330, 0.3, { type: 'sawtooth', vol: 0.1, to: 990 }); }
      if (ev.type === 'draft') burst(0.7, 900, { vol: 0.3, to: 2400, type: 'bandpass', q: 0.8 });
      if (ev.type === 'mini') { burst(0.3, 600, { vol: 0.2, to: 2600, type: 'bandpass', q: 2 }); tone(500, 0.18, { type: 'triangle', vol: 0.15, to: 900 }); }
      if (ev.type === 'big' || ev.type === 'startBoost') { burst(0.6, 300, { vol: 0.45, to: 3500, type: 'bandpass', q: 1.5 }); tone(200, 0.5, { type: 'sawtooth', vol: 0.14, to: 700 }); }
      if (ev.type === 'wall') { const v = clamp(ev.strength / 20, 0.15, 0.7); burst(0.25, 700, { vol: v, to: 120 }); tone(110, 0.2, { type: 'sine', vol: v * 0.6, to: 45 }); }
      if (ev.type === 'bump') { const v = clamp(ev.strength / 18, 0.12, 0.5); burst(0.12, 1200, { vol: v * 0.6, to: 200 }); tone(160, 0.12, { type: 'triangle', vol: v * 0.6, to: 80 }); }
      if (ev.type === 'lap') { tone(660, 0.12, { vol: 0.18 }); tone(990, 0.2, { vol: 0.18, delay: 0.12 }); }
      if (ev.type === 'lapRejected') tone(150, 0.4, { type: 'sawtooth', vol: 0.2, to: 110 });
      if (ev.type === 'finish') [523, 659, 784, 1047].forEach((f, i) => tone(f, i === 3 ? 0.6 : 0.16, { vol: 0.2, delay: 0.25 + i * 0.15 }));
    },
  };
}
