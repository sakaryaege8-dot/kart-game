// Boya Meydanı: kare bir meydanda karelerin üstünden geçerek onları kendi rengine boyarsın. Rakibin karesinin
// üstünden geçince o kare senin olur. Kimse elenmez; süre bitince en çok kareyi boyayan turu alır.
// Drift ve turbo yok (yalnızca W A S D); sahada güç kutuları çıkar, E ile kullanılır.
// DOM / Three.js yok. Sürüş yarıştaki stepKart'tır.
// Dünya, İz Arenası'nınkiyle aynı biçimdedir (arena: true): maç ve HUD ortak kullanılır.
import {
  START, TAU, clamp, angDiff, goTime, createKartState, stepKart, collideKarts, makeRoster, vehicleOf, vehicleCfg,
  NEUTRAL_INPUT, encodeInput,
} from './sim.js';

const PAINT = {
  cells: 28,               // meydan cells × cells kare (40'ta çok büyüktü: herkes boş yer boyuyor, kapışma olmuyordu)
  size: 3,                 // bir karenin kenarı (birim)
  time: 60,                // turun süresi (sn)
  warn: 10,                // son bu kadar saniyede uyarı
  knockDrag: 2.6,
};
const N = PAINT.cells, HALF = N * PAINT.size / 2;
// güç kutuları
const BOX = {
  every: 8, count: 2, max: 4,
  reach: 3.2,              // araç merkezi kutuya bu kadar yaklaşınca alır
  wideTime: 6,             // geniş fırça süresi
  wideRadius: 1,           // geniş fırça: aracın çevresindeki bu kadar kare (3×3)
  bombRadius: 3.4,         // boya bombası: aracın çevresinde bu yarıçaptaki kareler (kare cinsinden)
  bucketAhead: 16,         // boya kovası aracın bu kadar önüne düşer
  bucketRadius: 2.7,
};
const POWERS = {
  wide:   { name: 'Geniş Fırça', color: '#ffd23f' },
  bomb:   { name: 'Boya Bombası', color: '#ff5ac8' },
  bucket: { name: 'Boya Kovası', color: '#59e8ff' },
};
const USE_BIT = 64;        // girdi sayısındaki "kullan" tuşu (encodeInput)

/* ---------- meydan ---------- */
function createPaintTrack() {
  const one = v => Float32Array.of(v);
  return {
    id: 'paint', arena: true, paint: true, theme: 'paint', n: 1,
    px: one(0), pz: one(0), tx: one(0), tz: one(1), nx: one(-1), nz: one(0),
    roadHalf: 1e6, wallDist: 1e6, radius: HALF,
    query: () => ({ idx: 0, d: 0, nx: -1, nz: 0, tx: 0, tz: 1 }),
    hills: [], ice: [], crossings: [], pads: [],
  };
}
// (x, z) hangi karede: dışarıdaysa -1
function cellAt(x, z) {
  const cx = Math.floor((x + HALF) / PAINT.size), cz = Math.floor((z + HALF) / PAINT.size);
  return cx < 0 || cz < 0 || cx >= N || cz >= N ? -1 : cz * N + cx;
}
const cellCenter = i => ({ x: (i % N + 0.5) * PAINT.size - HALF, z: (Math.floor(i / N) + 0.5) * PAINT.size - HALF });

// bir kareyi boyar; değiştiyse true. world.changed: online paketi için bu adımda değişen kareler
function paintCell(world, i, id) {
  const was = world.paint[i];
  if (i < 0 || was === id) return false;
  if (was >= 0) world.counts[was]--;
  world.paint[i] = id;
  world.counts[id]++;
  world.changed.push(i);
  world.paintSeq++;
  return true;
}
// (x, z) merkezli, r kare yarıçaplı daireyi boyar; boyanan kare sayısı döner
function paintDisc(world, x, z, r, id) {
  const cx = Math.floor((x + HALF) / PAINT.size), cz = Math.floor((z + HALF) / PAINT.size), R = Math.ceil(r);
  let n = 0;
  for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
    const ix = cx + dx, iz = cz + dz;
    if (ix < 0 || iz < 0 || ix >= N || iz >= N || dx * dx + dz * dz > r * r + 0.01) continue;
    if (paintCell(world, iz * N + ix, id)) n++;
  }
  return n;
}
// sıralama için: boyadığı kare oranı (0-1)
const shareOf = (world, id) => world.counts[id] / (N * N);

/* ---------- duvarlar ---------- */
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
function collideWalls(car, events, quiet = false) {
  const k = car.kart, limit = HALF - vehicleOf(k.vehicle).wallRadius;
  let hit = 0;
  for (const side of [-1, 1]) {
    const overX = side * k.x - limit, overZ = side * k.z - limit;
    if (overX > 0) hit = Math.max(hit, slide(k, -side, 0, overX));
    if (overZ > 0) hit = Math.max(hit, slide(k, 0, -side, overZ));
  }
  if (!quiet && hit > 6) events.push({ type: 'wallHit', car: car.id, strength: hit, x: k.x, z: k.z });
}

/* ---------- botlar ---------- */
function random(world) {
  world.rng = (world.rng * 16807) % 2147483647;
  return world.rng / 2147483647;
}
function createPaintBot(world) {
  const skill = random(world);
  return { skill, react: 0.9 + (1 - skill) * 0.8, wait: 0, goalX: 0, goalZ: 0, stuck: 0, backing: 0, backSteer: 0, hold: 0 };
}
// (x, z) çevresinde bota ait olmayan kare sayısı (rakibinki biraz daha değerli)
function worth(world, id, x, z) {
  const cx = Math.floor((x + HALF) / PAINT.size), cz = Math.floor((z + HALF) / PAINT.size);
  let v = 0;
  for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
    const ix = cx + dx, iz = cz + dz;
    if (ix < 0 || iz < 0 || ix >= N || iz >= N) continue;
    const owner = world.paint[iz * N + ix];
    v += owner === id ? 0 : owner < 0 ? 1 : 1.25;
  }
  return v;
}
function paintBotInput(world, car, cfg, dt) {
  const bot = car.bot, k = car.kart;
  // duvara burnunu dayayıp kalırsa geri geri çıkar
  if (bot.backing > 0) {
    bot.backing -= dt;
    return { throttle: false, brake: true, steer: bot.backSteer, drift: false, turbo: false };
  }
  bot.stuck = Math.abs(k.speed) < 3 && k.stunTimer <= 0 ? bot.stuck + dt : 0;
  if (bot.stuck > 0.5) {
    bot.stuck = 0; bot.backing = 0.55;
    bot.backSteer = angDiff(Math.atan2(-k.x, -k.z), k.heading) > 0 ? -1 : 1;
  }
  bot.wait -= dt;
  // hedefe vardıysa ya da hedefi başkası boyadıysa yeniden seçer
  const there = Math.hypot(bot.goalX - k.x, bot.goalZ - k.z) < 5;
  if (bot.wait <= 0 || there) {
    bot.wait = bot.react;
    let best = -Infinity;
    for (let s = 0; s < 36; s++) {
      const d = 8 + random(world) * 34, a = k.heading + (random(world) - 0.5) * 3.6;   // daha çok önündeki yerlere bakar
      const x = clamp(k.x + Math.sin(a) * d, -HALF + 4, HALF - 4), z = clamp(k.z + Math.cos(a) * d, -HALF + 4, HALF - 4);
      const turn = Math.abs(angDiff(Math.atan2(x - k.x, z - k.z), k.heading));
      const score = worth(world, car.id, x, z) - d * 0.12 - turn * 2.2 + random(world) * 2;
      if (score > best) { best = score; bot.goalX = x; bot.goalZ = z; }
    }
    // eli boşsa yakındaki kutuya gider
    if (!car.power) for (const box of world.boxes) {
      const d = Math.hypot(box.x - k.x, box.z - k.z);
      if (d < 30 + bot.skill * 20) { bot.goalX = box.x; bot.goalZ = box.z; bot.wait = 0.3; break; }
    }
  }
  let goal = Math.atan2(bot.goalX - k.x, bot.goalZ - k.z);
  // duvara giderken önceden döner
  const ahead = 7, nx = k.x + Math.sin(k.heading) * ahead, nz = k.z + Math.cos(k.heading) * ahead;
  if (Math.abs(nx) > HALF - 3 || Math.abs(nz) > HALF - 3) goal = Math.atan2(-k.x, -k.z);
  const turn = angDiff(goal, k.heading), steer = clamp(turn * 2.4, -1, 1);
  const brake = Math.abs(turn) > 1.7 && k.speed > 12;
  // güç: eline geçince biraz bekleyip kullanır (bomba ve kova boş yerde daha iyi)
  bot.hold = car.power ? bot.hold + dt : 0;
  const ready = car.power && bot.hold > 0.6 && (car.power === 'wide' || worth(world, car.id, k.x, k.z) > 12 || bot.hold > 6);
  const use = !!ready && !car.wasUse;
  return { throttle: !brake, brake, steer, drift: false, turbo: false, use };
}

/* ---------- maç (İz Arenası ile ortak) ---------- */
export { MATCH, createMatch, scoreRound, nextRound, matchTable } from './arena.js';

/* ---------- güçler ---------- */
function usePower(world, car, events) {
  const type = car.power, k = car.kart;
  car.power = null;
  if (type === 'wide') car.wide = BOX.wideTime;
  else if (type === 'bomb') paintDisc(world, k.x, k.z, BOX.bombRadius, car.id);
  else if (type === 'bucket') {
    const x = clamp(k.x + Math.sin(k.heading) * BOX.bucketAhead, -HALF + 2, HALF - 2);
    const z = clamp(k.z + Math.cos(k.heading) * BOX.bucketAhead, -HALF + 2, HALF - 2);
    paintDisc(world, x, z, BOX.bucketRadius, car.id);
    events.push({ type: 'power', car: car.id, power: type, x, z });
    return;
  }
  events.push({ type: 'power', car: car.id, power: type, x: k.x, z: k.z });
}
function spawnBox(world, cars) {
  for (let tries = 0; tries < 20; tries++) {
    const x = (random(world) - 0.5) * 2 * (HALF - 8), z = (random(world) - 0.5) * 2 * (HALF - 8);
    // bir aracın ya da başka bir kutunun dibinde belirmesin
    if (tries < 19 && (cars.some(c => Math.hypot(c.kart.x - x, c.kart.z - z) < 16) || world.boxes.some(b => Math.hypot(b.x - x, b.z - z) < 14))) continue;
    world.boxes.push({ id: ++world.boxSeq, x, z });
    return;
  }
}
function stepBoxes(world, events) {
  if (world.time >= world.nextBox) {
    world.nextBox += BOX.every;
    for (let i = 0; i < BOX.count && world.boxes.length < BOX.max; i++) spawnBox(world, world.cars);
  }
  const types = Object.keys(POWERS);
  for (const car of world.cars) {
    if (car.power) continue;                            // eli doluyken kutu alınmaz
    const i = world.boxes.findIndex(b => Math.hypot(b.x - car.kart.x, b.z - car.kart.z) < BOX.reach);
    if (i < 0) continue;
    const [box] = world.boxes.splice(i, 1);
    car.power = types[Math.floor(random(world) * types.length)];
    events.push({ type: 'box', car: car.id, power: car.power, x: box.x, z: box.z });
  }
}

/* ---------- dünya ---------- */
// İz Arenası görünümü ve ortak HUD bu alanları okur
const freshCar = () => ({ out: null, trail: [], dist: 0, bits: 0, air: 0, tunnel: 0, kx: 0, kz: 0, best: 0,
  power: null, wide: 0, shield: 0, ghost: 0, giant: 0, jump: 0, broken: false, wasUse: false });

function createPaint(humans, count, seed = 1) {
  return createPaintFromRoster(makeRoster(humans, Math.max(0, count - humans.length), seed), seed);
}
function createPaintFromRoster(roster, seed = 1) {
  const track = createPaintTrack();
  const cars = roster.map(r => ({
    id: r.id, name: r.name, color: r.color, human: r.human, kart: createKartState(track, undefined, r.vehicle), bot: null, ...freshCar(),
  }));
  const world = { arena: true, paint: null, painting: true, track, cars, items: null, grid: new Map(), boxes: [] };
  resetPaint(world, seed);
  return world;
}
const countdown = () => START.readySec + goTime();
function resetPaint(world, seed) {
  Object.assign(world, { seed, rng: (Math.abs(Math.floor(seed)) % 2147483646) + 1, time: -countdown(), over: false, winner: null,
    paint: new Int8Array(N * N).fill(-1), counts: world.cars.map(() => 0), changed: [], paintSeq: 0,
    boxes: [], boxSeq: 0, nextBox: 3 });
  for (let i = 0; i < 3; i++) random(world);
  const slots = world.cars.map((c, i) => i);
  for (let i = slots.length - 1; i > 0; i--) {
    const j = Math.floor(random(world) * (i + 1));
    [slots[i], slots[j]] = [slots[j], slots[i]];
  }
  world.cars.forEach((car, i) => {
    // meydanın kenarına yakın bir halkada, yüzü ortaya dönük
    const a = slots[i] / world.cars.length * TAU + Math.PI / 8, r = HALF * 0.72;
    const x = Math.sin(a) * r, z = Math.cos(a) * r, heading = Math.atan2(-x, -z);
    const k = car.kart;
    Object.assign(k, createKartState(world.track, undefined, k.vehicle));
    Object.assign(k, { x, z, heading, moveDir: heading });
    Object.assign(car, freshCar(), { bot: car.human ? null : createPaintBot(world) });
  });
}
function paintTakeover(world, car) { car.human = false; car.bot = createPaintBot(world); }

// Araçları bir adım ilerletir ve altlarındaki kareleri boyar (online istemci tahmini de bunu kullanır)
function movePaint(world, inputOf, dt, cfg, events) {
  const cars = world.cars;
  const going = cars.length && cars[0].kart.startClock + dt >= goTime();
  for (const car of cars) {
    const input = going ? { ...inputOf(car), drift: false, turbo: false } : NEUTRAL_INPUT;   // bu modda drift ve turbo yok
    car.bits = encodeInput(input);
    for (const e of stepKart(car.kart, world.over ? NEUTRAL_INPUT : input, dt, world.track, cfg)) events.push({ ...e, car: car.id });
    if (car.kart.startBoostTimer > 0) car.kart.startBoostTimer = 0;      // start turbosu da yok
    if (world.over) Object.assign(car.kart, { speed: car.kart.speed * Math.exp(-3 * dt), boostExtra: 0, bigActive: false, drifting: false });
    collideWalls(car, events);
    car.wide = Math.max(0, car.wide - dt);
  }
  for (const h of collideKarts(cars.map(c => c.kart), world.track)) {
    events.push({ type: 'bump', car: cars[h.i].id, other: cars[h.j].id, strength: h.strength });
  }
  for (const car of cars) collideWalls(car, [], true);
  world.time += dt;
  if (going && !world.over) {
    for (const car of cars) {
      const k = car.kart;
      if (car.wide > 0) paintDisc(world, k.x, k.z, BOX.wideRadius + 0.5, car.id);
      else paintCell(world, cellAt(k.x, k.z), car.id);
    }
  }
  for (const car of cars) car.best = world.counts[car.id];      // tablo eşitliği: daha çok boyayan üstte
  return { going };
}

// inputs: { [arabaId]: girdi } — yalnızca insanlar için
function stepPaint(world, inputs, dt, cfg) {
  const events = [];
  world.changed = [];
  const inputOf = car => car.bot ? paintBotInput(world, car, vehicleCfg(cfg, car.kart.vehicle), dt) : (inputs[car.id] || NEUTRAL_INPUT);
  const { going } = movePaint(world, inputOf, dt, cfg, events);
  if (!going || world.over) return events;
  for (const car of world.cars) {
    const pressed = !!(car.bits & USE_BIT);
    if (pressed && !car.wasUse && car.power) usePower(world, car, events);
    car.wasUse = pressed;
  }
  stepBoxes(world, events);
  for (const car of world.cars) car.best = world.counts[car.id];
  if (world.time >= PAINT.time) {
    world.over = true;
    const top = Math.max(...world.counts), leaders = world.cars.filter(c => world.counts[c.id] === top);
    world.winner = leaders.length === 1 && top > 0 ? leaders[0].id : null;      // eşitlikte kimseye yazılmaz
    world.boxes = [];
    events.push({ type: 'arenaOver', winner: world.winner });
  }
  return events;
}

export { PAINT, BOX as PAINT_BOX, POWERS as PAINT_POWERS, HALF as PAINT_HALF, cellAt, cellCenter, paintCell, paintDisc, shareOf,
  createPaintTrack, createPaint, createPaintFromRoster, resetPaint, paintTakeover, movePaint, stepPaint };
