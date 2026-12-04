// Boya Meydanı simülasyonu: kare boyama, rakibin karesini alma, duvarlar, güç kutuları, tur sonu, botlar ve maç. Sunucu ve tarayıcı gerekmez.
import { PAINT, PAINT_BOX, PAINT_HALF, cellAt, cellCenter, shareOf, createPaint, resetPaint, stepPaint, createMatch, scoreRound, nextRound, matchTable } from '../shared/paint.js';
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
  for (let i = 0; i < seconds * 60 && !until(); i++) events.push(...stepPaint(world, inputs(i), STEP, cfg));
  return events;
};
const place = (car, x, z, heading = 0, speed = 0) => Object.assign(car.kart, { x, z, heading, moveDir: heading, speed });
const idle = { throttle: false, brake: false, steer: 0, drift: false, turbo: false };
const gas = { ...idle, throttle: true };
const still = () => ({ 0: idle, 1: idle });
const duo = () => createPaint([{ name: 'A' }, { name: 'B' }], 2, 4);
const total = w => w.counts.reduce((a, b) => a + b, 0);

{
  const w = duo();
  run(w, countdown - 0.1, () => ({ 0: gas, 1: gas }));
  check('geri sayımda hiçbir kare boyanmaz', total(w) === 0 && w.paint.every(p => p === -1));
  run(w, 0.3, still);
  check('başlayınca aracın altındaki kare boyanır', w.paint[cellAt(w.cars[0].kart.x, w.cars[0].kart.z)] === 0 && w.counts[0] === 1);
}
{
  const w = duo();
  run(w, countdown + 0.05, still);
  const [a, b] = w.cars;
  place(b, 40, 40);
  place(a, -30, 0, Math.PI / 2, 20);
  run(w, 2, () => ({ 0: gas, 1: idle }));
  check('giden araç geçtiği yolu boyar', w.counts[0] > 12, `${w.counts[0]} kare`);
  // B aynı yoldan geçince kareler ona geçer
  const before = w.counts[0];
  place(a, 40, -40); a.kart.speed = 0;
  place(b, -30, 0, Math.PI / 2, 20);
  run(w, 2, () => ({ 0: idle, 1: gas }));
  check('rakibin karesinin üstünden geçince kare senin olur', w.counts[0] < before - 8 && w.counts[1] > 12, `A ${before} → ${w.counts[0]}, B ${w.counts[1]}`);
  check('sayaçlar ızgarayla tutarlı', w.counts[0] === w.paint.filter(p => p === 0).length && w.counts[1] === w.paint.filter(p => p === 1).length);
  check('oran 0-1 arasında', shareOf(w, 1) > 0 && shareOf(w, 1) < 1);
}
{
  const w = duo();
  run(w, countdown + 0.05, still);
  const [a, b] = w.cars;
  place(b, 0, -40);
  place(a, 0, 30, 0, 28);
  const events = run(w, 3, () => ({ 0: gas, 1: idle }));
  check('duvar meydanın dışına çıkarmaz', Math.abs(a.kart.z) < PAINT_HALF && Math.abs(a.kart.x) < PAINT_HALF, `z ${a.kart.z.toFixed(1)}`);
  check('duvara sert çarpınca olay gelir', events.some(e => e.type === 'wallHit' && e.car === a.id));
  check('drift ve turbo yok', !events.some(e => e.type === 'mini' || e.type === 'big'));
}
{
  const w = duo();
  run(w, countdown + 0.05, still);
  const [a, b] = w.cars;
  place(b, 40, 40);
  place(a, -20, -20);
  w.boxes.push({ id: 99, x: -20, z: -20 });
  const got = run(w, 0.1, still);
  check('kutuya değen güç alır', !!a.power && got.some(e => e.type === 'box' && e.car === a.id) && !w.boxes.some(b => b.id === 99));
  a.power = 'bomb';
  const before = w.counts[0];
  run(w, 2 / 60, () => ({ 0: { ...idle, use: true }, 1: idle }));
  check('boya bombası çevreyi bir anda boyar', w.counts[0] - before > 25 && !a.power, `+${w.counts[0] - before}`);
  a.power = 'bucket'; a.wasUse = false;
  place(a, 0, 0, 0);
  run(w, 2 / 60, () => ({ 0: { ...idle, use: true }, 1: idle }));
  const ahead = w.paint[cellAt(0, PAINT_BOX.bucketAhead)];
  check('boya kovası aracın önüne düşer', ahead === 0 && w.paint[cellAt(0, 8)] !== 0);
  a.power = 'wide'; a.wasUse = false;
  place(a, -30, 30, Math.PI / 2, 20);
  const c0 = w.counts[0];
  run(w, 1, () => ({ 0: { ...gas, use: true }, 1: idle }));
  const thin = w.counts[0] - c0;
  check('geniş fırça üç kare genişliğinde boyar', a.wide > 0 && thin > 18 && w.paint[cellAt(a.kart.x - 4, a.kart.z + PAINT.size)] === 0, `+${thin}`);
}
{
  const w = createPaint([], 8, 31337);
  const events = run(w, countdown + PAINT.time + 1);
  check('tur süre bitince biter', w.over && events.filter(e => e.type === 'arenaOver').length === 1);
  const top = Math.max(...w.counts);
  check('en çok boyayan kazanır', w.winner !== null && w.counts[w.winner] === top);
  check('kimse elenmez', w.cars.every(c => !c.out));
  check('botlar meydanın çoğunu boyar', total(w) > PAINT.cells ** 2 * 0.6, `%${Math.round(total(w) / PAINT.cells ** 2 * 100)}`);
  check('botlar güç kutusu toplayıp kullanır', events.some(e => e.type === 'box') && events.some(e => e.type === 'power'));
  check('herkes boyar', w.counts.every(n => n > 40), w.counts.join(' '));
  const frozen = total(w);
  run(w, 1);
  check('tur bitince boyama durur', total(w) === frozen && w.boxes.length === 0);
  const c = cellCenter(cellAt(10, -10));
  check('kare merkezi kendi karesinde', cellAt(c.x, c.z) === cellAt(10, -10));
}
{
  // maç: biri 3 tur alana dek
  const w = createPaint([], 8, 7);
  const match = createMatch(w);
  let rounds = 0, tableOk = true, resetOk = true;
  while (rounds < 30) {
    run(w, countdown + PAINT.time + 0.5, () => ({}), () => w.over);
    scoreRound(match, w);
    const table = matchTable(match, w);
    tableOk &&= table.length === 8 && table.every((r, i) => !i || table[i - 1].wins >= r.wins);
    rounds++;
    if (match.champion !== null) break;
    nextRound(match); resetPaint(w, 100 + rounds);
    resetOk &&= total(w) === 0 && w.paint.every(p => p === -1) && w.boxes.length === 0 && w.cars.every(c => !c.power && c.wide === 0);
  }
  check('maç bir şampiyonla biter', match.champion !== null && match.wins[match.champion] === 3, `${rounds} tur`);
  check('tablo galibiyete göre sıralı', tableOk);
  check('yeni turda boyalar ve güçler sıfırlanır', resetOk);
}

console.log(`\n${passed} geçti, ${failed} kaldı`);
process.exit(failed ? 1 : 0);
