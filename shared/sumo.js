// Sumo: kenarsız yuvarlak platformda rakipleri çarparak aşağı düşürürsün. Platformdan düşen elenir, sona kalan turu alır.
// DOM / Three.js yok. Sürüş yarıştaki stepKart'tır; itme, düşme, daralma ve botlar burada.
// Dünya, İz Arenası'nınkiyle aynı biçimdedir (arena: true): maç, izleme ve HUD ortak kullanılır.
import {
  START, TAU, clamp, angDiff, goTime, createKartState, stepKart, collideKarts, makeRoster, vehicleOf, vehicleCfg,
  NEUTRAL_INPUT, encodeInput,
} from './sim.js';

const SUMO = {
  radius: 50,              // platformun başlangıç yarıçapı
  shrinkAfter: 20,         // bu saniyeden sonra dış halka düşmeye başlar
  shrinkRate: 1.2,         // ortalama saniyede bu kadar birim küçülür
  ring: 2,                 // platform bu genişlikteki halkalar halinde kopar (görünümdeki taş halkalar)
  minRadius: 8,            // en küçük hali (radius - minRadius, ring'in katı); bu kadar dar diskte dönerek kaçılamaz
  hit: 0.9,                // çarpışmada karşıya geçen itme: çarpanın sana doğru hızı × bu
  turbo: 1.9,              // turbodaki aracın çarpması bu kadar sert
  maxKnock: 48,            // tek çarpışmadaki en büyük savrulma hızı
  minRam: 3,               // bundan yavaş değmeler itme saymaz (yalnızca itişme)
  ramWait: 0.25,           // aynı iki araç arasında yeni itme için bekleme
  knockDrag: 2.3,          // savrulma hızı saniyede bu oranla söner
  fallTime: 1.1,           // kenardan düşen araç bu kadar süre düşer, sonra elenir
  credit: 3,               // düşen, son bu kadar saniyede kim çarptıysa onun eseri sayılır
  edgeWarn: 6,             // kenara bu kadar yaklaşınca uyarı
  barRefill: 0.06,         // turbo barı kendiliğinden yavaşça dolar
  start: 0.62,             // başlangıç halkası (yarıçapın oranı)
};

/* ---------- platform ---------- */
// platformun yarıçapı o anda ne (yalnızca tur saatine bağlı; sunucu, tahmin ve görünüm aynı yeri hesaplar).
// Dış halka ring / shrinkRate saniyede bir kopar: j. halka (0 en dıştaki) dropAt(j) anında düşer.
const RINGS = Math.round((SUMO.radius - SUMO.minRadius) / SUMO.ring);
const dropAt = j => SUMO.shrinkAfter + (j + 1) * SUMO.ring / SUMO.shrinkRate;
function radiusAt(time) {
  if (time < dropAt(0)) return SUMO.radius;
  const gone = Math.min(RINGS, Math.floor((time - SUMO.shrinkAfter) * SUMO.shrinkRate / SUMO.ring + 1e-9));
  return SUMO.radius - gone * SUMO.ring;
}
// stepKart'ın beklediği pist: kenarı olmayan düz zemin (kenar burada işlenir)
function createSumoTrack() {
  const one = v => Float32Array.of(v);
  return {
    id: 'sumo', arena: true, sumo: true, theme: 'sumo', n: 1,
    px: one(0), pz: one(0), tx: one(0), tz: one(1), nx: one(-1), nz: one(0),
    roadHalf: 1e6, wallDist: 1e6, radius: SUMO.radius,
    query: () => ({ idx: 0, d: 0, nx: -1, nz: 0, tx: 0, tz: 1 }),
    hills: [], ice: [], crossings: [], pads: [],
  };
}
// araç oyunda, ayakta ve dokunulabilir mi (düşen ya da elenen değil)
const standing = car => !car.out && !(car.fall > 0);
const turboOf = k => k.bigActive || k.boostExtra > 0.12;
const velocityOf = k => ({ x: Math.sin(k.moveDir) * k.speed, z: Math.cos(k.moveDir) * k.speed });

/* ---------- itme ---------- */
// iki araç çarpışınca her biri ötekinin ona doğru hızıyla savrulur: ağır ve turbodaki daha sert iter, hafif olan daha çok uçar
function ram(world, cars, events) {
  for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
    const a = cars[i], b = cars[j], ka = a.kart, kb = b.kart;
    const va = vehicleOf(ka.vehicle), vb = vehicleOf(kb.vehicle);
    const dx = kb.x - ka.x, dz = kb.z - ka.z, d = Math.hypot(dx, dz);
    if (d >= va.radius + vb.radius + 0.15 || d < 1e-4) continue;
    const nx = dx / d, nz = dz / d, pa = velocityOf(ka), pb = velocityOf(kb);
    const sa = Math.max(0, pa.x * nx + pa.z * nz), sb = Math.max(0, -(pb.x * nx + pb.z * nz));   // birbirine doğru hızları
    if (sa + sb < SUMO.minRam) continue;
    const key = a.id * 64 + b.id;
    if ((world.rams.get(key) ?? -1) > world.time) continue;
    world.rams.set(key, world.time + SUMO.ramWait);
    const ta = turboOf(ka), tb = turboOf(kb);
    const toB = Math.min(SUMO.maxKnock, SUMO.hit * sa * va.weight / vb.weight * (ta ? SUMO.turbo : 1));
    const toA = Math.min(SUMO.maxKnock, SUMO.hit * sb * vb.weight / va.weight * (tb ? SUMO.turbo : 1));
    b.kx += nx * toB; b.kz += nz * toB;
    a.kx -= nx * toA; a.kz -= nz * toA;
    a.lastRam = b.lastRam = world.time;
    if (toB > 4) b.hitBy = { car: a.id, time: world.time };
    if (toA > 4) a.hitBy = { car: b.id, time: world.time };
    const [victim, by, power, turbo] = toB >= toA ? [b, a, toB, ta] : [a, b, toA, tb];
    events.push({ type: 'ram', car: victim.id, other: by.id, strength: power, turbo, x: (ka.x + kb.x) / 2, z: (ka.z + kb.z) / 2 });
  }
}
// savrulma hızı aracı sürüşten bağımsız taşır ve yavaşça söner
function drift(car, dt) {
  const k = car.kart;
  k.x += car.kx * dt; k.z += car.kz * dt;
  const keep = Math.exp(-SUMO.knockDrag * dt);
  car.kx *= keep; car.kz *= keep;
  if (Math.hypot(car.kx, car.kz) < 0.3) car.kx = car.kz = 0;
}

/* ---------- düşme ---------- */
function startFall(world, car, events) {
  const k = car.kart, v = velocityOf(k);
  car.fall = SUMO.fallTime;
  car.fallAt = world.time;
  car.fvx = v.x + car.kx; car.fvz = v.z + car.kz;
  // kenardan yavaşça kayan da biraz dışarı süzülsün
  const d = Math.hypot(k.x, k.z) || 1, out = car.fvx * k.x / d + car.fvz * k.z / d;
  if (out < 6) { car.fvx += k.x / d * (6 - out); car.fvz += k.z / d * (6 - out); }
  car.kx = car.kz = 0;
  Object.assign(k, { boostExtra: 0, bigActive: false, drifting: false, miniTimer: 0, filling: false });
  const hit = car.hitBy && world.time - car.hitBy.time <= SUMO.credit ? car.hitBy.car : null;
  car.pushedBy = hit;
  events.push({ type: 'drop', car: car.id, by: hit, x: k.x, z: k.z });
}
function stepFall(world, car, dt, events) {
  const k = car.kart;
  car.fall = Math.max(0, car.fall - dt);
  const t = SUMO.fallTime - car.fall;
  k.x += car.fvx * dt; k.z += car.fvz * dt;
  k.y = -14 * t * t;
  k.heading += dt * 2.5;                                   // düşerken döner
  if (car.fall > 0) return;
  car.out = { time: car.fallAt, by: car.pushedBy ?? 'edge' };
  k.speed = 0;
  events.push({ type: 'out', car: car.id, by: car.out.by, x: k.x, z: k.z });
}

/* ---------- botlar ---------- */
function random(world) {
  world.rng = (world.rng * 16807) % 2147483647;
  return world.rng / 2147483647;
}
function createSumoBot(world) {
  const skill = random(world);
  return {
    skill,
    react: 0.14 - skill * 0.08,       // karar aralığı
    care: 6 + skill * 6,              // kenara bu kadar kala geri döner
    wait: 0, goalX: 0, goalZ: 0, charge: false, hold: false, target: -1, retarget: 0,
  };
}
function sumoBotInput(world, car, cfg, dt) {
  const bot = car.bot, k = car.kart, r = radiusAt(world.time + 0.8);   // kopacak halkayı önceden bilir
  const d = Math.hypot(k.x, k.z), room = r - d;
  const care = Math.min(bot.care, r * 0.22);     // küçük platformda kenar payı da küçülür (yoksa ortada döner durur)
  bot.wait -= dt;
  if (bot.wait <= 0) {
    bot.wait = bot.react;
    bot.retarget -= bot.react;
    const rivals = world.cars.filter(c => c !== car && standing(c));
    let target = world.cars[bot.target];
    if (!target || !standing(target) || bot.retarget <= 0) {
      // yakın ve kenara yakın rakip iyi hedeftir
      let best = Infinity;
      target = null;
      for (const c of rivals) {
        const o = c.kart, score = Math.hypot(o.x - k.x, o.z - k.z) - Math.hypot(o.x, o.z) / r * 18 + random(world) * 8;
        if (score < best) { best = score; target = c; }
      }
      bot.target = target ? target.id : -1;
      bot.retarget = 1.5 + random(world) * 1.5;
    }
    bot.charge = false;
    // uzun süre kimse kimseye değmediyse (iki bot birbirini kovalayıp aynı daireyi dönüyorsa) sırayla biri ortada bekler
    const near = target && Math.hypot(target.kart.x - k.x, target.kart.z - k.z) < 20;
    bot.hold = near && world.time - Math.max(car.lastRam, 0) > 4 && ((car.id < target.id ? 0 : 1) + Math.floor(world.time / 3)) % 2 === 0;
    if (bot.hold) { bot.goalX = 0; bot.goalZ = 0; target = null; }
    else if (target) {
      const o = target.kart, od = Math.hypot(o.x, o.z) || 1, ux = o.x / od, uz = o.z / od;
      // rakibi dışarı itmek için ona merkez tarafından vurmak gerekir
      const rx = k.x - o.x, rz = k.z - o.z, rd = Math.hypot(rx, rz) || 1;
      const behind = -(rx * ux + rz * uz) / rd;                 // 1: tam merkez tarafındayım
      if (behind > 0.55 - bot.skill * 0.2 || rd < 7 || od < 6) {
        const lead = Math.min(rd / 30, 0.6);
        const v = velocityOf(o);
        bot.goalX = o.x + v.x * lead; bot.goalZ = o.z + v.z * lead;
        bot.charge = true;
      } else {
        // rakibin iç tarafına dolanır
        const s = Math.min(9, od * 0.6);
        bot.goalX = o.x - ux * s; bot.goalZ = o.z - uz * s;
      }
    } else if (!bot.hold) { bot.goalX = 0; bot.goalZ = 0; }
    // hedef nokta platformun içinde kalsın
    const gd = Math.hypot(bot.goalX, bot.goalZ), lim = Math.max(3, r - care * 0.6);
    if (gd > lim && !bot.charge) { bot.goalX *= lim / gd; bot.goalZ *= lim / gd; }
  }
  let goal = Math.atan2(bot.goalX - k.x, bot.goalZ - k.z);
  const outward = d > 1e-3 ? Math.atan2(k.x, k.z) : 0;
  const facingOut = d > 1e-3 && Math.cos(angDiff(k.moveDir, outward)) > 0.2;
  // kenara gelince merkeze döner; savrulurken de içeri doğru gaza basar
  const danger = room < care || (Math.hypot(car.kx, car.kz) > 8 && room < care * 2);
  if (danger) goal = Math.atan2(-k.x, -k.z);
  const turn = angDiff(goal, k.heading), steer = clamp(turn * 2.2, -1, 1);
  const sharp = Math.abs(turn) > 1.4 && k.speed > 10;
  const waiting = bot.hold && !danger && Math.hypot(k.x, k.z) < 4;               // ortada durup bekler
  const brake = sharp || (waiting && k.speed > 1) || (danger && facingOut && k.speed > 6 && Math.abs(turn) > 0.6);
  const aimed = Math.abs(turn) < 0.2;
  const turbo = bot.charge && aimed && k.bar > 0.35 && Math.hypot(bot.goalX - k.x, bot.goalZ - k.z) < 26 && !danger;
  return { throttle: !brake && !waiting, brake, steer, drift: false, turbo };
}

/* ---------- maç (İz Arenası ile ortak) ---------- */
export { MATCH, createMatch, scoreRound, nextRound, matchTable } from './arena.js';

/* ---------- dünya ---------- */
const freshCar = () => ({ out: null, trail: [], dist: 0, bits: 0, air: 0, tunnel: 0,
  kx: 0, kz: 0, fall: 0, fallAt: 0, fvx: 0, fvz: 0, hitBy: null, pushedBy: null, lastRam: 0,
  power: null, shield: 0, ghost: 0, giant: 0, jump: 0, broken: false, wasUse: false });   // İz Arenası görünümü bunları okur

function createSumo(humans, count, seed = 1) {
  return createSumoFromRoster(makeRoster(humans, Math.max(0, count - humans.length), seed), seed);
}
function createSumoFromRoster(roster, seed = 1) {
  const track = createSumoTrack();
  const cars = roster.map(r => ({
    id: r.id, name: r.name, color: r.color, human: r.human, kart: createKartState(track, undefined, r.vehicle), bot: null, ...freshCar(),
  }));
  const world = { arena: true, sumo: true, track, cars, items: null, grid: new Map(), boxes: [] };
  resetSumo(world, seed);
  return world;
}
const countdown = () => START.readySec + goTime();
function resetSumo(world, seed) {
  Object.assign(world, { seed, rng: (Math.abs(Math.floor(seed)) % 2147483646) + 1, time: -countdown(), over: false, winner: null,
    rams: new Map(), pushed: world.cars.map(() => 0) });
  for (let i = 0; i < 3; i++) random(world);
  const slots = world.cars.map((c, i) => i);
  for (let i = slots.length - 1; i > 0; i--) {
    const j = Math.floor(random(world) * (i + 1));
    [slots[i], slots[j]] = [slots[j], slots[i]];
  }
  world.cars.forEach((car, i) => {
    // halkaya eşit aralıkla dizilir, yüzü ortaya dönük
    const a = slots[i] / world.cars.length * TAU, r = SUMO.radius * SUMO.start;
    const x = Math.sin(a) * r, z = Math.cos(a) * r, heading = Math.atan2(-x, -z);
    const k = car.kart;
    Object.assign(k, createKartState(world.track, undefined, k.vehicle));
    Object.assign(k, { x, z, heading, moveDir: heading });
    Object.assign(car, freshCar(), { bot: car.human ? null : createSumoBot(world) });
  });
}
function sumoTakeover(world, car) { car.human = false; car.bot = createSumoBot(world); }

// Araçları bir adım ilerletir: sürüş, itme, savrulma, kenardan düşme (online istemci tahmini de bunu kullanır)
function moveSumo(world, inputOf, dt, cfg, events) {
  const alive = world.cars.filter(c => !c.out);
  const going = alive.length && alive[0].kart.startClock + dt >= goTime();
  const r = radiusAt(world.time);
  for (const car of alive) {
    if (car.fall > 0) { car.kart.startClock += dt; car.bits = 0; stepFall(world, car, dt, events); continue; }
    const input = going ? inputOf(car) : NEUTRAL_INPUT;
    car.bits = encodeInput(input);
    for (const e of stepKart(car.kart, world.over ? NEUTRAL_INPUT : input, dt, world.track, cfg)) events.push({ ...e, car: car.id });
    if (world.over) Object.assign(car.kart, { speed: car.kart.speed * Math.exp(-3 * dt), boostExtra: 0, bigActive: false, drifting: false });
    drift(car, dt);
    if (going && !car.kart.bigActive) car.kart.bar = Math.min(1, car.kart.bar + SUMO.barRefill * dt);
  }
  const ground = alive.filter(standing);
  if (going) ram(world, ground, events);
  for (const h of collideKarts(ground.map(c => c.kart), world.track)) {
    events.push({ type: 'bump', car: ground[h.i].id, other: ground[h.j].id, strength: h.strength });
  }
  // merkezi platformun dışına çıkan düşer (geri sayımda kimse düşmez)
  if (going) for (const car of ground) if (Math.hypot(car.kart.x, car.kart.z) > r) startFall(world, car, events);
  world.time += dt;
  return { alive, going };
}

// inputs: { [arabaId]: girdi } — yalnızca insanlar için
function stepSumo(world, inputs, dt, cfg) {
  const events = [];
  const inputOf = car => car.bot ? sumoBotInput(world, car, vehicleCfg(cfg, car.kart.vehicle), dt) : (inputs[car.id] || NEUTRAL_INPUT);
  const { going } = moveSumo(world, inputOf, dt, cfg, events);
  for (const e of events) if (e.type === 'out' && typeof e.by === 'number') world.pushed[e.by]++;   // tur sonu tablosu için
  if (!going || world.over) return events;
  const left = world.cars.filter(standing);
  if (left.length <= 1 && world.cars.length > 1) {
    world.over = true;
    world.winner = left[0]?.id ?? null;
    events.push({ type: 'arenaOver', winner: world.winner });
  }
  return events;
}

export { SUMO, RINGS, dropAt, radiusAt, standing, createSumoTrack, createSumo, createSumoFromRoster, resetSumo, sumoTakeover, moveSumo, stepSumo };
