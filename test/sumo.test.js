// Sumo simülasyonu: itme (hız, ağırlık, turbo), kenardan düşme, düşüreni bulma, daralma, tur sonu, botlar ve maç. Sunucu ve tarayıcı gerekmez.
import { SUMO, radiusAt, standing, createSumo, resetSumo, stepSumo, createMatch, scoreRound, nextRound, matchTable } from '../shared/sumo.js';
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
  for (let i = 0; i < seconds * 60 && !until(); i++) events.push(...stepSumo(world, inputs(i), STEP, cfg));
  return events;
};
const place = (car, x, z, heading = 0, speed = 0) => Object.assign(car.kart, { x, z, heading, moveDir: heading, speed });
const idle = { throttle: false, brake: false, steer: 0, drift: false, turbo: false };
const still = () => ({ 0: idle, 1: idle, 2: idle });
// üç insan araç: botlar karışmadan kurallar tek tek sınanır
const trio = (vehicles = ['car', 'car', 'car']) => createSumo(vehicles.map((vehicle, i) => ({ name: 'ABC'[i], vehicle })), 3, 4);
// a, b'ye hızla çarpar (+x yönünde); b'nin savrulma hızı döner
function push(vehicles, speed, turbo = false) {
  const w = trio(vehicles);
  run(w, countdown + 0.1, still);
  const [a, b, c] = w.cars;
  place(c, 0, -30);
  place(a, -2.9, 0, Math.PI / 2, speed); place(b, 0, 0, -Math.PI / 2);
  if (turbo) Object.assign(a.kart, { bigActive: true, bar: 1 });
  const events = run(w, 1 / 60, () => ({ 0: { ...idle, turbo }, 1: idle, 2: idle }));
  return { w, a, b, kick: Math.hypot(b.kx, b.kz), events };
}

{
  const w = trio();
  const early = run(w, countdown - 0.1, () => ({ 0: { ...idle, throttle: true }, 1: idle, 2: idle }));
  check('geri sayımda kimse düşmez', w.cars.every(standing) && !early.some(e => e.type === 'drop'));
  check('araçlar halkada, yüzü ortaya dönük', w.cars.every(c => Math.abs(Math.hypot(c.kart.x, c.kart.z) - SUMO.radius * SUMO.start) < 0.5));
}
{
  const slow = push(['car', 'car'], 6), fast = push(['car', 'car'], 24);
  check('çarpışma rakibi savurur', fast.kick > 10 && fast.events.some(e => e.type === 'ram' && e.car === fast.b.id && e.other === fast.a.id), `${fast.kick.toFixed(1)}`);
  check('hızlı çarpan daha sert iter', fast.kick > slow.kick * 2.5, `${slow.kick.toFixed(1)} → ${fast.kick.toFixed(1)}`);
  check('çarpan, ittiği kişiye yazılır', fast.b.hitBy?.car === fast.a.id);
  const turbo = push(['car', 'car'], 24, true);
  check('turboyla çarpmak çok daha sert', turbo.kick > fast.kick * 1.6, `${turbo.kick.toFixed(1)}`);
  const truck = push(['truck', 'moto'], 20), moto = push(['moto', 'truck'], 20);
  check('ağır araç hafifi çok uçurur, tersi az', truck.kick > moto.kick * 3, `kamyon→motor ${truck.kick.toFixed(1)}, motor→kamyon ${moto.kick.toFixed(1)}`);
  const w = fast.w;
  run(w, 0.05, still);
  const again = run(w, 0.1, still).filter(e => e.type === 'ram').length;
  check('aynı iki araç üst üste itme saymaz', again === 0);
}
{
  // kenardan çıkan düşer, düşüş bitince elenir; düşüren yazılır
  const { w, a, b } = push(['car', 'car'], 24, true);
  place(b, SUMO.radius - 4, 0); b.kx = 30; b.kz = 0; b.hitBy = { car: a.id, time: w.time };
  place(a, 0, 0);
  const events = run(w, 0.6, still);
  check('platformdan çıkan düşer', b.fall > 0 && !b.out && events.some(e => e.type === 'drop' && e.car === b.id && e.by === a.id));
  const rest = run(w, SUMO.fallTime + 0.2, still);
  check('düşüş bitince elenir', b.out && b.out.by === a.id && rest.some(e => e.type === 'out' && e.car === b.id) && b.kart.y < -10);
  check('düşüren sayılır', w.pushed[a.id] === 1);
  check('iki araç kalınca tur bitmez, biri kalınca biter', !w.over || w.cars.filter(standing).length <= 1);
}
{
  // kendi kendine düşen: düşüren yok
  const w = trio();
  run(w, countdown + 0.1, still);
  const [a] = w.cars;
  place(a, SUMO.radius - 2, 0, Math.PI / 2, 20);
  const events = run(w, SUMO.fallTime + 0.5, still);
  check('kendi düşen kimsenin hanesine yazılmaz', a.out?.by === 'edge' && events.some(e => e.type === 'drop' && e.by === null) && w.pushed.every(n => n === 0));
}
{
  // daralma
  check('daralmadan önce tam boy', radiusAt(SUMO.shrinkAfter) === SUMO.radius && radiusAt(5) === SUMO.radius);
  check('sonra küçülür, en küçüğün altına inmez', radiusAt(SUMO.shrinkAfter + 10) < SUMO.radius && radiusAt(1e4) === SUMO.minRadius);
  const w = trio();
  run(w, countdown + 0.1, still);
  const [a, b, c] = w.cars;
  place(a, 0, 0); place(b, 5, 5); place(c, SUMO.radius - 5, 0);
  run(w, SUMO.shrinkAfter + 6, still);
  check('küçülen platformun dışında kalan düşer', c.fall > 0 || c.out);
  check('ortada duran düşmez', standing(a) && standing(b));
  check('tek kalan turu alır', w.over === false || w.winner !== null);
}
{
  // iki araç aynı anda düşerse berabere
  const w = trio();
  run(w, countdown + 0.1, still);
  const [a, b, c] = w.cars;
  place(c, 0, 0);
  run(w, 0.1, still);
  place(a, SUMO.radius + 1, 0); place(b, -SUMO.radius - 1, 0); place(c, 0, SUMO.radius + 1);
  run(w, 0.2, still);
  check('son araçlar aynı anda düşerse berabere', w.over && w.winner === null);
}
{
  // sekiz botla turlar: biter, itme olur, düşüşlerin çoğu itmeyle
  let ok = true, rams = 0, pushedDrops = 0, drops = 0, long = 0, short = Infinity;
  for (const seed of [1, 2, 3, 4]) {
    const w = createSumo([], 8, seed);
    for (let i = 0; i < 60 * 180 && !w.over; i++) for (const e of stepSumo(w, {}, STEP, cfg)) {
      if (e.type === 'ram') rams++;
      if (e.type === 'drop') { drops++; if (e.by !== null) pushedDrops++; }
    }
    ok &&= w.over;
    long = Math.max(long, w.time); short = Math.min(short, w.time);
  }
  check('botlarla tur biter', ok, `${short.toFixed(0)}–${long.toFixed(0)} sn`);
  check('botlar birbirini iter', rams >= 100, `4 turda ${rams} itme`);
  check('düşüşlerin çoğu itmeyle', pushedDrops >= drops * 0.6, `${pushedDrops}/${drops}`);
}
{
  // maç: 3 galibiyete ulaşan şampiyon; yeni turda her şey sıfırlanır
  const w = createSumo([], 8, 11), match = createMatch(w);
  let rounds = 0, tableOk = true, resetOk = true;
  while (match.champion === null && rounds < 40) {
    for (let i = 0; i < 60 * 180 && !w.over; i++) stepSumo(w, {}, STEP, cfg);
    if (!w.over) break;
    scoreRound(match, w);
    const table = matchTable(match, w);
    tableOk &&= table[0].wins >= table[table.length - 1].wins && table.length === 8;
    rounds++;
    if (match.champion !== null) break;
    nextRound(match); resetSumo(w, 11 + rounds);
    resetOk &&= w.pushed.every(n => n === 0) && w.cars.every(c => !c.out && !(c.fall > 0) && c.kx === 0) && w.rams.size === 0;
  }
  check('maç bir şampiyonla biter', match.champion !== null && match.wins[match.champion] === 3, `${rounds} tur`);
  check('tablo galibiyete göre sıralı', tableOk);
  check('yeni turda düşme, savrulma ve sayaçlar sıfırlanır', resetOk);
}

console.log(`\n${passed} geçti, ${failed} kaldı`);
process.exit(failed ? 1 : 0);
