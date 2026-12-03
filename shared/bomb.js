// Bomba Parkı: bombayı çarparak başkasına verirsin; süre bitince bomba kimdeysen o elenir. Sona kalan turu alır.
// DOM / Three.js yok. Sürüş yarıştaki stepKart'tır; saha (Lunapark) engelleri, rampalar, tünel ve dönen parçalar burada.
// Dünya, İz Arenası'nınkiyle aynı biçimdedir (arena: true): maç, izleme ve HUD ortak kullanılır.
import {
  START, TAU, clamp, angDiff, goTime, createKartState, stepKart, collideKarts, makeRoster, vehicleOf, vehicleCfg,
  NEUTRAL_INPUT, encodeInput, MECH,
} from './sim.js';

const BOMB = {
  fuse: 15,                // ilk bombanın süresi (sn); el değiştirince sıfırlanmaz
  fuseStep: 1, minFuse: 8, // her patlamada bu kadar kısalır, en az minFuse
  gap: 2,                  // patlamadan sonra yeni bomba bu kadar sonra gelir
  noReturn: 1,             // bombayı veren bu kadar süre geri alamaz
  reach: 0.5,              // iki aracın gövdeleri arasında bu kadar boşluk kalınca bile geçer
  speed: 1.2,              // bombalı aracın azami hız çarpanı
  twoFrom: 6,              // bu kadar ya da daha çok araç kalınca sahada iki bomba olur
  blast: 11, push: 22,     // patlamanın yakındakileri ittiği alan ve güç
  barRefill: 0.05,         // turbo barı kendiliğinden yavaşça dolar
  holderRefill: 0.2,       // bombalıda daha hızlı dolar
};

/* ---------- saha: Lunapark ---------- */
// Simetrik değil; her köşe başka bir bölge: ortada dönen atlıkarınca, kuzeybatıda çarpışan araba pisti,
// doğuda tezgah sokakları, güneybatıda dönen platform (şans çarkı), iki yanda korku tüneli kapıları.
const R = 90;                                    // dış duvarın yarıçapı
const RAD = Math.PI / 180;
const polar = (deg, r) => ({ x: Math.sin(deg * RAD) * r, z: Math.cos(deg * RAD) * r });
// dikdörtgen engel: (x, z) merkez, deg uzun kenarın yönü (0 = +z), hw / hd yarı uzunluk / yarı kalınlık
const box = (x, z, hw, hd, deg, extra = {}) => ({ type: 'box', x, z, hw, hd, ux: Math.sin(deg * RAD), uz: Math.cos(deg * RAD), tall: true, kind: 'block', ...extra });
const post = (p, r, extra = {}) => ({ type: 'circle', x: p.x, z: p.z, r, tall: true, kind: 'post', ...extra });

// çarpışan araba pisti: iki kısa kenarında birer giriş olan kapalı alan; içinde çarpan seker
const BUMPER = { at: polar(315, 55), deg: 45, half: 14, width: 9, gap: 3, thick: 0.7 };
function bumperArena() {
  const B = BUMPER, u = { x: Math.sin(B.deg * RAD), z: Math.cos(B.deg * RAD) }, v = { x: u.z, z: -u.x };
  const at = (du, dv) => ({ x: B.at.x + u.x * du + v.x * dv, z: B.at.z + u.z * du + v.z * dv });
  const bouncy = { bounce: true, kind: 'bumper' };
  const list = [];
  for (const side of [-1, 1]) {
    const p = at(0, side * B.width);
    list.push(box(p.x, p.z, B.half, B.thick, B.deg, bouncy));                        // uzun kenarlar
    for (const piece of [-1, 1]) {                                                     // girişli kısa kenarlar
      const len = (B.width - B.gap) / 2, q = at(side * B.half, piece * (B.gap + len));
      list.push(box(q.x, q.z, len + B.thick, B.thick, B.deg + 90, bouncy));
    }
    list.push(post(at(side * 6, 0), 1.6, bouncy));                                   // içteki tampon direkleri
  }
  return list;
}
// tezgah sokakları: üç sıra tezgah, aralarında zikzak dar yollar
const STALLS = [[40, [-18, -6, 10]], [52, [-12, 4, 18]], [64, [-20, -4, 12]]]
  .flatMap(([x, zs]) => zs.map(z => box(x, z, 4, 2.5, 0, { kind: 'stall' })));

const PARK = {
  radius: R,
  obstacles: [
    { type: 'circle', x: 0, z: 0, r: 8, tall: true, kind: 'carousel' },           // atlıkarıncanın gövdesi
    ...bumperArena(),
    ...STALLS,
    ...[polar(35, 45), polar(55, 62), polar(28, 71), polar(62, 40)].map(p => post(p, 1.8, { kind: 'balloon' })),
    // alçak çitler (rampadan üstünden atlanır)
    ...[[0, 64, 7], [140, 66, 6], [180, 62, 7]].map(([deg, r, hw]) => { const p = polar(deg, r); return box(p.x, p.z, hw, 0.8, deg + 90, { tall: false, kind: 'low' }); }),
  ],
  // atlıkarınca: göbekten dışarı uzanan, dönen kollar (konumları yalnızca tur saatine bağlı)
  carousel: { arms: 3, from: 8.5, to: 21, thick: 0.6, spin: 0.55 },
  // rampalar: çitin iki yanında, ona doğru bakar
  ramps: [[0, 64], [140, 66], [180, 62]].flatMap(([deg, r]) => [
    { ...polar(deg, r - 10), deg },                // içeriden dışarı
    { ...polar(deg, r + 10), deg: deg + 180 },     // dışarıdan içeri
  ]).map(r => ({ x: r.x, z: r.z, tx: Math.sin(r.deg * RAD), tz: Math.cos(r.deg * RAD) })),
  ramp: { half: 3, width: 3, minSpeed: 9, air: 0.75, height: 4.5 },
  // dönen platform: üstündeki aracı kendisiyle birlikte çevirir
  spinner: { ...polar(225, 47), r: 7, spin: 1.3 },
  // korku tüneli: bir kapıdan giren kısa bir süre görünmez, ötekinden içeri bakarak çıkar
  tunnels: [polar(110, 84.5), polar(250, 84.5)],
  tunnel: { radius: 3.4, hide: 0.9, out: 5, exitSpeed: 16, wait: 2 },
  // hız pedleri (sim.js biçimi: stepKart üstünden geçeni kendisi hızlandırır)
  pads: [[20, 30, 90], [200, 30, 90], [270, 66, 90], [90, 30, -90]].map(([deg, r, turn]) => {
    const p = polar(deg, r), a = (deg + turn) * RAD;
    return { x: p.x, z: p.z, tx: Math.sin(a), tz: Math.cos(a) };
  }),
  start: { radius: 82, angles: [15, 55, 78, 160, 195, 212, 290, 335] },   // tünel kapılarından (110°, 250°) uzakta
};
// atlıkarıncanın kolları o anda nerede
function armsAt(time) {
  const C = PARK.carousel, mid = (C.from + C.to) / 2, half = (C.to - C.from) / 2;
  return Array.from({ length: C.arms }, (_, i) => {
    const a = time * C.spin + i * TAU / C.arms, ux = Math.sin(a), uz = Math.cos(a);
    return { type: 'box', x: ux * mid, z: uz * mid, hw: half, hd: C.thick, ux, uz, tall: true, kind: 'arm', angle: a };
  });
}
const solidsAt = time => PARK.obstacles.concat(armsAt(Math.max(0, time)));   // geri sayımda kollar durur

// stepKart'ın beklediği pist: kenarı olmayan düz zemin (duvar ve engeller burada işlenir)
function createBombTrack() {
  const one = v => Float32Array.of(v);
  return {
    id: 'bomb', arena: true, bomb: true, theme: 'bomb', n: 1,
    px: one(0), pz: one(0), tx: one(0), tz: one(1), nx: one(-1), nz: one(0),
    roadHalf: 1e6, wallDist: 1e6, radius: R,
    query: () => ({ idx: 0, d: 0, nx: -1, nz: 0, tx: 0, tz: 1 }),
    hills: [], ice: [], crossings: [], pads: PARK.pads,
  };
}

/* ---------- engel geometrisi ---------- */
// (x, z) noktası engelin margin kadar içindeyse dışarı itme yönü ve miktarı, değilse null
function pushOut(o, x, z, margin) {
  if (o.type === 'circle') {
    const dx = x - o.x, dz = z - o.z, d = Math.hypot(dx, dz), min = o.r + margin;
    if (d >= min) return null;
    return d < 1e-4 ? { nx: 1, nz: 0, depth: min } : { nx: dx / d, nz: dz / d, depth: min - d };
  }
  const dx = x - o.x, dz = z - o.z;
  const u = dx * o.ux + dz * o.uz, v = dx * o.uz - dz * o.ux;          // uzun kenar boyunca / ona dik
  const cu = clamp(u, -o.hw, o.hw), cv = clamp(v, -o.hd, o.hd);
  const eu = u - cu, ev = v - cv, d = Math.hypot(eu, ev);
  if (d > 0) {
    if (d >= margin) return null;
    const nu = eu / d, nv = ev / d;
    return { nx: nu * o.ux + nv * o.uz, nz: nu * o.uz - nv * o.ux, depth: margin - d };
  }
  // merkez kutunun içinde: en yakın kenardan çıkar
  const su = o.hw - Math.abs(u), sv = o.hd - Math.abs(v);
  if (su < sv) { const s = Math.sign(u) || 1; return { nx: s * o.ux, nz: s * o.uz, depth: su + margin }; }
  const s = Math.sign(v) || 1;
  return { nx: s * o.uz, nz: -s * o.ux, depth: sv + margin };
}
// nokta bir engele ya da dış duvara margin kadar yakın mı (botların yol taraması)
function blockedAt(x, z, margin, air = false, time = 0) {
  if (Math.hypot(x, z) > R - margin) return true;
  for (const o of solidsAt(time)) if ((o.tall || !air) && pushOut(o, x, z, margin)) return true;
  return false;
}

// araç bir engele girdiyse dışarı itilir; duvara dik hız yok olur, boyunca kayar (yapışmaz)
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
  setVelocity(k, (vx - vn * nx) * 0.92, (vz - vn * nz) * 0.92);
  return -vn;
}
// çarpışan araba pistinde duvara dik hız yön değiştirir (seker)
function bounce(k, nx, nz, depth) {
  k.x += nx * depth; k.z += nz * depth;
  const vx = Math.sin(k.moveDir) * k.speed, vz = Math.cos(k.moveDir) * k.speed;
  const vn = vx * nx + vz * nz;
  if (vn >= 0) return 0;
  const kick = (1 + BOUNCE_BACK) * vn;
  setVelocity(k, vx - kick * nx, vz - kick * nz);
  return -vn;
}
const BOUNCE_BACK = 0.8;
function collideWorld(world, car, events) {
  const k = car.kart, margin = vehicleOf(k.vehicle).wallRadius, air = car.air > 0;
  let hit = 0, boing = 0;
  for (const o of solidsAt(world.time)) {
    if (air && !o.tall) continue;
    const p = pushOut(o, k.x, k.z, margin);
    if (!p) continue;
    if (o.bounce) boing = Math.max(boing, bounce(k, p.nx, p.nz, p.depth));
    else hit = Math.max(hit, slide(k, p.nx, p.nz, p.depth));
  }
  if (boing > 3) events.push({ type: 'boing', car: car.id, strength: boing, x: k.x, z: k.z });
  const d = Math.hypot(k.x, k.z), limit = R - margin;
  if (d > limit) hit = Math.max(hit, slide(k, -k.x / d, -k.z / d, d - limit));
  if (hit > 6) events.push({ type: 'wallHit', car: car.id, strength: hit });
}

// rampa: üstünden ileri yönde hızla geçen havalanır
function stepRamps(car, events) {
  const k = car.kart, P = PARK.ramp;
  if (car.air > 0 || k.speed < P.minSpeed) return;
  for (const r of PARK.ramps) {
    const dx = k.x - r.x, dz = k.z - r.z;
    if (Math.abs(dx * r.tx + dz * r.tz) > P.half || Math.abs(dx * r.tz - dz * r.tx) > P.width) continue;
    if (Math.sin(k.moveDir) * r.tx + Math.cos(k.moveDir) * r.tz < 0.5) continue;        // ters yönden ya da yandan değil
    car.air = P.air;
    events.push({ type: 'ramp', car: car.id, x: k.x, z: k.z });
    return;
  }
}
// korku tüneli: kapıya giren araç kısa bir süre görünmez (tünelin içinde), sonra öteki kapıdan çıkar
function stepTunnels(world, car, events) {
  const k = car.kart, T = PARK.tunnel;
  if (car.tunnel > 0 || world.time < car.tunnelWait || car.air > 0 || Math.abs(k.speed) < 2) return;
  PARK.tunnels.forEach((door, i) => {
    if (car.tunnel > 0 || Math.hypot(k.x - door.x, k.z - door.z) > T.radius) return;
    car.tunnel = T.hide; car.tunnelTo = 1 - i;
    events.push({ type: 'tunnelIn', car: car.id, x: door.x, z: door.z });
  });
}
function leaveTunnel(world, car, events) {
  const k = car.kart, T = PARK.tunnel, door = PARK.tunnels[car.tunnelTo], d = Math.hypot(door.x, door.z);
  const heading = Math.atan2(-door.x, -door.z);
  Object.assign(k, { x: door.x - door.x / d * T.out, z: door.z - door.z / d * T.out, heading, moveDir: heading,
    speed: Math.max(Math.abs(k.speed), T.exitSpeed), drifting: false });
  k.teleportSeq++;
  car.tunnelWait = world.time + T.wait;
  events.push({ type: 'tunnelOut', car: car.id, x: k.x, z: k.z });
}
// dönen platform: üstündeki araç platformla birlikte döner (konumu da yönü de)
function stepSpinner(car, dt) {
  const k = car.kart, S = PARK.spinner;
  if (car.air > 0) return;
  const dx = k.x - S.x, dz = k.z - S.z;
  if (dx * dx + dz * dz > S.r * S.r) return;
  const a = S.spin * dt, c = Math.cos(a), s = Math.sin(a);
  k.x = S.x + dx * c + dz * s; k.z = S.z - dx * s + dz * c;
  k.heading += a; k.moveDir += a;
}
// araç şu an oyunda görünür ve dokunulabilir mi (tüneldeki ya da elenen değil)
const present = car => !car.out && !(car.tunnel > 0);

/* ---------- bombalar ---------- */
const bombOf = (world, car) => world.bombs.find(b => b.holder === car.id) || null;
const fuseNow = world => Math.max(BOMB.minFuse, BOMB.fuse - BOMB.fuseStep * world.blasts);
function giveBomb(world, alive, events) {
  const free = alive.filter(c => !bombOf(world, c));
  if (!free.length) return;
  // öteki bombanın sahibinden uzak birine düşsün (ikisi aynı yerde patlamasın)
  const holders = world.bombs.map(b => world.cars[b.holder]);
  const far = holders.length ? free.filter(c => holders.every(h => Math.hypot(h.kart.x - c.kart.x, h.kart.z - c.kart.z) > 30)) : free;
  const pool = far.length ? far : free;
  const car = pool[Math.floor(random(world) * pool.length)];
  const bomb = { id: ++world.bombSeq, holder: car.id, from: null, fromUntil: 0, explodeAt: world.time + fuseNow(world), passes: 0 };
  world.bombs.push(bomb);
  events.push({ type: 'bombNew', car: car.id, bomb: bomb.id, x: car.kart.x, z: car.kart.z });
}
// bombalı araç bir başkasına değerse bomba ona geçer; veren kısa bir hız alır
function passBombs(world, alive, events) {
  for (const bomb of world.bombs) {
    const holder = world.cars[bomb.holder];
    if (holder.air > 0 || !present(holder)) continue;
    const hv = vehicleOf(holder.kart.vehicle);
    for (const other of alive) {
      if (other === holder || other.air > 0 || !present(other) || bombOf(world, other)) continue;
      if (other.id === bomb.from && world.time < bomb.fromUntil) continue;
      const reach = hv.radius + vehicleOf(other.kart.vehicle).radius + BOMB.reach;
      if (Math.hypot(other.kart.x - holder.kart.x, other.kart.z - holder.kart.z) > reach) continue;
      Object.assign(bomb, { holder: other.id, from: holder.id, fromUntil: world.time + BOMB.noReturn, passes: bomb.passes + 1 });
      world.given[holder.id]++;                                    // tur sonu tablosu için
      holder.kart.padTimer = MECH.pad.duration;                    // kaçabilsin diye kısa bir hız
      events.push({ type: 'pass', car: other.id, from: holder.id, bomb: bomb.id, x: other.kart.x, z: other.kart.z });
      break;
    }
  }
}
function explode(world, bomb, events) {
  const car = world.cars[bomb.holder], k = car.kart;
  world.bombs = world.bombs.filter(b => b !== bomb);
  world.blasts++;
  world.nextBomb = world.time + BOMB.gap;
  car.out = { time: world.time, by: 'bomb' };
  car.air = 0; car.tunnel = 0; k.y = 0;
  Object.assign(k, { speed: 0, boostExtra: 0, bigActive: false, drifting: false, miniTimer: 0, filling: false, padTimer: 0 });
  events.push({ type: 'boom', car: car.id, x: k.x, z: k.z });
  events.push({ type: 'out', car: car.id, by: 'bomb', x: k.x, z: k.z });
  // yakındakiler patlamayla savrulur
  for (const other of world.cars) {
    if (!present(other)) continue;
    const o = other.kart, dx = o.x - k.x, dz = o.z - k.z, d = Math.hypot(dx, dz);
    if (d > BOMB.blast || d < 1e-3) continue;
    const power = BOMB.push * (1 - d / BOMB.blast);
    setVelocity(o, Math.sin(o.moveDir) * o.speed + dx / d * power, Math.cos(o.moveDir) * o.speed + dz / d * power);
    events.push({ type: 'blasted', car: other.id, strength: power });
  }
}
function stepBombs(world, alive, events) {
  passBombs(world, alive, events);
  for (const bomb of [...world.bombs]) if (world.time >= bomb.explodeAt) explode(world, bomb, events);
  const left = world.cars.filter(c => !c.out);
  const wanted = left.length < 2 ? 0 : left.length >= BOMB.twoFrom ? 2 : 1;
  while (world.bombs.length < wanted && world.time >= world.nextBomb) {
    const before = world.bombs.length;
    giveBomb(world, left, events);
    if (world.bombs.length === before) break;
  }
}

/* ---------- botlar ---------- */
function random(world) {
  world.rng = (world.rng * 16807) % 2147483647;
  return world.rng / 2147483647;
}
function createBombBot(world) {
  const skill = random(world);
  return {
    skill,
    react: 0.12 - skill * 0.07,       // karar aralığı
    lead: 0.3 + skill * 0.7,          // kovalarken rakibin ne kadar ilerisine nişan alır (sn)
    wait: 0, angle: 0, turbo: false, goalX: 0, goalZ: 0, goalWait: 0, stuck: 0, backing: 0, backSteer: 0,
  };
}
// a yönünde düz gidildiğinde çarpmadan alınabilecek yol. touching: aracın şu an dayandığı engeller (normalleriyle):
// onlara doğru giden yön kapalı, onlardan uzaklaşan ya da boylarınca kayan yön ilk birkaç adımda açık sayılır
function freeAlong(solids, x, z, a, length, margin, touching) {
  const ux = Math.sin(a), uz = Math.cos(a);
  for (const t of touching) if (ux * t.nx + uz * t.nz < -0.15) return 0;
  for (let d = 2; d <= length; d += 2) {
    const px = x + ux * d, pz = z + uz * d;
    if (Math.hypot(px, pz) > R - margin && !(d <= 6 && touching.some(t => t.o === null))) return d - 2;
    for (const o of solids) if (pushOut(o, px, pz, margin) && !(d <= 6 && touching.some(t => t.o === o))) return d - 2;
  }
  return length;
}
function touchingOf(solids, k, margin) {
  const list = [];
  for (const o of solids) { const p = pushOut(o, k.x, k.z, margin); if (p) list.push({ o, nx: p.nx, nz: p.nz }); }
  const d = Math.hypot(k.x, k.z);
  if (d > R - margin) list.push({ o: null, nx: -k.x / d, nz: -k.z / d });
  return list;
}
const DIRS = Array.from({ length: 20 }, (_, i) => i / 20 * TAU);
function bombBotInput(world, car, cfg, dt) {
  const bot = car.bot, k = car.kart, v = vehicleOf(k.vehicle);
  // takılınca geri geri çıkar
  if (bot.backing > 0) {
    bot.backing -= dt;
    return { throttle: false, brake: true, steer: bot.backSteer, drift: false, turbo: false };
  }
  bot.stuck = Math.abs(k.speed) < 2.5 && car.air <= 0 ? bot.stuck + dt : 0;
  if (bot.stuck > 0.7) { bot.stuck = 0; bot.backing = 0.7; bot.backSteer = random(world) < 0.5 ? 1 : -1; }

  const mine = bombOf(world, car);
  const rivals = world.cars.filter(c => c !== car && present(c));
  bot.wait -= dt;
  if (bot.wait <= 0 && rivals.length) {
    bot.wait = bot.react;
    const margin = v.wallRadius + 1.4, look = 26, solids = solidsAt(world.time);
    const touching = touchingOf(solids, k, margin);
    let best = -Infinity, chase = null;
    if (mine) {
      // en yakın alınabilir rakibi kovalar; gideceği yere nişan alır
      let near = Infinity;
      for (const c of rivals) {
        if (bombOf(world, c) || (c.id === mine.from && world.time < mine.fromUntil)) continue;
        const d = Math.hypot(c.kart.x - k.x, c.kart.z - k.z);
        if (d < near) { near = d; chase = c; }
      }
      if (chase) {
        const t = Math.min(near / Math.max(cfg.maxSpeed, 1), 1.2) * bot.lead, o = chase.kart;
        bot.goalX = o.x + Math.sin(o.moveDir) * o.speed * t; bot.goalZ = o.z + Math.cos(o.moveDir) * o.speed * t;
      }
    }
    // kaçarken: en yakın bombalı tehlikedir
    let threat = null, threatD = Infinity;
    const notice = 28 + bot.skill * 20;          // tehlikeyi bu kadar yakından fark eder
    if (!mine) for (const b of world.bombs) {
      const h = world.cars[b.holder];
      if (!present(h)) continue;                 // tüneldeki görünmez
      const d = Math.hypot(h.kart.x - k.x, h.kart.z - k.z);
      if (d < threatD) { threatD = d; threat = h; }
    }
    if (!chase && (!threat || threatD > notice)) {
      // tehlike uzakken sahada dolaşır
      bot.goalWait -= bot.react;
      if (bot.goalWait <= 0) {
        const a = random(world) * TAU, r = 20 + random(world) * 55;
        bot.goalX = Math.sin(a) * r; bot.goalZ = Math.cos(a) * r; bot.goalWait = 1.5 + random(world) * 2;
      }
    }
    const goalA = Math.atan2(bot.goalX - k.x, bot.goalZ - k.z), goalD = Math.hypot(bot.goalX - k.x, bot.goalZ - k.z);
    for (const a of DIRS.map(a => a + k.heading)) {
      const free = freeAlong(solids, k.x, k.z, a, look, margin, touching);
      const ex = k.x + Math.sin(a) * Math.min(free, 14), ez = k.z + Math.cos(a) * Math.min(free, 14);
      let score = free / look * 3 - Math.abs(angDiff(a, k.heading)) * 0.7;
      if (free < 6) score -= 4;
      if (threat && threatD <= notice) {
        // tehlikeden uzaklaşan, arada engel bırakan yön
        const t = threat.kart;
        score += Math.hypot(ex - t.x, ez - t.z) / (threatD + 14) * 5;
        if (threatD < 26 && Math.cos(angDiff(a, Math.atan2(t.x - k.x, t.z - k.z))) > 0.6) score -= 5;
        if (Math.hypot(ex, ez) > R - 12) score -= 1.5;             // duvar dibine sıkışmasın
        for (const p of PARK.tunnels) {                            // yakın tehlikede tünel iyi kaçış yoludur
          const pd = Math.hypot(p.x - k.x, p.z - k.z);
          if (threatD < 22 && pd < 30 && Math.abs(angDiff(a, Math.atan2(p.x - k.x, p.z - k.z))) < 0.2) score += 2.5;
        }
      } else {
        score -= Math.abs(angDiff(a, goalA)) * (mine ? 3 : 1.4);
        if (mine) score -= Math.max(0, Math.min(goalD, 20) - free) / 20 * 6;   // hedefle arasında engel varsa dolaşır
      }
      score += random(world) * 0.2;
      if (score > best) { best = score; bot.angle = a; }
    }
    const aim = Math.abs(angDiff(bot.angle, k.heading));
    bot.turbo = k.bar > 0.3 && aim < 0.25 && (
      (chase && Math.hypot(bot.goalX - k.x, bot.goalZ - k.z) < 40)
      || (threat && threatD < 14));
  }
  const turn = angDiff(bot.angle, k.heading), steer = clamp(turn * 2, -1, 1);
  // keskin dönüşte yavaşlar: dönüş yayı daralır
  const sharp = Math.abs(turn) > 1.3 && k.speed > 13;
  return { throttle: !sharp, brake: sharp, steer, drift: false, turbo: bot.turbo && !sharp };
}

/* ---------- maç (İz Arenası ile ortak) ---------- */
export { MATCH, createMatch, scoreRound, nextRound, matchTable } from './arena.js';

/* ---------- dünya ---------- */
const freshCar = () => ({ out: null, trail: [], dist: 0, bits: 0, air: 0, tunnel: 0, tunnelTo: 0, tunnelWait: 0,
  power: null, shield: 0, ghost: 0, giant: 0, jump: 0, broken: false, wasUse: false });   // İz Arenası görünümü bunları okur

function createBomb(humans, count, seed = 1) {
  return createBombFromRoster(makeRoster(humans, Math.max(0, count - humans.length), seed), seed);
}
function createBombFromRoster(roster, seed = 1) {
  const track = createBombTrack();
  const cars = roster.map(r => ({
    id: r.id, name: r.name, color: r.color, human: r.human, kart: createKartState(track, undefined, r.vehicle), bot: null, ...freshCar(),
  }));
  const world = { arena: true, bomb: true, track, cars, items: null, grid: new Map(), boxes: [] };
  resetBomb(world, seed);
  return world;
}
const countdown = () => START.readySec + goTime();
function resetBomb(world, seed) {
  Object.assign(world, { seed, rng: (Math.abs(Math.floor(seed)) % 2147483646) + 1, time: -countdown(), over: false, winner: null,
    bombs: [], bombSeq: 0, blasts: 0, nextBomb: 0, given: world.cars.map(() => 0) });
  for (let i = 0; i < 3; i++) random(world);
  const slots = world.cars.map((c, i) => i);
  for (let i = slots.length - 1; i > 0; i--) {
    const j = Math.floor(random(world) * (i + 1));
    [slots[i], slots[j]] = [slots[j], slots[i]];
  }
  const angles = PARK.start.angles;
  world.cars.forEach((car, i) => {
    // sekizden fazla araçta halkada aralar sıklaşır
    const deg = slots[i] < angles.length ? angles[slots[i]] : slots[i] / world.cars.length * 360;
    const { x, z } = polar(deg, PARK.start.radius);
    const heading = angDiff((deg + 90) * Math.PI / 180, 0);                 // duvar boyunca, saat yönünün tersine
    const k = car.kart;
    Object.assign(k, createKartState(world.track, undefined, k.vehicle));
    Object.assign(k, { x, z, heading, moveDir: heading });
    Object.assign(car, freshCar(), { bot: car.human ? null : createBombBot(world) });
  });
}
function bombTakeover(world, car) { car.human = false; car.bot = createBombBot(world); }

// Araçları bir adım ilerletir; bomba ve elenme yok (online istemci tahmini de bunu kullanır)
function moveBomb(world, inputOf, dt, cfg, events) {
  const alive = world.cars.filter(c => !c.out);
  const going = alive.length && alive[0].kart.startClock + dt >= goTime();
  for (const car of alive) {
    if (car.tunnel > 0) {                                     // tünelin içinde: araç görünmez, saat işler
      car.kart.startClock += dt;
      car.bits = 0;
      car.tunnel = Math.max(0, car.tunnel - dt);
      if (car.tunnel === 0) leaveTunnel(world, car, events);
      continue;
    }
    const input = going ? inputOf(car) : NEUTRAL_INPUT;
    car.bits = encodeInput(input);
    // bombalı araç biraz daha hızlıdır, yoksa kaçanı yakalayamaz
    const own = bombOf(world, car) ? { ...cfg, maxSpeed: cfg.maxSpeed * BOMB.speed } : cfg;
    for (const e of stepKart(car.kart, world.over ? NEUTRAL_INPUT : input, dt, world.track, own)) events.push({ ...e, car: car.id });
    if (world.over) Object.assign(car.kart, { speed: car.kart.speed * Math.exp(-3 * dt), boostExtra: 0, bigActive: false, drifting: false });
    if (car.air > 0) {
      car.air = Math.max(0, car.air - dt);
      car.kart.y = Math.sin(Math.PI * (1 - car.air / PARK.ramp.air)) * PARK.ramp.height;
      if (car.air === 0) { car.kart.y = 0; events.push({ type: 'land', car: car.id }); }
    }
    if (going) stepSpinner(car, dt);
    collideWorld(world, car, events);
    if (going && !world.over) { stepRamps(car, events); stepTunnels(world, car, events); }
    if (going && !car.kart.bigActive) car.kart.bar = Math.min(1, car.kart.bar + (bombOf(world, car) ? BOMB.holderRefill : BOMB.barRefill) * dt);
  }
  const grounded = alive.filter(c => c.air <= 0 && !(c.tunnel > 0));
  for (const h of collideKarts(grounded.map(c => c.kart), world.track)) {
    events.push({ type: 'bump', car: grounded[h.i].id, other: grounded[h.j].id, strength: h.strength });
  }
  for (const car of grounded) collideWorld(world, car, []);         // itişme kimseyi engelin içine sokmasın
  world.time += dt;
  return { alive, going };
}

// inputs: { [arabaId]: girdi } — yalnızca insanlar için
function stepBomb(world, inputs, dt, cfg) {
  const events = [];
  const inputOf = car => car.bot ? bombBotInput(world, car, vehicleCfg(cfg, car.kart.vehicle), dt) : (inputs[car.id] || NEUTRAL_INPUT);
  const { alive, going } = moveBomb(world, inputOf, dt, cfg, events);
  if (!going || world.over) return events;
  stepBombs(world, alive, events);
  const left = world.cars.filter(c => !c.out);
  if (left.length <= 1 && world.cars.length > 1) {
    world.over = true;
    world.winner = left[0]?.id ?? null;
    world.bombs = [];
    events.push({ type: 'arenaOver', winner: world.winner });
  }
  return events;
}

export { BOMB, PARK, armsAt, present, bombOf, fuseNow, pushOut, blockedAt, createBombTrack, createBomb, createBombFromRoster, resetBomb, bombTakeover, moveBomb, stepBomb };
