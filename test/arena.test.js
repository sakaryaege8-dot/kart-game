// İz Arenası simülasyonu: iz, elenme, tur sonu ve botlar. Sunucu ve tarayıcı gerekmez.
import { ARENA, BOX, POWERS, wipeTrails, TRAIL, MATCH, createMatch, scoreRound, nextRound, matchTable, trailGap, countdown, radiusAt, trailLife, createArena, resetArena, stepArena, buildGrid, crashOf } from '../shared/arena.js';
import { defaultTuning } from '../shared/sim.js';

const STEP = 1 / 60, cfg = defaultTuning();
let passed = 0, failed = 0;
function check(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'GEÇTİ' : 'KALDI'}  ${name}${detail ? '  (' + detail + ')' : ''}`);
}
const run = (world, seconds, inputs = () => ({}), until = () => false) => {
  const events = [];
  for (let i = 0; i < seconds * 60 && !until(); i++) events.push(...stepArena(world, inputs(i), STEP, cfg));
  return events;
};
// iki insan araç: botlar karışmadan kurallar tek tek sınanır
const pair = () => createArena([{ name: 'A' }, { name: 'B' }], 2, 5);
const place = (car, x, z, heading) => Object.assign(car.kart, { x, z, heading, moveDir: heading });
const straight = { throttle: false, brake: false, steer: 0, drift: false, turbo: false };

{
  const w = pair(), [a] = w.cars, x = a.kart.x, z = a.kart.z;
  run(w, countdown() - 0.1);
  check('geri sayımda araç ve iz yok', a.kart.x === x && a.kart.z === z && a.trail.length === 0);
  run(w, 0.6);
  check('GO sonrası gaza basmadan ilerler', Math.hypot(a.kart.x - x, a.kart.z - z) > 1 && a.trail.length > 0);
}
{
  const w = pair(), [a, b] = w.cars;
  run(w, countdown() + 0.05);
  place(a, 0, ARENA.radius - 12, 0); place(b, -30, -30, Math.PI);
  const events = run(w, 3, () => ({ 0: straight, 1: straight }), () => !!a.out);
  check('duvara çarpan elenir', a.out?.by === 'wall');
  check('son kalan turu kazanır', w.over && w.winner === b.id && events.some(e => e.type === 'arenaOver'));
}
{
  const w = pair(), [a, b] = w.cars;
  run(w, countdown() + 0.05);
  place(a, -30, 0, Math.PI / 2); place(b, 40, -40, Math.PI);
  run(w, 1.4);
  place(b, -20, -18, 0);                         // A'nın izine dik gelir
  a.kart.speed = b.kart.speed = 25;
  run(w, 1.5, () => ({}), () => !!b.out || !!a.out);
  check('başkasının izine çarpan elenir', b.out?.by === a.id && !a.out, `A ${a.out?.by} B ${b.out?.by}`);
}
{
  const w = pair(), [a, b] = w.cars;
  run(w, countdown() + 0.05);
  place(a, -40, -30, 0); place(b, 40, -30, 0);
  run(w, 2);
  check('düz giderken kendi izi zararsız', !a.out && !b.out);
}
{
  // dar daire: drift ile dönen araç kendi izine geri gelir
  const w = pair(), [a, b] = w.cars;
  run(w, countdown() + 0.05);
  place(a, 0, 0, 0); place(b, 60, -60, 0);
  w.nextBox = Infinity;                          // araya kutu (kalkan, hayalet) girmesin
  w.time = 40;                                  // turun ilerisi: iz tam daireden uzun
  a.kart.speed = 24;
  run(w, 7, () => ({ 0: { ...straight, steer: 1 } }), () => !!a.out);
  check('kendi izine dönen elenir', a.out?.by === a.id, `${a.out?.by}`);
}
{
  const w = pair(), [a, b] = w.cars;
  run(w, countdown() + 0.05);
  place(a, -30, -40, 0); place(b, 30, -40, 0);
  const turn = () => ({ 0: { ...straight, steer: 0.2 }, 1: { ...straight, steer: -0.2 } });
  run(w, 3.6, turn);
  const oldest = w.time - a.trail[0].t;
  check('iz süresi dolunca silinir', oldest <= trailLife(w.time) + STEP * 2, `${oldest.toFixed(2)} / ${trailLife(w.time).toFixed(2)} sn`);
  check('iz tur ilerledikçe uzar ve sınırlı kalır', trailLife(30) > trailLife(0) && trailLife(1000) === TRAIL.maxLife);
}
{
  const w = pair(), [a, b] = w.cars;
  run(w, countdown() + 0.05);
  place(a, 0, 0, 0); place(b, 0.5, -1.0, 0);
  b.trail.push({ x: -5, z: 0, t: w.time, s: 0 }, { x: 5, z: 0, t: w.time, s: 10 });
  buildGrid(w);
  check('iz parçasının üstündeki araç çarpışmada görülür', crashOf(w, a)?.by === b.id);
}
{
  const w = pair(), [a, b] = w.cars, match = createMatch(w);
  check('bitmemiş tur puanlanmaz', !scoreRound(match, w) && match.wins.every(n => n === 0));
  run(w, countdown() + 0.05);
  place(a, 0, ARENA.radius - 12, 0); place(b, -60, ARENA.radius - 90, 0);
  b.kart.speed = 28;
  run(w, 3, () => ({}), () => w.over);
  check('biten tur bir kez puanlanır', scoreRound(match, w) && !scoreRound(match, w) && match.wins[b.id] === 1 && match.champion === null);
  check('tabloda kazanan üstte', matchTable(match, w)[0].id === b.id);
  run(w, 6);
  check('kazanan durur ve arenada kalır', Math.abs(b.kart.speed) < 0.5 && Math.hypot(b.kart.x, b.kart.z) < ARENA.radius, `hız ${b.kart.speed.toFixed(1)}`);
  for (let i = 1; i < MATCH.target; i++) { nextRound(match); scoreRound(match, w); }
  check('hedef galibiyette maç biter', match.champion === b.id && match.round === MATCH.target);
  const draw = createMatch(w);
  scoreRound(draw, { over: true, winner: null });
  check('berabere turda galibiyet yazılmaz', draw.scored && draw.wins.every(n => n === 0) && draw.champion === null);
}
{
  // botlarla baştan sona bir maç
  const w = createArena([], 8, 3), match = createMatch(w);
  for (let seed = 3; match.champion === null && match.round < 40; seed++) {
    run(w, 180, () => ({}), () => w.over);
    scoreRound(match, w);
    if (match.champion === null) { nextRound(match); resetArena(w, seed + 1); }
  }
  check('botlu maç şampiyonla biter', match.champion !== null && match.wins[match.champion] === MATCH.target, `${match.round} tur`);
}
{
  const w = pair(), [a, b] = w.cars;
  run(w, countdown() + 0.05);
  place(a, 0, 0, 0); place(b, 40, -40, 0);
  b.trail = [{ x: 2, z: 0, t: w.time, s: 0 }];
  check('yakındaki izin uzaklığı ölçülür', Math.abs(trailGap(w, a) - 2) < 0.01);
}
{
  check('alan 30. saniyeye kadar tam, sonra en küçük boya kadar daralır', radiusAt(0) === ARENA.radius && radiusAt(ARENA.shrinkAfter) === ARENA.radius
    && radiusAt(ARENA.shrinkAfter + 10) === ARENA.radius - 10 * ARENA.shrinkRate && radiusAt(1000) === ARENA.minRadius);
  const w = pair(), [a, b] = w.cars;
  run(w, countdown() + 0.05);
  w.time = ARENA.shrinkAfter - 0.5;
  place(a, -(ARENA.radius - 12), 0, 0); place(b, 0, 0, Math.PI / 2);
  a.kart.speed = b.kart.speed = 0;
  a.kart.stallTimer = b.kart.stallTimer = 99;       // yerlerinde dursunlar: yalnızca duvar yaklaşsın
  run(w, 3, () => ({}), () => !!a.out);
  check('daralmadan önce kenardaki araç güvende', w.time > ARENA.shrinkAfter);
  run(w, 8, () => ({}), () => !!a.out);
  check('kapanan duvar dışarıda kalanı eler', a.out?.by === 'wall' && !b.out);
}
{
  const w = pair(), [a] = w.cars;
  run(w, countdown() + 0.05);
  place(a, 0, 0, 0); a.kart.speed = 25;
  run(w, 1, () => ({ 0: { ...straight, steer: 1, drift: true } }));
  check('arenada drift yapılamaz', !a.kart.drifting);
}
console.log('Kutular ve güçler');
{
  const w = pair(), [a, b] = w.cars;
  const park = () => { run(w, countdown() + 0.05); place(a, -60, 0, 0); place(b, 60, 0, 0); for (const c of w.cars) { c.kart.speed = 0; c.kart.stallTimer = 999; } };
  park();
  w.time = BOX.every - 0.1; run(w, 0.3);
  check('10. saniyede 2 kutu çıkar', w.boxes.length === BOX.count && w.boxes.every(x => Math.hypot(x.x, x.z) < ARENA.radius));
  w.time = BOX.every * 2 - 0.05; run(w, 0.2); w.time = BOX.every * 3 - 0.05; run(w, 0.2);
  check('sahada en fazla 4 kutu durur', w.boxes.length === BOX.max);
  const first = w.boxes[0];
  place(a, first.x, first.z, 0);
  const got = run(w, 0.1).find(e => e.type === 'box');
  check('kutuya değen güç alır', !!got && got.car === a.id && (POWERS[got.power].held ? a.power === got.power : a.shield) && !w.boxes.includes(first));
  a.power = 'ghost'; const second = w.boxes[0]; place(a, second.x, second.z, 0); run(w, 0.1);
  check('eli doluyken kutu alınmaz', w.boxes.includes(second));
  w.time = ARENA.shrinkAfter + 80; run(w, 0.05);
  check('kapanan alandaki kutular kaybolur', w.boxes.every(x => Math.hypot(x.x, x.z) < ARENA.minRadius));
}
// A'nın dümdüz izine dik gelen B: power verilir, istenirse kullanılır
function cross(power, { use = true, shield = 0, giant = false, lane = 0 } = {}) {
  const w = pair(), [a, b] = w.cars;
  run(w, countdown() + 0.05);
  place(a, -30, 0, Math.PI / 2); place(b, 60, -60, Math.PI);
  a.kart.speed = 25;
  if (giant) a.giant = 10;
  run(w, 1.6);
  place(b, -12 + lane, -14, 0); b.kart.speed = 25; b.power = power; b.shield = shield;
  const events = run(w, 1.4, i => ({ 1: { ...straight, use: use && i === 12 } }), () => !!b.out || !!a.out);
  return { w, a, b, events };
}
{
  check('güçsüz araç ize çarpınca elenir', !!cross(null).b.out);
  const ghost = cross('ghost');
  check('hayalet izin içinden geçer', !ghost.b.out && !ghost.b.power && ghost.b.kart.z > 4, `z ${ghost.b.kart.z.toFixed(1)}`);
  const jump = cross('jump');
  check('sıçrayan izin üstünden atlar ve havada iz bırakmaz', !jump.b.out && jump.b.kart.z > 4 && jump.b.trail.some(p => p.cut));
  const wipe = cross('wipe');
  check('iz silici yolu açar', !wipe.b.out && wipe.b.kart.z > 4 && wipe.a.trail.some(p => p.cut) );
  buildGrid(wipe.w);
  check('silinen yerin iki ucu birbirine bağlanmaz', wipe.a.trail.every((p, i, t) => !i || p.cut || Math.hypot(p.x - t[i - 1].x, p.z - t[i - 1].z) < 5));
  const shield = cross(null, { shield: BOX.shieldTime });
  check('kalkan bir izden bir kez kurtarır', !shield.b.out && !shield.b.shield && shield.events.some(e => e.type === 'shield'));
  {
    const w = pair(), [a] = w.cars;
    run(w, countdown() + 0.05); w.nextBox = Infinity;
    a.shield = BOX.shieldTime; a.kart.stallTimer = w.cars[1].kart.stallTimer = 99;
    run(w, BOX.shieldTime - 0.5); const open = a.shield > 0;
    run(w, 1);
    check(`kalkan ${BOX.shieldTime} saniye sonra söner`, BOX.shieldTime === 10 && open && a.shield === 0);
  }
  const giant = cross(null, { giant: true });
  check('dev iz kalın bırakılır', giant.a.trail.filter(p => p.w).length > 20 && giant.b.out?.by === giant.a.id);
  const w = pair(), [a] = w.cars;
  run(w, countdown() + 0.05); a.power = 'giant';
  run(w, 0.1, () => ({ 0: { ...straight, use: true } }));
  check(`dev iz ${BOX.giantTime} saniye sürer`, BOX.giantTime === 5 && a.giant > 4.8 && a.giant <= 5);
}
{
  const seen = new Set();
  for (let seed = 1; seed <= 12; seed++) {
    const w = createArena([], 8, seed);
    for (let i = 0; i < 180 * 60 && !w.over; i++) for (const e of stepArena(w, {}, STEP, cfg)) if (e.type === 'power' || e.type === 'box') seen.add(e.type + ':' + e.power);
  }
  check('botlar kutu alıp güç kullanır', [...seen].some(k => k.startsWith('box:')) && [...seen].filter(k => k.startsWith('power:')).length >= 3, [...seen].filter(k => k.startsWith('power:')).join(' '));
}
{
  const rounds = 12, results = [];
  const started = performance.now();
  for (let seed = 1; seed <= rounds; seed++) {
    const w = createArena([], 8, seed);
    run(w, 180, () => ({}), () => w.over);
    const outs = w.cars.filter(c => c.out).map(c => c.out.time).sort((x, y) => x - y);
    results.push({ over: w.over, time: w.time, first: outs[0], median: outs[Math.floor(outs.length / 2)], by: w.cars.filter(c => c.out).map(c => c.out.by === 'wall' ? 'wall' : c.out.by === c.id ? 'own' : 'other') });
  }
  const per = (performance.now() - started) / results.reduce((s, r) => s + r.time + countdown(), 0) / 60;
  const mean = key => results.reduce((s, r) => s + r[key], 0) / rounds;
  const causes = results.flatMap(r => r.by).reduce((o, k) => (o[k] = (o[k] || 0) + 1, o), {});
  console.log(`  bot turları: süre ort. ${mean('time').toFixed(1)} sn, ilk elenme ${mean('first').toFixed(1)} sn, ortanca ${mean('median').toFixed(1)} sn, sebepler ${JSON.stringify(causes)}, adım ${per.toFixed(2)} ms`);
  check('botlu turlar hep biter', results.every(r => r.over));
  check('botlar hemen elenmez', mean('median') > 8 && results.every(r => r.first > 0.8));
  check('botların çoğu ize çarparak elenir', (causes.other || 0) > (causes.wall || 0));
  check('simülasyon adımı hızlı', per < 3);
}
{
  const play = () => { const w = createArena([], 8, 99); run(w, 20); return JSON.stringify(w.cars.map(c => [c.kart.x, c.kart.z, c.out])); };
  check('aynı tohum aynı turu verir', play() === play());
}

console.log(`\n${passed} geçti, ${failed} kaldı`);
process.exit(failed ? 1 : 0);
