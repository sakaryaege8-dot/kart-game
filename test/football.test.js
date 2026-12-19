// Araba Futbolu kuralları: top, duvar, zıplama, vuruş, gol.
import { FOOTBALL, teamSize, createFootball, resetFootball, stepFootball, outside } from '../shared/football.js';
import { defaultTuning, vehicleCfg, vehicleOf, NEUTRAL_INPUT } from '../shared/sim.js';

let fails = 0, total = 0;
function check(name, ok, info = '') {
  total++; if (!ok) fails++;
  console.log(`${ok ? 'GEÇTİ' : 'KALDI'}  ${name}${info ? ` (${info})` : ''}`);
}
const DT = 1 / 60, cfg = vehicleCfg(defaultTuning(), 'car');
const world = createFootball([{ name: 'A', vehicle: 'car' }], 1, 5);
const me = world.cars[0], L = world.field.halfL, W = world.field.halfW;
const input = patch => ({ ...NEUTRAL_INPUT, ...patch });
const run = (seconds, patch = {}) => {
  const events = [];
  for (let i = 0; i < seconds / DT; i++) events.push(...stepFootball(world, { [me.id]: input(patch) }, DT, cfg));
  return events;
};
const start = () => { resetFootball(world, 5); while (world.time <= 0.05) run(DT); };
const park = () => Object.assign(me.kart, { x: 25, z: -20, speed: 0 });
const throwBall = patch => Object.assign(world.ball, { vx: 0, vy: 0, vz: 0, ...patch });

resetFootball(world, 5);
check('geri sayımda araç yerinde durur', (run(1, { throttle: true }), Math.abs(me.kart.z + L * 0.38) < 0.01));
start();
check('santrada top ortada', Math.hypot(world.ball.x, world.ball.z) < 0.01);

let events = run(2.6, { throttle: true });
check('gazla gidip topa vurunca top ileri gider', events.some(e => e.type === 'kick') && world.ball.z > 8, `z=${world.ball.z.toFixed(1)}`);

start(); park();
let top = 0, jumps = 0;
for (let i = 0; i < 90; i++) { jumps += run(DT, { use: true }).filter(e => e.type === 'jump').length; top = Math.max(top, me.kart.y); }
check('E zıplatır', top > 2 && top < 4, `${top.toFixed(2)} birim`);
check('basılı tutmak yeniden zıplatmaz, araç yere iner', jumps === 1 && me.kart.y === 0);

start(); park();
Object.assign(me.kart, { x: 0, z: -50 });
run(1.2, { throttle: true });
run(0.5, { throttle: true, drift: true, steer: 1 });
check('Space drift başlatır, zıplatmaz', me.kart.drifting && me.kart.y === 0);

start(); park();
throwBall({ x: 0, y: 12, z: 0 });
let low = 99, again = 0;
for (let i = 0; i < 180; i++) { run(DT); low = Math.min(low, world.ball.y); if (low <= FOOTBALL.ball) again = Math.max(again, world.ball.y); }
check('top yerden seker', low >= FOOTBALL.ball - 0.01 && again > 3.5 && again < 6, `${again.toFixed(1)}`);

start(); park();
throwBall({ x: W - 12, z: 0, vx: 40 });
run(0.6);
check('top yan duvardan döner', world.ball.vx < 0 && world.ball.x <= W - FOOTBALL.ball + 0.01);

start(); park();
let inside = true;
for (const a of [0.3, 0.8, 2.4, 3.9, 5.5]) {
  throwBall({ x: 0, y: FOOTBALL.ball, z: 0, vx: Math.sin(a) * 68, vz: Math.cos(a) * 68 });
  for (let i = 0; i < 300 && !world.celebrate; i++) { run(DT); if (outside(world.field, world.ball.x, world.ball.z, FOOTBALL.ball - 0.05)) inside = false; }
  if (world.celebrate) { start(); park(); }
}
check('en hızlı top sahadan çıkmaz', inside);

start(); park();
throwBall({ x: 0, z: L - 20, vz: 40 });
events = run(1);
check('kaleye giren top gol: turuncuya yazılır', world.score[0] === 1 && world.score[1] === 0 && events.filter(e => e.type === 'goal').length === 1);
run(FOOTBALL.celebrate);
check('golden sonra santra, skor korunur', Math.abs(world.ball.z) < 0.01 && world.time < 0 && world.score[0] === 1);

start(); park();
throwBall({ x: 0, z: 20 - L, vz: -40 });
run(1);
check('öbür kaleye giren maviye yazılır', world.score[1] === 1 && world.score[0] === 0);

start(); park();
throwBall({ x: 0, y: 15, z: L - 4, vz: 30, vy: 6 });
run(0.4);
check('üst direğin üstünden giden gol olmaz', world.score[0] === 0 && world.ball.z < L);

start();
Object.assign(me.kart, { x: W - 8, z: 0, heading: Math.PI / 2, moveDir: Math.PI / 2 });
throwBall({ x: W - 3, z: 0 });
let pinned = true;
for (let i = 0; i < 120; i++) { run(DT, { throttle: true }); if (outside(world.field, world.ball.x, world.ball.z, FOOTBALL.ball - 0.05)) pinned = false; }
check('duvara sıkıştırılan top duvarı geçmez', pinned, `top ${world.ball.x.toFixed(1)}`);

start();
Object.assign(me.kart, { x: 0, z: L - 20 });
throwBall({ x: 25, z: 0 });
run(2.5, { throttle: true });
const radius = vehicleOf('car').wallRadius;
check('araç kale içine girer, filede durur', me.kart.z > L && me.kart.z <= L + FOOTBALL.goalDepth - radius + 0.01, `z=${me.kart.z.toFixed(1)}`);

start(); park();
world.clock = 0.5; world.score = [2, 1];
events = run(1);
check('süre bitince öndeki takım kazanır', world.over && world.winner === 0 && events.some(e => e.type === 'fullTime'));
throwBall({ x: 0, z: L - 20, vz: 40 });
run(1);
check('maç bitince gol sayılmaz', world.score[0] === 2);

start(); park();
world.clock = 0.5;
events = run(1);
check('eşitlikte altın gol başlar: santra, süre durur', !world.over && world.golden && world.time < 0 && events.some(e => e.type === 'golden'));
while (world.time <= 0.05) run(DT);
park(); throwBall({ x: 0, z: 20 - L, vz: -40 });
run(1);
check('altın golü atan kazanır', world.over && world.winner === 1 && world.score[1] === 1);

start(); park();
const before = world.clock;
throwBall({ x: 0, z: L - 3, vz: 40 });
run(FOOTBALL.celebrate + 1);
check('gol kutlaması ve santra süreden düşmez', before - world.clock < 0.3, `${(before - world.clock).toFixed(2)} sn`);

check('takım boyu araç sayısından gelir', [1, 3, 4, 6, 7, 8].map(teamSize).join() === '3,2,2,3,4,4');
const full = createFootball([], 8, 3);
check('8 araç: 4 ve 4, büyük saha, herkes kendi yarısında', full.cars.filter(c => c.team === 0).length === 4 && full.field.halfL === 72
  && full.cars.every(c => (c.team === 0 ? c.kart.z < 0 : c.kart.z > 0) && !outside(full.field, c.kart.x, c.kart.z, 1)));

resetFootball(world, 6);
check('yeniden başlatınca skor sıfırlanır', world.score[0] === 0 && world.score[1] === 0 && !world.over && !world.golden && world.clock === FOOTBALL.time);

console.log(`\n${total - fails}/${total} kontrol geçti`);
process.exit(fails ? 1 : 0);
