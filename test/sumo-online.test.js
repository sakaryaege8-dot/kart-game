// Sumo online: oda, yapay gecikmeli sürüş, itme ve düşmeye sunucunun karar vermesi, maç akışı, izleme,
// sonradan katılan ve kopan oyuncu.
// Çalıştırma: npm run test:sumo-online   (yaklaşık yarım dakika)
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { startServer } from '../server/index.js';
import { createOnlineArenaSession } from '../public/arena-net.js';
import { SUMO, MATCH } from '../shared/sumo.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(check, ms, label) {
  const end = Date.now() + ms;
  while (!check()) { if (Date.now() > end) throw new Error('zaman aşımı: ' + label); await sleep(20); }
}
let passed = 0;
function ok(cond, label) { assert.ok(cond, label); passed++; console.log('  ✓ ' + label); }

const LAG = 60, JITTER = 20;       // tek yön gecikme (ms)
const server = await startServer({ port: 0, host: '127.0.0.1', lag: LAG, jitter: JITTER, roomOptions: { arenaBreak: 2, reconnectGrace: 30 } });
const url = `http://127.0.0.1:${server.port}`;
const idle = { throttle: false, brake: false, steer: 0, drift: false, turbo: false };

async function client() {
  const socket = io(url, { reconnection: false, transports: ['websocket'] });
  const c = { socket, room: null, starts: [], ends: 0, session: null, events: [], input: () => idle };
  socket.on('snap', s => c.session?.onSnapshot(s));
  socket.on('raceEnd', ({ raceId }) => { if (c.session?.raceId === raceId) { c.ends++; c.session.end(); } });
  socket.on('room', r => (c.room = r));
  socket.on('raceStart', start => {
    c.starts.push(start);
    c.session = createOnlineArenaSession({ start, rtt: 2 * LAG / 1000, send: msg => socket.emit('input', msg) });
  });
  await new Promise((res, rej) => { socket.once('connect', res); socket.once('connect_error', rej); });
  c.call = (ev, data) => socket.timeout(3000).emitWithAck(ev, data);
  return c;
}
// bütün istemcilerin oyun döngüsü (60 Hz)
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
const told = (c, type, car) => c.events.some(e => e.type === type && (car === undefined || e.car === car));
// sunucudaki turu hemen bitirir: verilen araba dışındakiler elenir
async function finish(winner) {
  const w = world();
  for (const car of w.cars) if (car.id !== winner && !car.out) car.out = { time: Math.max(0, w.time), by: 'edge' };
  w.over = true; w.winner = winner;
  await until(() => state().state === 'results', 5000, 'tur sonu');
  await until(() => host.room.state === 'results', 3000, 'sonuç bilgisi');
}

console.log('Oda ve başlangıç');
host.socket.emit('setFormat', 'sumo');
await until(() => guest.room?.format === 'sumo', 3000, 'seçim');
host.socket.emit('start');
await until(() => host.session && guest.session, 4000, 'tur başlangıcı');
ok(host.starts[0].sumo && host.starts[0].map === 'sumo' && host.starts[0].roster.length === 8, 'Sumo turu 8 araçla başladı');
ok(host.room.cup.arena && host.room.cup.sumo && host.room.cup.total === MATCH.target, 'maç kuruldu');
ok(host.session.world.sumo && host.session.mine.id === 0 && guest.session.mine.id === 1, 'herkesin kendi aracı var');

console.log(`Gecikmeli sürüş (${LAG}+${JITTER} ms tek yön)`);
// botlar uzakta tutulur; iki oyuncu platformun ortasında daire çizer
const park = () => world().cars.slice(2).forEach((car, i) => {
  const a = i / 6 * Math.PI * 2;
  Object.assign(car.kart, { x: Math.sin(a) * 40, z: Math.cos(a) * 40, speed: 0 });
  car.kx = car.kz = 0;
  car.bot.wait = 99; car.bot.goalX = car.kart.x; car.bot.goalZ = car.kart.z;
});
const circle = (c, radius) => () => {
  const k = c.session.mine.kart, d = Math.hypot(k.x, k.z);
  const along = Math.atan2(k.z, -k.x);
  const want = along + (d > radius + 3 ? 0.35 : d < radius - 3 ? -0.35 : 0);
  const diff = Math.atan2(Math.sin(want - k.heading), Math.cos(want - k.heading));
  return { ...idle, throttle: true, steer: Math.max(-1, Math.min(1, diff * 2)) };
};
await until(() => world().time > 0, 8000, 'GO');
const parking = setInterval(() => { if (state().race) for (const car of world().cars.slice(2)) if (car.bot) { car.bot.wait = 99; car.kart.speed = 0; car.kx = car.kz = 0; } }, 5);
park();
host.input = circle(host, 12); guest.input = circle(guest, 24);
await until(() => world().time > 7, 15000, 'sürüş');
for (const c of [host, guest]) {
  const s = c.session.stats;
  console.log(`    ${c === host ? 'sahip' : 'konuk'}: kendi düzeltme ort. ${(s.totalCorrection / Math.max(1, s.corrections)).toFixed(2)} / en çok ${s.maxCorrection.toFixed(2)}, diğerleri ort. ${(s.otherTotal / Math.max(1, s.otherSnaps)).toFixed(2)}, sert ${s.hardSnaps}, tick önde ${c.session.tick - state().race.tick}`);
  ok(s.maxCorrection < 2.5, 'kendi aracında büyük düzeltme yok');
  ok(c.session.tick > state().race.tick, 'istemci saati sunucunun önünde');
}
ok([host, guest].every(c => c.session.stats.otherTotal / Math.max(1, c.session.stats.otherSnaps) < 0.5), 'diğer araçların tahmini sunucuya yakın');
ok(host.session.world.cars.every(standing => !standing.out), 'kimse düşmedi');

console.log('Hüküm sunucuda');
host.input = guest.input = () => idle;
await sleep(400);
{
  // sahip konuğa turboyla çarpar: konuk savrulur, ikisi de görür
  const w = world(), [a, b] = w.cars;
  Object.assign(b.kart, { x: 0, z: 0, speed: 0, heading: -Math.PI / 2, moveDir: -Math.PI / 2 }); b.kx = b.kz = 0;
  Object.assign(a.kart, { x: -2.9, z: 0, speed: 26, heading: Math.PI / 2, moveDir: Math.PI / 2 });
  await until(() => told(host, 'ram') && told(guest, 'ram'), 3000, 'itme (istemci)');
  const e = host.events.find(x => x.type === 'ram');
  ok(e.car === 1 && e.other === 0, 'itme sunucudan geldi; iki taraf da gördü');
  ok(host.events.filter(x => x.type === 'ram').length === guest.events.filter(x => x.type === 'ram').length, 'itme bir kez sayıldı (tahmin ikilemedi)');
  // sahibin aracı kenardan itilir: düşer, sonra elenir
  Object.assign(a.kart, { x: SUMO.radius - 1, z: 0, speed: 0 }); a.kx = 25; a.hitBy = { car: b.id, time: w.time };
  await until(() => told(host, 'drop', 0) && told(guest, 'drop', 0), 3000, 'düşüş');
  ok(host.events.find(x => x.type === 'drop').by === 1, 'kenardan çıkan düştü; düşüren sunucudan geldi');
  await until(() => host.session.mine.out && told(host, 'out', 0) && told(guest, 'out', 0), 4000, 'elenme');
  ok(host.session.mine.out.by === 1 && host.session.world.pushed[1] === 1, 'düşen elendi, düşüren sayıldı');
  await until(() => host.session.spectator, 4000, 'izleme');
  ok(host.session.me !== host.session.mine && !host.session.me.out, 'elenen sağ kalan bir aracı izliyor');
}
clearInterval(parking);

console.log('Maç akışı');
await finish(1);
ok(host.room.cup.scored && host.room.cup.table[0].name === 'Konuk' && host.room.cup.table[0].wins === 1 && host.room.cup.nextIn > 0, 'galibiyet yazıldı, sonraki tur sayılıyor');
await until(() => host.starts.length === 2 && guest.starts.length === 2, 6000, '2. tur');
ok(host.room.cup.race === 2 && host.starts[1].sumo && host.session.mine.id === 0 && !host.session.mine.out && !(host.session.mine.fall > 0), 'sıradaki tur kendiliğinden başladı, elenen yeniden sürüyor');

console.log('Sonradan katılan ve kopan');
await until(() => world().time > 1, 10000, 'tur');
const late = await client();
clients.push(late);
await late.call('join', { code: made.code, name: 'Geç' });
await until(() => late.session && late.session.stats.snaps > 3, 4000, 'izleyici');
ok(!late.session.mine && late.starts[0].spectate && late.session.world.sumo, 'tur ortasında katılan izliyor');
guest.session = null;
guest.socket.io.engine.close();
await until(() => host.room.players.some(p => p.away), 4000, 'kopma');
ok(world().cars[1].bot && !world().cars[1].human, 'kopanın aracını bot sürüyor');
const back = await client();
clients.push(back);
await back.call('rejoin', { code: made.code, token: joined.token });
await until(() => back.session && back.session.stats.snaps > 2, 4000, 'dönüş');
ok(back.session.mine?.id === 1 && !world().cars[1].bot && back.session.world.sumo, 'dönen oyuncu aracını geri alıyor');

console.log('Şampiyon');
await finish(1);
await until(() => host.starts.length === 3, 6000, '3. tur');
await finish(1);
await sleep(2600);
ok(host.room.cup.final && host.room.cup.table[0].wins === MATCH.target && host.starts.length === 3, `${MATCH.target} galibiyette maç bitiyor, yeni tur başlamıyor`);
host.socket.emit('toLobby');
await until(() => host.room.state === 'lobby', 3000, 'lobi');
ok(!host.room.cup && host.room.format === 'sumo', 'lobiye dönünce maç siliniyor, seçim kalıyor');
host.socket.emit('setBots', false);
host.socket.emit('start');
await until(() => host.starts.length === 4, 4000, 'botsuz maç');
ok(host.starts[3].sumo && host.starts[3].roster.length === 3 && host.starts[3].roster.every(r => r.human), 'botsuz maçta yalnızca oyuncular var');
ok(server.rooms.stats().droppedTicks === 0, 'sunucu adım atlamadı');

clearInterval(loop);
for (const c of [host, late, back]) c.socket.close();
await server.close();
console.log(`\n${passed} kontrol geçti`);
process.exit(0);
