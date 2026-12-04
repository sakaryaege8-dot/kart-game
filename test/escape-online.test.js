// Kaçış online: oda, herkesin aynı engelleri görmesi (tohum), yapay gecikmeli sürüş, lavın yakalamasına ve varil darbesine
// sunucunun karar vermesi, maç akışı, izleme, sonradan katılan ve kopan oyuncu.
// Çalıştırma: npm run test:escape-online   (yaklaşık yarım dakika)
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { startServer } from '../server/index.js';
import { createOnlineArenaSession } from '../public/arena-net.js';
import { ESCAPE, MATCH, makeObstacle, hittersOf } from '../shared/escape.js';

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
  for (const car of w.cars) if (car.id !== winner && !car.out) car.out = { time: Math.max(0, w.time), by: 'lava' };
  w.over = true; w.winner = winner;
  await until(() => state().state === 'results', 5000, 'tur sonu');
  await until(() => host.room.state === 'results', 3000, 'sonuç bilgisi');
}

console.log('Oda ve başlangıç');
host.socket.emit('setFormat', 'escape');
await until(() => guest.room?.format === 'escape', 3000, 'seçim');
host.socket.emit('start');
await until(() => host.session && guest.session, 4000, 'tur başlangıcı');
ok(host.starts[0].escape && host.starts[0].map === 'escape' && host.starts[0].roster.length === 8, 'Kaçış turu 8 araçla başladı');
ok(host.room.cup.arena && host.room.cup.escape && host.room.cup.total === MATCH.target, 'maç kuruldu');
ok(host.session.world.escape && host.session.mine.id === 0 && guest.session.mine.id === 1, 'herkesin kendi aracı var');
const same = (a, b) => JSON.stringify(a.slice(0, 8).map(o => [o.type, o.z])) === JSON.stringify(b.slice(0, 8).map(o => [o.type, o.z]));
ok(host.starts[0].seed === world().seed && same(host.session.world.obstacles, world().obstacles) && same(guest.session.world.obstacles, world().obstacles), 'iki oyuncu da sunucuyla aynı engelleri görüyor');

console.log(`Gecikmeli sürüş (${LAG}+${JITTER} ms tek yön)`);
// botlar uzakta tutulur (kendi şeritlerinde dururlar); iki oyuncu yolun iki yanında düz gider; lav ve engeller kaldırılır
await until(() => world().time > 0.2, 8000, 'GO');
const clearRoad = () => { const w = world(); w.lava = -1e5; w.obstacles = []; w.nextZ = 1e9; for (const c of [host, guest]) { const cw = c.session?.world; if (cw) { cw.obstacles = []; cw.nextZ = 1e9; } } };
// botlar sürücüsüz bırakılıp geriye bir kez konur (durdukları yerde dururlar; istemci de öyle tahmin eder)
for (const car of world().cars.slice(2)) { car.bot = null; Object.assign(car.kart, { speed: 0, z: -200 - car.id * 6, x: 0 }); }
const parking = setInterval(() => { if (state().race) world().lava = -1e5; }, 5);
clearRoad();
const lane = (c, x) => () => {
  const k = c.session.mine.kart, want = Math.atan2(x - k.x, 12);
  const diff = Math.atan2(Math.sin(want - k.heading), Math.cos(want - k.heading));
  return { ...idle, throttle: true, steer: Math.max(-1, Math.min(1, diff * 2)) };
};
host.input = lane(host, -7); guest.input = lane(guest, 7);
await sleep(1000);                                       // ışınlanan botların tek seferlik farkı ölçüme girmesin
for (const c of [host, guest]) Object.assign(c.session.stats, { corrections: 0, maxCorrection: 0, totalCorrection: 0, otherSnaps: 0, otherMax: 0, otherTotal: 0, hardSnaps: 0 });
await until(() => world().time > 7, 15000, 'sürüş');
for (const c of [host, guest]) {
  const s = c.session.stats;
  console.log(`    ${c === host ? 'sahip' : 'konuk'}: kendi düzeltme ort. ${(s.totalCorrection / Math.max(1, s.corrections)).toFixed(2)} / en çok ${s.maxCorrection.toFixed(2)}, diğerleri ort. ${(s.otherTotal / Math.max(1, s.otherSnaps)).toFixed(2)}, sert ${s.hardSnaps}, tick önde ${c.session.tick - state().race.tick}`);
  ok(s.maxCorrection < 2.5, 'kendi aracında büyük düzeltme yok');
  ok(c.session.tick > state().race.tick, 'istemci saati sunucunun önünde');
}
ok([host, guest].every(c => c.session.stats.otherTotal / Math.max(1, c.session.stats.otherSnaps) < 0.5), 'diğer araçların tahmini sunucuya yakın');
ok(Math.abs(host.session.world.lava - world().lava) < 20 && world().cars.every(c => !c.out), 'lav istemciye geliyor (tahmin birkaç tick önde), kimse yakalanmadı');

console.log('Hüküm sunucuda');
host.input = guest.input = () => idle;
await sleep(400);
{
  // konuğun önüne varil konur: çarpar, savrulur; iki taraf da sunucudan görür
  const w = world(), b = w.cars[1];
  let seed = 3; while (makeObstacle(seed, 9, 0).type !== 'barrels') seed++;
  const o = makeObstacle(seed, 9, b.kart.z + 10);
  w.obstacles = [o];
  let h;
  await until(() => (h = hittersOf(o, w.time)[0]), 3000, 'yuvarlanan varil');   // oluktan düşen ve ızgaradaki çarpmaz
  Object.assign(b.kart, { x: h.x, z: h.z - 2.2, speed: 14, heading: 0, moveDir: 0 }); b.hitWait = 0;
  await until(() => told(host, 'smash', 1) && told(guest, 'smash', 1), 3000, 'varil (istemci)');
  ok(host.events.filter(e => e.type === 'smash').length === 1 && guest.events.filter(e => e.type === 'smash').length === 1, 'varil darbesi sunucudan bir kez geldi; iki taraf da gördü');
  // lav sahibin aracını yakalar
  clearInterval(parking);
  w.obstacles = [];
  w.lava = w.cars[0].kart.z + 1;
  await until(() => host.session.mine.out && told(host, 'out', 0) && told(guest, 'out', 0), 3000, 'yakalanma');
  ok(host.session.mine.out.by === 'lava', 'lav yakaladı; elenme sunucudan geldi, iki taraf da gördü');
  w.lava = Math.min(...w.cars.map(c => c.kart.z)) - 300;          // geri kalanlar yakalanmasın
  await until(() => host.session.spectator, 4000, 'izleme');
  ok(host.session.me !== host.session.mine && !host.session.me.out, 'elenen sağ kalan bir aracı izliyor');
}
clearInterval(parking);

console.log('Maç akışı');
await finish(1);
ok(host.room.cup.scored && host.room.cup.table[0].name === 'Konuk' && host.room.cup.table[0].wins === 1 && host.room.cup.nextIn > 0, 'galibiyet yazıldı, sonraki tur sayılıyor');
await until(() => host.starts.length === 2 && guest.starts.length === 2, 6000, '2. tur');
ok(host.room.cup.race === 2 && host.starts[1].escape && host.starts[1].seed !== host.starts[0].seed && host.session.mine.id === 0 && !host.session.mine.out, 'sıradaki tur yeni yolla kendiliğinden başladı, elenen yeniden sürüyor');

console.log('Sonradan katılan ve kopan');
await until(() => world().time > 1, 10000, 'tur');
const late = await client();
clients.push(late);
await late.call('join', { code: made.code, name: 'Geç' });
await until(() => late.session && late.session.stats.snaps > 3, 4000, 'izleyici');
ok(!late.session.mine && late.starts[0].spectate && late.session.world.escape && same(late.session.world.obstacles.filter(o => o.z >= world().obstacles[0].z), world().obstacles), 'tur ortasında katılan izliyor, aynı yolu görüyor');
guest.session = null;
guest.socket.io.engine.close();
await until(() => host.room.players.some(p => p.away), 4000, 'kopma');
ok(world().cars[1].bot && !world().cars[1].human, 'kopanın aracını bot sürüyor');
const back = await client();
clients.push(back);
await back.call('rejoin', { code: made.code, token: joined.token });
await until(() => back.session && back.session.stats.snaps > 2, 4000, 'dönüş');
ok(back.session.mine?.id === 1 && !world().cars[1].bot && back.session.world.escape, 'dönen oyuncu aracını geri alıyor');

console.log('Şampiyon');
await finish(1);
await until(() => host.starts.length === 3, 6000, '3. tur');
await finish(1);
await sleep(2600);
ok(host.room.cup.final && host.room.cup.table[0].wins === MATCH.target && host.starts.length === 3, `${MATCH.target} galibiyette maç bitiyor, yeni tur başlamıyor`);
host.socket.emit('toLobby');
await until(() => host.room.state === 'lobby', 3000, 'lobi');
ok(!host.room.cup && host.room.format === 'escape', 'lobiye dönünce maç siliniyor, seçim kalıyor');
host.socket.emit('setBots', false);
host.socket.emit('start');
await until(() => host.starts.length === 4, 4000, 'botsuz maç');
ok(host.starts[3].escape && host.starts[3].roster.length === 3 && host.starts[3].roster.every(r => r.human), 'botsuz maçta yalnızca oyuncular var');
ok(server.rooms.stats().droppedTicks === 0, 'sunucu adım atlamadı');

clearInterval(loop);
for (const c of [host, late, back]) c.socket.close();
await server.close();
console.log(`\n${passed} kontrol geçti`);
process.exit(0);
