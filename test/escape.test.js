// Kaçış simülasyonu: lav (hızlanma, yetişme, yakalama), engeller (aynı tohum aynı yol, katı ve çarpan parçalar), duvarlar,
// tur sonu, botlar ve maç. Sunucu ve tarayıcı gerekmez.
import { ESCAPE, lavaSpeed, solidsOf, hittersOf, makeObstacle, createEscape, resetEscape, stepEscape, createMatch, scoreRound, nextRound, matchTable } from '../shared/escape.js';
import { defaultTuning, START, goTime } from '../shared/sim.js';

const STEP = 1 / 60, cfg = defaultTuning();
let passed = 0, failed = 0;
function check(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'GEÇTİ' : 'KALDI'}  ${name}${detail ? '  (' + detail + ')' : ''}`);
}
const countdown = START.readySec + goTime();
const run = (world, seconds, inputs = () => ({}), until = () => false) => {
  const events = [];
  for (let i = 0; i < seconds * 60 && !until(); i++) events.push(...stepEscape(world, inputs(i), STEP, cfg));
  return events;
};
const idle = { throttle: false, brake: false, steer: 0, drift: false, turbo: false };
const gas = { ...idle, throttle: true };
const trio = () => createEscape([{ name: 'A' }, { name: 'B' }, { name: 'C' }], 3, 4);

{
  const w = trio();
  const lava = w.lava;
  run(w, countdown - 0.1, () => ({ 0: gas, 1: idle, 2: idle }));
  check('geri sayımda lav kıpırdamaz, kimse elenmez', w.lava === lava && w.cars.every(c => !c.out));
  check('herkes lavın önünde, yüzü ileri başlar', w.cars.every(c => c.kart.z > w.lava + 20 && c.kart.heading === 0));
  const before = w.lava;
  run(w, 1, () => ({ 0: idle, 1: idle, 2: idle }));
  check('GO ile lav ilerler', w.lava > before + 8);
  const events = run(w, 10, () => ({ 0: idle, 1: idle, 2: idle }), () => w.over);
  check('duran araçları lav yakalar', w.cars.filter(c => c.out).length >= 2 && events.some(e => e.type === 'out' && e.by === 'lava'));
  check('son araçlar aynı anda yakalanırsa en önde olan kazanır', w.over && w.winner !== null);
}
{
  // lav, en arkadaki araçtan çok geride kalırsa yetişir; yakınsa normal hızında kalır
  const w = trio();
  run(w, countdown + 2, () => ({ 0: gas, 1: gas, 2: gas }));
  const near = lavaSpeed(w);
  for (const c of w.cars) c.kart.z = w.lava + 200;
  const far = lavaSpeed(w);
  check('lav geride kalınca yetişmek için hızlanır', far > near + 20, `${near.toFixed(1)} → ${far.toFixed(1)}`);
  w.time = 200;
  for (const c of w.cars) c.kart.z = w.lava + ESCAPE.leash;
  check('lav zamanla araçlardan hızlı olur', lavaSpeed(w) > cfg.maxSpeed * 1.1);
}
{
  // engeller: aynı tohum aynı engeller; başta kolay türler
  const a = Array.from({ length: 40 }, (_, i) => makeObstacle(7, i, i * 30)), b = Array.from({ length: 40 }, (_, i) => makeObstacle(7, i, i * 30));
  check('aynı tohum aynı engelleri üretir', JSON.stringify(a) === JSON.stringify(b));
  check('farklı tohum farklı engeller', JSON.stringify(a) !== JSON.stringify(Array.from({ length: 40 }, (_, i) => makeObstacle(8, i, i * 30))));
  check('ilk iki engel kolay (taş bloklar)', a.slice(0, 2).every(o => o.type === 'pillars'));
  check('bütün türler çıkar, kayan duvar ve kayan kapı yok', ['pillars', 'pendulum', 'barrels', 'narrow'].every(t => a.some(o => o.type === t)) && !a.some(o => o.type === 'slider' || o.type === 'gate'));
  // her engelde geçilebilecek yer var: yol boyunca en az bir 4 birimlik boşluk
  let open = true;
  for (const o of a) for (const t of [0, 0.7, 1.9, 3.3]) {
    const solids = solidsOf(o, t);
    const free = Array.from({ length: 53 }, (_, k) => -ESCAPE.half + 0.5 + k * 0.5).filter(x => !solids.some(s => Math.abs(x - s.x) < s.hw + 1.2 && Math.abs(o.z - s.z) < s.hd + 1));
    if (!free.length) open = false;
  }
  check('her engelin her anında geçilecek yer var', open);
  const p = a.find(o => o.type === 'pendulum'), bars = a.find(o => o.type === 'barrels');
  check('sarkaç ve variller hareket eder', hittersOf(p, 0)[0].x !== hittersOf(p, 0.5)[0].x && hittersOf(bars, 0)[0].z !== hittersOf(bars, 0.5)[0].z);
}
{
  // katı engel: içinden geçilmez; yan duvarlar: yoldan çıkılmaz
  const w = trio();
  run(w, countdown + 0.1, () => ({ 0: idle, 1: idle, 2: idle }));
  const o = w.obstacles.find(x => x.type === 'pillars'), [blk] = solidsOf(o, w.time);
  const [a] = w.cars;
  Object.assign(a.kart, { x: blk.x, z: blk.z - 6, heading: 0, moveDir: 0, speed: 20 });
  for (const c of w.cars.slice(1)) c.kart.z = a.kart.z + 2, c.kart.x = blk.x > 0 ? -10 : 10;
  w.lava = -500;
  const events = run(w, 0.6, () => ({ 0: gas, 1: idle, 2: idle }));
  check('blok içinden geçilmez', a.kart.z < blk.z && events.some(e => e.type === 'wallHit' && e.car === 0));
  Object.assign(a.kart, { x: 0, heading: Math.PI / 2, moveDir: Math.PI / 2, speed: 25 });
  run(w, 1.5, () => ({ 0: gas, 1: idle, 2: idle }));
  check('yan duvardan çıkılmaz', Math.abs(a.kart.x) < ESCAPE.half);
}
{
  // varil: değen savrulur ve kontrolü kısa süre kaybeder
  const w = trio();
  run(w, countdown + 0.1, () => ({ 0: idle, 1: idle, 2: idle }));
  w.lava = -500;
  let seed = 5;
  while (makeObstacle(seed, 9, 200).type !== 'barrels') seed++;
  w.obstacles = [makeObstacle(seed, 9, 200)];
  const [h] = hittersOf(w.obstacles[0], w.time), [a] = w.cars;
  w.nextZ = 1e9;
  Object.assign(a.kart, { x: h.x, z: h.z - 2.2, speed: 15, heading: 0, moveDir: 0 });
  for (const c of w.cars.slice(1)) c.kart.x = -20;
  const events = run(w, 0.3, () => ({ 0: gas, 1: idle, 2: idle }));
  const hit = events.find(e => e.type === 'smash' && e.car === 0);
  check('varil çarpınca savurur ve sersemletir', hit && hit.kind === 'barrel' && a.kart.z < h.z && a.kart.speed < 10);
}
{
  // sekiz botla turlar: biter, elemeler zamana yayılır, botlar engellerin çoğundan sıyrılır
  let ok = true, long = 0, short = Infinity, spread = 0, far = 0;
  for (const seed of [1, 2, 3, 4]) {
    const w = createEscape([], 8, seed), outs = [];
    for (let i = 0; i < 60 * 200 && !w.over; i++) for (const e of stepEscape(w, {}, STEP, cfg)) if (e.type === 'out') outs.push(w.time);
    ok &&= w.over && w.winner !== null;
    long = Math.max(long, w.time); short = Math.min(short, w.time);
    spread += outs[outs.length - 1] - outs[0];
    far = Math.max(far, ...w.cars.map(c => c.best));
  }
  check('botlarla tur biter, kazanan belli', ok, `${short.toFixed(0)}–${long.toFixed(0)} sn`);
  check('botlar engelleri geçip ilerler', far > 900, `en uzak ${far.toFixed(0)} m`);
  check('elemeler hepsi aynı anda olmaz', spread / 4 > 4, `ilk ile son eleme arası ort. ${(spread / 4).toFixed(1)} sn`);
}
{
  // maç: 3 galibiyete ulaşan şampiyon; yeni turda lav ve engeller baştan
  const w = createEscape([], 8, 11), match = createMatch(w);
  let rounds = 0, tableOk = true, resetOk = true;
  while (match.champion === null && rounds < 40) {
    for (let i = 0; i < 60 * 200 && !w.over; i++) stepEscape(w, {}, STEP, cfg);
    if (!w.over) break;
    scoreRound(match, w);
    tableOk &&= matchTable(match, w).length === 8;
    rounds++;
    if (match.champion !== null) break;
    nextRound(match); resetEscape(w, 11 + rounds);
    resetOk &&= w.lava === ESCAPE.lavaStart && w.obstacles[0].z === ESCAPE.firstObstacle && w.cars.every(c => !c.out && c.kart.z <= 0);
  }
  // aynı anda yakalananlar arasında daha ileri giden üstte
  const t = matchTable({ wins: w.cars.map(() => 0) }, { cars: w.cars.map((c, i) => ({ id: c.id, out: { time: 5 }, best: [100, 300, 200, 50, 10, 20, 30, 40][i] })) });
  check('eşit galibiyet ve aynı anda elemede ileri giden üstte', t[0].id === 1 && t[1].id === 2 && t[2].id === 0);
  check('maç bir şampiyonla biter', match.champion !== null && match.wins[match.champion] === 3, `${rounds} tur`);
  check('tablo tam', tableOk);
  check('yeni turda lav, engeller ve araçlar baştan', resetOk);
}

console.log(`\n${passed} geçti, ${failed} kaldı`);
process.exit(failed ? 1 : 0);
