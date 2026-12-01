// İz Arenası: yarışlardan ayrı oyun. Her araç arkasında iz bırakır; ize ya da duvara çarpan elenir.
// DOM / Three.js yok. Sürüş, yarıştakiyle aynı stepKart'tır; yalnızca pist yerine boş bir daire vardır.
import {
  START, TAU, clamp, angDiff, goTime, createKartState, stepKart, collideKarts, makeRoster, vehicleOf, vehicleCfg,
  NEUTRAL_INPUT, encodeInput,
} from './sim.js';

const ARENA = {
  radius: 160,
  shrinkAfter: 30,         // tur bu saniyeye gelince duvar içeri doğru kapanmaya başlar
  shrinkRate: 2,           // saniyede bu kadar birim
  minRadius: 35,
  startRadius: 125,         // araçlar bu halkada, hep aynı yöne kırık dizilir (ilk anda kimse kafa kafaya gelmez)
  startTurn: 1.25,         // merkeze bakıştan sapma (radyan)
  barRefill: 0.06,         // turbo barı drift yapmadan da yavaşça dolar
};
const TRAIL = {
  life: 3, grow: 0.12, maxLife: 12,   // izin ömrü (sn): tur ilerledikçe uzar
  spacing: 0.8,            // iz noktaları arası
  tail: 1.7,               // iz aracın bu kadar gerisinden çıkar
  half: 0.45,              // izin yarı kalınlığı
  body: 0.55,              // aracın duvar yarıçapının bu kadarı ize değer
  selfSkip: 9,             // kendi izinin en yeni bu kadarlık kısmı zararsız (hemen arkandaki parça)
};
// tur başından izlerin başladığı ana kadar geçen süre ("HAZIR" + 3-2-1)
const countdown = () => START.readySec + goTime();
// duvarın o anki yarıçapı: yalnızca tur saatine bağlı (sunucu, istemci tahmini ve görünüm aynısını hesaplar)
const radiusAt = time => clamp(ARENA.radius - Math.max(0, time - ARENA.shrinkAfter) * ARENA.shrinkRate, ARENA.minRadius, ARENA.radius);
const trailLife = time => clamp(TRAIL.life + TRAIL.grow * Math.max(0, time), TRAIL.life, TRAIL.maxLife);

// stepKart'ın beklediği pist: kenarı, tuzağı, bölümü olmayan düz zemin
function createArenaTrack() {
  const one = v => Float32Array.of(v);
  return {
    id: 'arena', arena: true, theme: 'arena', n: 1,
    px: one(0), pz: one(0), tx: one(0), tz: one(1), nx: one(-1), nz: one(0),
    roadHalf: 1e6, wallDist: 1e6, radius: ARENA.radius,
    query: () => ({ idx: 0, d: 0, nx: -1, nz: 0, tx: 0, tz: 1 }),
    hills: [], ice: [], crossings: [],
  };
}

/* ---------- iz parçalarını hızlı bulmak için ızgara ---------- */
const CELL = 6;
const cellKey = (cx, cz) => (cx + 512) * 1024 + (cz + 512);
function buildGrid(world) {
  const grid = new Map();
  const add = (a, b, car) => {
    const seg = { ax: a.x, az: a.z, bx: b.x, bz: b.z, s: b.s, owner: car.id };
    const x0 = Math.floor(Math.min(a.x, b.x) / CELL), x1 = Math.floor(Math.max(a.x, b.x) / CELL);
    const z0 = Math.floor(Math.min(a.z, b.z) / CELL), z1 = Math.floor(Math.max(a.z, b.z) / CELL);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const key = cellKey(cx, cz);
      let list = grid.get(key);
      if (!list) grid.set(key, list = []);
      list.push(seg);
    }
  };
  for (const car of world.cars) {
    const t = car.trail;
    for (let i = 1; i < t.length; i++) add(t[i - 1], t[i], car);
    // son noktadan aracın kuyruğuna uzanan canlı parça
    if (!car.out && t.length) add(t[t.length - 1], tailOf(car), car);
  }
  world.grid = grid;
}
const tailOf = car => ({
  x: car.kart.x - Math.sin(car.kart.heading) * TRAIL.tail,
  z: car.kart.z - Math.cos(car.kart.heading) * TRAIL.tail,
  s: car.dist,
});

// (x, z) noktasına reach kadar yakın iz varsa sahibinin numarası, yoksa null
function trailAt(world, car, x, z, reach) {
  const r = reach + TRAIL.half;
  for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++) {
    for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) {
      for (const g of world.grid.get(cellKey(cx, cz)) || []) {
        if (g.owner === car.id && car.dist - g.s < TRAIL.selfSkip) continue;
        const ux = g.bx - g.ax, uz = g.bz - g.az;
        const t = clamp(((x - g.ax) * ux + (z - g.az) * uz) / (ux * ux + uz * uz || 1), 0, 1);
        const dx = g.ax + ux * t - x, dz = g.az + uz * t - z;
        if (dx * dx + dz * dz < r * r) return g.owner;
      }
    }
  }
  return null;
}

// başkasının izine (ya da kendi eski izine) olan en kısa uzaklık; "kıl payı" uyarısı için
function trailGap(world, car) {
  let best = Infinity;
  for (const other of world.cars) {
    for (const p of other.trail) {
      if (other === car && car.dist - p.s < TRAIL.selfSkip + 4) continue;
      const d = (p.x - car.kart.x) ** 2 + (p.z - car.kart.z) ** 2;
      if (d < best) best = d;
    }
  }
  return Math.sqrt(best);
}

// aracın o anki konumunda neye çarptığı: { by: 'wall' | araba numarası } ya da null
function crashOf(world, car) {
  const k = car.kart, v = vehicleOf(k.vehicle);
  if (Math.hypot(k.x, k.z) > radiusAt(world.time) - v.wallRadius) return { by: 'wall' };
  const reach = v.wallRadius * TRAIL.body, nose = v.radius * 0.8;
  for (const ahead of [0, nose]) {
    const owner = trailAt(world, car, k.x + Math.sin(k.heading) * ahead, k.z + Math.cos(k.heading) * ahead, reach);
    if (owner !== null) return { by: owner };
  }
  return null;
}

/* ---------- botlar: birkaç dönüş yayını ileri doğru dener, en açık olanı seçer ---------- */
function random(world) {
  world.rng = (world.rng * 16807) % 2147483647;
  return world.rng / 2147483647;
}
const STEERS = [0, 0.5, -0.5, 1, -1];
function createArenaBot(world) {
  const skill = random(world);
  return {
    look: 2.0 + skill * 0.8,          // kaç saniye ileriyi görür
    react: 0.03,                      // karar aralığı
    wait: 0, steer: 0, turbo: false, goalX: 0, goalZ: 0, goalWait: 0,
  };
}
// rakibin düz gitmeye devam ederse (x, z) noktasından önce oradan geçip iz bırakıp bırakmayacağı
function crossesRival(world, car, x, z, time) {
  for (const o of world.cars) {
    if (o === car || o.out) continue;
    const k = o.kart, ux = Math.sin(k.heading), uz = Math.cos(k.heading);
    const along = (x - k.x) * ux + (z - k.z) * uz;
    if (along < -2 || along > k.speed * Math.min(time, 1.4) + 2) continue;
    if (Math.abs((x - k.x) * uz - (z - k.z) * ux) < 4.5) return true;
  }
  return false;
}
// from durumundan verilen dönüşle length kadar gidilir; çarpmadan alınan yol ve varılan durum döner
function probe(world, car, from, steer, speed, cfg, length) {
  const v = vehicleOf(car.kart.vehicle);
  const turn = steer * cfg.turnRate * (1 - 0.3 * clamp(speed / cfg.maxSpeed, 0, 1));
  const step = 1.6, margin = v.wallRadius * TRAIL.body + 1.3;
  let { x, z, heading, gone } = from;
  for (let d = step; d <= length; d += step) {
    heading += turn * step / speed;
    x += Math.sin(heading) * step; z += Math.cos(heading) * step;
    gone += step;
    if (Math.hypot(x, z) > radiusAt(world.time + gone / speed) - v.wallRadius - 0.8) return { free: d - step, end: null };
    if (gone > 2 && (trailAt(world, car, x, z, margin) !== null || crossesRival(world, car, x, z, gone / speed))) return { free: d - step, end: null };
  }
  return { free: length, end: { x, z, heading, gone } };
}
// bu dönüşle başlanırsa çarpmadan alınabilecek en uzun yol: yarı yolda yeniden yön seçilebilir
function freeDistance(world, car, steer, cfg, reach) {
  const k = car.kart, speed = Math.max(k.speed, cfg.maxSpeed * 0.7);
  const first = probe(world, car, { x: k.x, z: k.z, heading: k.heading, gone: 0 }, steer, speed, cfg, reach * 0.4);
  if (!first.end) return first.free;
  let best = 0;
  for (const next of [steer, 0, 1, -1]) {
    best = Math.max(best, probe(world, car, first.end, next, speed, cfg, reach * 0.6).free);
    if (best >= reach * 0.6) break;
  }
  return first.free + best;
}
function arenaBotInput(world, car, cfg, dt) {
  const bot = car.bot, k = car.kart;
  bot.goalWait -= dt;
  if (bot.goalWait <= 0) {
    // hedef: bir rakibin önünü kesmek ya da boş bir noktaya gitmek
    const rivals = world.cars.filter(c => c !== car && !c.out);
    const rival = rivals.length && random(world) < 0.25 ? rivals[Math.floor(random(world) * rivals.length)] : null;
    if (rival) {
      bot.goalX = rival.kart.x + Math.sin(rival.kart.heading) * 18;
      bot.goalZ = rival.kart.z + Math.cos(rival.kart.heading) * 18;
    } else {
      const a = random(world) * TAU, r = (0.25 + 0.6 * random(world)) * radiusAt(world.time + 2);     // ortaya yığılmasınlar
      bot.goalX = Math.sin(a) * r; bot.goalZ = Math.cos(a) * r;
    }
    bot.goalWait = 0.8 + random(world) * 1.6;
  }
  bot.wait -= dt;
  if (bot.wait <= 0) {
    bot.wait = bot.react;
    const reach = bot.look * cfg.maxSpeed;
    const want = clamp(angDiff(Math.atan2(bot.goalX - k.x, bot.goalZ - k.z), k.heading) * 1.4, -1, 1);
    let best = -Infinity, straight = 0;
    for (const steer of STEERS) {
      const free = freeDistance(world, car, steer, cfg, reach);
      if (steer === 0) straight = free;
      // açıklık önce gelir; eşitse hedefe yakın olan dönüş
      const score = free / reach * 10 - Math.abs(steer - want) * 0.25 + random(world) * 0.15;
      if (score > best) { best = score; bot.steer = steer; }
    }
    bot.turbo = k.bar > 0.7 || (bot.turbo && k.bar > 0.1);
    if (straight < reach || Math.abs(bot.steer) > 0.4) bot.turbo = false;
  }
  return { throttle: true, brake: false, steer: bot.steer, drift: false, turbo: bot.turbo };
}

// tur bitince kazanan yavaşlayıp durur, duvarın dışına da çıkmaz
function coastToStop(k, radius, dt) {
  Object.assign(k, { speed: k.speed * Math.exp(-3 * dt), boostExtra: 0, bigActive: false, drifting: false });
  const d = Math.hypot(k.x, k.z), limit = radius - vehicleOf(k.vehicle).wallRadius;
  if (d > limit) { k.x *= limit / d; k.z *= limit / d; k.speed = 0; }
}

/* ---------- maç: belli sayıda tur kazanan alır ---------- */
const MATCH = { target: 3 };
const createMatch = world => ({ target: MATCH.target, round: 1, wins: world.cars.map(() => 0), scored: false, champion: null });
// biten turu bir kez işler; berabere turda kimseye yazılmaz
function scoreRound(match, world) {
  if (!world.over || match.scored) return false;
  match.scored = true;
  if (world.winner !== null && ++match.wins[world.winner] >= match.target) match.champion = world.winner;
  return true;
}
function nextRound(match) { match.round++; match.scored = false; }
// sıralama: galibiyet, eşitse son turda daha uzun dayanan
function matchTable(match, world) {
  const lasted = car => car.out ? car.out.time : Infinity;
  return [...world.cars].sort((a, b) => match.wins[b.id] - match.wins[a.id] || (lasted(a) === lasted(b) ? a.id - b.id : lasted(b) > lasted(a) ? 1 : -1))
    .map(car => ({ id: car.id, wins: match.wins[car.id] }));
}

/* ---------- dünya ---------- */
// humans: [{ name, vehicle }]; kalan yerler (toplam count araç) botla dolar
function createArena(humans, count, seed = 1) {
  return createArenaFromRoster(makeRoster(humans, Math.max(0, count - humans.length), seed), seed);
}
// roster: [{ id, name, color, human, vehicle }] (id sırayla 0'dan)
function createArenaFromRoster(roster, seed = 1) {
  const track = createArenaTrack();
  const cars = roster.map(r => ({
    id: r.id, name: r.name, color: r.color, human: r.human, kart: createKartState(track, undefined, r.vehicle),
    bot: null, out: null, trail: [], dist: 0, bits: 0,
  }));
  const world = { arena: true, track, cars, items: null, grid: new Map() };
  resetArena(world, seed);
  return world;
}

function resetArena(world, seed) {
  Object.assign(world, { seed, rng: (Math.abs(Math.floor(seed)) % 2147483646) + 1, time: -countdown(), over: false, winner: null });
  for (let i = 0; i < 3; i++) random(world);
  // başlangıç yerleri her tur başka araca düşer
  const slots = world.cars.map((c, i) => i);
  for (let i = slots.length - 1; i > 0; i--) {
    const j = Math.floor(random(world) * (i + 1));
    [slots[i], slots[j]] = [slots[j], slots[i]];
  }
  world.cars.forEach((car, i) => {
    const a = slots[i] / world.cars.length * TAU;
    const x = Math.sin(a) * ARENA.startRadius, z = Math.cos(a) * ARENA.startRadius;
    const heading = angDiff(a + Math.PI + ARENA.startTurn, 0);
    const k = car.kart;
    Object.assign(k, createKartState(world.track, undefined, k.vehicle));
    Object.assign(k, { x, z, heading, moveDir: heading });
    Object.assign(car, { out: null, trail: [], dist: 0, bits: 0, bot: car.human ? null : createArenaBot(world) });
  });
  buildGrid(world);
}

// sürücüsü ayrılan arabayı bot devralır
function arenaTakeover(world, car) { car.human = false; car.bot = createArenaBot(world); }

// Araçları ve izleri bir adım ilerletir; kimseyi elemez (online istemci tahmini de bunu kullanır).
// inputOf(car): o aracın bu adımdaki girdisi. Gaz kendiliğinden basılıdır, fren yoktur.
function moveArena(world, inputOf, dt, cfg, events) {
  const alive = world.cars.filter(c => !c.out);
  const going = alive.length && alive[0].kart.startClock + dt >= goTime();
  for (const car of alive) {
    const input = going ? { ...inputOf(car), throttle: true, brake: false } : NEUTRAL_INPUT;
    car.bits = encodeInput(input);
    const x = car.kart.x, z = car.kart.z;
    for (const e of stepKart(car.kart, world.over ? NEUTRAL_INPUT : input, dt, world.track, cfg)) events.push({ ...e, car: car.id });
    if (world.over) coastToStop(car.kart, radiusAt(world.time), dt);
    car.dist += Math.hypot(car.kart.x - x, car.kart.z - z);
    if (going && !car.kart.bigActive) car.kart.bar = Math.min(1, car.kart.bar + ARENA.barRefill * dt);
  }
  for (const h of collideKarts(alive.map(c => c.kart), world.track)) {
    events.push({ type: 'bump', car: alive[h.i].id, other: alive[h.j].id, strength: h.strength });
  }
  world.time += dt;
  if (!going) return { alive, going };

  // izler: yeni nokta ekle, ömrü dolanları sil (elenen aracın izi de kendi süresiyle söner)
  const life = trailLife(world.time);
  for (const car of world.cars) {
    if (!car.out) {
      const tail = tailOf(car), last = car.trail[car.trail.length - 1];
      if (!last || Math.hypot(tail.x - last.x, tail.z - last.z) >= TRAIL.spacing) car.trail.push({ ...tail, t: world.time });
    }
    let old = 0;
    while (old < car.trail.length && world.time - car.trail[old].t > life) old++;
    if (old) car.trail.splice(0, old);
  }
  return { alive, going };
}

// inputs: { [arabaId]: girdi } — yalnızca insanlar için
function stepArena(world, inputs, dt, cfg) {
  const events = [];
  const inputOf = car => car.bot ? arenaBotInput(world, car, vehicleCfg(cfg, car.kart.vehicle), dt) : (inputs[car.id] || NEUTRAL_INPUT);
  const { alive, going } = moveArena(world, inputOf, dt, cfg, events);
  if (!going) return events;
  buildGrid(world);
  if (world.over) return events;
  // önce hepsine bakılır, sonra elenir: aynı anda çarpışanlar birlikte gider
  const crashed = alive.map(car => [car, crashOf(world, car)]).filter(([, hit]) => hit);
  for (const [car, hit] of crashed) {
    car.out = { time: world.time, by: hit.by };
    Object.assign(car.kart, { speed: 0, boostExtra: 0, bigActive: false, drifting: false, miniTimer: 0, filling: false });
    events.push({ type: 'out', car: car.id, by: hit.by, x: car.kart.x, z: car.kart.z });
  }
  const left = world.cars.filter(c => !c.out);
  if (left.length <= 1 && world.cars.length > 1) {
    world.over = true;
    world.winner = left[0]?.id ?? null;
    events.push({ type: 'arenaOver', winner: world.winner });
  }
  return events;
}

export { ARENA, TRAIL, MATCH, createMatch, scoreRound, nextRound, matchTable, trailGap, countdown, radiusAt, trailLife, createArenaTrack, createArena, createArenaFromRoster, arenaTakeover, moveArena, resetArena, stepArena, crashOf, buildGrid };
