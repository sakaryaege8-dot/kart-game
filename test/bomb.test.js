// Bomba Parkı (Lunapark) simülasyonu: bombanın geçmesi, geri verme yasağı, patlama, tur sonu, engeller, tünel, dönen parçalar ve botlar. Sunucu ve tarayıcı gerekmez.
import { BOMB, PARK, armsAt, bombOf, pushOut, createBomb, resetBomb, stepBomb, createMatch, scoreRound, nextRound, matchTable } from '../shared/bomb.js';
import { defaultTuning, START, goTime, vehicleOf } from '../shared/sim.js';

const STEP = 1 / 60, cfg = defaultTuning();
let passed = 0, failed = 0;
function check(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'GEÇTİ' : 'KALDI'}  ${name}${detail ? '  (' + detail + ')' : ''}`);
}
const countdown = START.readySec + goTime();
const run = (world, seconds, inputs = () => ({}), until = () => false) => {
  const events = [];
  for (let i = 0; i < seconds * 60 && !until(); i++) events.push(...stepBomb(world, inputs(i), STEP, cfg));
  return events;
};
const place = (car, x, z, heading = 0) => Object.assign(car.kart, { x, z, heading, moveDir: heading, speed: 0 });
const idle = { throttle: false, brake: false, steer: 0, drift: false, turbo: false };
const still = () => ({ 0: idle, 1: idle, 2: idle });
// üç insan araç: botlar karışmadan kurallar tek tek sınanır
const trio = () => createBomb([{ name: 'A' }, { name: 'B' }, { name: 'C' }], 3, 4);

{
  const w = trio();
  run(w, countdown - 0.1, still);
  check('geri sayımda bomba yok', w.bombs.length === 0);
  const events = run(w, 0.3, still);
  check('GO ile bir bomba verilir', w.bombs.length === 1 && events.some(e => e.type === 'bombNew'));
  check('süre ilk bomba için ' + BOMB.fuse + ' sn', Math.abs(w.bombs[0].explodeAt - w.time - BOMB.fuse) < 0.4);
}
{
  const w = trio();
  run(w, countdown + 0.1, still);
  const [a, b, c] = w.cars, bomb = w.bombs[0];
  bomb.holder = a.id;
  place(a, -40, 60); place(b, -38, 60); place(c, 40, -60);
  const events = run(w, 0.1, still);
  check('bombalı araç değince bomba geçer', bomb.holder === b.id && events.some(e => e.type === 'pass' && e.car === b.id && e.from === a.id));
  const fuse = bomb.explodeAt;
  run(w, 0.3, still);
  check('bomba geçince süre sıfırlanmaz', bomb.explodeAt === fuse);
  place(a, -40, 60); place(b, -38, 60);
  run(w, 0.1, still);
  check(`veren ${BOMB.noReturn} sn geri alamaz`, bomb.holder === b.id);
  run(w, BOMB.noReturn, still, () => bomb.holder !== b.id);
  check('süre dolunca geri verilebilir', bomb.holder === a.id);
}
{
  const w = trio();
  run(w, countdown + 0.1, still);
  const [a, b, c] = w.cars, bomb = w.bombs[0];
  bomb.holder = c.id; bomb.explodeAt = w.time + 0.5;
  place(a, -40, 60); place(b, 40, -60); place(c, 60, 20);
  const events = run(w, 1, still);
  check('süre bitince bombalı elenir', c.out?.by === 'bomb' && events.some(e => e.type === 'boom' && e.car === c.id));
  check('patlamadan sonra bir süre bomba yok', w.bombs.length === 0);
  run(w, BOMB.gap + 0.1, still);
  check('yeni bomba ' + BOMB.gap + ' sn sonra gelir', w.bombs.length === 1);
  const fuse = w.bombs[0].explodeAt - w.time;
  check('yeni bombanın süresi kısalır', fuse < BOMB.fuse - BOMB.fuseStep + 0.01 && fuse > BOMB.fuse - BOMB.fuseStep - 0.8, `${fuse.toFixed(2)} sn`);
  const holder = w.cars[w.bombs[0].holder];
  w.bombs[0].explodeAt = w.time + 0.1;
  const end = run(w, 0.5, still);
  const winner = w.cars.find(car => car !== holder && !car.out);
  check('sona kalan turu kazanır', w.over && w.winner === winner.id && end.some(e => e.type === 'arenaOver'));
}
{
  // patlama yakındakini savurur
  const w = trio();
  run(w, countdown + 0.1, still);
  const [a, b, c] = w.cars, bomb = w.bombs[0];
  bomb.holder = a.id; bomb.explodeAt = w.time + 0.05;
  place(a, -40, 60); place(b, -34, 60); place(c, 40, -60);
  run(w, 0.5, still);
  const moved = Math.hypot(b.kart.x + 34, b.kart.z - 60);
  check('patlama yakındakini iter', moved > 1.5, `${moved.toFixed(1)} birim`);
}
{
  // engeller ve dış duvar: gaza basıp ileri giden araç içlerine giremez
  const w = trio();
  run(w, countdown + 0.1, still);
  const [a, b, c] = w.cars;
  w.bombs = [];
  w.nextBomb = Infinity;
  place(a, 0, 26, Math.PI); place(b, 0, 80, 0); place(c, 60, -12, -Math.PI / 2);
  const gas = { ...idle, throttle: true };
  run(w, 3, () => ({ 0: gas, 1: gas, 2: gas }));
  const inside = car => PARK.obstacles.concat(armsAt(w.time)).some(o => pushOut(o, car.kart.x, car.kart.z, vehicleOf(car.kart.vehicle).wallRadius * 0.6));
  check('atlıkarıncaya giremez', !inside(a) && Math.hypot(a.kart.x, a.kart.z) > 8);
  check('dış duvarı aşamaz', Math.hypot(b.kart.x, b.kart.z) <= PARK.radius);
  check('tezgaha giremez', !inside(c) && c.kart.x > 54);
}
{
  // rampa: üstünden hızla geçen alçak duvarın üstünden uçar
  const w = trio();
  run(w, countdown + 0.1, still);
  const [a] = w.cars, r = PARK.ramps[0];
  w.bombs = []; w.nextBomb = Infinity;
  place(a, r.x - r.tx * 12, r.z - r.tz * 12, Math.atan2(r.tx, r.tz));
  a.kart.speed = 24;
  const gas = { ...idle, throttle: true };
  let high = 0;
  const events = run(w, 1.6, () => ({ 0: gas, 1: idle, 2: idle }), () => { high = Math.max(high, a.kart.y); return false; });
  const along = (a.kart.x - r.x) * r.tx + (a.kart.z - r.z) * r.tz;
  check('rampadan havalanır ve alçak duvarı aşar', events.some(e => e.type === 'ramp') && high > 2 && along > 12, `en yüksek ${high.toFixed(1)}, ${along.toFixed(0)} birim ileride`);
}
{
  // korku tüneli: giren görünmez olur, bomba alamaz, öteki kapıdan içeri bakarak çıkar
  const w = trio();
  run(w, countdown + 0.1, still);
  const [a, b] = w.cars, [p, q] = PARK.tunnels, bomb = w.bombs[0];
  bomb.holder = b.id; bomb.explodeAt = Infinity;
  const out = Math.atan2(p.x, p.z);
  place(a, p.x, p.z, out); a.kart.speed = 6;
  place(b, p.x - Math.sin(out) * 3, p.z - Math.cos(out) * 3, out); w.cars[2].kart.x = 0; w.cars[2].kart.z = -60;
  const events = run(w, 0.3, still);
  check('tünele giren görünmez olur', a.tunnel > 0 && events.some(e => e.type === 'tunnelIn' && e.car === a.id));
  check('tüneldekine bomba geçmez', bomb.holder === b.id);
  run(w, PARK.tunnel.hide, still);
  const d = Math.hypot(a.kart.x - q.x, a.kart.z - q.z), inward = Math.cos(a.kart.heading - Math.atan2(-q.x, -q.z));
  check('öteki kapıdan içeri bakarak çıkar', a.tunnel === 0 && d < 10 && inward > 0.9 && Math.hypot(a.kart.x, a.kart.z) < PARK.radius, `kapıya ${d.toFixed(1)} birim`);
}
{
  // çarpışan araba pisti: duvara çarpan geri seker
  const w = trio();
  run(w, countdown + 0.1, still);
  const [a] = w.cars;
  w.bombs = []; w.nextBomb = Infinity;
  const walls = PARK.obstacles.filter(o => o.kind === 'bumper' && o.type === 'box'), wall = walls.find(o => o.hw > 10);
  const cx = walls.reduce((s, o) => s + o.x, 0) / walls.length, cz = walls.reduce((s, o) => s + o.z, 0) / walls.length;
  let nx = wall.uz, nz = -wall.ux;
  if ((cx - wall.x) * nx + (cz - wall.z) * nz < 0) { nx = -nx; nz = -nz; }          // duvardan pistin içine doğru
  place(a, wall.x + nx * 4, wall.z + nz * 4, Math.atan2(-nx, -nz)); a.kart.speed = 20;
  const events = run(w, 0.6, () => ({ 0: idle }));
  const away = (Math.sin(a.kart.moveDir) * nx + Math.cos(a.kart.moveDir) * nz) * a.kart.speed;
  check('tampon duvardan geri seker', events.some(e => e.type === 'boing') && away > 4, `${away.toFixed(1)} birim/sn geri`);
}
{
  // atlıkarıncanın dönen kolu önündeki aracı iter
  const w = trio();
  run(w, countdown + 0.1, still);
  const [a] = w.cars;
  w.bombs = []; w.nextBomb = Infinity;
  const arm = armsAt(w.time)[0], ahead = arm.angle + 0.25;
  const x = Math.sin(ahead) * 16, z = Math.cos(ahead) * 16;
  place(a, x, z, 0);
  run(w, 1.2, still);
  const moved = Math.hypot(a.kart.x - x, a.kart.z - z);
  const inside = armsAt(w.time).some(o => pushOut(o, a.kart.x, a.kart.z, vehicleOf(a.kart.vehicle).wallRadius * 0.6));
  check('dönen kol önündeki aracı iter', moved > 1.5 && !inside, `${moved.toFixed(1)} birim`);
}
{
  // şans çarkı: üstündeki duran aracı kendisiyle birlikte çevirir
  const w = trio();
  run(w, countdown + 0.1, still);
  const [a] = w.cars, S = PARK.spinner;
  w.bombs = []; w.nextBomb = Infinity;
  place(a, S.x + 3, S.z, 0);
  run(w, 1, still);
  check('şans çarkı üstündekini çevirir', Math.abs(a.kart.heading - S.spin) < 0.1 && Math.abs(Math.hypot(a.kart.x - S.x, a.kart.z - S.z) - 3) < 0.3, `yön ${a.kart.heading.toFixed(2)}`);
}
{
  // sekiz botla turlar: biter, bomba el değiştirir, kimse engelin içinde kalmaz
  let ok = true, passes = 0, stuck = 0, long = 0;
  for (const seed of [1, 2, 3]) {
    const w = createBomb([], 8, seed);
    for (let i = 0; i < 60 * 180 && !w.over; i++) {
      for (const e of stepBomb(w, {}, STEP, cfg)) if (e.type === 'pass') passes++;
      for (const car of w.cars) if (!car.out && car.air <= 0 && !(car.tunnel > 0) && PARK.obstacles.concat(armsAt(Math.max(0, w.time))).some(o => pushOut(o, car.kart.x, car.kart.z, vehicleOf(car.kart.vehicle).wallRadius * 0.5))) stuck++;
    }
    ok &&= w.over && w.winner !== null;
    long = Math.max(long, w.time);
  }
  check('botlarla tur biter', ok, `en uzun ${long.toFixed(0)} sn`);
  check('botlar bombayı birbirine verir', passes >= 15, `3 turda ${passes} geçiş`);
  check('botlar engelin içinde kalmaz', stuck === 0, `${stuck} kare`);
}

{
  // maç: turlar biter, galibiyet yazılır, 3 galibiyete ulaşan şampiyon olur; tablo verilen bombaları sayar
  const w = createBomb([], 8, 11), match = createMatch(w);
  let rounds = 0, tableOk = true, givenOk = true;
  while (match.champion === null && rounds < 40) {
    for (let i = 0; i < 60 * 180 && !w.over; i++) stepBomb(w, {}, STEP, cfg);
    if (!w.over) break;
    scoreRound(match, w);
    const table = matchTable(match, w);
    tableOk &&= table[0].wins >= table[table.length - 1].wins && table.length === 8;
    givenOk &&= w.given.reduce((a, b) => a + b, 0) > 0;
    rounds++;
    if (match.champion !== null) break;
    nextRound(match); resetBomb(w, 11 + rounds);
    givenOk &&= w.given.every(n => n === 0) && w.bombs.length === 0 && w.cars.every(c => !c.out && !(c.tunnel > 0));
  }
  check('maç bir şampiyonla biter', match.champion !== null && match.wins[match.champion] === 3, `${rounds} tur`);
  check('tablo galibiyete göre sıralı', tableOk);
  check('verilen bombalar sayılır, yeni turda sıfırlanır', givenOk);
}

console.log(`\n${passed} geçti, ${failed} kaldı`);
process.exit(failed ? 1 : 0);
