// Altın Avı simülasyonu: toplama, yavaşlama, çarpınca saçılma, kasa, altın yağmuru, tur sonu, botlar ve maç. Sunucu ve tarayıcı gerekmez.
import { GOLD, VAULTS, vaultOf, slowOf, createGold, resetGold, stepGold, createMatch, scoreRound, nextRound, matchTable } from '../shared/gold.js';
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
  for (let i = 0; i < seconds * 60 && !until(); i++) events.push(...stepGold(world, inputs(i), STEP, cfg));
  return events;
};
const place = (car, x, z, heading = 0, speed = 0) => Object.assign(car.kart, { x, z, heading, moveDir: heading, speed });
const idle = { throttle: false, brake: false, steer: 0, drift: false, turbo: false };
const gas = { ...idle, throttle: true };
const duo = () => createGold([{ name: 'A' }, { name: 'B' }], 2, 4);
// sahayı boşaltır, yeni altın düşmesin
const quiet = w => { w.coins = []; w.nextCoin = w.nextNugget = 1e9; w.rained = true; };

{
  const w = duo();
  check('başta sahada altın var', w.coins.length > 15);
  check('herkesin ayrı kasası var, araç kendi kasasının önünde', w.vaults[0] !== w.vaults[1] && w.cars.every(c => Math.hypot(c.kart.x - vaultOf(w, c).x, c.kart.z - vaultOf(w, c).z) < 10));
  const before = w.coins.length;
  run(w, countdown - 0.1, () => ({ 0: gas, 1: gas }));
  check('geri sayımda kimse altın almaz', w.coins.length === before && w.cars.every(c => c.carried === 0));
}
{
  const w = duo();
  run(w, countdown + 0.05, () => ({}));
  quiet(w);
  const [a, b] = w.cars;
  place(b, 30, 30); place(a, 0, -20, 0, 0);
  for (let i = 0; i < 6; i++) w.coins.push({ id: 100 + i, x: 0, z: -14 + i * 3, v: 1, wait: 0 });
  w.coins.push({ id: 200, x: 0, z: 6, v: GOLD.nugget, wait: 0 });
  const events = run(w, 2, () => ({ 0: gas, 1: idle }));
  check('üstünden geçilen altın alınır', a.carried === 6 + GOLD.nugget && events.filter(e => e.type === 'coin' && e.car === 0).length === 7, `${a.carried}`);
  check('külçe 5 altın sayılır', events.some(e => e.type === 'coin' && e.v === GOLD.nugget));
}
{
  // yük hızı düşürür
  const top = carried => {
    const w = duo();
    run(w, countdown + 0.05, () => ({}));
    quiet(w);
    place(w.cars[1], 30, 30); place(w.cars[0], -30, -40, 0);
    w.cars[0].carried = carried; w.cars[0].guard = 1e9;
    run(w, 3, () => ({ 0: gas, 1: idle }));
    return w.cars[0].kart.speed;
  };
  const light = top(0), heavy = top(30);
  check('taşıdıkça yavaşlarsın', heavy < light * (1 - slowOf(30) * 0.7), `${light.toFixed(1)} → ${heavy.toFixed(1)}`);
  check('yavaşlamanın sınırı var', slowOf(1000) === GOLD.maxSlow);
}
{
  const w = duo();
  run(w, countdown + 0.05, () => ({}));
  quiet(w);
  const [a, b] = w.cars;
  b.carried = 10;
  place(b, 0, 0, -Math.PI / 2); place(a, -2.9, 0, Math.PI / 2, 22);
  const events = run(w, 2 / 60, () => ({ 0: gas, 1: idle }));
  const rob = events.find(e => e.type === 'rob');
  check('hızla çarpan, rakibin yarısını saçar', rob && rob.car === b.id && rob.other === a.id && b.carried === 5 && w.coins.reduce((s, c) => s + c.v, 0) === 5, `${b.carried} kaldı`);
  check('saçılan altın hemen alınamaz', w.coins.every(c => c.wait > w.time));
  check('çarpılan savrulur', Math.hypot(b.kx, b.kz) > 3);
  place(a, -2.9, 0, Math.PI / 2, 22); b.kx = b.kz = 0; place(b, 0, 0, -Math.PI / 2); w.rams.clear();
  run(w, 2 / 60, () => ({ 0: gas, 1: idle }));
  check('soyulan kısa süre korunur', b.carried === 5);
  // yavaş değme soymaz
  b.guard = 0; w.rams.clear(); a.carried = 0; b.kx = b.kz = 0;
  place(b, 20, 0, -Math.PI / 2); place(a, 17.2, 0, Math.PI / 2, 4);
  const soft = run(w, 2 / 60, () => ({ 0: idle, 1: idle }));
  check('yavaş değme soymaz', !soft.some(e => e.type === 'rob') && b.carried === 5);
  // turboyla çarpma daha çok saçar
  b.carried = 10; b.guard = 0; w.rams.clear(); b.kx = b.kz = 0;
  place(b, -20, 20, -Math.PI / 2); place(a, -22.9, 20, Math.PI / 2, 26); Object.assign(a.kart, { bigActive: true, bar: 1 });
  const hard = run(w, 2 / 60, () => ({ 0: { ...gas, turbo: true }, 1: idle }));
  check('turboyla çarpınca daha çok saçılır', hard.some(e => e.type === 'rob' && e.turbo && e.amount === 7), `${b.carried} kaldı`);
}
{
  const w = duo();
  run(w, countdown + 0.05, () => ({}));
  quiet(w);
  const [a] = w.cars, v = vaultOf(w, a);
  a.carried = 13;
  place(a, v.x, v.z);
  const events = run(w, 2 / 60, () => ({}));
  check('kasaya girince elindeki güvene alınır', a.carried === 0 && a.banked === 13 && events.some(e => e.type === 'bank' && e.amount === 13));
  const other = VAULTS[w.vaults[1]];
  a.carried = 4; place(a, other.x, other.z);
  run(w, 2 / 60, () => ({}));
  check('başkasının kasası işe yaramaz', a.carried === 4 && a.banked === 13);
  a.carried = 0; a.banked = 13; place(a, 0, 0, 0, 22);
  w.cars[1].carried = 0; place(w.cars[1], 2.9, 0.1, -Math.PI / 2, 22);
  run(w, 2 / 60, () => ({}));
  check('kasadaki altın çalınamaz', a.banked === 13);
}
{
  const w = createGold([], 8, 4242);
  const events = run(w, countdown + GOLD.time + 1);
  check('altın yağmuru bir kez yağar', events.filter(e => e.type === 'rain').length === 1);
  check('tur süre bitince biter', w.over && events.filter(e => e.type === 'arenaOver').length === 1);
  const top = Math.max(...w.cars.map(c => c.banked));
  check('kasası en dolu olan kazanır (elde taşınan sayılmaz)', w.winner === null || w.cars[w.winner].banked === top, w.cars.map(c => `${c.banked}+${c.carried}`).join(' '));
  check('kimse elenmez', w.cars.every(c => !c.out));
  check('botlar altın toplayıp kasaya götürür', w.cars.filter(c => c.banked > 10).length >= 6);
  check('botlar birbirini soyar', events.filter(e => e.type === 'rob').length > 10, `${events.filter(e => e.type === 'rob').length} soygun`);
  check('altınlar sahada birikmez', w.coins.length < GOLD.maxCoins + GOLD.rainCount + 30, `${w.coins.length} yerde`);
  const banked = w.cars.map(c => c.banked), coins = w.coins.length;
  run(w, 1);
  check('tur bitince kimse kasaya altın koyamaz', w.cars.every((c, i) => c.banked === banked[i]) && w.coins.length === coins);
}
{
  const w = createGold([], 8, 7);
  const match = createMatch(w);
  let rounds = 0, tableOk = true, resetOk = true;
  while (rounds < 30) {
    run(w, countdown + GOLD.time + 0.5, () => ({}), () => w.over);
    scoreRound(match, w);
    const table = matchTable(match, w);
    tableOk &&= table.length === 8 && table.every((r, i) => !i || table[i - 1].wins >= r.wins);
    rounds++;
    if (match.champion !== null) break;
    nextRound(match); resetGold(w, 100 + rounds);
    resetOk &&= w.cars.every(c => c.carried === 0 && c.banked === 0 && c.guard === 0) && w.coins.length > 15 && new Set(w.vaults).size === 8;
  }
  check('maç bir şampiyonla biter', match.champion !== null && match.wins[match.champion] === 3, `${rounds} tur`);
  check('tablo galibiyete göre sıralı', tableOk);
  check('yeni turda altınlar ve kasalar sıfırlanır', resetOk);
}

console.log(`\n${passed} geçti, ${failed} kaldı`);
process.exit(failed ? 1 : 0);
