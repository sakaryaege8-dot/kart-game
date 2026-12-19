// Araba Futbolu online: oda, takımlar, yapay gecikmeli sürüş, topun tahmini, golün sunucuda sayılması, maç sonu,
// sonradan katılan, kopan oyuncu ve botsuz maç.
// Çalıştırma: npm run test:football-online   (yaklaşık yarım dakika)
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { startServer } from '../server/index.js';
import { createOnlineArenaSession } from '../public/arena-net.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(check, ms, label) {
  const end = Date.now() + ms;
  while (!check()) { if (Date.now() > end) throw new Error('zaman aşımı: ' + label); await sleep(20); }
}
let passed = 0;
function ok(cond, label) { assert.ok(cond, label); passed++; console.log('  ✓ ' + label); }

const LAG = 60, JITTER = 20;       // tek yön gecikme (ms)
const server = await startServer({ port: 0, host: '127.0.0.1', lag: LAG, jitter: JITTER, roomOptions: { reconnectGrace: 30 } });
const url = `http://127.0.0.1:${server.port}`;
const idle = { throttle: false, brake: false, steer: 0, drift: false, turbo: false, use: false };

async function client() {
  const socket = io(url, { reconnection: false, transports: ['websocket'] });
  const c = { socket, room: null, starts: [], session: null, events: [], input: () => idle };
  socket.on('snap', s => c.session?.onSnapshot(s));
  socket.on('raceEnd', ({ raceId }) => { if (c.session?.raceId === raceId) c.session.end(); });
  socket.on('room', r => (c.room = r));
  socket.on('raceStart', start => {
    c.starts.push(start);
    c.session = createOnlineArenaSession({ start, rtt: 2 * LAG / 1000, send: msg => socket.emit('input', msg) });
  });
  await new Promise((res, rej) => { socket.once('connect', res); socket.once('connect_error', rej); });
  c.call = (ev, data) => socket.timeout(3000).emitWithAck(ev, data);
  return c;
}
const clients = [];
let last = performance.now();
const loop = setInterval(() => {
  const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  for (const c of clients) if (c.session) c.events.push(...c.session.update(dt, c.input()));
}, 16);

const host = await client(), guest = await client();
clients.push(host, guest);
const made = await host.call('create', { name: 'Sahip' });
const joined = await guest.call('join', { code: made.code, name: 'Konuk' });
const state = () => server.rooms.rooms.get(made.code);
const world = () => state().race.world;
const count = (c, type) => c.events.filter(e => e.type === type).length;
const put = (car, x, z, heading = 0, speed = 0) => Object.assign(car.kart, { x, z, heading, moveDir: heading, speed });
const park = () => { for (const car of world().cars.slice(2)) { car.bot = null; put(car, 20 + car.id * 2, car.id % 2 ? 30 : -30); } };

console.log('Oda ve başlangıç');
host.socket.emit('setFormat', 'football');
await until(() => guest.room?.format === 'football', 3000, 'seçim');
host.socket.emit('start');
await until(() => host.session && guest.session, 4000, 'maç başlangıcı');
ok(host.starts[0].football && host.starts[0].roster.length === 4, '2 oyuncuyla botlu maç 2\'ye 2 başladı');
ok(host.room.cup.football && host.room.cup.total === 1, 'tek maçlık seri kuruldu');
ok(host.session.world.football && host.session.mine.team === 0 && guest.session.mine.team === 1, 'oyuncular ayrı takımlarda');
ok(guest.session.world.field.halfL === world().field.halfL, 'saha boyu herkeste aynı');

console.log(`Gecikmeli sürüş (${LAG}+${JITTER} ms tek yön)`);
await until(() => world().time > 0.3, 10000, 'GO');
park();
put(world().cars[0], -20, -20); put(world().cars[1], 20, 20, Math.PI);
Object.assign(world().ball, { x: 0, z: 0, vx: 9, vz: 4 });
host.input = () => ({ ...idle, throttle: true, steer: 0.6 }); guest.input = () => ({ ...idle, throttle: true, steer: -0.6 });
await sleep(800);
for (const c of [host, guest]) Object.assign(c.session.stats, { corrections: 0, maxCorrection: 0, totalCorrection: 0, hardSnaps: 0 });
await sleep(2500);
for (const c of [host, guest]) {
  const s = c.session.stats;
  console.log(`    ${c === host ? 'sahip' : 'konuk'}: kendi düzeltme en çok ${s.maxCorrection.toFixed(2)}, sert ${s.hardSnaps}`);
  ok(s.maxCorrection < 2.5 && s.hardSnaps === 0, 'kendi aracında büyük düzeltme yok');
}
const gap = c => Math.hypot(c.session.world.ball.x - world().ball.x, c.session.world.ball.z - world().ball.z);
ok(gap(host) < 5 && gap(guest) < 5, `top tahmini sunucuya yakın (${gap(host).toFixed(2)} / ${gap(guest).toFixed(2)})`);
host.input = () => ({ ...idle, use: true });
await until(() => world().cars[0].h > 1, 3000, 'zıplama');
ok(true, 'zıplama sunucuya ulaşıyor');
host.input = guest.input = () => idle;
await sleep(900);

console.log('Gol sunucuda');
{
  const w = world(), L = w.field.halfL;
  for (const c of [host, guest]) c.events.length = 0;
  Object.assign(w, { time: 5, celebrate: 0 });
  Object.assign(w.ball, { x: 0, y: 2.2, z: L - 3, vx: 0, vy: 0, vz: 40 });
  await until(() => count(host, 'goal') && count(guest, 'goal'), 3000, 'gol');
  await sleep(200);
  ok(count(host, 'goal') === 1 && count(guest, 'goal') === 1, 'gol iki tarafa da bir kez geldi');
  ok(w.score[0] === 1 && host.session.world.score[0] === 1 && guest.session.world.score[0] === 1, 'skor herkeste aynı');
}

console.log('Sonradan katılan ve kopan');
const late = await client();
clients.push(late);
await late.call('join', { code: made.code, name: 'Geç' });
await until(() => late.session && late.session.stats.snaps > 3, 4000, 'izleyici');
ok(!late.session.mine && late.starts[0].spectate && late.session.world.score[0] === 1, 'maç ortasında katılan izliyor ve skoru görüyor');
guest.session = null;
guest.socket.io.engine.close();
await until(() => host.room.players.some(p => p.away), 4000, 'kopma');
ok(world().cars[1].bot && !world().cars[1].human, 'kopanın aracını bot sürüyor');
const back = await client();
clients.push(back);
await back.call('rejoin', { code: made.code, token: joined.token });
await until(() => back.session && back.session.stats.snaps > 2, 4000, 'dönüş');
ok(back.session.mine?.id === 1 && !world().cars[1].bot && back.session.world.football, 'dönen oyuncu aracını geri alıyor');

console.log('Maç sonu');
for (const c of [host, back]) c.events.length = 0;
await until(() => world().time > 0.2, 8000, 'santra');
world().clock = 0.3;
await until(() => state().state === 'results', 15000, 'maç sonu');   // gol kutlaması ve santra sürebilir
await until(() => host.room.state === 'results', 3000, 'sonuç bilgisi');
ok(count(host, 'fullTime') === 1 && host.session.world.over && host.session.world.winner === 0, 'süre bitince öndeki takım kazandı');
ok(host.room.cup.final && host.room.cup.table.find(s => s.name === 'Sahip').wins === 1 && host.room.cup.table.find(s => s.name === 'Konuk').wins === 0, 'galibiyet takıma yazıldı');
await sleep(300);
ok(host.starts.length === 1, 'yeni maç kendiliğinden başlamıyor');

console.log('Yeni maç, 3 oyuncu ve botsuz');
host.socket.emit('start');
await until(() => host.starts.length === 2, 4000, 'ikinci maç');
ok(host.starts[1].roster.length === 4 && host.starts[1].roster.filter(r => r.human).length === 3, '3 oyuncuda takımlar bir botla eşitlendi');
host.socket.emit('toLobby');
await until(() => host.room.state === 'lobby', 3000, 'lobi');
host.socket.emit('setBots', false);
host.socket.emit('start');
await until(() => host.starts.length === 3, 4000, 'botsuz maç');
ok(host.starts[2].football && host.starts[2].roster.length === 3 && host.starts[2].roster.every(r => r.human), 'botsuz maçta yalnızca oyuncular var');
ok(server.rooms.stats().droppedTicks === 0, 'sunucu adım atlamadı');

clearInterval(loop);
for (const c of [host, late, back]) c.socket.close();
await server.close();
console.log(`\n${passed} kontrol geçti`);
process.exit(0);
