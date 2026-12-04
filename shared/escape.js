// Kaçış: dümdüz, bitmeyen bir yolda arkadan gelen lav dalgasından kaçarsın. Lav yavaş başlar, sürekli hızlanır;
// yakaladığı araç elenir, sona kalan turu alır. Önüne çıkan engeller elemez ama yavaşlatır ya da savurur. Drift ve turbo yok.
// DOM / Three.js yok. Sürüş yarıştaki stepKart'tır. Yol +z yönünde uzanır; yolun iki yanı duvardır.
// Engeller tohumdan üretilir, hareketli olanların yeri yalnızca tur saatine bağlıdır (sunucu, tahmin ve görünüm aynı yeri hesaplar).
// Dünya, İz Arenası'nınkiyle aynı biçimdedir (arena: true): maç, izleme ve HUD ortak kullanılır.
import {
  START, TAU, clamp, angDiff, goTime, createKartState, stepKart, collideKarts, makeRoster, vehicleOf, vehicleCfg,
  NEUTRAL_INPUT, encodeInput,
} from './sim.js';
import { pushOut } from './bomb.js';

const ESCAPE = {
  half: 13,                // yolun yarı genişliği (duvarlar ±half)
  lavaStart: -32,          // GO anında lavın önü (araçlar z = 0 civarında başlar)
  lavaSpeed: 12,           // lavın başlangıç hızı
  lavaAccel: 0.22,         // saniyede bu kadar hızlanır (araçların azami hızı ~28; ~70. saniyede geçer)
  lavaMax: 40,
  leash: 34,               // en arkadaki araçtan bundan fazla geride kalırsa yetişmek için hızlanır
  catchUp: 0.7,            // fazladan her birim için bu kadar hız
  firstObstacle: 70,       // ilk engel bu z'de
  gapFrom: 34, gapTo: 22,  // engeller arası mesafe: başta → zorlaştıkça
  hardAt: 1400,            // bu mesafede en zor hale gelir
  ahead: 320,              // öndeki araçtan bu kadar ilerisine kadar engel hazır tutulur
  hitStun: 0.55,           // çarpan engel (varil, sarkaç) aracı bu kadar sersemletir
  knockDrag: 2.6,          // savrulma hızı saniyede bu oranla söner
  warn: 16,                // lav bu kadar yakınsa uyarı
};
const W = ESCAPE.half;

/* ---------- lav ---------- */
// lavın hızı: zamanla artar; en arkadaki araçtan çok uzaklaşırsa yetişir (baskı hiç bitmez).
// world.lava (önünün z'si) her adımda ilerler; online'da sunucudan gelir.
function lavaSpeed(world) {
  const E = ESCAPE, base = Math.min(E.lavaMax, E.lavaSpeed + E.lavaAccel * Math.max(0, world.time));
  let last = Infinity;
  for (const c of world.cars) if (!c.out) last = Math.min(last, c.kart.z);
  const gap = last === Infinity ? 0 : last - world.lava;
  return base + clamp((gap - E.leash) * E.catchUp, 0, 30);
}
const lavaAt = world => world.lava;

/* ---------- yol ---------- */
function createEscapeTrack() {
  const one = v => Float32Array.of(v);
  return {
    id: 'escape', arena: true, escape: true, theme: 'escape', n: 1,
    px: one(0), pz: one(0), tx: one(0), tz: one(1), nx: one(-1), nz: one(0),
    roadHalf: 1e6, wallDist: 1e6, radius: 200,
    query: () => ({ idx: 0, d: 0, nx: -1, nz: 0, tx: 0, tz: 1 }),
    hills: [], ice: [], crossings: [], pads: [],
  };
}

/* ---------- engeller ---------- */
// tohum + sıra numarasından her zaman aynı sayı dizisi
function hashRng(seed, i) {
  let s = (Math.abs(Math.floor(seed)) * 7919 + i * 104729 + 12345) % 2147483647 || 1;
  for (let k = 0; k < 3; k++) s = (s * 16807) % 2147483647;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}
// dikdörtgen (pushOut biçimi): (x, z) merkez, hw x yönünde, hd z yönünde yarı uzunluk
const block = (x, z, hw, hd, kind) => ({ type: 'box', x, z, hw, hd, ux: 1, uz: 0, tall: true, kind });
// x1..x2 arasını kaplayan duvar parçası (boşsa yok)
const span = (x1, x2, z, hd, kind) => x2 - x1 > 0.2 ? [block((x1 + x2) / 2, z, (x2 - x1) / 2, hd, kind)] : [];

// variller: yolun üstündeki haznenin oluklarından (from, yükseklik drop) yola düşer, bize doğru yuvarlanır,
// öbür uçtaki ızgaraya (to) varınca içine gömülür. u: varilin döngüdeki yeri (0 → 1).
const BARREL = { from: 20, to: -14, height: 8.5, fall: 0.08, sinkFrom: 0.94, r: 1.35 };
function barrelsOf(o, time) {
  const B = BARREL, t = Math.max(0, time) * o.speed;
  return o.lanes.map((x, k) => {
    const u = ((t / o.period + k / o.lanes.length + o.phase / TAU) % 1 + 1) % 1;
    const fall = clamp(u / B.fall, 0, 1), along = clamp((u - B.fall) / (B.sinkFrom - B.fall), 0, 1);
    const sink = clamp((u - B.sinkFrom) / (1 - B.sinkFrom), 0, 1);
    return {
      x, z: o.z + B.from + (B.to - B.from) * along, y: B.r + (B.height - B.r) * (1 - fall * fall) - sink * 3,
      r: B.r, vx: 0, vz: -1, kind: 'barrel', id: o.id * 8 + k, roll: along, sink,
    };
  });
}
const TYPES = ['pillars', 'pendulum', 'barrels', 'narrow'];   // sağa sola kayan duvar ve açıklığı kayan kapı kullanıcı isteğiyle çıkarıldı (çok zorlaştırıyordu)
// i. engeli üretir. Kolay türler başta, zorlar ilerledikçe gelir.
function makeObstacle(seed, i, z) {
  const rnd = hashRng(seed, i), hard = clamp(z / ESCAPE.hardAt, 0, 1);
  const pool = i < 2 ? ['pillars'] : i < 5 ? ['pillars', 'narrow'] : TYPES;
  const type = pool[Math.floor(rnd() * pool.length)];
  const o = { id: i, type, z, phase: rnd() * TAU, speed: 1 + hard * 0.45 };
  if (type === 'pillars') {
    // 3-5 taş blok, aralarından geçilir (en az bir geniş boşluk kalır)
    const n = 3 + Math.floor(rnd() * (2 + hard * 1.5)), gap = Math.floor(rnd() * (n + 1));
    const slots = Array.from({ length: n + 1 }, (_, k) => -W + (k + 0.5) * (2 * W / (n + 1)));
    o.blocks = slots.filter((_, k) => k !== gap).map(x => ({ x: x + (rnd() - 0.5) * 2, dz: (rnd() - 0.5) * 8 }));
  } else if (type === 'pendulum') {
    o.count = 1 + (rnd() < 0.3 + hard * 0.4 ? 1 : 0);      // ikinci sarkaç biraz ileride, ters fazda
    o.period = 2.2 + rnd() * 0.8;
  } else if (type === 'barrels') {
    o.lanes = Array.from({ length: 2 + (hard > 0.4 ? 1 : 0) + (rnd() < 0.5 ? 1 : 0) }, () => -W + 2 + rnd() * (2 * W - 4));
    o.period = 2.4 + rnd() * 0.8;
  } else if (type === 'narrow') {
    o.x = (rnd() - 0.5) * 2 * (W - 6);
    o.width = 7.5 - hard * 1.2;
    o.length = 9 + rnd() * 6;
  }
  return o;
}
// engelin o anki katı parçaları (çarpınca kayarsın)
function solidsOf(o, time) {
  const t = Math.max(0, time) * o.speed;
  switch (o.type) {
    case 'pillars': return o.blocks.map(b => block(b.x, o.z + b.dz, 1.4, 1.4, 'pillar'));
    case 'narrow': {
      const h = o.width / 2, hd = o.length / 2;
      return [...span(-W, o.x - h, o.z, hd, 'narrow'), ...span(o.x + h, W, o.z, hd, 'narrow')];
    }
    default: return [];
  }
}
// çarpan parçalar: değince savurur ve sersemletir (geçip gider; katı değil)
function hittersOf(o, time) {
  const t = Math.max(0, time) * o.speed;
  if (o.type === 'pendulum') {
    const list = [];
    for (let k = 0; k < o.count; k++) {
      const a = t * TAU / o.period + o.phase + k * Math.PI;
      list.push({ x: (W - 2.5) * Math.sin(a), z: o.z + k * 9, r: 2.3, vx: Math.cos(a), vz: 0, kind: 'ball', id: o.id * 8 + k });
    }
    return list;
  }
  if (o.type === 'barrels') return barrelsOf(o, time).filter(h => h.y < 2.6 && h.sink < 0.4);   // havada ve ızgaraya gömülürken çarpmaz
  return [];
}
// sıradaki engel nerede başlar
const gapAt = z => ESCAPE.gapFrom + (ESCAPE.gapTo - ESCAPE.gapFrom) * clamp(z / ESCAPE.hardAt, 0, 1);
// öndeki aracın ilerisine kadar engel üretir, lavın çok gerisinde kalanları atar
function growObstacles(world) {
  const front = Math.max(...world.cars.map(c => c.kart.z)) + ESCAPE.ahead;
  while (world.nextZ < front) {
    world.obstacles.push(makeObstacle(world.seed, world.nextIndex, world.nextZ));
    world.nextIndex++;
    world.nextZ += gapAt(world.nextZ);
  }
  const behind = world.lava - 40;
  while (world.obstacles.length && world.obstacles[0].z < behind) world.obstacles.shift();
}
// z çevresindeki engeller (yakın olanlar)
const near = (world, z, from = 25, to = 25) => world.obstacles.filter(o => o.z > z - from - 10 && o.z < z + to + 10);

/* ---------- çarpışma ---------- */
function setVelocity(k, vx, vz) {
  const mag = Math.hypot(vx, vz);
  if (mag < 0.3) { k.speed = 0; return; }
  const sg = vx * Math.sin(k.heading) + vz * Math.cos(k.heading) >= 0 ? 1 : -1;
  k.speed = sg * mag; k.moveDir = Math.atan2(sg * vx, sg * vz);
}
function slide(k, nx, nz, depth) {
  k.x += nx * depth; k.z += nz * depth;
  const vx = Math.sin(k.moveDir) * k.speed, vz = Math.cos(k.moveDir) * k.speed;
  const vn = vx * nx + vz * nz;
  if (vn >= 0) return 0;
  setVelocity(k, (vx - vn * nx) * 0.9, (vz - vn * nz) * 0.9);
  return -vn;
}
function collideWorld(world, car, events, quiet = false) {
  const k = car.kart, margin = vehicleOf(k.vehicle).wallRadius;
  let hit = 0;
  for (const o of near(world, k.z, 12, 12)) for (const s of solidsOf(o, world.time)) {
    const p = pushOut(s, k.x, k.z, margin);
    if (p) hit = Math.max(hit, slide(k, p.nx, p.nz, p.depth));
  }
  for (const side of [-1, 1]) {
    const over = side * k.x - (W - margin);
    if (over > 0) hit = Math.max(hit, slide(k, -side, 0, over));
  }
  if (!quiet && hit > 6) events.push({ type: 'wallHit', car: car.id, strength: hit, x: k.x, z: k.z });
}
// varil ve sarkaç: değen savrulur ve kısa süre kontrolü kaybeder
function stepHitters(world, car, events) {
  const k = car.kart, r = vehicleOf(k.vehicle).radius;
  if (world.time < car.hitWait) return;
  for (const o of near(world, k.z, 18, 18)) for (const h of hittersOf(o, world.time)) {
    const dx = k.x - h.x, dz = k.z - h.z, d = Math.hypot(dx, dz);
    if (d > h.r + r) continue;
    const push = h.kind === 'ball' ? 20 : 15;
    const nx = h.kind === 'ball' ? Math.sign(h.vx || dx) : (d > 1e-3 ? dx / d : 0) * 0.5;
    const nz = h.kind === 'ball' ? 0 : -1;
    car.kx += nx * push; car.kz += nz * push;
    k.speed *= h.kind === 'ball' ? 0.45 : 0.3;
    Object.assign(k, { stunTimer: ESCAPE.hitStun, drifting: false, bigActive: false, miniTimer: 0 });
    car.hitWait = world.time + 0.8;
    events.push({ type: 'smash', car: car.id, kind: h.kind, x: h.x, z: h.z });
    return;
  }
}
function knock(car, dt) {
  const k = car.kart;
  k.x += car.kx * dt; k.z += car.kz * dt;
  const keep = Math.exp(-ESCAPE.knockDrag * dt);
  car.kx *= keep; car.kz *= keep;
  if (Math.hypot(car.kx, car.kz) < 0.3) car.kx = car.kz = 0;
}

/* ---------- botlar ---------- */
function random(world) {
  world.rng = (world.rng * 16807) % 2147483647;
  return world.rng / 2147483647;
}
function createEscapeBot(world) {
  const skill = random(world);
  return { skill, react: 0.12 - skill * 0.06, look: 22 + skill * 14, wait: 0, lane: 0, lazy: random(world) * 0.08, stuck: 0, backing: 0, backSteer: 0,
    side: (random(world) - 0.5) * 2 * (W - 4) };   // sevdiği şerit: botlar tek sıra gitmesin
}
// x şeridinde düz gidilirse ne kadar yol açık (engellerin o anki değil, varılacak andaki yerine bakar)
function clearAlong(world, x, k, speed, look, margin) {
  const list = near(world, k.z, 2, look);
  for (let d = 3; d <= look; d += 2.5) {
    const z = k.z + d, x2 = k.x + (x - k.x) * Math.min(1, d / 9), t = world.time + d / Math.max(8, speed);
    for (const o of list) {
      if (Math.abs(o.z - z) > 18) continue;
      for (const s of solidsOf(o, t)) if (pushOut(s, x2, z, margin)) return d;
      for (const h of hittersOf(o, t)) if (Math.hypot(x2 - h.x, z - h.z) < h.r + margin + 0.6) return d;
    }
  }
  return look;
}
const LANES = Array.from({ length: 15 }, (_, i) => -W + 1.8 + i * (2 * W - 3.6) / 14);
function escapeBotInput(world, car, cfg, dt) {
  const bot = car.bot, k = car.kart, v = vehicleOf(k.vehicle);
  // duvara burnunu dayayıp kalırsa geri geri çıkar (duran araç direksiyonla dönemez)
  if (bot.backing > 0) {
    bot.backing -= dt;
    return { throttle: false, brake: true, steer: bot.backSteer, drift: false, turbo: false };
  }
  bot.stuck = Math.abs(k.speed) < 3 && k.stunTimer <= 0 ? (bot.stuck || 0) + dt : 0;
  if (bot.stuck > 0.45) { bot.stuck = 0; bot.backing = 0.5; bot.backSteer = bot.lane > k.x ? -1 : 1; }
  bot.wait -= dt;
  if (bot.wait <= 0) {
    bot.wait = bot.react;
    const speed = Math.max(Math.abs(k.speed), cfg.maxSpeed * 0.7), margin = v.wallRadius + 0.5 + (1 - bot.skill) * 0.4;
    let best = -Infinity;
    for (const x of LANES) {
      const free = clearAlong(world, x, k, speed, bot.look, margin);
      const score = free - Math.abs(x - k.x) * (0.25 + bot.lazy) - Math.abs(x - bot.side) * 0.08 + random(world) * 0.6;
      if (score > best) { best = score; bot.lane = x; bot.free = free; }
    }
  }
  // şeride doğru dümen: ileriye bakan bir noktaya nişan alır
  const aim = Math.atan2(bot.lane - k.x, 7), turn = angDiff(aim, k.heading);
  const steer = clamp(turn * 2.4, -1, 1);
  const blocked = bot.free < 5 && Math.abs(k.speed) > 14;
  return { throttle: !blocked, brake: blocked, steer, drift: false, turbo: false };
}

/* ---------- maç (İz Arenası ile ortak) ---------- */
export { MATCH, createMatch, scoreRound, nextRound, matchTable } from './arena.js';

/* ---------- dünya ---------- */
const freshCar = () => ({ out: null, trail: [], dist: 0, bits: 0, air: 0, tunnel: 0, kx: 0, kz: 0, hitWait: 0, best: 0,
  power: null, shield: 0, ghost: 0, giant: 0, jump: 0, broken: false, wasUse: false });   // İz Arenası görünümü bunları okur

function createEscape(humans, count, seed = 1) {
  return createEscapeFromRoster(makeRoster(humans, Math.max(0, count - humans.length), seed), seed);
}
function createEscapeFromRoster(roster, seed = 1) {
  const track = createEscapeTrack();
  const cars = roster.map(r => ({
    id: r.id, name: r.name, color: r.color, human: r.human, kart: createKartState(track, undefined, r.vehicle), bot: null, ...freshCar(),
  }));
  const world = { arena: true, escape: true, track, cars, items: null, grid: new Map(), boxes: [] };
  resetEscape(world, seed);
  return world;
}
const countdown = () => START.readySec + goTime();
function resetEscape(world, seed) {
  Object.assign(world, { seed, rng: (Math.abs(Math.floor(seed)) % 2147483646) + 1, time: -countdown(), over: false, winner: null,
    obstacles: [], nextIndex: 0, nextZ: ESCAPE.firstObstacle, lava: ESCAPE.lavaStart });
  for (let i = 0; i < 3; i++) random(world);
  const slots = world.cars.map((c, i) => i);
  for (let i = slots.length - 1; i > 0; i--) {
    const j = Math.floor(random(world) * (i + 1));
    [slots[i], slots[j]] = [slots[j], slots[i]];
  }
  world.cars.forEach((car, i) => {
    // iki sıra, dörderli: yüzü ileri (+z)
    const s = slots[i], row = Math.floor(s / 4), col = s % 4;
    const k = car.kart;
    Object.assign(k, createKartState(world.track, undefined, k.vehicle));
    Object.assign(k, { x: -9 + col * 6 + (row ? 3 : 0), z: -row * 6, heading: 0, moveDir: 0 });
    Object.assign(car, freshCar(), { bot: car.human ? null : createEscapeBot(world) });
  });
  growObstacles(world);
}
function escapeTakeover(world, car) { car.human = false; car.bot = createEscapeBot(world); }

// Araçları bir adım ilerletir (online istemci tahmini de bunu kullanır); lava yakalanma burada değil
function moveEscape(world, inputOf, dt, cfg, events) {
  const alive = world.cars.filter(c => !c.out);
  const going = alive.length && alive[0].kart.startClock + dt >= goTime();
  for (const car of alive) {
    const input = going ? { ...inputOf(car), drift: false, turbo: false } : NEUTRAL_INPUT;   // bu modda drift ve turbo yok
    car.bits = encodeInput(input);
    for (const e of stepKart(car.kart, world.over ? NEUTRAL_INPUT : input, dt, world.track, cfg)) events.push({ ...e, car: car.id });
    if (car.kart.startBoostTimer > 0) car.kart.startBoostTimer = 0;      // start turbosu da yok (erken gazda motor yine patlar)
    if (world.over) Object.assign(car.kart, { speed: car.kart.speed * Math.exp(-3 * dt), boostExtra: 0, bigActive: false, drifting: false });
    knock(car, dt);
    collideWorld(world, car, events);
    if (going && !world.over) stepHitters(world, car, events);
    car.best = Math.max(car.best, car.kart.z);
  }
  for (const h of collideKarts(alive.map(c => c.kart), world.track)) {
    events.push({ type: 'bump', car: alive[h.i].id, other: alive[h.j].id, strength: h.strength });
  }
  for (const car of alive) collideWorld(world, car, [], true);          // itişme kimseyi engelin içine sokmasın
  if (going && !world.over) world.lava += lavaSpeed(world) * dt;   // tur bitince lav durur (kazanan yutulmaz)
  world.time += dt;
  growObstacles(world);
  return { alive, going };
}

// inputs: { [arabaId]: girdi } — yalnızca insanlar için
function stepEscape(world, inputs, dt, cfg) {
  const events = [];
  const inputOf = car => car.bot ? escapeBotInput(world, car, vehicleCfg(cfg, car.kart.vehicle), dt) : (inputs[car.id] || NEUTRAL_INPUT);
  const { going } = moveEscape(world, inputOf, dt, cfg, events);
  if (!going || world.over) return events;
  // lav yakaladı: aracın arkası lavın önüne değdi
  const lava = world.lava, caught = [];
  for (const car of world.cars) {
    if (car.out || car.kart.z - vehicleOf(car.kart.vehicle).radius * 0.6 > lava) continue;
    car.out = { time: world.time, by: 'lava' };
    Object.assign(car.kart, { speed: 0, boostExtra: 0, bigActive: false, drifting: false, miniTimer: 0, filling: false });
    car.kx = car.kz = 0;
    caught.push(car);
    events.push({ type: 'out', car: car.id, by: 'lava', x: car.kart.x, z: car.kart.z });
  }
  const left = world.cars.filter(c => !c.out);
  // son kalanlar aynı anda yakalandıysa en önde olan kazanır
  if (!left.length && caught.length && world.cars.length > 1) {
    const best = caught.reduce((a, b) => (b.kart.z > a.kart.z ? b : a));
    best.out = null;
    events.splice(events.findIndex(e => e.type === 'out' && e.car === best.id), 1);
    left.push(best);
  }
  if (left.length <= 1 && world.cars.length > 1) {
    world.over = true;
    world.winner = left[0]?.id ?? null;
    events.push({ type: 'arenaOver', winner: world.winner });
  }
  return events;
}

export { ESCAPE, BARREL, barrelsOf, lavaAt, lavaSpeed, solidsOf, hittersOf, makeObstacle, createEscapeTrack, createEscape, createEscapeFromRoster, resetEscape, escapeTakeover, moveEscape, stepEscape };
