// Online yarış oturumu: kendi araban için tahmin + sunucu düzeltmesi, diğer arabalar için ara değerleme.
// DOM kullanmaz; testlerde Node'da da çalışır.
import {
  defaultTuning, createWorld, stepKart, encodeInput, decodeInput, goTime, lerp, angDiff, clamp, NEUTRAL_INPUT,
} from '../shared/sim.js';

const STEP = 1 / 60;
const TARGET_MARGIN = 5;     // girdilerimiz sunucunun bu kadar tick önünde varsın
const INTERP_TICKS = 6;      // diğer arabalar ~100 ms geriden gösterilir
const SNAP_DISTANCE = 6;     // bundan büyük düzeltme yumuşatılmaz
// bunlar kendi arabamız için tahminden gelir; sunucudaki kopyaları yok sayılır
const PREDICTED_EVENTS = new Set(['pad', 'mini', 'big', 'startBoost', 'blowup', 'go', 'driftStart', 'wall', 'caramel', 'ice', 'belt', 'gumball', 'snow', 'lava', 'rock', 'domino', 'laser', 'train', 'tornado', 'ramp', 'ring', 'leap', 'spring', 'bounce', 'land', 'fall', 'respawn']);

// İzleyici oturumu (elemede elenen oyuncu): girdi göndermez, bütün arabaları sunucu paketlerinden ara değerler.
// me: o an izlenen araba; watchNext ile değiştirilir.
export function createSpectatorSession({ track, start }) {
  const cfg = defaultTuning();
  const world = createWorld(track, start.roster, 1, { items: start.items });
  const names = new Map(start.roster.filter(r => r.human).map(r => [r.id, r.name]));
  const snaps = [];
  let pendingEvents = [], latest = null, order = world.cars.map(c => c.id), watched = null;
  let renderTick = start.tick - INTERP_TICKS;
  const racing = id => world.cars[id].race.phase !== 'finished';
  // sıralamada verilen yönde bir sonraki, hâlâ yarışan araba
  function step(from, direction) {
    const at = Math.max(0, order.indexOf(from));
    for (let k = 1; k <= order.length; k++) {
      const id = order[(at + direction * k + order.length * k) % order.length];
      if (racing(id)) return id;
    }
    return from;
  }

  return {
    online: true, spectator: true, world, cfg, offset: null,
    stats: { snaps: 0 },
    raceId: start.raceId,
    running: true,
    ended: false,
    get me() { return world.cars[watched ?? order[0]]; },
    get tick() { return latest ? latest.t : start.tick; },
    alpha: 1,
    order: () => order.map(id => world.cars[id]),
    raceTime() { const me = this.me; return me.race.phase === 'finished' ? me.race.total : Math.max(0, me.kart.startClock - goTime()); },
    // direction: -1 öndekine, 1 arkadakine
    watchNext(direction) { watched = step(this.me.id, direction); },

    onSnapshot(snap) {
      if (snap.r !== start.raceId) return;
      latest = snap; order = snap.order; this.stats.snaps++;
      snaps.push(snap);
      if (snaps.length > 60) snaps.shift();
      for (const car of world.cars) {
        const data = snap.cars[car.id];
        if (data.b && car.human) { car.human = false; car.name += ' (bot)'; }
        else if (!data.b && !car.human && names.has(car.id)) { car.human = true; car.name = names.get(car.id); }
        Object.assign(car.race, data.r);
      }
      if (snap.it) world.items = snap.it;
      if (watched === null) { for (const car of world.cars) Object.assign(car.kart, snap.cars[car.id].k); watched = order.find(racing) ?? order[0]; }
      else if (!racing(watched)) watched = step(watched, 1);   // izlenen bitirince sıradakine geçilir
      pendingEvents.push(...snap.ev);
    },

    end() { this.ended = true; this.running = false; },

    update(dt, input, beforeStep) {
      const events = pendingEvents; pendingEvents = [];
      if (latest) {
        const target = latest.t - INTERP_TICKS;
        renderTick += this.ended ? 0 : dt * 60;
        if (this.ended) renderTick = latest.t;
        else if (Math.abs(target - renderTick) > 30) renderTick = target;
        else renderTick += (target - renderTick) * Math.min(1, dt * 3);
        while (snaps.length > 2 && snaps[1].t <= renderTick) snaps.shift();
        const a = snaps[0], b = snaps[1] || a;
        const f = b.t > a.t ? clamp((renderTick - a.t) / (b.t - a.t), 0, 1) : 1;
        for (const car of world.cars) {
          const kb = b.cars[car.id].k, before = a.cars[car.id].k;
          const ka = before.teleportSeq === kb.teleportSeq ? before : kb;
          Object.assign(car.kart, kb, {
            x: lerp(ka.x, kb.x, f), z: lerp(ka.z, kb.z, f),
            heading: ka.heading + angDiff(kb.heading, ka.heading) * f,
            moveDir: ka.moveDir + angDiff(kb.moveDir, ka.moveDir) * f,
            speed: lerp(ka.speed, kb.speed, f), slip: lerp(ka.slip, kb.slip, f), y: lerp(ka.y, kb.y, f),
            startClock: lerp(ka.startClock, kb.startClock, f),   // trenler ve engeller akıcı kalsın
          });
        }
      }
      beforeStep?.(world.cars);
      return events;
    },
  };
}

export function createOnlineSession({ track, start, rtt, send, onCorrection }) {
  const cfg = defaultTuning();
  const world = createWorld(track, start.roster, 1, { items: start.items });
  const me = world.cars[start.carId];
  const names = new Map(start.roster.filter(r => r.human).map(r => [r.id, r.name]));
  const history = new Map();               // tick → girdi
  const snaps = [];                        // sunucu paketleri (ara değerleme için)
  let pendingEvents = [];
  let latest = null, order = world.cars.map(c => c.id);
  let tick = start.tick, acc = 0, margin = TARGET_MARGIN, jumpCooldown = 0;
  let renderTick = start.tick - INTERP_TICKS;
  const offset = { x: 0, z: 0, heading: 0 };
  const stats = { corrections: 0, maxCorrection: 0, totalCorrection: 0, snaps: 0, jumps: 0, hardSnaps: 0 };
  // başlangıçta sunucunun önüne geçmek için gereken tick sayısı (ping kadar + pay)
  let catchUp = Math.min(90, Math.ceil(rtt * 60) + TARGET_MARGIN);

  const inputFor = bits => me.race.phase === 'finished' ? NEUTRAL_INPUT : decodeInput(bits);

  function predict(bits, events) {
    tick++;
    history.set(tick, bits);
    send([start.raceId, tick, bits]);
    for (const e of stepKart(me.kart, inputFor(bits), STEP, track, cfg)) events.push({ ...e, car: me.id });
  }

  // sunucu durumundan itibaren onaylanmamış girdileri yeniden oynat
  function reconcile(snap) {
    const k = me.kart;
    const old = { x: k.x, z: k.z, heading: k.heading, moveDir: k.moveDir, seq: k.teleportSeq };
    Object.assign(me.race, snap.cars[me.id].r);
    Object.assign(k, snap.cars[me.id].k);
    if (tick < snap.t) { tick = snap.t; return; }
    let bits = history.get(snap.t) ?? 0;
    for (let t = snap.t + 1; t <= tick; t++) {
      bits = history.get(t) ?? bits;
      stepKart(k, inputFor(bits), STEP, track, cfg);
    }
    const dx = old.x - k.x, dz = old.z - k.z, dh = angDiff(old.heading, k.heading);
    const dist = Math.hypot(dx, dz);
    stats.snaps++;
    if (dist > 0.01) { stats.corrections++; stats.totalCorrection += dist; stats.maxCorrection = Math.max(stats.maxCorrection, dist); }
    if (k.teleportSeq !== old.seq) offset.x = offset.z = offset.heading = 0;          // portal: yumuşatma yok
    else if (dist > SNAP_DISTANCE) { offset.x = offset.z = offset.heading = 0; stats.hardSnaps++; }
    else { offset.x += dx; offset.z += dz; offset.heading += dh; }
    onCorrection?.(me.id, -dx, -dz, -dh, angDiff(k.moveDir, old.moveDir));
    for (const t of history.keys()) if (t < snap.t - 5) history.delete(t);
  }

  function interpolateOthers(dt) {
    if (!latest) return;
    const target = latest.t - INTERP_TICKS;
    renderTick += dt * 60;
    if (Math.abs(target - renderTick) > 30) renderTick = target;
    else renderTick += (target - renderTick) * Math.min(1, dt * 3);
    while (snaps.length > 2 && snaps[1].t <= renderTick) snaps.shift();
    const a = snaps[0], b = snaps[1] || a;
    const f = b.t > a.t ? clamp((renderTick - a.t) / (b.t - a.t), 0, 1) : 1;
    for (const car of world.cars) {
      if (car === me) continue;
      const kb = b.cars[car.id].k, before = a.cars[car.id].k;
      const ka = before.teleportSeq === kb.teleportSeq ? before : kb;   // ışınlanma kaydırılmaz
      Object.assign(car.kart, kb, {
        x: lerp(ka.x, kb.x, f), z: lerp(ka.z, kb.z, f),
        heading: ka.heading + angDiff(kb.heading, ka.heading) * f,
        moveDir: ka.moveDir + angDiff(kb.moveDir, ka.moveDir) * f,
        speed: lerp(ka.speed, kb.speed, f), slip: lerp(ka.slip, kb.slip, f), y: lerp(ka.y, kb.y, f),
      });
    }
  }

  return {
    online: true, world, me, cfg, offset, stats,
    raceId: start.raceId,
    running: true,
    ended: false,
    get tick() { return tick; },
    get margin() { return margin; },
    get alpha() { return clamp(acc / STEP, 0, 1); },
    order: () => order.map(id => world.cars[id]),
    // yarış süresi tahmin edilen saatten (sunucu paketini beklemeden akar)
    raceTime: () => me.race.phase === 'finished' ? me.race.total : Math.max(0, me.kart.startClock - goTime()),

    onSnapshot(snap) {
      if (snap.r !== start.raceId) return;
      latest = snap; order = snap.order;
      if (snap.m !== null) margin = snap.m;
      snaps.push(snap);
      if (snaps.length > 60) snaps.shift();
      for (const car of world.cars) {
        const data = snap.cars[car.id];
        if (data.b && car.human) { car.human = false; car.name += ' (bot)'; }
        else if (!data.b && !car.human && names.has(car.id)) { car.human = true; car.name = names.get(car.id); } // oyuncu geri döndü
        if (car !== me) Object.assign(car.race, data.r);
      }
      if (snap.it) world.items = snap.it;
      reconcile(snap);
      for (const e of snap.ev) {
        const mine = e.car === me.id || e.other === me.id;
        if (e.type.startsWith('item') || (e.type === 'bump' ? mine : e.car === me.id ? !PREDICTED_EVENTS.has(e.type) : e.type === 'blowup' || e.type === 'fall' || e.type === 'snow' || e.type === 'lava' || e.type === 'rock' || e.type === 'domino' || e.type === 'laser' || e.type === 'train' || e.type === 'tornado')) pendingEvents.push(e);
      }
    },

    end() { this.ended = true; this.running = false; offset.x = offset.z = offset.heading = 0; },

    // beforeStep(cars): çizim ara değerlemesi için her adımdan önce çağrılır
    update(dt, input, beforeStep) {
      const events = pendingEvents; pendingEvents = [];
      if (this.ended) { renderTick = latest ? latest.t : renderTick; interpolateOthers(0); beforeStep?.(world.cars); return events; }
      const bits = encodeInput(input);
      // saat ayarı: geride kaldıysak ileri atla, çok öndeysek yavaşla
      jumpCooldown = Math.max(0, jumpCooldown - dt);
      if (latest && margin < -3 && jumpCooldown === 0) {
        catchUp = Math.min(90, TARGET_MARGIN - margin);
        jumpCooldown = 0.5 + rtt * 2;
        stats.jumps++;
      }
      while (catchUp > 0) { beforeStep?.([me]); predict(bits, events); catchUp--; }
      const rate = latest ? 1 + clamp((TARGET_MARGIN - margin) * 0.01, -0.08, 0.08) : 1;
      acc = Math.min(acc + dt * rate, STEP * 20);
      while (acc >= STEP) { beforeStep?.([me]); predict(bits, events); acc -= STEP; }
      const decay = Math.exp(-10 * dt);
      offset.x *= decay; offset.z *= decay; offset.heading *= decay;
      interpolateOthers(dt);
      beforeStep?.(world.cars.filter(c => c !== me)); // diğerleri zaten ara değerlenmiş konumda çizilir
      return events;
    },
  };
}
