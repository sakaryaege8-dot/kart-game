// Sürüş mekaniği senaryoları, botlu yarışlar ve araç dengesi. Çalıştırma: npm run test:mech
import assert from 'node:assert/strict';
import { createDefaultTrack, defaultTuning, createWorld, makeRoster, stepWorld, collideKarts, createKartState, MECH, VEHICLES, ITEM, NEUTRAL_INPUT } from '../shared/sim.js';

const track = createDefaultTrack(), cfg = defaultTuning(), dt = 1 / 60;
let passed = 0;
const ok = (cond, label) => { assert.ok(cond, label); passed++; console.log('  ✓ ' + label); };
const headingAt = i => Math.atan2(track.tx[i], track.tz[i]);
const gas = { ...NEUTRAL_INPUT, throttle: true };

function setup(n = 2) {
  const w = createWorld(track, makeRoster(Array.from({ length: n }, (_, i) => 'P' + i), 0), 1);
  for (let f = 0; f < 245; f++) stepWorld(w, {}, dt, track, cfg);
  return w;
}
function place(car, i, lane, speed) {
  Object.assign(car.kart, { x: track.px[i] + track.nx[i] * lane, z: track.pz[i] + track.nz[i] * lane, trackIdx: i, speed, heading: headingAt(i), moveDir: headingAt(i), draft: 0, draftTimer: 0, padTimer: 0, boostExtra: 0 });
  Object.assign(car.race, { prevIdx: i, lineSeen: true, prevAlong: 1 });
}
function run(w, seconds, inputs) {
  const events = [];
  for (let f = 0; f < Math.round(seconds / dt); f++) events.push(...stepWorld(w, inputs, dt, track, cfg));
  return events;
}
const of = (events, type, car) => events.filter(e => e.type === type && e.car === car);

console.log('Rüzgar koridoru');
{
  const w = setup(); place(w.cars[0], 109, 0, 24); place(w.cars[1], 100, 0, 24);
  let e = run(w, 0.8, { 0: gas, 1: gas });
  ok(w.cars[1].kart.draft > 0.6 && w.cars[1].kart.draftTimer === 0, 'arkada kalınca doluyor');
  ok(w.cars[0].kart.draft === 0, 'öndeki araçta dolmuyor');
  e = run(w, 0.7, { 0: gas, 1: gas });
  ok(of(e, 'draft', 1).length === 1 && w.cars[1].kart.draftTimer > 1, 'dolunca ek hız veriyor');
  run(w, 0.8, { 0: gas, 1: gas });
  ok(w.cars[1].kart.speed > cfg.maxSpeed * 1.05 && w.cars[1].kart.bar === 0, `ek hız uygulanıyor, turbo barı dolmuyor (${w.cars[1].kart.speed.toFixed(1)})`);
  const s0 = w.cars[1].kart.speed; run(w, 0.3, { 0: gas, 1: { ...NEUTRAL_INPUT, brake: true } });
  ok(w.cars[1].kart.speed < s0 - 5, 'koridor hızı sırasında fren çalışıyor');

  const side = setup(); place(side.cars[0], 109, 5, 24); place(side.cars[1], 100, -2, 24);
  run(side, 1.5, { 0: gas, 1: gas });
  ok(side.cars[1].kart.draftTimer === 0 && side.cars[1].kart.draft === 0, 'hizada değilken dolmuyor');
  const slow = setup(); place(slow.cars[0], 109, 0, 10); place(slow.cars[1], 100, 0, 10);
  run(slow, 0.3, { 0: NEUTRAL_INPUT, 1: NEUTRAL_INPUT });
  ok(slow.cars[1].kart.draft === 0, 'yavaşken dolmuyor');
  const leave = setup(); place(leave.cars[0], 109, 0, 24); place(leave.cars[1], 100, 0, 24);
  run(leave, 0.8, { 0: gas, 1: gas }); place(leave.cars[0], 400, 0, 24); const d = leave.cars[1].kart.draft; run(leave, 0.3, { 0: gas, 1: gas });
  ok(d === 0 || leave.cars[1].kart.draft < d * 0.5, 'koridordan çıkınca boşalıyor');
}
console.log('Hız pedi');
{
  ok(track.pads.length === 4 && track.pads.every(p => Math.abs(track.query(p.x, p.z).d) + MECH.pad.halfWidth <= track.roadHalf + 0.1), '4 ped, hepsi yolun içinde');
  const boxes = ITEM.boxRows.map(f => Math.round(track.n * f));
  ok(track.pads.every(p => boxes.every(b => Math.abs(b - p.i) > 30) && p.i > 40 && p.i < track.n - 60), 'eşya kutuları ve start gridiyle çakışmıyor');
  for (const [n, p] of track.pads.entries()) {
    const w = setup(1); place(w.cars[0], p.i - 8, p.lane, 24);
    const e = run(w, 0.6, { 0: gas });
    assert.equal(of(e, 'pad', 0).length, 1, 'ped ' + n);
    assert.ok(w.cars[0].kart.speed > cfg.maxSpeed * 1.1, 'ped hızı ' + n);
  }
  ok(true, 'her ped bir kez tetikleniyor ve hızlandırıyor');
  const p = track.pads[0], miss = setup(1); place(miss.cars[0], p.i - 8, 6, 24);
  ok(!of(run(miss, 0.6, { 0: gas }), 'pad', 0).length, 'yanından geçince tetiklenmiyor');
  const stack = setup(1); place(stack.cars[0], p.i - 2, 0, 28); stack.cars[0].kart.bar = 1;
  run(stack, 0.2, { 0: { ...gas, turbo: true } });
  ok(Math.abs(stack.cars[0].kart.boostExtra - cfg.boostPower) < 1e-9, 'ek hızlar toplanmıyor, güçlü olan geçerli');
  run(stack, 3, { 0: NEUTRAL_INPUT });
  ok(stack.cars[0].kart.boostExtra === 0, 'bitince normale dönüyor');
}
console.log('Turboyla itme');
{
  const crash = (aTurbo, bTurbo) => {
    const A = createKartState(track), B = createKartState(track);
    Object.assign(A, { x: -40, z: -110, trackIdx: 45, speed: 25, bigActive: aTurbo }); Object.assign(B, { x: -38.2, z: -110, trackIdx: 45, speed: 10, bigActive: bTurbo });
    A.heading = A.moveDir = B.heading = B.moveDir = Math.PI / 2;
    collideKarts([A, B], track);
    return [A.speed, B.speed];
  };
  const plain = crash(false, false), turbo = crash(true, false), both = crash(true, true);
  ok(turbo[0] > plain[0] + 1 && turbo[1] > plain[1] + 1, `turbodaki az yavaşlıyor, rakip çok savruluyor (${plain.map(v => v.toFixed(1))} → ${turbo.map(v => v.toFixed(1))})`);
  ok(Math.abs(both[0] - plain[0]) < 1e-9 && Math.abs(both[1] - plain[1]) < 1e-9, 'iki taraf turbodayken fark yok');
}

console.log('Botlu 8 araçlık yarışlar (eşyasız)');
function races(enabled) {
  MECH.enabled = enabled;
  const out = { pad: 0, draft: 0, wall: 0, resets: 0, unfinished: 0, times: [] };
  for (let seed = 1; seed <= 40; seed++) {
    const w = createWorld(track, makeRoster(['Sen'], 7, seed), seed), bots = w.cars.slice(1);
    for (let f = 0; f < 60 * 260 && !bots.every(c => c.race.phase === 'finished'); f++) {
      for (const e of stepWorld(w, {}, dt, track, cfg)) if (e.car !== 0 && e.type in out) out[e.type]++;
    }
    out.unfinished += bots.filter(c => c.race.phase !== 'finished').length;
    out.resets += bots.reduce((s, c) => s + c.bot.resets, 0);
    out.times.push(...bots.filter(c => c.race.phase === 'finished').map(c => c.race.total));
  }
  out.median = out.times.sort((a, b) => a - b)[out.times.length >> 1];
  delete out.times;
  return out;
}
const off = races(false), on = races(true);
console.log('    kapalı: ' + JSON.stringify(off) + '\n    açık:   ' + JSON.stringify(on));
ok(on.unfinished === 0, 'bütün botlar bitiriyor');
ok(on.pad > 280 && on.draft > 100, 'pedler ve koridor yarışta gerçekten kullanılıyor');
ok(on.wall <= off.wall + 20 && on.resets === 0, 'duvar ve sıkışma artmıyor');

console.log('Araç dengesi (tek araçlık turlar)');
{
  MECH.enabled = true;
  const avg = type => {
    let sum = 0;
    for (const skill of [0.9, 0.93, 0.95, 0.97, 0.99]) for (let seed = 1; seed <= 6; seed++) {
      const w = createWorld(track, [{ id: 0, name: 'x', color: 0, human: false, vehicle: type }], seed), c = w.cars[0];
      Object.assign(c.bot, { skill, lane: (seed - 3.5) * 1.4, startPress: 2.5 });
      for (let f = 0; f < 60 * 300 && c.race.phase !== 'finished'; f++) stepWorld(w, {}, dt, track, cfg);
      assert.equal(c.race.phase, 'finished');
      sum += c.race.total;
    }
    return sum / 30;
  };
  const t = Object.fromEntries(Object.keys(VEHICLES).map(v => [v, avg(v)]));
  const diff = Object.fromEntries(Object.entries(t).map(([v, x]) => [v, ((x / t.car - 1) * 100).toFixed(1) + '%']));
  console.log('    ' + JSON.stringify(diff));
  ok(Object.values(t).every(x => Math.abs(x / t.car - 1) < 0.03), 'araçlar arasındaki fark %3 içinde');
}
console.log(`\n${passed} kontrol geçti.`);
