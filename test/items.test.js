// Eşya senaryoları ve botlu yarışlar (sunucusuz). Çalıştırma: npm run test:items
import assert from 'node:assert/strict';
import { angDiff, createMapTrack, createDefaultTrack, defaultTuning, createWorld, makeRoster, stepWorld, ITEMS, ITEM, MECH, NEUTRAL_INPUT } from '../shared/sim.js';
import { rollItem } from '../shared/items.js';

const track = createDefaultTrack(), cfg = defaultTuning(), dt = 1 / 60;
let passed = 0;
const ok = (cond, label) => { assert.ok(cond, label); passed++; console.log('  ✓ ' + label); };
// verilen sıra konumunda eşya dağılımı
const rollCheck = position => { const state = { rng: 12345 }, c = {}; for (let i = 0; i < 4000; i++) { const t = rollItem(state, position); c[t] = (c[t] || 0) + 1; } return c; };
const headingAt = i => Math.atan2(track.tx[i], track.tz[i]);

// iki insan arabalı, yarışı başlamış, düzlükte duran dünya
function setup(positions = [[100, 0], [105, 0]], vehicles = []) {
  const w = createWorld(track, makeRoster(positions.map((_, i) => ({ name: 'P' + i, vehicle: vehicles[i] })), 0), 1, { items: true });
  for (let f = 0; f < 245; f++) stepWorld(w, {}, dt, track, cfg);
  w.items.boxes.forEach(b => (b.t = 999));            // senaryoda kutu karışmasın
  positions.forEach(([i, lane], n) => place(w.cars[n], i, lane));
  return w;
}
function place(car, i, lane = 0) {
  const k = car.kart;
  Object.assign(k, { x: track.px[i] + track.nx[i] * lane, z: track.pz[i] + track.nz[i] * lane, trackIdx: i, speed: 0, heading: headingAt(i), moveDir: headingAt(i) });
  Object.assign(car.race, { prevIdx: i, lineSeen: true, prevAlong: 1 });
}
function run(w, seconds, inputs = {}) {
  const events = [];
  for (let f = 0; f < Math.round(seconds / dt); f++) events.push(...stepWorld(w, inputs, dt, track, cfg));
  return events;
}
const use = (w, id, item) => { w.cars[id].kart.item = item; const e = run(w, dt, { [id]: { ...NEUTRAL_INPUT, use: true } }); return e.concat(run(w, dt)); };
const hits = (e, car) => e.filter(x => x.type === 'itemHit' && x.car === car);
const inside = k => Math.abs(track.query(k.x, k.z, k.trackIdx).d) <= track.wallDist;

MECH.enabled = false;   // eşya senaryoları diğer mekaniklerden yalıtılır
console.log('Kutular');
{
  const w = setup([[100, 0], [130, 0]]);
  const box = w.items.boxes[0]; box.t = 0;
  Object.assign(w.cars[0].kart, { x: box.x, z: box.z, trackIdx: Math.round(track.n * ITEM.boxRows[0]) });
  const e = run(w, dt);
  ok(w.cars[0].kart.item in ITEMS && e.some(x => x.type === 'itemGet'), 'kutu eşya veriyor');
  ok(box.t > 4, 'alınan kutu geri gelmek için bekliyor');
  const first = w.cars[0].kart.item; box.t = 0; run(w, dt);
  ok(w.cars[0].kart.item === first, 'aynı anda tek eşya');
  const counts = rollCheck(0), last = rollCheck(1);
  ok(!counts.lightning, 'lidere yıldırım çıkmıyor');
  ok(last.lightning + last.portal + last.blackhole > 2 * ((counts.portal || 0) + (counts.blackhole || 0)), 'gerideyken güçlü eşya daha sık');
}
console.log('Dev Çekiç');
{
  const w = setup([[100, 0], [105, 1]]);
  const x0 = w.cars[1].kart.x, z0 = w.cars[1].kart.z;
  const e = use(w, 0, 'hammer');
  ok(hits(e, 1).length === 1 && w.cars[1].kart.stunTimer > 0.8, 'öndeki yakın rakibe vuruyor, kontrol kaybı');
  run(w, 0.5);
  ok(Math.hypot(w.cars[1].kart.x - x0, w.cars[1].kart.z - z0) > 2 && inside(w.cars[1].kart), 'yana savruluyor, duvar dışına çıkmıyor');
  ok(w.cars[0].kart.hammerTimer === 0 && w.cars[0].kart.stunTimer === 0, 'tek vuruş, sahibi etkilenmiyor');
  const far = setup([[100, 0], [130, 0]]);
  const e2 = use(far, 0, 'hammer').concat(run(far, 5.2));
  ok(!hits(e2, 1).length && far.cars[0].kart.hammerTimer === 0, 'menzil dışında ıskalıyor, 5 sn sonra kayboluyor');
}
console.log('Sahte Kutu');
{
  const w = setup([[100, 0], [60, 0]]);
  use(w, 0, 'fake');
  const h = w.items.hazards.find(x => x.type === 'fake');
  ok(!!h, 'arkaya bırakılıyor');
  run(w, 1);
  place(w.cars[0], 100); Object.assign(w.cars[0].kart, { x: h.x, z: h.z });
  ok(!hits(run(w, 0.1), 0).length, 'sahibine zarar vermiyor');
  place(w.cars[0], 160);
  place(w.cars[1], 90); Object.assign(w.cars[1].kart, { x: h.x, z: h.z, trackIdx: 96 });
  const e = run(w, dt);
  ok(hits(e, 1).length && w.cars[1].kart.slowTimer > 1.5 && e.some(x => x.type === 'itemBoom'), 'rakip çarpınca patlıyor ve yavaşlatıyor');
  ok(!w.items.hazards.some(x => x.type === 'fake'), 'patlayan kutu kayboluyor');
}
console.log('Yıldırım');
{
  const w = setup([[100, 0], [130, 0], [60, 0]]);
  use(w, 0, 'lightning');
  ok(w.cars[1].kart.zapWarn > 0 && w.cars[1].kart.zapTimer === 0, 'önce uyarı');
  const e = run(w, 1.1);
  ok(hits(e, 1).length && hits(e, 2).length && !hits(e, 0).length, 'tüm rakiplere, sahibine değil');
  const gas = { ...NEUTRAL_INPUT, throttle: true };
  place(w.cars[0], 100, 4); place(w.cars[1], 100, -4); w.cars[1].kart.zapTimer = 3;
  run(w, 2.9, { 0: gas, 1: gas });
  ok(w.cars[1].kart.speed < w.cars[0].kart.speed * 0.78, `etkilenen araç yavaş (${w.cars[1].kart.speed.toFixed(1)} / ${w.cars[0].kart.speed.toFixed(1)})`);
}
console.log('Küçültme Silahı');
{
  const w = setup([[100, 0], [125, 2]]);
  use(w, 0, 'shrink');
  ok(w.cars[1].kart.shrinkTimer > 3.8, 'öndeki rakip küçülüyor');
  run(w, 4.1);
  ok(w.cars[1].kart.shrinkTimer === 0, 'süre bitince eski haline dönüyor');
  const behind = setup([[100, 0], [75, 0]]);
  use(behind, 0, 'shrink');
  ok(behind.cars[1].kart.shrinkTimer === 0, 'arkadaki rakibe işlemiyor');
}
console.log('Koruma süresi');
{
  const w = setup([[100, 0], [125, 0]]);
  use(w, 0, 'shrink');
  w.cars[0].kart.item = 'lightning';
  const e = run(w, dt, { 0: { ...NEUTRAL_INPUT, use: true } }).concat(run(w, 1.1));
  ok(!hits(e, 1).length, 'yeni vurulan araç hemen tekrar vurulmuyor');
}
console.log('Portal');
{
  let forwardJumps = 0, backJumps = 0, bad = 0;
  for (let seed = 0; seed < 150; seed++) {
    const i = 200 + (seed * 37) % 800;
    const w = setup([[i, 0], [(i + 600) % 1100 + 20, 0]]);
    w.items.rng = seed * 997 + 5;
    w.cars[0].race.nextCp = Math.floor(i / (track.n / 9));
    use(w, 0, 'portal');
    const gas = { ...NEUTRAL_INPUT, throttle: true };
    const before = w.cars[0].kart.trackIdx;
    let e = [];
    for (let f = 0; f < 120 && !e.some(x => x.type === 'itemTeleport'); f++) e = stepWorld(w, { 0: gas }, dt, track, cfg);
    if (!e.some(x => x.type === 'itemTeleport')) continue;
    const k = w.cars[0].kart, after = k.trackIdx, jump = after - before;
    if (jump > 0) forwardJumps++; else backJumps++;
    const q = track.query(k.x, k.z);
    const wantCp = [...Array(8).keys()].filter(c => Math.round(track.n * (c + 1) / 9) <= after).length;
    if (Math.abs(jump) > track.n * 0.27 || Math.abs(q.d) > 1 || after < 12 || after > track.n - 39 || w.cars[0].race.nextCp !== wantCp || w.cars[0].race.lapTimes.length) bad++;
  }
  ok(forwardJumps > 30 && backJumps > 30, `ileri ve geri ışınlıyor (${forwardJumps} / ${backJumps})`);
  ok(bad === 0, 'en çok %25, pist ortasına, start çizgisini atlamadan; kontrol noktaları doğru');
  const w = setup([[1180, 0], [500, 0]]);
  w.cars[0].race.nextCp = 0;
  use(w, 0, 'portal');
  const e = run(w, 1.5, { 0: { ...NEUTRAL_INPUT, throttle: true } });
  ok(!e.some(x => x.type === 'itemTeleport'), 'çizgi gerisindeyken ışınlamıyor (bedava tur yok)');
}
console.log('Kara Delik');
{
  const w = setup([[130, 0], [114, 5]]);
  use(w, 0, 'blackhole');
  const h = w.items.hazards.find(x => x.type === 'hole');
  place(w.cars[0], 200);
  const d0 = Math.hypot(w.cars[1].kart.x - h.x, w.cars[1].kart.z - h.z);
  run(w, 1.5);
  const d1 = Math.hypot(w.cars[1].kart.x - h.x, w.cars[1].kart.z - h.z);
  ok(d1 < d0 - 2, `rakibi çekiyor (${d0.toFixed(1)} → ${d1.toFixed(1)})`);
  const e = run(w, 3);
  ok(e.some(x => x.type === 'itemBoom') && hits(e, 1).length && inside(w.cars[1].kart), 'sonunda patlayıp savuruyor, duvar içinde');
  ok(w.cars[1].kart.pullX === 0 && w.items.hazards.length === 0, 'bitince çekim kalmıyor');
}

console.log('Güdümlü Füze');
{
  const missiles = w => w.items.hazards.filter(h => h.type === 'missile');
  const counts = rollCheck(0), last = rollCheck(1);
  ok(!counts.missile && last.missile > 200, 'lidere füze çıkmıyor, gerideyken çıkıyor');
  // 0 ateşliyor; 1 birinci (çok ilerde), 2 arada
  const w = setup([[100, 0], [560, 3], [300, 0]]);
  use(w, 0, 'missile');
  ok(missiles(w).length === 1 && missiles(w)[0].target === 1, 'birinciyi hedefliyor');
  const e = run(w, 9);
  ok(hits(e, 1).length === 1 && !hits(e, 2).length && !hits(e, 0).length, 'yalnızca birinciye vuruyor, yoldakine dokunmuyor');
  ok(e.some(x => x.type === 'itemBoom' && x.item === 'missile') && !missiles(w).length, 'vurunca patlayıp kayboluyor');
  const near = setup([[100, 0], [130, 0]]);
  use(near, 0, 'missile');
  let k = near.cars[1].kart, x0 = k.x, z0 = k.z, stunned = 0, immune = 0;
  for (let f = 0; f < 180; f++) { stepWorld(near, {}, dt, track, cfg); stunned = Math.max(stunned, k.stunTimer); immune = Math.max(immune, k.immuneTimer); }
  ok(Math.abs(stunned - ITEM.hammerStun) < 0.05 && immune > ITEM.immunity && Math.hypot(k.x - x0, k.z - z0) > 2 && inside(k), 'çekiçle aynı etki: savrulma, kontrol kaybı, koruma');
  // lider ateşlerse ikinciye gider
  const lead = setup([[400, 0], [200, 0], [100, 0]]);
  use(lead, 0, 'missile');
  const e2 = run(lead, 20);
  ok(hits(e2, 1).length === 1 && !hits(e2, 0).length, 'birinci ateşlerse ikinciye gidiyor');
  // uçarken birinci değişirse yeni birinciye döner
  const swap = setup([[100, 0], [700, 0], [500, 0]]);
  use(swap, 0, 'missile'); run(swap, 0.5);
  place(swap.cars[2], 760);
  const e3 = run(swap, 12);
  ok(hits(e3, 2).length === 1 && !hits(e3, 1).length, 'birinci değişince yeni birinciye yöneliyor');
  // korumadaki hedefi bekler, koruma bitince vurur
  const shield = setup([[100, 0], [150, 0]]);
  shield.cars[1].kart.immuneTimer = 4;
  use(shield, 0, 'missile');
  ok(!hits(run(shield, 3), 1).length && missiles(shield).length === 1, 'korumadaki hedefi bekliyor');
  ok(hits(run(shield, 3), 1).length === 1, 'koruma bitince vuruyor');
  const forever = setup([[100, 0], [150, 0]]);
  use(forever, 0, 'missile');
  let hitAny = false;
  for (let f = 0; f < 60 * 13; f++) { forever.cars[1].kart.immuneTimer = 2; if (stepWorld(forever, {}, dt, track, cfg).some(x => x.type === 'itemHit')) hitAny = true; }
  ok(!hitAny && !missiles(forever).length, 'uzun süre vuramazsa sönüyor');
}

console.log('Ters Kontrol');
{
  // 0 sonuncu, 1 hemen önünde, 2 birinci
  const w = setup([[100, 0], [150, 0], [400, 0]]);
  use(w, 0, 'reverse');
  ok(w.cars[1].kart.reverseTimer > 3.8 && w.cars[2].kart.reverseTimer === 0 && w.cars[0].kart.reverseTimer === 0, 'yalnızca hemen öndeki rakibe işliyor');
  const k = w.cars[1].kart; k.speed = 15;
  const before = k.heading;
  run(w, 0.3, { 1: { ...NEUTRAL_INPUT, throttle: true, steer: 1 } });
  ok(angDiff(k.heading, before) < -0.1, 'sola basınca sağa dönüyor');
  run(w, 4); k.speed = 15;
  const after = k.heading;
  run(w, 0.3, { 1: { ...NEUTRAL_INPUT, throttle: true, steer: 1 } });
  ok(k.reverseTimer === 0 && angDiff(k.heading, after) > 0.1, 'süre bitince düzeliyor');
  const lead = setup([[400, 0], [150, 0], [100, 0]]);
  use(lead, 0, 'reverse');
  ok(lead.cars[1].kart.reverseTimer > 3 && lead.cars[2].kart.reverseTimer === 0, 'birinci kullanırsa ikinciye gidiyor');
  const shield = setup([[100, 0], [150, 0]]);
  shield.cars[1].kart.immuneTimer = 2;
  use(shield, 0, 'reverse');
  ok(shield.cars[1].kart.reverseTimer === 0 && !shield.cars[0].kart.item, 'korumadaki rakibe işlemiyor');
}
console.log('Glitch');
{
  const w = setup([[100, 0], [150, 0]]);
  const x = w.cars[1].kart.x;
  const e = use(w, 0, 'glitch');
  ok(hits(e, 1).length === 1 && w.cars[1].kart.glitchTimer > 3.3, 'öndeki rakibin ekranı bozuluyor');
  const k = w.cars[1].kart; k.speed = 15;
  const before = k.heading;
  run(w, 0.3, { 1: { ...NEUTRAL_INPUT, throttle: true, steer: 1 } });
  ok(angDiff(k.heading, before) > 0.1 && k.stunTimer === 0, 'gerçek kontrolü değişmiyor');
}
console.log('Sekmeli Bomba');
{
  const w = setup([[100, 0], [140, 3]]);
  use(w, 0, 'bomb');
  const bomb = () => w.items.hazards.find(h => h.type === 'bomb');
  let left = 0, right = 0, high = 0, outside = false;
  const flight = [];
  place(w.cars[1], 600);
  for (let f = 0; f < 300 && bomb(); f++) {
    flight.push(...stepWorld(w, {}, dt, track, cfg));
    const h = bomb(); if (!h) break;
    const d = track.query(h.x, h.z).d; left = Math.min(left, d); right = Math.max(right, d); high = Math.max(high, h.y);
    if (Math.abs(d) > track.wallDist) outside = true;
  }
  ok(left < -8 && right > 8 && !outside && high > 1.5, 'zıplayarak ilerliyor, duvarlardan sekiyor');
  const e = flight.concat(run(w, 3));
  ok(e.some(x => x.type === 'itemBoom' && x.item === 'bomb') && !bomb(), 'kimseye değmezse süresi dolunca patlıyor');
  let landed = 0, ownerHit = 0, double = 0;
  for (const gap of [12, 20, 28, 36]) {
    const t = setup([[100, 0], [100 + gap, 0], [100 + gap + 3, 0]]);
    const e2 = use(t, 0, 'bomb').concat(run(t, 5));
    const struck = e2.filter(x => x.type === 'itemHit');
    if (struck.length) landed++; if (struck.some(x => x.car === 0)) ownerHit++; if (struck.length > 1) double++;
  }
  ok(landed >= 2 && !ownerHit && !double, `ilk değdiği rakibi savuruyor, yalnızca birini (${landed}/4)`);
}
console.log('Zıplayan Pist');
{
  const w = setup([[100, 0], [130, 0], [60, 0]]);
  use(w, 0, 'trampoline');
  const [me, a, b] = w.cars.map(c => c.kart);
  ok(a.bounceWarn > 0 && b.bounceWarn > 0 && me.bounceTimer === 0, 'kullanan dışında herkese uyarı');
  run(w, 0.5);
  ok(a.y === 0 && b.y === 0, 'uyarı sırasında zıplanmıyor');
  let high = 0, ground = 0, mine = 0, drifted = false;
  for (let f = 0; f < 60 * 3.6; f++) {
    stepWorld(w, { 1: { ...NEUTRAL_INPUT, throttle: true, drift: true, steer: 1 } }, dt, track, cfg);
    high = Math.max(high, a.y); mine = Math.max(mine, me.y);
    if (a.y > 1 && a.drifting) drifted = true;
  }
  ok(high > 2 && mine === 0 && !drifted, 'rakipler zıplıyor, kullanan zıplamıyor, havada drift yok');
  ok(a.bounceTimer === 0 && a.y === 0 && b.y === 0, 'süre bitince herkes yerde');
  const candy = createMapTrack('candy'), world = createWorld(candy, makeRoster([{ name: 'P' }], 0), 1);
  for (let f = 0; f < 245; f++) stepWorld(world, {}, dt, candy, cfg);
  const kart = world.cars[0].kart, bridge = candy.sections.find(x => x.type === 'bridge'), i = bridge.from + 20;
  Object.assign(kart, { x: candy.px[i], z: candy.pz[i], trackIdx: i, speed: 0, bounceTimer: 3, bounceWarn: 0 });
  let top = 0;
  for (let f = 0; f < 90; f++) { stepWorld(world, {}, dt, candy, cfg); top = Math.max(top, kart.y); }
  ok(top === 0 && kart.fallTimer === 0, 'köprü ve parkurda zıplatmıyor');
}

console.log('Eşyasız ve mekaniksiz yarış değişmedi');
{
  const expected = { 1: '147.2 145.5 126.8 125.9 123.4 122.2 122.5', 2: '145.0 145.1 125.8 124.6 123.4 121.5 120.7', 77: '145.6 144.5 126.8 125.1 125.9 119.3 119.7' };
  for (const [seed, times] of Object.entries(expected)) {
    const w = createWorld(track, makeRoster(['Sen'], 7), Number(seed));
    for (let f = 0; f < 60 * 220 && !w.cars.slice(1).every(c => c.race.phase === 'finished'); f++) stepWorld(w, {}, dt, track, cfg);
    assert.equal(w.cars.slice(1).map(c => c.race.total.toFixed(1)).join(' '), times);
  }
  ok(true, 'bot süreleri eskisiyle birebir aynı');
}

MECH.enabled = true;
console.log('Eşyalı 8 araçlık bot yarışları');
{
  const count = { itemGet: 0, itemUse: {}, itemHit: {}, itemTeleport: 0, lapRejected: 0 };
  let unfinished = 0, resets = 0, outside = 0, nan = 0, tickMs = 0, ticks = 0; const times = [];
  for (let seed = 1; seed <= 40; seed++) {
    const w = createWorld(track, makeRoster(['Sen'], 7, seed), seed, { items: true });
    const bots = w.cars.slice(1);
    const t0 = performance.now();
    for (let f = 0; f < 60 * 300 && !bots.every(c => c.race.phase === 'finished'); f++) {
      ticks++;
      for (const e of stepWorld(w, {}, dt, track, cfg)) {
        if (e.car === 0) continue;
        if (e.type === 'itemUse' || e.type === 'itemHit') count[e.type][e.item] = (count[e.type][e.item] || 0) + 1;
        else if (e.type in count) count[e.type]++;
      }
      if (f % 10 === 0) for (const c of bots) { if (!Number.isFinite(c.kart.x + c.kart.z + c.kart.speed)) nan++; else if (!inside(c.kart)) outside++; }
    }
    tickMs += performance.now() - t0;
    unfinished += bots.filter(c => c.race.phase !== 'finished').length;
    resets += bots.reduce((s, c) => s + c.bot.resets, 0);
    times.push(...bots.filter(c => c.race.phase === 'finished').map(c => c.race.total));
  }
  times.sort((a, b) => a - b);
  console.log('    ' + JSON.stringify(count));
  console.log(`    süre: en hızlı ${times[0].toFixed(0)}, ortanca ${times[times.length >> 1].toFixed(0)}, en yavaş ${times.at(-1).toFixed(0)} sn; sıkışma ${resets}; tick ${(tickMs / ticks).toFixed(3)} ms`);
  ok(unfinished === 0, 'bütün botlar yarışı bitiriyor');
  ok(nan === 0 && outside === 0, 'kimse pist dışına çıkmıyor');
  ok(count.lapRejected === 0, 'geçersiz sayılan tur yok');
  ok(Object.keys(ITEMS).every(i => count.itemUse[i] > 0), 'botlar on bir eşyanın hepsini kullanıyor');
  ok(['hammer', 'fake', 'lightning', 'shrink', 'blackhole', 'missile', 'reverse', 'glitch', 'bomb', 'trampoline'].every(i => count.itemHit[i] > 0) && count.itemTeleport > 0, 'her eşya yarışta işe yarıyor');
}
console.log(`\n${passed} kontrol geçti.`);
