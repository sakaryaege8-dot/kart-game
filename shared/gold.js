// Altın Avı: maden ocağında yere düşen altınları toplayıp kendi kasana taşırsın. Taşıdığın altın arttıkça yavaşlarsın;
// hızla çarpan biri elindeki altının yarısını yere saçar. Kasaya bırakılan altın güvendedir.
// Süre bitince kasasında en çok altın olan turu alır. Kimse elenmez. Drift ve turbo var (turbo barı kendiliğinden dolar).
// DOM / Three.js yok. Sürüş yarıştaki stepKart'tır.
// Dünya, İz Arenası'nınkiyle aynı biçimdedir (arena: true): maç ve HUD ortak kullanılır.
import {
  START, TAU, clamp, angDiff, goTime, createKartState, stepKart, collideKarts, makeRoster, vehicleOf, vehicleCfg,
  NEUTRAL_INPUT, encodeInput,
} from './sim.js';

const GOLD = {
  half: 46,                // saha kare: duvarlar ±half
  time: 90,                // turun süresi (sn)
  warn: 15,                // son bu kadar saniye: altın yağmuru ve uyarı
  vault: 5.5,              // kasanın yarıçapı: içinden geçen elindeki altını bırakır
  vaultInset: 7,           // kasalar duvardan bu kadar içeride
  reach: 2.6,              // araç merkezi altına bu kadar yaklaşınca alır
  coinEvery: 0.45,         // bu aralıkla bir para düşer
  maxCoins: 45,            // sahada bu kadar altın varken yeni para düşmez
  nuggetEvery: 7,          // bu aralıkla bir külçe (5 altın)
  nugget: 5,
  rainAt: 75, rainCount: 28, rainRadius: 16,   // son saniyelerde ortaya yağan paralar
  slowPer: 0.0075,         // taşınan her altın azami hızı bu oranda düşürür
  maxSlow: 0.32,
  hit: 9,                  // rakibe doğru en az bu hızla çarpan soyar
  share: 0.5,              // çarpılan elindekinin bu kadarını saçar (yukarı yuvarlanır)
  turboShare: 0.7,         // turboyla çarpılınca
  guard: 1.2,              // soyulan bu kadar süre yeniden soyulamaz
  ramWait: 0.3,            // aynı iki araç arasında yeni çarpma için bekleme
  scatterFrom: 3.5, scatterTo: 9,   // saçılan altınlar araçtan bu uzaklıklara düşer
  pickWait: 0.45,          // saçılan altın bu kadar süre alınamaz (soyulan hemen geri toplamasın)
  knock: 0.55,             // çarpılan, çarpanın hızının bu kadarıyla savrulur
  knockDrag: 2.6,
  barRefill: 0.07,
};
const H = GOLD.half;

/* ---------- saha ---------- */
function createGoldTrack() {
  const one = v => Float32Array.of(v);
  return {
    id: 'gold', arena: true, gold: true, theme: 'gold', n: 1,
    px: one(0), pz: one(0), tx: one(0), tz: one(1), nx: one(-1), nz: one(0),
    roadHalf: 1e6, wallDist: 1e6, radius: H,
    query: () => ({ idx: 0, d: 0, nx: -1, nz: 0, tx: 0, tz: 1 }),
    hills: [], ice: [], crossings: [], pads: [],
  };
}
// sekiz kasa: dört köşe ve dört kenarın ortası
const VAULTS = (() => {
  const d = H - GOLD.vaultInset;
  return [[-d, -d], [0, -d], [d, -d], [d, 0], [d, d], [0, d], [-d, d], [-d, 0]].map(([x, z]) => ({ x, z }));
})();
const vaultOf = (world, car) => VAULTS[world.vaults[car.id]];
// taşınan yüke göre yavaşlama oranı
const slowOf = carried => Math.min(GOLD.maxSlow, carried * GOLD.slowPer);
const turboOf = k => k.bigActive || k.boostExtra > 0.12;
const velocityOf = k => ({ x: Math.sin(k.moveDir) * k.speed, z: Math.cos(k.moveDir) * k.speed });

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
  const k = car.kart, limit = H - vehicleOf(k.vehicle).wallRadius;
  let hit = 0;
  for (const side of [-1, 1]) {
    const overX = side * k.x - limit, overZ = side * k.z - limit;
    if (overX > 0) { hit = Math.max(hit, slide(k, -side, 0, overX)); car.kx = 0; }
    if (overZ > 0) { hit = Math.max(hit, slide(k, 0, -side, overZ)); car.kz = 0; }
  }
  if (!quiet && hit > 6) events.push({ type: 'wallHit', car: car.id, strength: hit, x: k.x, z: k.z });
}
function knock(car, dt) {
  const k = car.kart;
  k.x += car.kx * dt; k.z += car.kz * dt;
  const keep = Math.exp(-GOLD.knockDrag * dt);
  car.kx *= keep; car.kz *= keep;
  if (Math.hypot(car.kx, car.kz) < 0.3) car.kx = car.kz = 0;
}

/* ---------- altınlar ---------- */
function random(world) {
  world.rng = (world.rng * 16807) % 2147483647;
  return world.rng / 2147483647;
}
const nearVault = (x, z, pad) => VAULTS.some(v => Math.hypot(v.x - x, v.z - z) < GOLD.vault + pad);
function dropCoin(world, x, z, v = 1, wait = 0) {
  world.coins.push({ id: ++world.coinSeq, x, z, v, wait: world.time + wait });
}
// sahanın rastgele bir yerine (kasaların ve duvarların dibine değil)
function spawnCoin(world, v = 1, cx = 0, cz = 0, radius = H - 5) {
  for (let tries = 0; tries < 12; tries++) {
    const a = random(world) * TAU, r = Math.sqrt(random(world)) * radius;
    const x = clamp(cx + Math.sin(a) * r, -H + 3, H - 3), z = clamp(cz + Math.cos(a) * r, -H + 3, H - 3);
    if (tries < 11 && nearVault(x, z, 3)) continue;
    dropCoin(world, x, z, v);
    return;
  }
}
// çarpılan aracın altınları çevresine saçılır
function scatter(world, car, amount) {
  const k = car.kart;
  car.carried -= amount;
  let left = amount;
  while (left > 0) {
    const v = left >= GOLD.nugget * 2 ? GOLD.nugget : 1;      // çok altın saçılınca bir kısmı külçe olur (sahne kalabalıklaşmasın)
    left -= v;
    const a = random(world) * TAU, r = GOLD.scatterFrom + random(world) * (GOLD.scatterTo - GOLD.scatterFrom);
    dropCoin(world, clamp(k.x + Math.sin(a) * r, -H + 2, H - 2), clamp(k.z + Math.cos(a) * r, -H + 2, H - 2), v, GOLD.pickWait);
  }
}
const sum = list => list.reduce((a, c) => a + c.v, 0);

/* ---------- çarpışma: hızla çarpan soyar ---------- */
// değen araç çiftleri ve birbirine doğru hızları; araçlar itişip ayrılmadan önce ölçülür (moveGold)
function contacts(cars) {
  const hits = [];
  for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
    const a = cars[i], b = cars[j], ka = a.kart, kb = b.kart;
    const dx = kb.x - ka.x, dz = kb.z - ka.z, d = Math.hypot(dx, dz);
    if (d >= vehicleOf(ka.vehicle).radius + vehicleOf(kb.vehicle).radius + 0.15 || d < 1e-4) continue;
    const nx = dx / d, nz = dz / d, pa = velocityOf(ka), pb = velocityOf(kb);
    hits.push({ a, b, nx, nz, sa: Math.max(0, pa.x * nx + pa.z * nz), sb: Math.max(0, -(pb.x * nx + pb.z * nz)), ta: turboOf(ka), tb: turboOf(kb) });
  }
  return hits;
}
function ram(world, events) {
  for (const { a, b, nx, nz, sa, sb, ta, tb } of world.hits) {
    const key = a.id * 64 + b.id;
    if (sa + sb < GOLD.hit * 0.6 || (world.rams.get(key) ?? -1) > world.time) continue;
    world.rams.set(key, world.time + GOLD.ramWait);
    // her biri ötekinin ona doğru hızıyla savrulur; yeterince hızlı çarpılan soyulur
    b.kx += nx * sa * GOLD.knock; b.kz += nz * sa * GOLD.knock;
    a.kx -= nx * sb * GOLD.knock; a.kz -= nz * sb * GOLD.knock;
    for (const [victim, by, speed, turbo] of [[b, a, sa, ta], [a, b, sb, tb]]) {
      if (speed < GOLD.hit || victim.guard > world.time || victim.carried <= 0) continue;
      const lost = Math.ceil(victim.carried * (turbo ? GOLD.turboShare : GOLD.share));
      scatter(world, victim, lost);
      victim.guard = world.time + GOLD.guard;
      victim.robbedBy = by.id;
      events.push({ type: 'rob', car: victim.id, other: by.id, amount: lost, turbo, x: victim.kart.x, z: victim.kart.z });
    }
  }
}

/* ---------- botlar ---------- */
function createGoldBot(world) {
  const skill = random(world);
  return { skill, react: 0.25 + (1 - skill) * 0.25, wait: 0, goalX: 0, goalZ: 0, mode: 'collect', target: -1,
    greed: 7 + Math.floor(random(world) * 10), stuck: 0, backing: 0, backSteer: 0 };
}
function goldBotInput(world, car, cfg, dt) {
  const bot = car.bot, k = car.kart, home = vaultOf(world, car);
  if (bot.backing > 0) {
    bot.backing -= dt;
    return { throttle: false, brake: true, steer: bot.backSteer, drift: false, turbo: false };
  }
  bot.stuck = Math.abs(k.speed) < 3 && k.stunTimer <= 0 ? bot.stuck + dt : 0;
  if (bot.stuck > 0.6) { bot.stuck = 0; bot.backing = 0.55; bot.backSteer = angDiff(Math.atan2(-k.x, -k.z), k.heading) > 0 ? -1 : 1; }
  bot.wait -= dt;
  if (bot.wait <= 0) {
    bot.wait = bot.react;
    const toHome = Math.hypot(home.x - k.x, home.z - k.z), rest = GOLD.time - world.time;
    // yakındaki tehlike: hızla gelen, yükü az bir rakip
    let threat = Infinity;
    for (const o of world.cars) {
      if (o === car || o.carried > 6) continue;
      const d = Math.hypot(o.kart.x - k.x, o.kart.z - k.z);
      if (d < 18 && Math.abs(o.kart.speed) > 12) threat = Math.min(threat, d);
    }
    // eve dönüş: yük tamam, tehlike yakın ya da süre bitiyor
    const late = rest < toHome / 20 + 2.5;
    if (car.carried >= bot.greed || (car.carried >= 4 && threat < 14) || (car.carried > 0 && late)) bot.mode = 'home';
    else if (car.carried === 0) bot.mode = 'collect';
    // saldırı: eli hafifken yüklü bir rakip yakındaysa
    let prey = null, best = 0;
    if (bot.mode === 'collect' && car.carried < 5) for (const o of world.cars) {
      if (o === car || o.carried < 6 || o.guard > world.time) continue;
      const d = Math.hypot(o.kart.x - k.x, o.kart.z - k.z), score = o.carried / (d + 10) * (0.6 + bot.skill);
      if (d < 35 && score > best) { best = score; prey = o; }
    }
    if (bot.mode === 'home') { bot.goalX = home.x; bot.goalZ = home.z; bot.target = -1; }
    else if (prey && best > 0.2) {
      const lead = Math.min(0.6, Math.hypot(prey.kart.x - k.x, prey.kart.z - k.z) / 40), v = velocityOf(prey.kart);
      bot.goalX = prey.kart.x + v.x * lead; bot.goalZ = prey.kart.z + v.z * lead; bot.target = prey.id;
    } else {
      // en değerli yakın altın (önündekiler daha cazip)
      let pick = null, score = -Infinity;
      for (const c of world.coins) {
        const d = Math.hypot(c.x - k.x, c.z - k.z), turn = Math.abs(angDiff(Math.atan2(c.x - k.x, c.z - k.z), k.heading));
        const s = c.v * 6 / (d + 6) - turn * 0.25 + (c.id % 7) * 0.01 * (car.id + 1);
        if (s > score) { score = s; pick = c; }
      }
      if (pick) { bot.goalX = pick.x; bot.goalZ = pick.z; } else { bot.goalX = 0; bot.goalZ = 0; }
      bot.target = -1;
    }
  }
  let goal = Math.atan2(bot.goalX - k.x, bot.goalZ - k.z);
  const ahead = 6, nx = k.x + Math.sin(k.heading) * ahead, nz = k.z + Math.cos(k.heading) * ahead;
  const homeBound = bot.mode === 'home';
  if (!homeBound && (Math.abs(nx) > H - 3 || Math.abs(nz) > H - 3)) goal = Math.atan2(-k.x, -k.z);
  const turn = angDiff(goal, k.heading), steer = clamp(turn * 2.3, -1, 1);
  const dist = Math.hypot(bot.goalX - k.x, bot.goalZ - k.z);
  const brake = Math.abs(turn) > 1.5 && k.speed > 12;
  const aimed = Math.abs(turn) < 0.25;
  const turbo = aimed && k.bar > 0.45 && dist > 12 && (bot.target >= 0 || (homeBound && car.carried >= 6));
  return { throttle: !brake, brake, steer, drift: false, turbo };
}

/* ---------- maç (İz Arenası ile ortak) ---------- */
export { MATCH, createMatch, scoreRound, nextRound, matchTable } from './arena.js';

/* ---------- dünya ---------- */
// İz Arenası görünümü ve ortak HUD bu alanları okur
const freshCar = () => ({ out: null, trail: [], dist: 0, bits: 0, air: 0, tunnel: 0, kx: 0, kz: 0, best: 0,
  carried: 0, banked: 0, guard: 0, robbedBy: null,
  power: null, shield: 0, ghost: 0, giant: 0, jump: 0, broken: false, wasUse: false });

function createGold(humans, count, seed = 1) {
  return createGoldFromRoster(makeRoster(humans, Math.max(0, count - humans.length), seed), seed);
}
function createGoldFromRoster(roster, seed = 1) {
  const track = createGoldTrack();
  const cars = roster.map(r => ({
    id: r.id, name: r.name, color: r.color, human: r.human, kart: createKartState(track, undefined, r.vehicle), bot: null, ...freshCar(),
  }));
  const world = { arena: true, gold: true, track, cars, items: null, grid: new Map(), boxes: [] };
  resetGold(world, seed);
  return world;
}
const countdown = () => START.readySec + goTime();
function resetGold(world, seed) {
  Object.assign(world, { seed, rng: (Math.abs(Math.floor(seed)) % 2147483646) + 1, time: -countdown(), over: false, winner: null,
    coins: [], coinSeq: 0, nextCoin: 0, hits: [], nextNugget: GOLD.nuggetEvery, rained: false, rams: new Map(), vaults: [] });
  for (let i = 0; i < 3; i++) random(world);
  // kasalar her tur başka araca düşer; az araçta aralıklı dağıtılır
  const slots = VAULTS.map((v, i) => i);
  for (let i = slots.length - 1; i > 0; i--) {
    const j = Math.floor(random(world) * (i + 1));
    [slots[i], slots[j]] = [slots[j], slots[i]];
  }
  const step = VAULTS.length / Math.max(1, world.cars.length), first = slots[0];
  world.vaults = world.cars.map((c, i) => world.cars.length >= VAULTS.length ? slots[i] : (first + Math.round(i * step)) % VAULTS.length);
  world.cars.forEach(car => {
    // kendi kasasının önünde, yüzü ortaya dönük
    const v = vaultOf(world, car), d = Math.hypot(v.x, v.z), x = v.x - v.x / d * 8, z = v.z - v.z / d * 8, heading = Math.atan2(-x, -z);
    const k = car.kart;
    Object.assign(k, createKartState(world.track, undefined, k.vehicle));
    Object.assign(k, { x, z, heading, moveDir: heading });
    Object.assign(car, freshCar(), { bot: car.human ? null : createGoldBot(world) });
  });
  // başta sahada bir miktar altın
  for (let i = 0; i < 24; i++) spawnCoin(world);
}
function goldTakeover(world, car) { car.human = false; car.bot = createGoldBot(world); }

// Araçları bir adım ilerletir (online istemci tahmini de bunu kullanır); altın alma, soyma ve kasa burada değil
function moveGold(world, inputOf, dt, cfg, events) {
  const cars = world.cars;
  const going = cars.length && cars[0].kart.startClock + dt >= goTime();
  for (const car of cars) {
    const input = going ? inputOf(car) : NEUTRAL_INPUT;
    car.bits = encodeInput(input);
    // taşıdığı altın arttıkça azami hız (ve turbonun hızı) düşer
    const slow = slowOf(car.carried), own = slow ? { ...cfg, maxSpeed: cfg.maxSpeed * (1 - slow) } : cfg;
    for (const e of stepKart(car.kart, world.over ? NEUTRAL_INPUT : input, dt, world.track, own)) events.push({ ...e, car: car.id });
    if (world.over) Object.assign(car.kart, { speed: car.kart.speed * Math.exp(-3 * dt), boostExtra: 0, bigActive: false, drifting: false });
    knock(car, dt);
    collideWalls(car, events);
    if (going && !car.kart.bigActive) car.kart.bar = Math.min(1, car.kart.bar + GOLD.barRefill * dt);
  }
  world.hits = contacts(cars);
  for (const h of collideKarts(cars.map(c => c.kart), world.track)) {
    events.push({ type: 'bump', car: cars[h.i].id, other: cars[h.j].id, strength: h.strength });
  }
  for (const car of cars) collideWalls(car, [], true);
  world.time += dt;
  return { going };
}

// inputs: { [arabaId]: girdi } — yalnızca insanlar için
function stepGold(world, inputs, dt, cfg) {
  const events = [];
  const inputOf = car => car.bot ? goldBotInput(world, car, vehicleCfg(cfg, car.kart.vehicle), dt) : (inputs[car.id] || NEUTRAL_INPUT);
  const { going } = moveGold(world, inputOf, dt, cfg, events);
  if (!going || world.over) return events;
  ram(world, events);
  // yeni altınlar: paralar sık, külçe arada bir, sonda ortaya yağmur
  if (world.time >= world.nextCoin) {
    world.nextCoin += GOLD.coinEvery;
    if (world.coins.length < GOLD.maxCoins) spawnCoin(world);
  }
  if (world.time >= world.nextNugget) { world.nextNugget += GOLD.nuggetEvery; spawnCoin(world, GOLD.nugget); }
  if (!world.rained && world.time >= GOLD.rainAt) {
    world.rained = true;
    for (let i = 0; i < GOLD.rainCount; i++) spawnCoin(world, 1, 0, 0, GOLD.rainRadius);
    events.push({ type: 'rain' });
  }
  // toplama
  for (const car of world.cars) {
    const k = car.kart;
    for (let i = world.coins.length - 1; i >= 0; i--) {
      const c = world.coins[i];
      if (c.wait > world.time || Math.abs(c.x - k.x) > GOLD.reach || Math.abs(c.z - k.z) > GOLD.reach) continue;
      if (Math.hypot(c.x - k.x, c.z - k.z) > GOLD.reach) continue;
      world.coins.splice(i, 1);
      car.carried += c.v;
      events.push({ type: 'coin', car: car.id, v: c.v, x: c.x, z: c.z });
    }
  }
  // kasa
  for (const car of world.cars) {
    const v = vaultOf(world, car);
    if (car.carried > 0 && Math.hypot(car.kart.x - v.x, car.kart.z - v.z) < GOLD.vault) {
      events.push({ type: 'bank', car: car.id, amount: car.carried, x: v.x, z: v.z });
      car.banked += car.carried;
      car.carried = 0;
    }
    car.best = car.banked;                         // tablo eşitliği: kasası dolu olan üstte
  }
  if (world.time >= GOLD.time) {
    world.over = true;
    const top = Math.max(...world.cars.map(c => c.banked)), leaders = world.cars.filter(c => c.banked === top);
    world.winner = leaders.length === 1 && top > 0 ? leaders[0].id : null;      // eşitlikte kimseye yazılmaz
    events.push({ type: 'arenaOver', winner: world.winner });
  }
  return events;
}

export { GOLD, VAULTS, vaultOf, slowOf, sum as goldSum, createGoldTrack, createGold, createGoldFromRoster, resetGold, goldTakeover, moveGold, stepGold };
