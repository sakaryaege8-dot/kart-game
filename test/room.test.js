// Online kolaylıklar testi: yeniden başlatma, lobiye döndürme ve yeniden bağlanma.
// Çalıştırma: npm run test:room   (yaklaşık yarım dakika, gerçek zamanlı)
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { startServer } from '../server/index.js';
import { createDefaultTrack, createBot, botInput } from '../shared/sim.js';
import { createOnlineSession } from '../public/net.js';

const track = createDefaultTrack();
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(check, ms, label) {
  const end = Date.now() + ms;
  while (!check()) { if (Date.now() > end) throw new Error('zaman aşımı: ' + label); await sleep(20); }
}
let passed = 0;
function ok(cond, label) { assert.ok(cond, label); passed++; console.log('  ✓ ' + label); }

const open = [];
async function client(url) {
  const socket = io(url, { reconnection: false, transports: ['websocket'] });
  const c = { socket, room: null, session: null, start: null, replaced: false, ended: 0, timer: null };
  socket.on('room', r => (c.room = r));
  socket.on('replaced', () => (c.replaced = true));
  socket.on('raceStart', start => {
    c.start = start;
    c.session = createOnlineSession({ track, start, rtt: 0.005, send: m => socket.connected && socket.emit('input', m) });
    const bot = createBot(1 + start.carId, 100 + start.carId, 8);
    clearInterval(c.timer);
    let last = performance.now();
    c.timer = setInterval(() => {
      const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
      const s = c.session;
      s.update(dt, botInput(bot, s.me.kart, track, s.cfg, dt, s.world.cars.map(x => x.kart)));
    }, 16);
  });
  socket.on('snap', s => c.session?.onSnapshot(s));
  socket.on('raceEnd', () => { c.ended++; clearInterval(c.timer); c.session.end(); });
  socket.on('disconnect', () => clearInterval(c.timer));
  await new Promise((res, rej) => { socket.once('connect', res); socket.once('connect_error', rej); });
  c.call = (ev, data) => socket.timeout(3000).emitWithAck(ev, data);
  c.drop = () => socket.io.engine.close();       // bağlantı kopması (isteyerek ayrılma değil)
  c.close = () => { clearInterval(c.timer); socket.disconnect(); };
  open.push(c);
  return c;
}

const server = await startServer({ port: 0, host: '127.0.0.1', roomOptions: { reconnectGrace: 4 } });
const url = `http://127.0.0.1:${server.port}`;
const player = (c, name) => c.room.players.find(p => p.name === name);

console.log('Yeniden başlatma ve lobiye döndürme');
const host = await client(url), guest = await client(url);
const made = await host.call('create', { name: 'Sahip' });
const joined = await guest.call('join', { code: made.code, name: 'Konuk' });
ok(/^[0-9a-f]{32}$/.test(made.token) && /^[0-9a-f]{32}$/.test(joined.token) && made.token !== joined.token, 'her oyuncuya ayrı gizli anahtar verildi');
await until(() => host.room?.players.length === 2, 2000, 'liste');
ok(!JSON.stringify(host.room).includes(joined.token), 'anahtar oda bilgisinde başkalarına gitmiyor');
host.socket.emit('start');
await until(() => host.session && guest.session, 3000, 'başlangıç');
host.socket.emit('restart');
await sleep(300);
ok(host.session.raceId === 1, 'yarış başlar başlamaz yeniden başlatma yok sayılıyor');
await sleep(3000);
guest.socket.emit('restart');
guest.socket.emit('toLobby');
await sleep(300);
ok(guest.session.raceId === 1 && guest.room.state === 'racing', 'sahip olmayan yeniden başlatamıyor ve lobiye döndüremiyor');
host.socket.emit('restart');
await until(() => host.session.raceId === 2 && guest.session.raceId === 2, 3000, 'yeniden başlatma');
ok(guest.start.tick === 0, 'sahip süren yarışı herkes için baştan başlattı');
host.socket.emit('toLobby');
await until(() => guest.room.state === 'lobby', 3000, 'lobi');
ok(!guest.room.players.some(p => p.racing), 'sahip herkesi lobiye döndürdü');

console.log('Yeniden bağlanma');
host.socket.emit('start');
await until(() => host.session.raceId === 3 && guest.session.raceId === 3, 3000, 'yarış');
await sleep(5000);
const carId = guest.session.me.id;
guest.drop();
await until(() => player(host, 'Konuk')?.away, 3000, 'kopma');
ok(host.room.players.length === 2, 'kopan oyuncunun yeri saklandı');
await until(() => host.session.world.cars[carId].name === 'Konuk (bot)', 3000, 'bot devri');
ok(true, 'arabayı bot devraldı');
const thief = await client(url);
ok(!(await thief.call('rejoin', { code: made.code, token: 'yanlis' })).ok, 'yanlış anahtar reddedildi');
ok(!(await thief.call('rejoin', { code: 'ZZZZZ', token: joined.token })).ok, 'yanlış oda reddedildi');
await sleep(800);
const back = await client(url);
const reply = await back.call('rejoin', { code: made.code, token: joined.token });
ok(reply.ok && back.start?.resume && back.start.carId === carId && back.start.tick > 200, 'aynı araçla süren yarışa dönüldü');
await until(() => host.session.world.cars[carId].name === 'Konuk' && host.session.world.cars[carId].human, 3000, 'isim');
ok(!player(host, 'Konuk').away, 'diğerleri oyuncuyu yeniden görüyor');
const tick = back.session.tick, from = { x: back.session.me.kart.x, z: back.session.me.kart.z };
await sleep(2500);
const moved = Math.hypot(back.session.me.kart.x - from.x, back.session.me.kart.z - from.z);
ok(back.session.tick > tick + 100 && moved > 5 && !server.rooms.rooms.get(made.code).race.world.cars[carId].bot, 'dönen oyuncu arabayı yine kendisi sürüyor');
ok(back.session.margin > -3 && back.session.stats.hardSnaps <= 1, 'dönüşten sonra saat ve konum oturdu');

const second = await client(url);      // eski bağlantı hâlâ açıkken aynı anahtar
ok((await second.call('rejoin', { code: made.code, token: joined.token })).ok, 'yer yeni bağlantıya geçti');
await until(() => back.replaced, 2000, 'devir bildirimi');
back.close();
await sleep(300);
ok(second.room.players.length === 2 && !player(second, 'Konuk').away, 'eski bağlantının kapanması oyuncuyu etkilemiyor');

host.drop();
await until(() => second.room.hostId === second.room.youId, 3000, 'sahip devri');
ok(player(second, 'Sahip').away, 'sahip kopunca sahiplik hemen geçti');
await until(() => second.room.players.length === 1, 7000, 'süre dolması');
ok(true, 'süre dolunca yer boşaldı');
const tooLate = await client(url);
ok(!(await tooLate.call('rejoin', { code: made.code, token: made.token })).ok, 'süre dolduktan sonra dönülemiyor');

second.drop();                          // odada kimse kalmadı: oda süre boyunca durur
await sleep(500);
ok(server.rooms.rooms.size === 1, 'herkes koptuğunda oda hemen silinmiyor');
await until(() => server.rooms.rooms.size === 0, 7000, 'oda silinmesi');
ok(true, 'kimse dönmeyince oda silindi');

console.log('İsteyerek ayrılma');
const x = await client(url), y = await client(url);
const room = await x.call('create', { name: 'X' });
await y.call('join', { code: room.code, name: 'Y' });
await until(() => x.room?.players.length === 2, 2000, 'liste');
y.socket.emit('leave');
await until(() => x.room.players.length === 1, 2000, 'ayrılma');
ok(true, 'odadan çıkan oyuncunun yeri saklanmıyor');

for (const c of open) c.close();
await server.close();
console.log(`\n${passed} kontrol geçti.`);
process.exit(0);
