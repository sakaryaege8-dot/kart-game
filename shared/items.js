// Eşyalar: kutular, pistteki nesneler, dağıtım ve etkiler. Saf veri (sunucu ve istemci ortak).
// Kararları yalnızca yetkili taraf verir (sunucu; tek başına modda yerel). Etkiler kart durumuna
// zamanlayıcı olarak yazılır, stepKart onları okur → istemci tahmini aynı sonucu üretir.
// Bu dosya sim.js'i içe aktarmaz (döngüsel bağımlılık olmasın).

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;

// front / back: ilk sıradayken ve son sıradayken çıkma ağırlığı (arası doğrusal)
const ITEMS = {
  hammer:    { name: 'Dev Çekiç',        color: '#ff8a1f', front: 3,   back: 2 },
  lightning: { name: 'Yıldırım',         color: '#ffe14a', front: 0,   back: 1.5 },
  fake:      { name: 'Sahte Kutu',       color: '#ff5a5a', front: 4,   back: 1 },
  portal:    { name: 'Portal',           color: '#3fe0d0', front: 0.5, back: 2 },
  shrink:    { name: 'Küçültme Silahı',  color: '#7dff6a', front: 2,   back: 2.5 },
  blackhole: { name: 'Kara Delik',       color: '#b57bff', front: 0.5, back: 2 },
  missile:   { name: 'Güdümlü Füze',     color: '#ff3b6b', front: 0,   back: 1.6 },
  reverse:   { name: 'Ters Kontrol',     color: '#ff6ad5', front: 1.8, back: 2.4 },
  glitch:    { name: 'Glitch',           color: '#35f2b0', front: 1.8, back: 1.8 },
  bomb:      { name: 'Sekmeli Bomba',    color: '#ff5236', front: 2,   back: 2 },
  trampoline:{ name: 'Zıplayan Pist',    color: '#7aa2ff', front: 0,   back: 1.2 },
};

const ITEM = {
  boxRows: [0.13, 0.38, 0.63, 0.86],   // kutu sıralarının pist üzerindeki yeri
  boxLanes: [-6, -2, 2, 6],
  boxRadius: 1.1, boxRespawn: 5,
  immunity: 2,                          // darbeden sonra yeni darbeye karşı koruma (sn)
  hammerHold: 5, hammerReach: 7.5, hammerSide: 4.2, hammerPush: 17, hammerStun: 1.0,
  fakeLife: 30, fakeArm: 0.7, fakeStun: 0.5, fakeSlow: 2.0, fakePush: 9,
  zapDelay: 1.0, zapTime: 3.0,
  shrinkRange: 38, shrinkSide: 9, shrinkTime: 4,
  portalLife: 4, portalAhead: 9, portalRadius: 2.4, portalSpan: 0.25, portalMinSpan: 0.05,
  holeLife: 4, holeBehind: 6, holeRadius: 14, holePull: 11, holePush: 17, holeStun: 0.7,
  // füze: pisti izleyerek speed ile uçar; hedefe near kadar yaklaşınca üstüne döner. Hedef o an vurulamıyorsa
  // follow kadar geriden izler, yetiştikten sonra wait sn içinde vuramazsa söner. life: en uzun uçuş süresi
  missileSpeed: 75, missileNear: 18, missileHit: 3, missileFollow: 7, missileWait: 10, missileLife: 45,
  reverseTime: 4, glitchTime: 3.5,
  // sekmeli bomba: pisti speed ile izler, yana en az side hızla gidip duvarlardan seker; hop sn'de bir zıplar
  bombSpeed: 46, bombSide: 9, bombLife: 5, bombHit: 2.1, bombHop: 0.55, bombHeight: 2.4, bombPush: 17, bombStun: 1.0,
  // zıplayan pist: warn sn uyarıdan sonra bounceTime sn boyunca (kullanan hariç) herkes zıplar
  bounceWarn: 1.0, bounceTime: 3,
};

// stepKart'ın okuduğu etki çarpanları (etki yokken hepsi 1)
const EFFECT = {
  zapSpeed: 0.65, zapSteer: 0.5,
  slowSpeed: 0.6,
  shrinkSpeed: 0.75, shrinkAccel: 0.6, shrinkWeight: 0.5, shrinkRadius: 0.6,
  slowedDecel: 20,                      // yavaşlatılan araç yeni azami hıza bu ivmeyle iner
  stunGrip: 1.5,                        // kontrol kaybında savrulma yönü korunur
};

function resetKartItems(k) {
  Object.assign(k, {
    item: null, prevUse: false,
    stunTimer: 0, slowTimer: 0, zapTimer: 0, zapWarn: 0, shrinkTimer: 0, hammerTimer: 0, immuneTimer: 0,
    reverseTimer: 0, glitchTimer: 0, bounceWarn: 0, bounceTimer: 0,
    pullX: 0, pullZ: 0, teleportSeq: 0,
  });
}

function createItems(track, seed) {
  const boxes = [];
  for (const f of track.boxRows || ITEM.boxRows) {
    const i = Math.round(track.n * f);
    for (const lane of ITEM.boxLanes) boxes.push({ x: track.px[i] + track.nx[i] * lane, z: track.pz[i] + track.nz[i] * lane, t: 0 });
  }
  return { boxes, hazards: [], nextId: 1, rng: (Math.abs(Math.floor(seed)) % 2147483646) + 1 };
}

function random(state) {
  state.rng = (state.rng * 16807) % 2147483647;
  return state.rng / 2147483647;
}

// sıraya göre eşya seçimi: position 0 = lider, 1 = sonuncu
function rollItem(state, position) {
  const weights = Object.entries(ITEMS).map(([type, i]) => [type, lerp(i.front, i.back, clamp(position, 0, 1))]);
  let r = random(state) * weights.reduce((s, [, w]) => s + w, 0);
  for (const [type, w] of weights) { r -= w; if (r < 0) return type; }
  return weights[0][0];
}

const forward = k => [Math.sin(k.heading), Math.cos(k.heading)];
// o'nun k'ye göre konumu: ahead (+ önde), side (+ solda)
function relative(k, o) {
  const [fx, fz] = forward(k), dx = o.x - k.x, dz = o.z - k.z;
  return { ahead: dx * fx + dz * fz, side: dx * fz - dz * fx, dist: Math.hypot(dx, dz) };
}
function setVelocity(k, vx, vz) {
  const mag = Math.hypot(vx, vz);
  if (mag < 0.3) { k.speed = 0; k.moveDir = k.heading; return; }
  const sg = vx * Math.sin(k.heading) + vz * Math.cos(k.heading) >= 0 ? 1 : -1;
  k.speed = sg * mag; k.moveDir = Math.atan2(sg * vx, sg * vz);
}
// hızı ölçekle ve (nx, nz) yönünde itme ekle
function knock(k, nx, nz, push, keep) {
  setVelocity(k, Math.sin(k.moveDir) * k.speed * keep + nx * push, Math.cos(k.moveDir) * k.speed * keep + nz * push);
}
// noktayı duvarların içinde tutar
// open: göl gibi genişleyen kenarlar da pist sayılır
function insideTrack(track, x, z, hint, margin, open = true) {
  const q = track.query(x, z, hint);
  const wide = open && track.lake && Math.sign(q.d) === track.lake.side ? track.lake.extra[q.idx] : 0;
  const over = Math.abs(q.d) - ((track.edge ? track.edge[q.idx] : track.wallDist) + wide - margin);
  return over > 0 ? { x: x - q.nx * Math.sign(q.d) * over, z: z - q.nz * Math.sign(q.d) * over } : { x, z };
}

/* ctx: { vehicleOf, order() → sıralı araba listesi, raceCheckpoints, lineAlong(kart) } */
function stepItems(world, inputs, dt, track, events, ctx) {
  const state = world.items;
  const live = c => c.race.phase === 'racing' && c.kart.stallTimer <= 0;
  const targetable = c => c.race.phase === 'racing';
  const vulnerable = c => targetable(c) && c.kart.immuneTimer <= 0;
  const radiusOf = k => ctx.vehicleOf(k.vehicle).radius * (k.shrinkTimer > 0 ? EFFECT.shrinkRadius : 1);

  // darbe: kontrol kaybı + koruma süresi
  function hit(victim, by, item, stun = 0) {
    const k = victim.kart;
    if (stun > 0) { k.stunTimer = stun; k.drifting = false; k.bigActive = false; k.miniTimer = 0; }
    k.immuneTimer = stun + ITEM.immunity;
    events.push({ type: 'itemHit', car: victim.id, other: by, item });
  }
  function addHazard(type, owner, x, z, t, extra) {
    state.hazards.push({ id: state.nextId++, type, owner, x, z, t, age: 0, ...extra });
  }

  // sıralamada hemen öndeki rakip; birinciysen ikinci
  function aheadOf(car) {
    const order = ctx.order(), at = order.indexOf(car);
    return (at > 0 ? order.slice(0, at).reverse() : order.slice(1)).find(targetable);
  }
  // sekmeli bomba: pist boyunca ilerler, duvardan seker, ilk değdiği rakibi savurur
  function rollBomb(h) {
    const n = track.n;
    h.along += ITEM.bombSpeed * dt;
    const i = Math.floor(h.along) % n, j = (i + 1) % n, f = h.along - Math.floor(h.along);
    h.lane += h.vd * dt;
    const side = Math.sign(h.lane) || 1;
    const wide = track.lake && side === track.lake.side ? track.lake.extra[i] : 0;
    const limit = (track.edge ? track.edge[i] : track.wallDist) + wide - 1;
    if (Math.abs(h.lane) > limit) { h.lane = side * limit; h.vd = -side * Math.abs(h.vd); }
    h.x = lerp(track.px[i], track.px[j], f) + track.nx[i] * h.lane;
    h.z = lerp(track.pz[i], track.pz[j], f) + track.nz[i] * h.lane;
    h.y = Math.abs(Math.sin(h.age / ITEM.bombHop * Math.PI)) * ITEM.bombHeight;
    for (const o of world.cars) {
      const k = o.kart;
      if (o.id === h.owner || !vulnerable(o) || k.jumpTime > 0 || k.fallTimer > 0) continue;
      const dx = k.x - h.x, dz = k.z - h.z, d = Math.hypot(dx, dz);
      if (d > ITEM.bombHit + radiusOf(k)) continue;
      knock(k, d > 1e-4 ? dx / d : 1, d > 1e-4 ? dz / d : 0, ITEM.bombPush, 0.35);
      events.push({ type: 'itemBoom', x: h.x, z: h.z, item: 'bomb' });
      hit(o, h.owner, 'bomb', ITEM.bombStun);
      h.t = 0;
      return;
    }
    if (h.t <= 0) events.push({ type: 'itemBoom', x: h.x, z: h.z, item: 'bomb' });
  }

  // güdümlü füze: her an birinciyi (ateşleyen birinciyse ikinciyi) hedefler, yoldaki engellere ve diğer araçlara takılmaz
  function flyMissile(h) {
    const target = ctx.order().find(c => c.id !== h.owner && targetable(c));
    if (!target) { h.t = 0; return; }
    h.target = target.id;
    const k = target.kart, n = track.n;
    let gap = ((k.trackIdx - h.along) % n + n) % n;
    if (gap > n - 80) gap -= n;                       // hedef az geride kaldıysa (birinci değişti) geri döner
    // pistte düşen, zıplayan ya da korumadaki araca vurulmaz
    const open = k.immuneTimer <= 0 && !(k.jumpTime > 0) && !(k.fallTimer > 0);
    const step = ITEM.missileSpeed * dt, px = h.x, pz = h.z;
    if (Math.abs(gap) <= ITEM.missileNear) {
      h.waited += dt;
      const back = open ? 0 : ITEM.missileFollow;     // beklerken hedefin arkasında süzülür
      const tx = k.x - Math.sin(k.heading) * back, tz = k.z - Math.cos(k.heading) * back;
      const dx = tx - h.x, dz = tz - h.z, d = Math.hypot(dx, dz);
      const move = Math.min(d, step);
      if (d > 1e-4) { h.x += dx / d * move; h.z += dz / d * move; }
      h.along = k.trackIdx - clamp(gap, -2, 2) * Math.min(1, d / ITEM.missileNear);
      if (open && Math.hypot(k.x - h.x, k.z - h.z) <= ITEM.missileHit) {
        // çekiçle aynı etki: yana savrulma, kontrol kaybı ve koruma süresi
        const [fx, fz] = forward(k), sg = relative(k, h).side >= 0 ? -1 : 1;
        knock(k, fz * sg, -fx * sg, ITEM.hammerPush, 0.5);
        events.push({ type: 'itemBoom', x: h.x, z: h.z, item: 'missile' });
        hit(target, h.owner, 'missile', ITEM.hammerStun);
        h.t = 0;
        return;
      }
    } else {
      h.along += Math.sign(gap) * Math.min(step, Math.abs(gap));
      const i = ((Math.floor(h.along) % n) + n) % n, j = (i + 1) % n, f = h.along - Math.floor(h.along);
      const wantX = lerp(track.px[i], track.px[j], f), wantZ = lerp(track.pz[i], track.pz[j], f);
      // ateşlendiği yerden merkez çizgisine yumuşakça katılır
      const dx = wantX - h.x, dz = wantZ - h.z, d = Math.hypot(dx, dz), move = Math.min(d, step * 1.2);
      if (d > 1e-4) { h.x += dx / d * move; h.z += dz / d * move; }
    }
    if (Math.hypot(h.x - px, h.z - pz) > 0.05) h.heading = Math.atan2(h.x - px, h.z - pz);
    if (h.waited >= ITEM.missileWait) { h.t = 0; events.push({ type: 'itemBoom', x: h.x, z: h.z, item: 'fizzle' }); }
  }

  // ---- kutular ----
  for (const box of state.boxes) {
    if (box.t > 0) { box.t = Math.max(0, box.t - dt); continue; }
    for (const car of world.cars) {
      const k = car.kart;
      if (!targetable(car) || Math.hypot(k.x - box.x, k.z - box.z) > ITEM.boxRadius + radiusOf(k)) continue;
      box.t = ITEM.boxRespawn;
      if (!k.item && k.hammerTimer <= 0) {
        const order = ctx.order();
        k.item = rollItem(state, order.indexOf(car) / Math.max(1, order.length - 1));
        events.push({ type: 'itemGet', car: car.id, item: k.item });
      }
      break;
    }
  }

  // ---- kullanım ----
  for (const car of world.cars) {
    const k = car.kart, use = !!inputs[car.id]?.use, pressed = use && !k.prevUse;
    k.prevUse = use;
    if (!pressed || !k.item || !live(car) || k.stunTimer > 0 || ctx.blocked?.(k)) continue;
    const item = k.item, [fx, fz] = forward(k);
    k.item = null;
    events.push({ type: 'itemUse', car: car.id, item });
    if (item === 'hammer') k.hammerTimer = ITEM.hammerHold;
    else if (item === 'fake') {
      const p = insideTrack(track, k.x - fx * 3.8, k.z - fz * 3.8, k.trackIdx, 1.2);
      addHazard('fake', car.id, p.x, p.z, ITEM.fakeLife);
    } else if (item === 'lightning') {
      addHazard('storm', car.id, k.x, k.z, ITEM.zapDelay);
      for (const o of world.cars) if (o !== car && targetable(o)) o.kart.zapWarn = ITEM.zapDelay;
    } else if (item === 'shrink') {
      let best = null, bestDist = Infinity;
      for (const o of world.cars) {
        if (o === car || !targetable(o)) continue;
        const r = relative(k, o.kart);
        if (r.ahead > 0 && r.ahead < ITEM.shrinkRange && Math.abs(r.side) < ITEM.shrinkSide && r.dist < bestDist) { best = o; bestDist = r.dist; }
      }
      const end = best ? best.kart : { x: k.x + fx * ITEM.shrinkRange, z: k.z + fz * ITEM.shrinkRange };
      addHazard('beam', car.id, k.x, k.z, 0.35, { x2: end.x, z2: end.z });
      if (best && vulnerable(best)) { best.kart.shrinkTimer = ITEM.shrinkTime; hit(best, car.id, item); }
    } else if (item === 'portal') {
      const p = insideTrack(track, k.x + fx * ITEM.portalAhead, k.z + fz * ITEM.portalAhead, k.trackIdx, track.wallDist - track.roadHalf + 2, false);
      addHazard('portal', car.id, p.x, p.z, ITEM.portalLife);
    } else if (item === 'blackhole') {
      const p = insideTrack(track, k.x - fx * ITEM.holeBehind, k.z - fz * ITEM.holeBehind, k.trackIdx, 2);
      addHazard('hole', car.id, p.x, p.z, ITEM.holeLife);
    } else if (item === 'missile') {
      const x = k.x + fx * 3, z = k.z + fz * 3;
      addHazard('missile', car.id, x, z, ITEM.missileLife, { along: k.trackIdx + 3, target: null, waited: 0, heading: k.heading });
    } else if (item === 'reverse' || item === 'glitch') {
      const target = aheadOf(car);
      if (target && vulnerable(target)) {
        if (item === 'reverse') target.kart.reverseTimer = ITEM.reverseTime;
        else target.kart.glitchTimer = ITEM.glitchTime;
        hit(target, car.id, item);
      }
    } else if (item === 'bomb') {
      const q = track.query(k.x, k.z, k.trackIdx);
      // atıldığı yöne göre yana savrulur; dümdüz atılsa da zikzak çizsin
      const slant = (fx * q.nx + fz * q.nz) * ITEM.bombSpeed;
      const vd = (slant >= 0 ? 1 : -1) * Math.max(ITEM.bombSide, Math.min(26, Math.abs(slant)));
      addHazard('bomb', car.id, k.x + fx * 2.5, k.z + fz * 2.5, ITEM.bombLife, { along: k.trackIdx + 2.5, lane: q.d, vd, y: 1 });
    } else if (item === 'trampoline') {
      for (const o of world.cars) {
        if (o === car || !vulnerable(o)) continue;
        o.kart.bounceWarn = ITEM.bounceWarn; o.kart.bounceTimer = ITEM.bounceWarn + ITEM.bounceTime;
        hit(o, car.id, item);
      }
    }
  }

  // ---- taşınan çekiç ----
  for (const car of world.cars) {
    const k = car.kart;
    if (k.hammerTimer <= 0 || !targetable(car) || k.stunTimer > 0) continue;
    for (const o of world.cars) {
      if (o === car || !vulnerable(o)) continue;
      const r = relative(k, o.kart);
      if (r.ahead < -0.5 || r.ahead > ITEM.hammerReach || Math.abs(r.side) > ITEM.hammerSide) continue;
      const [fx, fz] = forward(k), sg = r.side >= 0 ? 1 : -1;
      knock(o.kart, fz * sg, -fx * sg, ITEM.hammerPush, 0.5);      // yana savur
      k.hammerTimer = 0;
      events.push({ type: 'itemSwing', car: car.id, side: sg });
      hit(o, car.id, 'hammer', ITEM.hammerStun);
      break;
    }
  }

  // ---- pistteki nesneler ----
  for (const car of world.cars) { car.kart.pullX = 0; car.kart.pullZ = 0; }
  for (const h of state.hazards) {
    h.t -= dt; h.age += dt;
    if (h.type === 'fake') {
      if (h.age < ITEM.fakeArm) continue;
      for (const o of world.cars) {
        const k = o.kart;
        if (o.id === h.owner || !vulnerable(o) || Math.hypot(k.x - h.x, k.z - h.z) > ITEM.boxRadius + radiusOf(k)) continue;
        const d = Math.hypot(k.x - h.x, k.z - h.z) || 1;
        knock(k, (k.x - h.x) / d, (k.z - h.z) / d, ITEM.fakePush, 0.35);
        k.slowTimer = ITEM.fakeSlow;
        events.push({ type: 'itemBoom', x: h.x, z: h.z, item: 'fake' });
        hit(o, h.owner, 'fake', ITEM.fakeStun);
        h.t = 0;
        break;
      }
    } else if (h.type === 'storm') {
      if (h.t > 0) continue;
      for (const o of world.cars) {
        if (o.id === h.owner || !vulnerable(o)) continue;
        o.kart.zapTimer = ITEM.zapTime;
        hit(o, h.owner, 'lightning');
      }
    } else if (h.type === 'portal') {
      const o = world.cars.find(c => c.id === h.owner);
      if (!o || !targetable(o) || ctx.blocked?.(o.kart) || Math.hypot(o.kart.x - h.x, o.kart.z - h.z) > ITEM.portalRadius + radiusOf(o.kart)) continue;
      if (teleport(world, o, track, ctx, state)) { events.push({ type: 'itemTeleport', car: o.id }); h.t = 0; }
    } else if (h.type === 'missile') {
      flyMissile(h);
    } else if (h.type === 'bomb') {
      rollBomb(h);
    } else if (h.type === 'hole') {
      for (const o of world.cars) {
        const k = o.kart;
        if (o.id === h.owner || !targetable(o)) continue;
        const dx = h.x - k.x, dz = h.z - k.z, d = Math.hypot(dx, dz);
        if (d > ITEM.holeRadius) continue;
        if (h.t > 0) {
          if (k.immuneTimer > 0 || d < 0.5) continue;
          const pull = ITEM.holePull * (1 - 0.6 * d / ITEM.holeRadius) / (d || 1);
          k.pullX += dx * pull; k.pullZ += dz * pull;
          k.speed *= 1 - 0.7 * dt;
          k.heading += Math.sin(h.age * 9 + o.id) * 0.9 * dt;     // yönü bozar
        } else if (vulnerable(o)) {
          knock(k, -dx / (d || 1), -dz / (d || 1), ITEM.holePush, 0.4);
          hit(o, h.owner, 'blackhole', ITEM.holeStun);
        }
      }
      if (h.t <= 0) events.push({ type: 'itemBoom', x: h.x, z: h.z, item: 'blackhole' });
    }
  }
  state.hazards = state.hazards.filter(h => h.t > 0);
}

// Portal: bulunduğun yerden en çok ±%25 tur ileri/geri, start çizgisini atlatmadan, boş bir noktaya.
// Kontrol noktaları yeni konuma göre düzeltilir.
function teleport(world, car, track, ctx, state) {
  const k = car.kart, r = car.race, n = track.n, from = k.trackIdx;
  const behindLine = from > n / 2 && r.nextCp === 0;     // start gerisinde ya da çizgiyi geri geçmiş
  const span = Math.round(n * ITEM.portalSpan), minSpan = Math.round(n * ITEM.portalMinSpan);
  const low = Math.max(12, from - span), high = Math.min(n - 40, from + span);
  if (behindLine || high <= low) return false;
  let target = null;
  for (let tries = 0; tries < 30 && target === null; tries++) {
    const i = Math.round(lerp(low, high, random(state)));
    if (Math.abs(i - from) < minSpan) continue;
    if ((track.sections || []).some(s => i > s.from - 35 && i < s.to + 10)) continue;
    // tuzakların içine ya da dibine ışınlama
    if ([...(track.canes || []), ...(track.caramel || []), ...(track.gumballs || []), ...(track.geysers || []), ...(track.rocks || []), ...(track.barriers || []), ...(track.dominoes || []), ...(track.lasers || [])].some(o => Math.abs(o.i - i) < 30)) continue;
    if ([...(track.snowballs || []), ...(track.tables || [])].some(o => i > o.from - 10 && i < o.to + 10)) continue;
    if (world.cars.some(c => c !== car && Math.hypot(c.kart.x - track.px[i], c.kart.z - track.pz[i]) < 9)) continue;
    target = i;
  }
  if (target === null) return false;
  k.x = track.px[target]; k.z = track.pz[target];
  k.heading = k.moveDir = Math.atan2(track.tx[target], track.tz[target]);
  k.trackIdx = target; k.drifting = false; k.slip = 0; k.speed = Math.max(0, k.speed);
  k.teleportSeq++;
  let cp = 0;
  while (cp < ctx.raceCheckpoints && Math.round(n * (cp + 1) / (ctx.raceCheckpoints + 1)) <= target) cp++;
  r.nextCp = cp; r.lineSeen = true; r.prevIdx = target; r.prevAlong = ctx.lineAlong(k);
  return true;
}

export { ITEMS, ITEM, EFFECT, resetKartItems, createItems, rollItem, stepItems };
