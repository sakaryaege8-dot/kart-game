// Araba Futbolu: duvarlarla çevrili sahada büyük bir topu rakip kaleye sokarsın. W A S D, Space drift, E zıplama, Shift turbo.
// Turbo barı kendiliğinden dolar. Maç iki takım arasında 3 dakikadır; eşitse altın gol.
// DOM / Three.js yok. Sürüş yarıştaki stepKart'tır. Takım 0 (turuncu) +z kalesine, takım 1 (mavi) -z kalesine atar.
import {
  START, clamp, angDiff, goTime, createKartState, stepKart, collideKarts, makeRoster, vehicleOf,
  NEUTRAL_INPUT, encodeInput,
} from './sim.js';

const FOOTBALL = {
  time: 180,                 // maç süresi (sn); santra ve gol kutlaması saymaz
  // saha takımın büyüklüğüne göre: duvarlar x = ±halfW, kale çizgileri z = ±halfL
  fields: { 2: { halfW: 34, halfL: 54 }, 3: { halfW: 40, halfL: 63 }, 4: { halfW: 46, halfL: 72 } },
  corner: 16,                // köşelerin yuvarlaklığı
  wallHeight: 3,             // görünen tahta duvar (top bunun üstünden de çıkamaz)
  goalHalf: 12, goalHeight: 9, goalDepth: 8,
  ball: 2.2,                 // topun yarıçapı
  gravity: 30,
  drag: 0.12,                // havada hız kaybı (1/sn)
  roll: 0.45,                // yerde yuvarlanırken hız kaybı (1/sn)
  ground: 0.5,               // yere çarpınca düşey hızın bu kadarı geri döner
  wall: 0.78,                // duvardan sekme
  maxSpeed: 68,
  kick: 0.45,                // araç vuruşunun esnekliği: 0 top araçla birlikte gider, 1 tam seker
  turboKick: 1.3,            // turboyla vuruş bu kadar sert
  lift: 0.11, maxLift: 5,    // sert vuruş topu biraz havalandırır
  carHeight: 1,              // aracın gövde merkezi yerden bu kadar yukarıda
  jump: 14, jumpGravity: 36, // zıplama: ~2,7 birim yükselir, ~0,8 sn havada
  celebrate: 2.6,            // golden sonra santraya dönmeden önceki süre (sn)
  barRefill: 0.08,
};
const TEAMS = [{ name: 'Turuncu', color: 0xff8a1f }, { name: 'Mavi', color: 0x2f8cff }];
const C = FOOTBALL.corner, G = FOOTBALL.goalHalf;
// araç sayısından takım büyüklüğü; tek başına (botlar gelene dek tek araç) 3'e 3 sahası kullanılır
const teamSize = count => count < 2 ? 3 : clamp(Math.ceil(count / 2), 2, 4);
// botlar açıkken maçtaki araç sayısı: takımlar eşitlenir, en az 2'ye 2
const footballCars = players => clamp(players + players % 2, 4, 8);

const tracks = {};                  // görünüm sahayı kimliğinden tanır: her boy için tek nesne
function createFootballTrack(size = 3) {
  if (tracks[size]) return tracks[size];
  const field = FOOTBALL.fields[size], L = field.halfL;
  const one = v => Float32Array.of(v);
  return tracks[size] = {
    field, id: 'football', arena: true, football: true, theme: 'football', n: 1,
    px: one(0), pz: one(0), tx: one(0), tz: one(1), nx: one(-1), nz: one(0),
    roadHalf: 1e6, wallDist: 1e6, radius: L,
    query: () => ({ idx: 0, d: 0, nx: -1, nz: 0, tx: 0, tz: 1 }),
    hills: [], ice: [], crossings: [], pads: [],
  };
}

/* ---------- saha sınırı ---------- */
// r yarıçaplı cisim sahanın dışına taştıysa içeri alınacak yön (nx, nz) ve derinlik; taşmadıysa null.
// mouth: kale ağzından içeri girebilir mi (yüksekten giden top üst direkten döner)
function outside(field, x, z, r, mouth = true) {
  const W = field.halfW, L = field.halfL;
  const ax = Math.abs(x), az = Math.abs(z), sx = Math.sign(x) || 1, sz = Math.sign(z) || 1;
  const inNet = az > L;
  if (inNet || (mouth && az > L - r && ax <= G - r)) {
    const dx = Math.max(0, ax - (G - r)), dz = Math.max(0, az - (L + FOOTBALL.goalDepth - r));
    const depth = Math.hypot(dx, dz);
    return depth > 0 ? { nx: -sx * dx / depth, nz: -sz * dz / depth, depth } : null;
  }
  const cx = W - C, cz = L - C;
  if (ax > cx && az > cz) {
    const d = Math.hypot(ax - cx, az - cz), over = d - (C - r);
    return over > 0 ? { nx: -sx * (ax - cx) / d, nz: -sz * (az - cz) / d, depth: over } : null;
  }
  const dx = Math.max(0, ax - (W - r)), dz = Math.max(0, az - (L - r));
  const depth = Math.hypot(dx, dz);
  return depth > 0 ? { nx: -sx * dx / depth, nz: -sz * dz / depth, depth } : null;
}

/* ---------- araçlar ---------- */
const velocityOf = k => ({ x: Math.sin(k.moveDir) * k.speed, z: Math.cos(k.moveDir) * k.speed });
function setVelocity(k, vx, vz) {
  const mag = Math.hypot(vx, vz);
  if (mag < 0.3) { k.speed = 0; return; }
  const sg = vx * Math.sin(k.heading) + vz * Math.cos(k.heading) >= 0 ? 1 : -1;
  k.speed = sg * mag; k.moveDir = Math.atan2(sg * vx, sg * vz);
}
function collideWalls(field, car, events, quiet = false) {
  const k = car.kart, hit = outside(field, k.x, k.z, vehicleOf(k.vehicle).wallRadius);
  if (!hit) return;
  k.x += hit.nx * hit.depth; k.z += hit.nz * hit.depth;
  const v = velocityOf(k), vn = v.x * hit.nx + v.z * hit.nz;
  if (vn >= 0) return;
  setVelocity(k, (v.x - vn * hit.nx) * 0.92, (v.z - vn * hit.nz) * 0.92);
  if (!quiet && -vn > 6) events.push({ type: 'wallHit', car: car.id, strength: -vn, x: k.x, z: k.z });
}
function jump(car, pressed, dt, events) {
  const k = car.kart;
  if (pressed && !car.wasJump && car.h <= 0 && k.stunTimer <= 0) { car.vy = FOOTBALL.jump; events.push({ type: 'jump', car: car.id }); }
  car.wasJump = pressed;
  if (car.h > 0 || car.vy > 0) {
    car.h += car.vy * dt;
    car.vy -= FOOTBALL.jumpGravity * dt;
    if (car.h <= 0) { car.h = 0; car.vy = 0; }
  }
  k.y = car.h;
}

/* ---------- top ---------- */
const freshBall = () => ({ x: 0, y: FOOTBALL.ball, z: 0, vx: 0, vy: 0, vz: 0, px: 0, py: FOOTBALL.ball, pz: 0 });
function moveBall(field, ball, dt, events) {
  const R = FOOTBALL.ball;
  ball.px = ball.x; ball.py = ball.y; ball.pz = ball.z;
  ball.vy -= FOOTBALL.gravity * dt;
  const grounded = ball.y <= R + 0.05;
  const keep = Math.exp(-(grounded ? FOOTBALL.roll : FOOTBALL.drag) * dt);
  ball.vx *= keep; ball.vz *= keep;
  ball.x += ball.vx * dt; ball.y += ball.vy * dt; ball.z += ball.vz * dt;
  if (ball.y < R) {
    ball.y = R;
    if (ball.vy < -6) events.push({ type: 'bounce', strength: -ball.vy });
    ball.vy = ball.vy < -3 ? -ball.vy * FOOTBALL.ground : 0;
  }
  // kale içinde üst direk / file tavanı
  if (Math.abs(ball.z) > field.halfL && ball.y > FOOTBALL.goalHeight - R) { ball.y = FOOTBALL.goalHeight - R; ball.vy = Math.min(0, ball.vy); }
  wallBall(field, ball, events);
}
function wallBall(field, ball, events) {
  const hit = outside(field, ball.x, ball.z, FOOTBALL.ball, ball.y + FOOTBALL.ball <= FOOTBALL.goalHeight);
  if (!hit) return;
  ball.x += hit.nx * hit.depth; ball.z += hit.nz * hit.depth;
  const vn = ball.vx * hit.nx + ball.vz * hit.nz;
  if (vn >= 0) return;
  ball.vx -= (1 + FOOTBALL.wall) * vn * hit.nx; ball.vz -= (1 + FOOTBALL.wall) * vn * hit.nz;
  if (-vn > 8) events.push({ type: 'bounce', strength: -vn });
}
// araç - top: araç çok ağır sayılır, top onun hızıyla birlikte normal boyunca fırlar
function kick(world, car, events) {
  const ball = world.ball, k = car.kart, reach = FOOTBALL.ball + vehicleOf(k.vehicle).radius;
  let dx = ball.x - k.x, dy = ball.y - (car.h + FOOTBALL.carHeight), dz = ball.z - k.z;
  const d = Math.hypot(dx, dy, dz);
  if (d >= reach || d < 1e-4) return;
  dx /= d; dy /= d; dz /= d;
  ball.x += dx * (reach - d); ball.y = Math.max(FOOTBALL.ball, ball.y + dy * (reach - d)); ball.z += dz * (reach - d);
  const v = velocityOf(k);
  const vn = (ball.vx - v.x) * dx + (ball.vy - car.vy) * dy + (ball.vz - v.z) * dz;
  if (vn < 0) {
    const turbo = k.bigActive || k.boostExtra > 0.12, power = -(1 + FOOTBALL.kick) * vn * (turbo ? FOOTBALL.turboKick : 1);
    ball.vx += dx * power; ball.vy += dy * power; ball.vz += dz * power;
    if (-vn > 10) ball.vy += Math.min(FOOTBALL.maxLift, -vn * FOOTBALL.lift);
    const speed = Math.hypot(ball.vx, ball.vy, ball.vz);
    if (speed > FOOTBALL.maxSpeed) { const s = FOOTBALL.maxSpeed / speed; ball.vx *= s; ball.vy *= s; ball.vz *= s; }
    if (-vn > 4) {
      k.speed *= 0.94;
      car.touched = world.time;
      events.push({ type: 'kick', car: car.id, strength: -vn, turbo, x: ball.x, z: ball.z });
    }
  }
  // duvarla araç arasına sıkışan top duvarı geçmesin: araç geri itilir
  wallBall(world.field, ball, events);
  const gx = ball.x - k.x, gz = ball.z - k.z, flat = Math.hypot(gx, gz);
  const need = Math.sqrt(Math.max(0, reach * reach - (ball.y - car.h - FOOTBALL.carHeight) ** 2));
  if (flat > 1e-4 && flat < need - 0.05) {
    k.x -= gx / flat * (need - flat); k.z -= gz / flat * (need - flat);
    k.speed *= 0.9;
  }
}

/* ---------- botlar ---------- */
// Takımda topa en yakın olan hücuma gider; bir sonraki topun gerisinde destek bekler, sonuncusu kalesini tutar.
function random(world) {
  world.rng = (world.rng * 16807) % 2147483647;
  return world.rng / 2147483647;
}
function createFootballBot(world) {
  const skill = random(world);
  return { skill, react: 0.1 + (1 - skill) * 0.2, wait: 0, goalX: 0, goalZ: 0, role: 'attack', slow: false, stuck: 0, backing: 0, backSteer: 0 };
}
const dirOf = team => team === 0 ? 1 : -1;            // takımın hücum yönü (z)
function assignRoles(world, team) {
  const ball = world.ball, dir = dirOf(team);
  // topun gerisindeki (kendi kalesi tarafındaki) araç öncelikli; hücumdaki yerini kolay bırakmaz
  const cost = c => Math.hypot(c.kart.x - ball.x, c.kart.z - ball.z) + ((c.kart.z - ball.z) * dir > 2 ? 14 : 0) - (c.bot?.role === 'attack' ? 6 : 0);
  const mates = world.cars.filter(c => c.team === team).sort((a, b) => cost(a) - cost(b));
  mates.forEach((c, i) => { if (c.bot) c.bot.role = i === 0 ? 'attack' : i === mates.length - 1 ? 'keep' : 'support'; });
}
function think(world, car) {
  const bot = car.bot, k = car.kart, ball = world.ball, { halfW, halfL } = world.field, dir = dirOf(car.team);
  assignRoles(world, car.team);
  const far = Math.hypot(ball.x - k.x, ball.z - k.z), lead = clamp(far / 45, 0, 0.9);
  const bx = clamp(ball.x + ball.vx * lead, -halfW + 2, halfW - 2), bz = clamp(ball.z + ball.vz * lead, -halfL + 2, halfL - 2);
  bot.slow = false;
  if (bot.role === 'attack') {
    // rakip kaleden topa çizilen doğrunun devamında dur, sonra topa doğru sür
    let ux = -bx * 0.8, uz = dir * halfL - bz;
    const len = Math.hypot(ux, uz) || 1;
    ux /= len; uz /= len;
    const behind = (k.x - bx) * ux + (k.z - bz) * uz;          // eksi: aracın topun doğru tarafında
    const side = (k.x - bx) * -uz + (k.z - bz) * ux;
    // duvar dibindeki topa dolaşacak yer yoktur: doğrudan üstüne gidip çıkar (kendi kale çizgisinde yanlış taraftaysa hariç)
    const walled = Math.abs(bx) > halfW - 9 || Math.abs(bz) > halfL - 9;
    if (walled && !(behind > 1 && bz * dir < -halfL + 14)) { bot.goalX = bx; bot.goalZ = bz; }
    else if (behind > 1) {                                      // yanlış taraftaysa topun yanından dolaş (kendi kalesine atmasın)
      const s = side >= 0 ? 1 : -1;
      bot.goalX = bx - ux * 7 - uz * s * 9; bot.goalZ = bz - uz * 7 + ux * s * 9;
    } else if (Math.abs(side) > 5 && far > 10) {
      const back = clamp(Math.abs(side) * 0.7, 4, 14);
      bot.goalX = bx - ux * back; bot.goalZ = bz - uz * back;
    } else { bot.goalX = bx + ux * 4; bot.goalZ = bz + uz * 4; }
  } else if (bot.role === 'support') {
    bot.goalX = bx * 0.5 + (car.id % 4 < 2 ? -9 : 9); bot.goalZ = bz - dir * 20; bot.slow = true;
  } else {
    const own = -dir * halfL;
    bot.goalX = clamp(ball.x * 0.35, -G + 2, G - 2); bot.goalZ = own + dir * 6; bot.slow = true;
    if (Math.abs(ball.z - own) < halfL * 0.55) { bot.goalX = bx; bot.goalZ = bz - dir * 2; bot.slow = false; }   // kaleye yaklaşan topu karşıla
  }
  bot.goalX = clamp(bot.goalX, -halfW + 2.5, halfW - 2.5);
  bot.goalZ = clamp(bot.goalZ, -halfL + 2.5, halfL - 2.5);
}
function footballBotInput(world, car, dt) {
  const bot = car.bot, k = car.kart, ball = world.ball;
  if (bot.backing > 0) {
    bot.backing -= dt;
    return { throttle: false, brake: true, steer: bot.backSteer, drift: false, turbo: false, use: false };
  }
  bot.wait -= dt;
  if (bot.wait <= 0) { bot.wait = bot.react; think(world, car); }
  const dx = bot.goalX - k.x, dz = bot.goalZ - k.z, dist = Math.hypot(dx, dz);
  const resting = bot.slow && dist < 5;
  // beklerken yüzünü topa döner
  const goal = resting ? Math.atan2(ball.x - k.x, ball.z - k.z) : Math.atan2(dx, dz);
  const turn = angDiff(goal, k.heading);
  bot.stuck = !resting && Math.abs(k.speed) < 3 && k.stunTimer <= 0 ? bot.stuck + dt : 0;
  if (bot.stuck > 0.6) { bot.stuck = 0; bot.backing = 0.6; bot.backSteer = turn > 0 ? -1 : 1; }
  const brake = (resting && k.speed > 2) || (Math.abs(turn) > 1.4 && k.speed > 14) || (bot.slow && dist < 14 && k.speed > 18);
  const near = Math.hypot(ball.x - k.x, ball.z - k.z);
  const jump = near < 7.5 && ball.y > 4.2 && ball.y < 9 && Math.abs(angDiff(Math.atan2(ball.x - k.x, ball.z - k.z), k.heading)) < 0.6 && bot.skill > 0.3;
  const turbo = !resting && !bot.slow && Math.abs(turn) < 0.22 && dist > 12 && k.bar > 0.55 - bot.skill * 0.05;
  return { throttle: !brake && !resting, brake, steer: clamp(turn * 2.4, -1, 1), drift: false, turbo, use: jump };
}

// top iki araç arasında sıkışıp kaldıysa hücumdaki botlar farklı yönlere geri çekilir
function unjam(world, dt) {
  const ball = world.ball, mark = world.mark;
  if (Math.hypot(ball.x - mark.x, ball.z - mark.z) > 3) { mark.x = ball.x; mark.z = ball.z; mark.time = 0; return; }
  mark.time += dt;
  if (mark.time < 3) return;
  mark.time = 0;
  for (const car of world.cars) {
    if (!car.bot || car.bot.role !== 'attack') continue;
    car.bot.backing = 0.5 + random(world) * 0.7;
    car.bot.backSteer = random(world) < 0.5 ? -1 : 1;
  }
}

/* ---------- dünya ---------- */
const freshCar = () => ({ out: null, trail: [], dist: 0, bits: 0, air: 0, tunnel: 0, best: 0,
  h: 0, vy: 0, wasJump: false, touched: -1, bits: 0,
  power: null, shield: 0, ghost: 0, giant: 0, jump: 0, broken: false, wasUse: false });

function createFootball(humans, count = 1, seed = 1) {
  return createFootballFromRoster(makeRoster(humans, Math.max(0, count - humans.length), seed), seed);
}
function createFootballFromRoster(roster, seed = 1) {
  const track = createFootballTrack(teamSize(roster.length));
  const cars = roster.map((r, i) => ({
    id: r.id, name: r.name, team: i % 2, color: TEAMS[i % 2].color, human: r.human,
    kart: createKartState(track, undefined, r.vehicle), bot: null, ...freshCar(),
  }));
  const world = { arena: true, football: true, track, field: track.field, cars, items: null, grid: new Map(), boxes: [] };
  resetFootball(world, seed);
  return world;
}
const countdown = () => START.readySec + goTime();
// santra: herkes kendi yarısına, top ortaya
function kickoff(world) {
  Object.assign(world, { time: -countdown(), ball: freshBall(), celebrate: 0, mark: { x: 0, z: 0, time: 0 } });
  const taken = [0, 0];
  for (const car of world.cars) {
    const n = taken[car.team]++, side = car.team === 0 ? -1 : 1;
    const x = [0, -18, 18, -32][n % 4], z = side * world.field.halfL * (n === 0 ? 0.38 : 0.6), heading = car.team === 0 ? 0 : Math.PI;
    Object.assign(car.kart, createKartState(world.track, undefined, car.kart.vehicle));
    Object.assign(car.kart, { x, z, heading, moveDir: heading });
    Object.assign(car, freshCar());
  }
}
function resetFootball(world, seed) {
  Object.assign(world, { seed, rng: (Math.abs(Math.floor(seed)) % 2147483646) + 1, over: false, winner: null, score: [0, 0], lastGoal: null, clock: FOOTBALL.time, golden: false });
  for (let i = 0; i < 3; i++) random(world);
  for (const car of world.cars) car.bot = car.human ? null : createFootballBot(world);
  kickoff(world);
}
function footballTakeover(world, car) { car.human = false; car.bot = createFootballBot(world); }

// Araçları ve topu bir adım ilerletir (online istemci tahmini de bunu kullanır); gol, süre ve maç sonu burada değil
function moveFootball(world, inputOf, dt, cfg, events) {
  const cars = world.cars;
  const going = cars.length && cars[0].kart.startClock + dt >= goTime();
  for (const car of cars) {
    const input = going && !world.over ? inputOf(car) : NEUTRAL_INPUT;
    car.bits = encodeInput(input);
    // drift yarıştaki gibi; zıplama "kullan" tuşudur (E)
    for (const e of stepKart(car.kart, input, dt, world.track, cfg)) events.push({ ...e, car: car.id });
    if (world.over) Object.assign(car.kart, { speed: car.kart.speed * Math.exp(-3 * dt), boostExtra: 0, bigActive: false });
    jump(car, !!input.use, dt, events);
    collideWalls(world.field, car, events);
    if (going && !car.kart.bigActive) car.kart.bar = Math.min(1, car.kart.bar + FOOTBALL.barRefill * dt);
  }
  for (const h of collideKarts(cars.map(c => c.kart), world.track)) {
    events.push({ type: 'bump', car: cars[h.i].id, other: cars[h.j].id, strength: h.strength });
  }
  for (const car of cars) collideWalls(world.field, car, [], true);
  world.time += dt;
  if (going) {
    moveBall(world.field, world.ball, dt, events);
    for (const car of cars) kick(world, car, events);
  }
  return { going };
}

// inputs: { [arabaId]: girdi } — yalnızca insanlar için
function stepFootball(world, inputs, dt, cfg) {
  const events = [];
  const inputOf = car => car.bot ? footballBotInput(world, car, dt) : (inputs[car.id] || NEUTRAL_INPUT);
  const { going } = moveFootball(world, inputOf, dt, cfg, events);
  if (!going) return events;
  unjam(world, dt);
  if (world.over) return events;
  if (world.celebrate > 0) {
    world.celebrate -= dt;
    if (world.celebrate <= 0) kickoff(world);
    return events;
  }
  if (Math.abs(world.ball.z) > world.field.halfL + FOOTBALL.ball * 0.6) {
    const team = world.ball.z > 0 ? 0 : 1;
    world.score[team]++;
    world.lastGoal = team;
    events.push({ type: 'goal', team, x: world.ball.x, z: world.ball.z });
    if (world.golden) finish(world, team, events);      // altın gol maçı bitirir
    else world.celebrate = FOOTBALL.celebrate;
    return events;
  }
  if (world.golden) return events;
  world.clock = Math.max(0, world.clock - dt);
  if (world.clock > 0) return events;
  const [a, b] = world.score;
  if (a !== b) finish(world, a > b ? 0 : 1, events);
  else {
    world.golden = true;
    kickoff(world);
    events.push({ type: 'golden' });
  }
  return events;
}
// winner: kazanan takım
function finish(world, team, events) {
  world.over = true;
  world.winner = team;
  events.push({ type: 'fullTime', winner: team });
}

export { FOOTBALL, TEAMS, teamSize, footballCars, outside, createFootballTrack, createFootball, createFootballFromRoster, resetFootball, footballTakeover, kickoff, moveFootball, stepFootball };
