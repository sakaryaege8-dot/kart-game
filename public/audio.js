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

  let ctx = null, master, noiseBuf, engines, screech, jet, fuse, lavaLow, lavaHiss, lastGas = false;

  // motor sesi: hafif aralı iki testere dişi (koro) + yarım frekansta alt ses, yumuşak doyurmadan (sıcaklık)
  // ve gazla açılan rezonanslı süzgeçten geçer; yanında devirle yükselen emme hışırtısı. Eski ses kare dalgayla cızırtılıydı.
  function engineVoice() {
    const a = ctx.createOscillator(), b = ctx.createOscillator(), sub = ctx.createOscillator();
    const mixA = ctx.createGain(), mixSub = ctx.createGain(), shaper = ctx.createWaveShaper();
    const filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    a.type = b.type = 'sawtooth'; sub.type = 'sine';
    mixA.gain.value = 0.5; mixSub.gain.value = 0.9;
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) { const x = i / 511.5 - 1; curve[i] = Math.tanh(x * 2.2) / Math.tanh(2.2); }
    shaper.curve = curve;
    filter.type = 'lowpass'; filter.frequency.value = 400; filter.Q.value = 3;
    gain.gain.value = 0;
    a.connect(mixA); b.connect(mixA); sub.connect(mixSub);
    mixA.connect(shaper); mixSub.connect(shaper); shaper.connect(filter); filter.connect(gain); gain.connect(master);
    a.start(); b.start(); sub.start();
    // emme / egzoz hışırtısı
    const hiss = ctx.createBufferSource(), hissFilter = ctx.createBiquadFilter(), hissGain = ctx.createGain();
    hiss.buffer = noiseBuf; hiss.loop = true;
    hissFilter.type = 'bandpass'; hissFilter.Q.value = 2.5; hissFilter.frequency.value = 300;
    hissGain.gain.value = 0;
    hiss.connect(hissFilter); hissFilter.connect(hissGain); hissGain.connect(master);
    hiss.start();
    return { a, b, sub, filter, gain, hissFilter, hissGain, rpm: 0 };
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
  function burst(dur, freq, { vol = 0.4, to = freq, type = 'lowpass', q = 0.7, delay = 0 } = {}) {
    if (!ctx) return;
    const t = ctx.currentTime + delay, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noiseBuf; src.loop = true;
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, to), t + dur);
    g.gain.setValueAtTime(Math.max(0.0002, vol), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t); src.stop(t + dur + 0.02);
  }

  // titreşimli (vibratolu) ton: hayalet uğultusu, kaydıraklı trombon, yay
  function wobble(freq, dur, { type = 'sine', vol = 0.2, to = freq, depth = 0.04, rate = 6, delay = 0 } = {}) {
    if (!ctx) return;
    const t = ctx.currentTime + delay, osc = ctx.createOscillator(), lfo = ctx.createOscillator(), amount = ctx.createGain(), g = ctx.createGain();
    osc.type = type; lfo.frequency.value = rate;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    amount.gain.value = freq * depth;
    lfo.connect(amount); amount.connect(osc.frequency);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + Math.min(0.08, dur / 4));
    g.gain.setValueAtTime(Math.max(0.0002, vol), t + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g); g.connect(master);
    osc.start(t); lfo.start(t); osc.stop(t + dur + 0.02); lfo.stop(t + dur + 0.02);
  }
  // nota adından frekans (A4 = 440)
  const NOTE = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 };
  const hz = name => 440 * 2 ** ((NOTE[name[0]] + 12 * (Number(name.slice(-1)) - 4)) / 12);
  // lunapark müziği: oom-pa bas, akorlar ve buhar orgu ezgisi (32 adımlık döngü; null: sus)
  // Sumo: büyük ve küçük davul (1: tam vuruş), beşli dizide sakin flüt ezgisi (null: sus)
  const DRUMS = {
    big: [1, 0, 0, 0, 0.6, 0, 0, 0, 1, 0, 0.6, 0, 0, 0, 0.8, 0],
    rim: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 1],
    flute: ['D5', null, null, null, 'E5', null, 'G5', null, 'A5', null, null, null, 'G5', null, 'E5', null,
      'D5', null, null, null, 'B4', null, 'D5', null, 'E5', null, null, null, null, null, null, null],
  };
  // Altın Avı: maden ezgisi (minör beşli dizi, banjo gibi kısa notalar)
  const MINE = {
    melody: ['A4', null, 'C5', 'D5', 'E5', null, 'D5', null, 'C5', null, 'A4', null, 'G4', null, 'A4', null,
      'A4', null, 'C5', 'D5', 'E5', null, 'G5', null, 'E5', 'D5', 'C5', null, 'A4', null, null, null],
    bass: ['A2', 'A2', 'C3', 'G2', 'A2', 'A2', 'E2', 'E2'],
  };
  // Boya Meydanı: neşeli ksilofon ezgisi (majör beşli dizi)
  const ATELIER = {
    melody: ['C5', null, 'E5', 'G5', 'A5', null, 'G5', null, 'E5', null, 'D5', 'E5', 'C5', null, null, null,
      'D5', null, 'F5', 'A5', 'C6', null, 'A5', null, 'G5', 'A5', 'G5', 'E5', 'D5', null, null, null],
    bass: ['C3', 'C3', 'A2', 'A2', 'F2', 'F2', 'G2', 'G2'],
    chord: [['E4', 'G4', 'C5'], ['E4', 'G4', 'C5'], ['E4', 'A4', 'C5'], ['E4', 'A4', 'C5'], ['F4', 'A4', 'C5'], ['F4', 'A4', 'C5'], ['G4', 'B4', 'D5'], ['G4', 'B4', 'D5']],
  };
  const CARNIVAL = {
    melody: ['E5', null, 'G5', null, 'C6', null, 'B5', 'A5', 'G5', null, 'E5', null, 'D5', null, 'C5', null,
      'F5', null, 'A5', null, 'C6', null, 'B5', 'A5', 'G5', 'A5', 'G5', 'F5', 'E5', null, 'D5', null],
    bass: ['C3', 'G2', 'C3', 'G2', 'F2', 'C3', 'G2', 'D3'],
    chord: [['E4', 'G4'], ['E4', 'G4'], ['E4', 'G4'], ['E4', 'G4'], ['F4', 'A4'], ['F4', 'A4'], ['F4', 'B4'], ['D4', 'G4']],
  };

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
        fuse = noiseLoop('bandpass', 5200, 1.4);        // Bomba Parkı: elindeki bombanın fitili
        lavaLow = noiseLoop('lowpass', 130, 0.9);       // Kaçış: arkadan gelen lavın gürlemesi
        lavaHiss = noiseLoop('bandpass', 1800, 0.9);    // ve çıtırtısı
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
      const voices = [{ k: me, vol: 0.13, gas: input.throttle, mine: true }];
      for (const o of near) voices.push({ k: o.k, vol: 0.06 * clamp(1 - o.d / 45, 0, 1), gas: o.k.speed > 2 });
      engines.forEach((e, i) => {
        const v = voices[i];
        if (!v || !running) { smooth(e.gain.gain, 0); smooth(e.hissGain.gain, 0); return; }
        // devir: dört vitesli; her viteste devir yükselir, vites değişince düşer (süzgeçle yumuşak geçer)
        const speedN = clamp(Math.abs(v.k.speed) / 28, 0, 1.4), GEARS = 4;
        const gear = Math.min(GEARS - 1, Math.floor(speedN * GEARS)), within = speedN * GEARS - gear;
        let rpm = gear === 0 ? 0.08 + within * 0.92 : 0.35 + within * 0.65;
        rpm = rpm * (1 + gear * 0.07) + v.k.boostExtra * 0.5;
        const countdown = v.k.startClock < goTime();
        if (countdown) rpm = v.gas ? 0.75 + Math.random() * 0.05 : 0.05;     // geri sayımda gaz kökleme
        const pitch = vehicleOf(v.k.vehicle).pitch;
        let f = (30 + rpm * 70) * pitch + i * 1.3;
        const load = v.gas ? 1 : 0.35;                                       // gaz basılıyken parlak ve dolgun
        let vol = v.vol * (0.55 + 0.45 * load) * (0.75 + 0.25 * Math.min(1, rpm));
        if (isStalled(v.k)) { f = 26 * pitch; vol *= Math.random() < 0.5 ? 1 : 0.1; }
        smooth(e.a.frequency, f, 0.06); smooth(e.b.frequency, f * 1.006, 0.06); smooth(e.sub.frequency, f * 0.5, 0.06);
        smooth(e.filter.frequency, 180 + f * (2.2 + 3.5 * load), 0.08);
        smooth(e.gain.gain, vol, 0.05);
        smooth(e.hissFilter.frequency, 250 + f * 7, 0.08);
        smooth(e.hissGain.gain, vol * (0.25 + 0.5 * load * rpm), 0.08);
        // gazdan ayak çekilince yüksek devirde egzozdan kısa patlamalar (yalnızca kendi aracın)
        if (v.mine) {
          if (lastGas && !v.gas && rpm > 0.6 && !countdown) for (let p = 0; p < 3; p++) burst(0.04, 900 + Math.random() * 700, { vol: 0.09, type: 'bandpass', q: 2, delay: 0.05 + p * (0.06 + Math.random() * 0.08) });
          lastGas = v.gas;
        }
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
    // elindeki bombanın saati: tik / tak sırayla (tahta tokmak); son 3 saniyede araya alarm bibi girer
    tick(rest, step) {
      if (!ctx) return;
      const tock = step % 2 === 1, urgent = rest < 3;
      burst(0.035, tock ? 1700 : 2600, { vol: urgent ? 0.5 : 0.34, type: 'bandpass', q: 6 });
      tone(tock ? 820 : 1180, 0.045, { type: 'sine', vol: urgent ? 0.2 : 0.13, to: tock ? 760 : 1100 });
      if (urgent) tone(rest < 1 ? 2100 : 1760, 0.07, { type: 'square', vol: 0.08, delay: 0.02 });
    },
    // fitilin cızırtısı: 0 (bomba yok) … 1 (patlamak üzere)
    setFuse(level) {
      if (!fuse) return;
      smooth(fuse.gain.gain, level > 0 ? 0.03 + level * 0.09 : 0, 0.04);
      fuse.filter.frequency.value = 4200 + Math.random() * 2600;          // çıtırtı: her karede başka renk
    },
    // patlama: çatlama, gövde, yer sarsan alt ses, uzun gürleme ve sonra düşen parçalar. near: 0 (uzak) … 1 (senin bomban)
    boom(near) {
      if (!ctx || near <= 0) return;
      const v = 0.25 + 0.75 * near;
      burst(0.12, 6000, { vol: 0.55 * v, to: 1500, type: 'highpass' });
      burst(1.3, 2600, { vol: 0.75 * v, to: 60 });
      tone(95, 1.2, { type: 'sine', vol: 0.55 * v, to: 26 });
      tone(180, 0.35, { type: 'triangle', vol: 0.18 * v, to: 45 });
      burst(2.4, 320, { vol: 0.28 * v, to: 40, delay: 0.15 });
      for (let i = 0; i < 6; i++) burst(0.05, 2500 + Math.random() * 3000, { vol: 0.12 * v * Math.random(), type: 'bandpass', q: 3, delay: 0.3 + Math.random() * 0.8 });
    },
    // bomba geçti. gotIt: sana geldi (kayan "eyvah" trombonu), değilse sen verdin (rahatlama zili)
    pass(gotIt) {
      if (!ctx) return;
      burst(0.22, 900, { vol: 0.22, to: 3500, type: 'bandpass', q: 1.5 });              // vınnn
      if (gotIt) {
        wobble(392, 0.32, { type: 'sawtooth', vol: 0.11, to: 370, depth: 0.025, rate: 7, delay: 0.05 });
        wobble(349, 0.6, { type: 'sawtooth', vol: 0.11, to: 262, depth: 0.035, rate: 6, delay: 0.38 });
      } else [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.16, { type: 'triangle', vol: 0.15, delay: 0.04 + i * 0.06 }));
    },
    // bomba gökten sana düştü: düşen ıslık, küt, ardından "eyvah"
    bombDrop() {
      if (!ctx) return;
      tone(2200, 0.55, { type: 'sine', vol: 0.12, to: 420 });
      tone(110, 0.25, { type: 'sine', vol: 0.35, to: 50, delay: 0.55 });
      burst(0.15, 600, { vol: 0.25, to: 120, delay: 0.55 });
      wobble(349, 0.55, { type: 'sawtooth', vol: 0.1, to: 262, depth: 0.035, rate: 6, delay: 0.8 });
    },
    // korku tüneli: girerken gıcırdayan kapı ve hayalet uğultusu, çıkarken hızlı vınlama
    tunnelIn() {
      if (!ctx) return;
      wobble(160, 0.35, { type: 'sawtooth', vol: 0.06, to: 260, depth: 0.08, rate: 23 });
      wobble(330, 1.1, { vol: 0.13, to: 520, depth: 0.06, rate: 5, delay: 0.15 });
      wobble(440, 0.9, { vol: 0.07, to: 300, depth: 0.05, rate: 4.3, delay: 0.35 });
    },
    tunnelOut() { if (ctx) { burst(0.45, 300, { vol: 0.3, to: 3200, type: 'bandpass', q: 1.2 }); tone(260, 0.3, { type: 'triangle', vol: 0.1, to: 780 }); } },
    // çarpışan araba tamponu: lastik "bonk" ve yaylı geri tepme
    boing(v) {
      if (!ctx) return;
      tone(90, 0.12, { type: 'sine', vol: 0.32 * v, to: 60 });
      wobble(200, 0.35, { vol: 0.2 * v, to: 560, depth: 0.12, rate: 18, delay: 0.02 });
    },
    // rampadan havalanma: yükselen hava
    hop() { if (ctx) { burst(0.4, 500, { vol: 0.18, to: 2600, type: 'bandpass', q: 1.4 }); tone(220, 0.35, { type: 'triangle', vol: 0.08, to: 660 }); } },
    // bombalı biri yakındayken kalp atışı (lub-dub). near: 0 … 1
    heartbeat(near) {
      if (!ctx) return;
      tone(62, 0.13, { type: 'sine', vol: 0.3 * near, to: 45 });
      tone(55, 0.12, { type: 'sine', vol: 0.22 * near, to: 40, delay: 0.17 });
    },
    // lunapark müziği. step: 0, 1, 2 … (her çağrı bir sekizlik); tension 0 … 1 (az araç kaldıkça biraz daha dolu)
    carnival(step, tension) {
      if (!ctx) return;
      const i = step % 32, bar = Math.floor(i / 4), C = CARNIVAL;
      const note = C.melody[i];
      if (note) {
        const f = hz(note);
        tone(f, 0.2, { type: 'triangle', vol: 0.055 });
        tone(f * 2, 0.12, { type: 'square', vol: 0.012 });                         // orgun ince borusu
      }
      if (i % 4 === 0) tone(hz(C.bass[bar]), 0.24, { type: 'triangle', vol: 0.11 });   // oom
      if (i % 4 === 2) for (const n of C.chord[bar]) tone(hz(n), 0.1, { type: 'square', vol: 0.018 });   // pa
      if (tension > 0.5 && i % 2 === 1) burst(0.04, 7000, { vol: 0.03 * tension, type: 'highpass' });     // zil
    },
    /* ---------- Araba Futbolu ---------- */
    // topa vuruş: tok "güm"; hız arttıkça kalın ve yüksek. near: 0 … 1
    kickBall(strength, near) {
      if (!ctx || near <= 0.02) return;
      const power = clamp(strength / 35, 0.15, 1);
      tone(150 + power * 60, 0.16, { type: 'sine', vol: (0.15 + power * 0.3) * near, to: 48 });
      burst(0.07, 1400, { vol: (0.08 + power * 0.2) * near, to: 300 });
    },
    ballBounce(strength, near) { if (ctx && near > 0.05) tone(190, 0.1, { type: 'sine', vol: clamp(strength / 80, 0.03, 0.18) * near, to: 80 }); },
    carJump() { if (ctx) { tone(240, 0.16, { type: 'triangle', vol: 0.09, to: 560 }); burst(0.14, 700, { vol: 0.07, to: 2200, type: 'bandpass', q: 1.2 }); } },
    // gol kornası; won: senin takımın attıysa parlak, değilse kısa ve boğuk
    goalHorn(won) {
      if (!ctx) return;
      for (const delay of won ? [0, 0.42, 0.84] : [0]) for (const f of won ? [233, 294, 349] : [185, 220]) tone(f, delay > 0.8 ? 1 : 0.34, { type: 'sawtooth', vol: 0.085, delay });
    },
    /* ---------- Kaçış ---------- */
    // arkadaki lav: level 0 (uzak / sessiz) … 1 (dibinde); gürleme ve çıtırtı yaklaştıkça yükselir
    setLava(level) {
      if (!lavaLow) return;
      smooth(lavaLow.gain.gain, level > 0 ? 0.08 + level * 0.5 : 0, 0.1);
      smooth(lavaLow.filter.frequency, 90 + level * 220, 0.1);
      smooth(lavaHiss.gain.gain, level > 0 ? level * level * 0.11 : 0, 0.1);
      lavaHiss.filter.frequency.value = 1300 + Math.random() * 1500;
    },
    // engel darbesi: varil tok bir tahta "küt", sarkaç demir çanı gibi çınlar. near: 0 … 1
    smash(kind, near) {
      if (!ctx || near <= 0) return;
      if (kind === 'barrel') {
        tone(150, 0.3, { type: 'sine', vol: 0.45 * near, to: 60 });
        burst(0.22, 900, { vol: 0.4 * near, to: 160 });
        tone(330, 0.12, { type: 'triangle', vol: 0.12 * near, to: 220, delay: 0.02 });
      } else {
        tone(90, 0.35, { type: 'sine', vol: 0.4 * near, to: 40 });
        burst(0.1, 3000, { vol: 0.3 * near, to: 1200, type: 'bandpass', q: 2 });
        for (const [f, d] of [[523, 1.2], [791, 0.9], [1187, 0.6]]) wobble(f, d, { type: 'triangle', vol: 0.07 * near, to: f * 0.99, depth: 0.006, rate: 7 });
      }
    },
    // lava düşüş: cızırtı ve fokurdama
    sizzle(near) {
      if (!ctx || near <= 0) return;
      burst(1.3, 4500, { vol: 0.35 * near, to: 1800, type: 'highpass' });
      burst(0.5, 400, { vol: 0.3 * near, to: 90 });
      for (let i = 0; i < 6; i++) tone(180 + Math.random() * 220, 0.09, { type: 'sine', vol: 0.12 * near, to: 90, delay: 0.1 + i * 0.12 + Math.random() * 0.05 });
    },
    // kovalamaca ritmi (16 adımlık döngü): davul, zil ve alçak bas; tension 0 (lav uzak) … 1 (dibinde)
    chase(step, tension) {
      if (!ctx) return;
      const i = step % 16, bass = [73.4, 73.4, 87.3, 73.4, 98, 73.4, 110, 98][Math.floor(i / 2)];
      if (i % 4 === 0) { tone(70, 0.2, { type: 'sine', vol: 0.22, to: 40 }); burst(0.06, 300, { vol: 0.12, to: 80 }); }
      if (i % 8 === 4) burst(0.12, 1800, { vol: 0.1 + tension * 0.06, to: 900, type: 'bandpass', q: 0.8 });
      burst(0.03, 7500, { vol: (i % 2 ? 0.02 : 0.035) + tension * 0.03, type: 'highpass' });
      if (i % 2 === 0) tone(bass, 0.16, { type: 'sawtooth', vol: 0.045 + tension * 0.03, to: bass });
      if (tension > 0.55 && i % 4 === 2) tone(bass * 4, 0.08, { type: 'square', vol: 0.03, to: bass * 4 });
    },
    /* ---------- Sumo ---------- */
    // çarpışma: tok "güm"; güç arttıkça kalınlaşır. turbo: üstüne çatırtı, gong gibi tınlayan çınlama ve rüzgar
    ram(power, turbo, near) {
      if (!ctx || near <= 0) return;
      const v = clamp(power / 40, 0.2, 1) * near;
      tone(120, 0.28, { type: 'sine', vol: 0.5 * v, to: 38 });
      burst(0.2, 1400, { vol: 0.45 * v, to: 140 });
      tone(240, 0.09, { type: 'triangle', vol: 0.16 * v, to: 120 });
      if (!turbo) return;
      burst(0.12, 3800, { vol: 0.35 * v, to: 1800, type: 'bandpass', q: 1.6 });
      wobble(310, 1.1, { type: 'triangle', vol: 0.12 * v, to: 290, depth: 0.012, rate: 5 });
      wobble(466, 0.8, { type: 'sine', vol: 0.06 * v, to: 440, depth: 0.01, rate: 7 });
      burst(0.5, 500, { vol: 0.22 * v, to: 2400, type: 'bandpass', q: 0.8, delay: 0.03 });
    },
    // platformdan düşüş: alçalan kayan ıslık (kendi aracında yüksek)
    fallWhistle(mine) {
      if (!ctx) return;
      const v = mine ? 1 : 0.35;
      wobble(1500, 1.15, { type: 'sine', vol: 0.15 * v, to: 240, depth: 0.03, rate: 9 });
      burst(1.0, 900, { vol: 0.12 * v, to: 300, type: 'bandpass', q: 0.9 });
    },
    // bulutların arasında kayboluş: yumuşak "puf"
    poof(mine) {
      if (!ctx) return;
      const v = mine ? 1 : 0.3;
      burst(0.7, 700, { vol: 0.3 * v, to: 90 });
      tone(70, 0.5, { type: 'sine', vol: 0.18 * v, to: 35 });
    },
    // halka kopmadan önce taş çatırdar
    creak() {
      if (!ctx) return;
      wobble(150, 0.6, { type: 'sawtooth', vol: 0.05, to: 120, depth: 0.06, rate: 13 });
      for (let i = 0; i < 4; i++) burst(0.04, 1200 + Math.random() * 1500, { vol: 0.12, type: 'bandpass', q: 4, delay: Math.random() * 0.5 });
    },
    // halka kopar: gürleme ve düşen taşların tıkırtısı
    crumble() {
      if (!ctx) return;
      burst(1.4, 380, { vol: 0.32, to: 55 });
      tone(62, 1.0, { type: 'sine', vol: 0.22, to: 30 });
      for (let i = 0; i < 8; i++) tone(170 + Math.random() * 140, 0.07, { type: 'triangle', vol: 0.07, to: 90, delay: 0.05 + Math.random() * 0.9 });
    },
    // kenardasın: kısa çift uyarı
    edge() { if (ctx) for (const delay of [0, 0.11]) tone(1480, 0.06, { type: 'square', vol: 0.06, to: 1400, delay }); },
    // tur başı ve son ikide gong
    gong(vol = 1) {
      if (!ctx) return;
      for (const [f, d] of [[98, 2.6], [196.5, 2], [262, 1.4], [393, 1]]) wobble(f, d, { type: 'sine', vol: 0.14 * vol, to: f * 0.985, depth: 0.004, rate: 3 });
      burst(0.25, 900, { vol: 0.18 * vol, to: 200 });
    },
    // arkadaki davul ritmi ve flüt ezgisi (32 adımlık döngü); tension 0 (kalabalık) … 1 (son iki)
    drums(step, tension) {
      if (!ctx) return;
      const i = step % 32, D = DRUMS;
      const hit = D.big[i % 16];
      if (hit) { tone(78, 0.32, { type: 'sine', vol: 0.2 * hit, to: 44 }); burst(0.12, 380, { vol: 0.2 * hit, to: 110 }); }
      if (D.rim[i % 16]) burst(0.035, 3200, { vol: 0.05 + tension * 0.03, to: 2400, type: 'bandpass', q: 3 });
      if (tension > 0.45 && i % 2 === 1) tone(150, 0.12, { type: 'sine', vol: 0.06 * tension, to: 95 });       // ara davul sıklaşır
      const note = D.flute[i];
      if (note) wobble(hz(note), 0.34, { type: 'sine', vol: 0.045, depth: 0.012, rate: 5.5 });
    },
    /* ---------- Altın Avı ---------- */
    // altın alma: metal "ding"; peş peşe alınca perde yükselir (combo 0, 1, 2 …); külçe daha dolgun çınlar
    coin(combo, nugget) {
      if (!ctx) return;
      const f = 1320 * 2 ** (Math.min(combo, 8) / 12);
      tone(f, 0.12, { type: 'square', vol: 0.045, to: f });
      tone(f * 1.5, 0.18, { type: 'sine', vol: 0.06, to: f * 1.5, delay: 0.04 });
      if (nugget) { tone(f / 2, 0.35, { type: 'triangle', vol: 0.1, to: f / 2 }); tone(f * 2, 0.3, { type: 'sine', vol: 0.05, to: f * 2, delay: 0.08 }); }
    },
    // altınlar yere saçılır: aşağı inen şıngırtı yağmuru ve tok çarpma. amount: saçılan miktar; near: 0 … 1
    spill(amount, near) {
      if (!ctx || near <= 0) return;
      tone(130, 0.3, { type: 'sine', vol: 0.35 * near, to: 55 });
      burst(0.2, 1800, { vol: 0.25 * near, to: 400 });
      const n = Math.min(12, 3 + amount);
      for (let i = 0; i < n; i++) {
        const f = 2400 - i * 90 + Math.random() * 300;
        tone(f, 0.07, { type: 'square', vol: 0.03 * near, to: f * 0.9, delay: 0.05 + i * 0.045 + Math.random() * 0.02 });
      }
    },
    // soydun: kısa "ça-çing"
    snatch() { if (ctx) { tone(988, 0.08, { type: 'square', vol: 0.08 }); tone(1480, 0.25, { type: 'square', vol: 0.07, delay: 0.08 }); } },
    // kasaya bırakma: yazar kasa zili, ardından altın sayısınca para dökülmesi
    bank(amount) {
      if (!ctx) return;
      burst(0.06, 3000, { vol: 0.18, to: 1500, type: 'bandpass', q: 2 });                 // kasa çekmecesi
      tone(1760, 0.5, { type: 'sine', vol: 0.12, to: 1760, delay: 0.06 });               // zil
      tone(2637, 0.4, { type: 'sine', vol: 0.06, to: 2637, delay: 0.06 });
      const n = Math.min(14, 2 + Math.ceil(amount / 2));
      for (let i = 0; i < n; i++) tone(1900 + Math.random() * 900, 0.05, { type: 'square', vol: 0.025, delay: 0.18 + i * 0.035 });
    },
    // altın yağmuru: gürleme ve uzun şıngırtı
    goldRain() {
      if (!ctx) return;
      burst(1.4, 200, { vol: 0.3, to: 80 });
      for (let i = 0; i < 24; i++) tone(1600 + Math.random() * 1400, 0.06, { type: 'square', vol: 0.025, delay: 0.2 + i * 0.06 + Math.random() * 0.04 });
    },
    // yükün şıngırtısı (giderken arada bir); load 0 … 1
    jingle(load) {
      if (!ctx) return;
      for (let i = 0; i < 2 + Math.round(load * 2); i++) tone(2200 + Math.random() * 1200, 0.04, { type: 'square', vol: 0.012 + load * 0.015, delay: i * 0.03 });
    },
    // maden müziği (32 adımlık döngü): kazma vuruşu, alçak bas, minör beşli dizide ezgi; tension 0 … 1 (son saniyeler)
    mine(step, tension) {
      if (!ctx) return;
      const i = step % 32, M = MINE, note = M.melody[i];
      if (i % 8 === 0 || i % 8 === 5) { tone(1900, 0.05, { type: 'square', vol: 0.05 }); burst(0.05, 4200, { vol: 0.05, type: 'bandpass', q: 4 }); }   // kazma "tink"
      if (i % 4 === 0) tone(hz(M.bass[Math.floor(i / 4)]), 0.28, { type: 'triangle', vol: 0.11 });
      if (i % 4 === 2) burst(0.08, 260, { vol: 0.09 + tension * 0.06, to: 90 });          // tok vuruş
      if (note) wobble(hz(note), 0.24, { type: 'triangle', vol: 0.05, depth: 0.01, rate: 6 });
      if (tension > 0.4 && i % 2 === 1) burst(0.03, 7000, { vol: 0.03 * tension, type: 'highpass' });
    },
    /* ---------- Boya Meydanı ---------- */
    // kendi karonu boyayınca yumuşak "plop"; stolen: rakipten alınan karo biraz daha parlak çınlar. step: ezgiye bağlı perde
    plop(stolen, step) {
      if (!ctx) return;
      const f = [523, 587, 659, 784, 880][step % 5] * (stolen ? 1.5 : 1);
      tone(f, 0.07, { type: 'sine', vol: stolen ? 0.07 : 0.05, to: f * 0.7 });
      if (stolen) burst(0.04, 2600, { vol: 0.04, to: 1600, type: 'bandpass', q: 2 });
    },
    // birisi senin karonu aldı: alçak, kısa "fışş"
    lost() { if (ctx) { burst(0.09, 900, { vol: 0.06, to: 300, type: 'bandpass', q: 1.2 }); tone(220, 0.08, { type: 'triangle', vol: 0.035, to: 150 }); } },
    // güçler: geniş fırça hışırtısı, boya bombası şapırtısı, kova fırlatma + yere çarpma. near: 0 … 1
    paintPower(kind, near) {
      if (!ctx || near <= 0) return;
      if (kind === 'wide') {
        burst(0.45, 1200, { vol: 0.25 * near, to: 4200, type: 'bandpass', q: 1.5 });
        tone(300, 0.35, { type: 'triangle', vol: 0.1 * near, to: 900 });
      } else if (kind === 'bomb') {
        tone(110, 0.4, { type: 'sine', vol: 0.5 * near, to: 45 });
        burst(0.5, 1400, { vol: 0.45 * near, to: 150 });
        for (let i = 0; i < 7; i++) tone(300 + Math.random() * 500, 0.08, { type: 'sine', vol: 0.1 * near, to: 140, delay: 0.08 + i * 0.06 });
      } else {
        burst(0.3, 800, { vol: 0.18 * near, to: 3000, type: 'bandpass', q: 1 });            // fırlatma
        tone(160, 0.3, { type: 'sine', vol: 0.35 * near, to: 60, delay: 0.25 });             // yere çarpma
        burst(0.35, 1100, { vol: 0.35 * near, to: 180, delay: 0.25 });
      }
    },
    // son 10 saniye: her saniye bir tık, son üçte daha tiz ve çift
    countTick(rest) {
      if (!ctx) return;
      const f = rest <= 3 ? 1320 : 880;
      tone(f, 0.08, { type: 'square', vol: 0.09, to: f });
      if (rest <= 3) tone(f, 0.08, { type: 'square', vol: 0.07, to: f, delay: 0.12 });
    },
    // süre bitti: düdük
    whistle() { if (ctx) wobble(1900, 0.7, { type: 'sine', vol: 0.18, to: 1850, depth: 0.03, rate: 28 }); },
    // atölye müziği (32 adımlık döngü): ksilofon ezgisi, ukulele akoru, hafif bas; tension 0 … 1 (son saniyeler)
    atelier(step, tension) {
      if (!ctx) return;
      const i = step % 32, A = ATELIER, note = A.melody[i];
      if (note) { const f = hz(note); tone(f, 0.16, { type: 'sine', vol: 0.06 }); tone(f * 4, 0.05, { type: 'sine', vol: 0.012 }); }
      const bar = Math.floor(i / 4);
      if (i % 4 === 0) tone(hz(A.bass[bar]), 0.22, { type: 'triangle', vol: 0.1 });
      if (i % 4 === 2) A.chord[bar].forEach((n, k) => tone(hz(n), 0.12, { type: 'triangle', vol: 0.03, delay: k * 0.015 }));
      if (i % 2 === 1) burst(0.03, 6500, { vol: 0.02 + tension * 0.04, type: 'highpass' });
      if (tension > 0.5 && i % 4 === 0) burst(0.06, 250, { vol: 0.12 * tension, to: 90 });
    },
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
