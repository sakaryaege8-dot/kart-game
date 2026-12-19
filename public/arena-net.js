// İz Arenası, Bomba Parkı (start.bomb), Sumo (start.sumo), Kaçış (start.escape), Boya Meydanı (start.paint) ve Altın Avı (start.gold) ve Araba Futbolu (start.football) online oturumu. Bütün araçlar kendi araban kadar "ileride" tahmin edilir (diğerleri son
// tuşlarıyla yürütülür): izler ekranda sunucunun hüküm verdiği yerde görünsün. Kimin elendiğine yalnızca sunucu karar verir.
// DOM kullanmaz; testlerde Node'da da çalışır.
import { defaultTuning, encodeInput, decodeInput, angDiff, clamp, goTime, NEUTRAL_INPUT } from '../shared/sim.js';
import { createArenaFromRoster, moveArena, trailLife, pointLife } from '../shared/arena.js';
import { createBombFromRoster, moveBomb } from '../shared/bomb.js';
import { createSumoFromRoster, moveSumo } from '../shared/sumo.js';
import { createEscapeFromRoster, moveEscape } from '../shared/escape.js';
import { createPaintFromRoster, movePaint } from '../shared/paint.js';
import { GOLD, createGoldFromRoster, moveGold } from '../shared/gold.js';
import { createFootballFromRoster, moveFootball } from '../shared/football.js';

const STEP = 1 / 60;
const TARGET_MARGIN = 5;      // girdilerimiz sunucunun bu kadar tick önünde varsın
const WATCH_LEAD = 4;         // izleyen, son paketin bu kadar ilerisini gösterir
const SNAP_DISTANCE = 6;      // bundan büyük düzeltme yumuşatılmaz
const WATCH_DELAY = 1.4;      // elenince kamera bu kadar sonra sağ kalan bir araca geçer
export const RESULT_DELAY = 2.2;
// hükmü sunucunun verdiği olaylar: yalnızca paketten gelir, tahminden gelmez
const SERVER_EVENTS = ['out', 'arenaOver', 'box', 'power', 'shield', 'boom', 'pass', 'bombNew', 'blasted', 'tunnelIn', 'tunnelOut', 'boing', 'ram', 'drop', 'smash', 'coin', 'rob', 'bank', 'rain', 'goal', 'golden', 'fullTime'];  // tur bitince kazanan yazısı bu kadar görünür, sonra puan tablosu açılır

// elenen (ya da arabası olmayan) oyuncunun izlediği araç. mine: kendi araban ya da null
export function createWatcher(world, mine, onSwitch) {
  let watched = null, gone = 0;
  const alive = () => world.cars.filter(c => !c.out);
  const show = car => { watched = car; onSwitch?.(); };
  return {
    get watched() { return watched; },
    reset() { watched = null; gone = 0; },
    next(direction) {
      const list = alive();
      if (list.length) show(list[(list.indexOf(watched) + direction + list.length) % list.length]);
    },
    update(dt) {
      if (mine && !mine.out) { watched = null; gone = 0; return; }
      gone += dt;
      // izlenen araç da elenirse kısa süre sonra sıradakine geçilir
      const lost = watched ? watched.out && world.time - watched.out.time > WATCH_DELAY : !mine || gone > WATCH_DELAY;
      if (lost && alive().length) show(alive()[0]);
    },
  };
}

export function createOnlineArenaSession({ start, rtt, send, onCorrection, onSwitch }) {
  const cfg = defaultTuning();
  const bomb = !!start.bomb, sumo = !!start.sumo, escape = !!start.escape, paint = !!start.paint, gold = !!start.gold, football = !!start.football;
  // Kaçış'ta engeller, Altın Avı'nda kasaların yeri tohumdan gelir: sunucunun tohumu kullanılır ki herkes aynısını görsün
  const world = (bomb ? createBombFromRoster : sumo ? createSumoFromRoster : escape ? createEscapeFromRoster : paint ? createPaintFromRoster : gold ? createGoldFromRoster : football ? createFootballFromRoster : createArenaFromRoster)(start.roster, escape || gold ? start.seed : 1);
  const move = bomb ? moveBomb : sumo ? moveSumo : escape ? moveEscape : paint ? movePaint : gold ? moveGold : football ? moveFootball : moveArena;
  // topun ağ düzeltmesi: görünüm bunu ekler ve zamanla sıfırlanır (top sıçramasın)
  if (football) world.ballOffset = { x: 0, y: 0, z: 0 };
  // Boya Meydanı: sunucunun onayladığı karolar; her pakette ekrandaki ızgara buna döner, tahmin üstüne yeniden oynanır
  const confirmed = paint ? Int8Array.from(world.paint) : null;
  const mine = start.spectate || start.carId === null ? null : world.cars[start.carId];
  const names = new Map(start.roster.filter(r => r.human).map(r => [r.id, r.name]));
  for (const car of world.cars) Object.assign(car, { held: 0, offset: { x: 0, z: 0, heading: 0 }, confirmed: [] });
  const watcher = createWatcher(world, mine, onSwitch);
  const history = new Map();               // tick → girdi
  let pendingEvents = [], latest = null;
  let tick = start.tick, acc = 0, margin = TARGET_MARGIN, jumpCooldown = 0, bits = 0;
  let catchUp = mine ? Math.min(90, Math.ceil(rtt * 60) + TARGET_MARGIN) : 0;
  const stats = { snaps: 0, corrections: 0, maxCorrection: 0, totalCorrection: 0, hardSnaps: 0, otherSnaps: 0, otherMax: 0, otherTotal: 0, jumps: 0 };

  // bir adım ilerlet: kendi araban girdinle, diğerleri son bilinen tuşlarıyla
  function advance(t, events) {
    const inputOf = car => car === mine ? decodeInput(history.get(t) ?? bits) : car.held ? decodeInput(car.held) : NEUTRAL_INPUT;
    if (paint) world.changed = [];          // yalnızca sunucu paketi için tutulur, istemcide birikmesin
    move(world, inputOf, STEP, cfg, events);
  }

  function predict(input, events) {
    tick++;
    if (mine) { history.set(tick, input); send([start.raceId, tick, input]); }
    const found = [];
    advance(tick, found);
    if (gold && mine && !world.over) hideTouched();
    // yalnızca kendi arabanın sürüş olayları tahminden gelir (hükmü sunucunun olanlar paketle gelir)
    for (const e of found) if (mine && e.car === mine.id && e.type !== 'bump' && !SERVER_EVENTS.includes(e.type)) events.push(e);
  }

  // İz Arenası: araçlar, güçler ve izler
  function applyTrails(snap) {
    const life = trailLife(snap.time);
    Object.assign(world, { time: snap.time, over: snap.over, winner: snap.winner, boxes: snap.bx });
    world.cars.forEach((car, i) => {
      const data = snap.cars[i];
      Object.assign(car.kart, data.k);
      const [power, shield, ghost, giant, jump, broken] = data.pw;
      Object.assign(car, { dist: data.d, held: data.i, out: data.o, power, shield, ghost, giant, jump, broken });
      if (snap.full) car.confirmed = [];
      const newest = car.confirmed.length ? car.confirmed[car.confirmed.length - 1].t : -Infinity;
      for (const [x, z, s, t, w, cut] of snap.tr[i]) if (t > newest) car.confirmed.push({ x, z, s, t, w: !!w, cut: !!cut });
      let expired = 0;
      while (expired < car.confirmed.length && snap.time - car.confirmed[expired].t > pointLife(car.confirmed[expired], life)) expired++;
      if (expired) car.confirmed.splice(0, expired);
      car.trail = car.confirmed.slice();
    });
  }
  // Bomba Parkı: araçlar, bombalar ve tünel durumu sunucudan aynen alınır (iz yok)
  function applyBomb(snap) {
    Object.assign(world, { time: snap.time, over: snap.over, winner: snap.winner, bombs: snap.bo.bombs, blasts: snap.bo.blasts, nextBomb: snap.bo.next, given: snap.bo.given });
    world.cars.forEach((car, i) => {
      const data = snap.cars[i], [air, tunnel, tunnelTo, tunnelWait] = data.x;
      Object.assign(car.kart, data.k);
      Object.assign(car, { held: data.i, out: data.o, air, tunnel, tunnelTo, tunnelWait });
    });
  }
  // Sumo: araçlar, savrulma ve düşme durumu sunucudan aynen alınır (iz yok)
  function applySumo(snap) {
    Object.assign(world, { time: snap.time, over: snap.over, winner: snap.winner, pushed: snap.su.pushed, rams: new Map(snap.su.rams) });
    world.cars.forEach((car, i) => {
      const data = snap.cars[i], [kx, kz, fall, fallAt, fvx, fvz, hitBy, pushedBy] = data.x;
      Object.assign(car.kart, data.k);
      Object.assign(car, { held: data.i, out: data.o, kx, kz, fall, fallAt, fvx, fvz, hitBy, pushedBy });
    });
  }
  // Kaçış: araçlar, savrulma ve lav sunucudan aynen alınır (engeller tohumdan)
  function applyEscape(snap) {
    Object.assign(world, { time: snap.time, over: snap.over, winner: snap.winner, lava: snap.es.lava });
    world.cars.forEach((car, i) => {
      const data = snap.cars[i], [kx, kz, hitWait, best] = data.x;
      Object.assign(car.kart, data.k);
      Object.assign(car, { held: data.i, out: data.o, kx, kz, hitWait, best });
    });
  }
  // Boya Meydanı: araçlar, güçler ve kutular sunucudan; karolar onaylı kopyaya işlenip ekrandakine yazılır
  function applyPaint(snap) {
    Object.assign(world, { time: snap.time, over: snap.over, winner: snap.winner, boxes: snap.pa.bx, nextBox: snap.pa.next });
    world.cars.forEach((car, i) => {
      const data = snap.cars[i], [power, wide, wasUse] = data.x;
      Object.assign(car.kart, data.k);
      Object.assign(car, { held: data.i, out: data.o, power, wide, wasUse });
    });
    if (snap.full) confirmed.fill(-1);
    const cells = snap.pa.cells;
    for (let j = 0; j < cells.length; j += 2) confirmed[cells[j]] = cells[j + 1];
    world.paint.set(confirmed);
    world.counts.fill(0);
    for (const owner of confirmed) if (owner >= 0) world.counts[owner]++;
    world.paintSeq++;
  }
  // Altın Avı: araçlar, yük ve kasa sunucudan; altınlar numarasıyla eklenir ve çıkarılır
  function applyGold(snap) {
    Object.assign(world, { time: snap.time, over: snap.over, winner: snap.winner });
    world.cars.forEach((car, i) => {
      const data = snap.cars[i], [carried, banked, guard, kx, kz] = data.x;
      Object.assign(car.kart, data.k);
      Object.assign(car, { held: data.i, out: data.o, carried, banked, guard, kx, kz, best: banked });
    });
    if (snap.full) world.coins = [];
    const known = new Set(world.coins.map(c => c.id)), gone = new Set(snap.go.gone);
    for (const [id, x, z, v, wait] of snap.go.add) if (!known.has(id)) world.coins.push({ id, x, z, v, wait });
    if (gone.size) world.coins = world.coins.filter(c => !gone.has(c.id));
  }
  // Araba Futbolu: araçlar, top, skor ve süre sunucudan aynen alınır
  function applyFootball(snap) {
    const { ball, clock, golden, score, celebrate, lastGoal } = snap.fb;
    Object.assign(world, { time: snap.time, over: snap.over, winner: snap.winner, clock, golden, score, celebrate, lastGoal });
    const [x, y, z, vx, vy, vz] = ball;
    Object.assign(world.ball, { x, y, z, vx, vy, vz, px: x, py: y, pz: z });
    world.cars.forEach((car, i) => {
      const data = snap.cars[i], [h, vy, wasJump] = data.x;
      Object.assign(car.kart, data.k);
      Object.assign(car, { held: data.i, out: data.o, h, vy, wasJump });
    });
  }
  // kendi aracının değdiği altın hemen gizlenir (kimin aldığına sunucu karar verir; ona yazılmadıysa altın geri görünür)
  function hideTouched() {
    const k = mine.kart;
    for (const c of world.coins) {
      if (c.wait <= world.time && !(c.hide > world.time) && !c.hidden && Math.hypot(c.x - k.x, c.z - k.z) < GOLD.reach) { c.hide = world.time + rtt + 0.4; c.hidden = true; }
    }
  }
  // sunucu durumuna dön, aradaki tickleri yeniden oynat, farkı yumuşat
  function reconcile(snap) {
    const old = world.cars.map(c => ({ x: c.kart.x, z: c.kart.z, heading: c.kart.heading, moveDir: c.kart.moveDir }));
    const first = !latest, seen = football ? { x: world.ball.x, y: world.ball.y, z: world.ball.z } : null;
    latest = snap;
    if (football) applyFootball(snap); else if (bomb) applyBomb(snap); else if (sumo) applySumo(snap); else if (escape) applyEscape(snap); else if (paint) applyPaint(snap); else if (gold) applyGold(snap); else applyTrails(snap);
    if (tick < snap.t) tick = snap.t;
    else for (let t = snap.t + 1; t <= tick; t++) advance(t, []);
    stats.snaps++;
    if (football) {
      const o = world.ballOffset, dx = seen.x - world.ball.x, dy = seen.y - world.ball.y, dz = seen.z - world.ball.z;
      if (first || Math.hypot(dx, dy, dz) > SNAP_DISTANCE * 1.5) o.x = o.y = o.z = 0;    // santra gibi büyük değişiklik yumuşatılmaz
      else { o.x += dx; o.y += dy; o.z += dz; }
    }
    for (const [i, car] of world.cars.entries()) {
      const k = car.kart, o = car.offset, before = old[i];
      const dx = before.x - k.x, dz = before.z - k.z, dh = angDiff(before.heading, k.heading), dist = Math.hypot(dx, dz);
      if (first || car.out || dist > SNAP_DISTANCE) {
        o.x = o.z = o.heading = 0;
        if (!first && !car.out && car === mine) stats.hardSnaps++;
      } else { o.x += dx; o.z += dz; o.heading += dh; }
      if (!first && !car.out) {
        if (car === mine) {
          if (dist > 0.01) { stats.corrections++; stats.totalCorrection += dist; stats.maxCorrection = Math.max(stats.maxCorrection, dist); }
        } else { stats.otherSnaps++; stats.otherTotal += dist; stats.otherMax = Math.max(stats.otherMax, dist); }
      }
      onCorrection?.(car.id, -dx, -dz, -dh, angDiff(k.moveDir, before.moveDir));
    }
    for (const t of history.keys()) if (t < snap.t - 5) history.delete(t);
  }

  return {
    online: true, arena: true, world, mine, cfg, stats, offset: null, endedAt: null, overFor: 0,
    raceId: start.raceId,
    ended: false,
    get running() { return this.overFor < RESULT_DELAY; },
    get me() { return watcher.watched || mine || world.cars[0]; },
    get spectator() { return !!watcher.watched; },
    watchNext(direction) { watcher.next(direction); },
    get tick() { return tick; },
    get margin() { return margin; },
    get alpha() { return this.ended ? 1 : clamp(acc / STEP, 0, 1); },
    order: () => world.cars,
    raceTime: () => Math.max(0, world.time),
    clock: () => (mine || world.cars[0]).kart.startClock - goTime(),

    onSnapshot(snap) {
      if (snap.r !== start.raceId) return;
      if (snap.m !== null) margin = snap.m;
      snap.cars.forEach((data, i) => {
        const car = world.cars[i];
        if (data.b && car.human) { car.human = false; car.name += ' (bot)'; }
        else if (!data.b && !car.human && names.has(i)) { car.human = true; car.name = names.get(i); }
      });
      reconcile(snap);
      for (const e of snap.ev) {
        const ours = mine && (e.car === mine.id || e.other === mine.id);
        // futbolda başkalarının vuruşu ve topun sekmesi de sunucudan duyulur (kendi vuruşun tahminden gelir)
        const others = football && (e.type === 'bounce' || (e.type === 'kick' && !ours));
        if (SERVER_EVENTS.includes(e.type) || (e.type === 'bump' && ours) || others) pendingEvents.push(e);
      }
    },

    end() { this.ended = true; for (const car of world.cars) car.offset.x = car.offset.z = car.offset.heading = 0; },

    update(dt, input, beforeStep) {
      const events = pendingEvents; pendingEvents = [];
      if (world.over || this.ended) this.overFor += dt;
      watcher.update(dt);
      if (this.ended) { beforeStep?.(world.cars); return events; }
      bits = encodeInput(input);
      let rate = 1;
      if (mine) {
        // saat ayarı: geride kaldıysak ileri atla, çok öndeysek yavaşla
        jumpCooldown = Math.max(0, jumpCooldown - dt);
        if (latest && margin < -3 && jumpCooldown === 0) {
          catchUp = Math.min(90, TARGET_MARGIN - margin);
          jumpCooldown = 0.5 + rtt * 2;
          stats.jumps++;
        }
        if (latest) rate = 1 + clamp((TARGET_MARGIN - margin) * 0.01, -0.08, 0.08);
        while (catchUp > 0) { beforeStep?.(world.cars); predict(bits, events); catchUp--; }
      } else if (latest) {
        const behind = latest.t + WATCH_LEAD - tick;
        if (Math.abs(behind) > 30) tick = latest.t + WATCH_LEAD;
        else rate = 1 + clamp(behind * 0.02, -0.2, 0.2);
      }
      acc = Math.min(acc + dt * rate, STEP * 20);
      while (acc >= STEP) { beforeStep?.(world.cars); predict(bits, events); acc -= STEP; }
      const decay = Math.exp(-10 * dt);
      for (const car of world.cars) { car.offset.x *= decay; car.offset.z *= decay; car.offset.heading *= decay; }
      if (football) { const o = world.ballOffset; o.x *= decay; o.y *= decay; o.z *= decay; }
      return events;
    },
  };
}
