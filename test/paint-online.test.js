// Boya Meydanı online: oda, yapay gecikmeli sürüş, karoların sunucuyla aynı kalması, güç kutusu ve güçlere sunucunun
// karar vermesi, tur sonu, maç akışı, sonradan katılan ve kopan oyuncu.
// Çalıştırma: npm run test:paint-online   (yaklaşık yarım dakika)
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { startServer } from '../server/index.js';
import { createOnlineArenaSession } from '../public/arena-net.js';
import { PAINT, MATCH, cellAt } from '../shared/paint.js';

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
const differ = (a, b) => { let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++; return n; };
async function finish(winner) {
  const w = world();
  w.over = true; w.winner = winner;
  await until(() => state().state === 'results', 5000, 'tur sonu');
  await until(() => host.room.state === 'results', 3000, 'sonuç bilgisi');
}

console.log('Oda ve başlangıç');
host.socket.emit('setFormat', 'paint');
await until(() => guest.room?.format === 'paint', 3000, 'seçim');
host.socket.emit('start');
await until(() => host.session && guest.session, 4000, 'tur başlangıcı');
ok(host.starts[0].paint && host.starts[0].map === 'paint' && host.starts[0].roster.length === 8, 'Boya Meydanı turu 8 araçla başladı');
ok(host.room.cup.arena && host.room.cup.paint && host.room.cup.total === MATCH.target, 'maç kuruldu');
ok(host.session.world.painting && host.session.mine.id === 0 && guest.session.mine.id === 1, 'herkesin kendi aracı var');

console.log(`Gecikmeli sürüş (${LAG}+${JITTER} ms tek yön)`);
await until(() => world().time > 0.2, 8000, 'GO');
// botlar köşelere park edilir (sürücüsüz durur); iki oyuncu meydanın iki yanında daire çizer
const corners = [[-38, -38], [38, -38], [-38, 38], [38, 38], [0, -38], [0, 38]];
for (const car of world().cars.slice(2)) { car.bot = null; Object.assign(car.kart, { speed: 0, x: corners[car.id - 2][0], z: corners[car.id - 2][1] }); }
world().boxes = []; world().nextBox = 1e9;
Object.assign(world().cars[0].kart, { x: -16, z: 0, speed: 0 }); Object.assign(world().cars[1].kart, { x: 16, z: 0, speed: 0 });
host.input = () => ({ ...idle, throttle: true, steer: 0.6 }); guest.input = () => ({ ...idle, throttle: true, steer: -0.6 });
await sleep(1000);
for (const c of [host, guest]) Object.assign(c.session.stats, { corrections: 0, maxCorrection: 0, totalCorrection: 0, otherSnaps: 0, otherMax: 0, otherTotal: 0, hardSnaps: 0 });
await until(() => world().time > 7, 15000, 'sürüş');
for (const c of [host, guest]) {
  const s = c.session.stats;
  console.log(`    ${c === host ? 'sahip' : 'konuk'}: kendi düzeltme ort. ${(s.totalCorrection / Math.max(1, s.corrections)).toFixed(2)} / en çok ${s.maxCorrection.toFixed(2)}, diğerleri ort. ${(s.otherTotal / Math.max(1, s.otherSnaps)).toFixed(2)}, sert ${s.hardSnaps}, tick önde ${c.session.tick - state().race.tick}`);
  ok(s.maxCorrection < 2.5, 'kendi aracında büyük düzeltme yok');
  ok(c.session.tick > state().race.tick, 'istemci saati sunucunun önünde');
}
ok([host, guest].every(c => c.session.stats.otherTotal / Math.max(1, c.session.stats.otherSnaps) < 0.5), 'diğer araçların tahmini sunucuya yakın');
{
  const w = world();
  ok(w.counts[0] > 20 && w.counts[1] > 20, `ikisi de boyuyor (sunucuda ${w.counts[0]} / ${w.counts[1]} karo)`);
  const k = host.session.mine.kart;
  ok(host.session.world.paint[cellAt(k.x, k.z)] === 0, 'kendi aracının altındaki karo hemen boyanıyor (tahmin)');
  const dh = differ(host.session.world.paint, w.paint), dg = differ(guest.session.world.paint, w.paint);
  ok(dh < 12 && dg < 12, `istemcilerin karoları sunucuya yakın (fark ${dh} / ${dg}; yalnızca tahmin edilen birkaç tick)`);
}

console.log('Hüküm sunucuda');
host.input = guest.input = () => idle;
await sleep(500);
{
  const w = world(), a = w.cars[0];
  // kutu konuğun dibine konur: alır, iki taraf da sunucudan görür
  w.boxes = [{ id: 77, x: w.cars[1].kart.x, z: w.cars[1].kart.z }];
  await until(() => told(host, 'box', 1) && told(guest, 'box', 1), 3000, 'kutu');
  ok(guest.session.mine.power && !guest.session.world.boxes.length, 'kutuyu konuk aldı; güç ve kutu sunucudan geldi');
  // sahibe boya bombası verilir, E'ye basar
  a.power = 'bomb'; a.wasUse = false;
  const before = w.counts[0];
  host.input = () => ({ ...idle, use: true });
  await until(() => told(host, 'power', 0) && told(guest, 'power', 0), 3000, 'bomba');
  host.input = () => idle;
  ok(host.events.filter(e => e.type === 'power').length === 1 && guest.events.filter(e => e.type === 'power').length === 1, 'güç sunucudan bir kez geldi; iki taraf da gördü');
  const around = [];
  for (let dx = -6; dx <= 6; dx += 3) for (let dz = -6; dz <= 6; dz += 3) if (Math.hypot(dx, dz) < 8) around.push(cellAt(a.kart.x + dx, a.kart.z + dz));
  ok(around.every(i => w.paint[i] === 0) && w.counts[0] >= before, `bomba sunucuda çevreyi boyadı (+${w.counts[0] - before})`);
  await until(() => differ(guest.session.world.paint, w.paint) < 3, 2000, 'bombanın karoları konukta');
  ok(guest.session.world.counts[0] === guest.session.world.paint.filter(p => p === 0).length, 'konuğun sayaçları ızgarayla tutarlı');
}

console.log('Tur sonu');
{
  const w = world();
  for (const car of w.cars.slice(2)) car.bot = null;
  w.time = PAINT.time - 0.3;
  await until(() => told(host, 'arenaOver') && told(guest, 'arenaOver'), 4000, 'süre bitti');
  const top = Math.max(...w.counts);
  ok(w.over && w.winner !== null && w.counts[w.winner] === top && host.session.world.winner === w.winner, 'süre bitince en çok boyayan kazandı; istemci sunucudan öğrendi');
  await sleep(300);
  ok(differ(host.session.world.paint, w.paint) === 0 && differ(guest.session.world.paint, w.paint) === 0, 'tur bitince karolar sunucuyla birebir aynı');
  await until(() => state().state === 'results', 4000, 'sonuçlar');
  await until(() => host.room.state === 'results', 3000, 'sonuç bilgisi');
  ok(host.room.cup.scored && host.room.cup.table[0].wins === 1, 'galibiyet yazıldı');
}

console.log('Maç akışı');
await until(() => host.starts.length === 2 && guest.starts.length === 2, 6000, '2. tur');
ok(host.room.cup.race === 2 && host.starts[1].paint && host.session.world.counts.every(n => n === 0) && host.session.world.paint.every(p => p === -1), 'sıradaki tur boş meydanla kendiliğinden başladı');

console.log('Sonradan katılan ve kopan');
await until(() => world().time > 3, 10000, 'tur');
const late = await client();
clients.push(late);
await late.call('join', { code: made.code, name: 'Geç' });
await until(() => late.session && late.session.stats.snaps > 3, 4000, 'izleyici');
ok(!late.session.mine && late.starts[0].spectate && late.session.world.painting, 'tur ortasında katılan izliyor');
ok(differ(late.session.world.paint, world().paint) < 20 && world().counts.some(n => n > 0), `geç katılan o ana kadar boyanan karoları alıyor (fark ${differ(late.session.world.paint, world().paint)})`);
guest.session = null;
guest.socket.io.engine.close();
await until(() => host.room.players.some(p => p.away), 4000, 'kopma');
ok(world().cars[1].bot && !world().cars[1].human, 'kopanın aracını bot sürüyor');
const back = await client();
clients.push(back);
await back.call('rejoin', { code: made.code, token: joined.token });
await until(() => back.session && back.session.stats.snaps > 2, 4000, 'dönüş');
ok(back.session.mine?.id === 1 && !world().cars[1].bot && back.session.world.painting && differ(back.session.world.paint, world().paint) < 20, 'dönen oyuncu aracını ve karoları geri alıyor');

console.log('Şampiyon');
await finish(0);
await until(() => host.starts.length === 3, 6000, '3. tur');
await finish(0);
await sleep(2600);
ok(host.room.cup.final && host.room.cup.table[0].wins === MATCH.target && host.starts.length === 3, `${MATCH.target} galibiyette maç bitiyor, yeni tur başlamıyor`);
host.socket.emit('toLobby');
await until(() => host.room.state === 'lobby', 3000, 'lobi');
ok(!host.room.cup && host.room.format === 'paint', 'lobiye dönünce maç siliniyor, seçim kalıyor');
host.socket.emit('setBots', false);
host.socket.emit('start');
await until(() => host.starts.length === 4, 4000, 'botsuz maç');
ok(host.starts[3].paint && host.starts[3].roster.length === 3 && host.starts[3].roster.every(r => r.human), 'botsuz maçta yalnızca oyuncular var');
ok(server.rooms.stats().droppedTicks === 0, 'sunucu adım atlamadı');

clearInterval(loop);
for (const c of [host, late, back]) c.socket.close();
await server.close();
console.log(`\n${passed} kontrol geçti`);
process.exit(0);
