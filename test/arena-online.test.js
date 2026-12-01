// İz Arenası online: oda, yapay gecikmeli sürüş, sunucunun hükmü, maç akışı, izleme ve yeniden bağlanma.
// Çalıştırma: npm run test:arena-online   (yaklaşık yarım dakika)
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { startServer } from '../server/index.js';
import { createOnlineArenaSession } from '../public/arena-net.js';
import { ARENA, MATCH, createArenaTrack } from '../shared/arena.js';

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
  const c = { socket, room: null, starts: [], snaps: [], ends: 0, session: null, events: [], input: () => idle };
  socket.on('snap', s => { c.snaps.push(s); c.session?.onSnapshot(s); });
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
// sunucudaki turu hemen bitirir: verilen araba dışındakiler elenir
async function finish(winner) {
  const w = world();
  for (const car of w.cars) if (car.id !== winner && !car.out) {
    car.out = { time: Math.max(0, w.time), by: 'wall' };
  }
  w.over = true; w.winner = winner;
  await until(() => state().state === 'results', 5000, 'tur sonu');
  await until(() => host.room.state === 'results', 3000, 'sonuç bilgisi');
}

console.log('Oda ve başlangıç');
host.socket.emit('setFormat', 'arena');
await until(() => guest.room?.format === 'arena', 3000, 'seçim');
host.socket.emit('start');
await until(() => host.session && guest.session, 4000, 'tur başlangıcı');
ok(host.starts[0].arena && host.starts[0].map === 'arena' && host.starts[0].roster.length === 8, 'arena turu 8 araçla başladı');
ok(host.room.cup.arena && host.room.cup.total === MATCH.target && host.room.cup.race === 1, 'maç kuruldu');
ok(host.session.mine.id === 0 && guest.session.mine.id === 1, 'herkesin kendi aracı var');

console.log(`Gecikmeli sürüş (${LAG}+${JITTER} ms tek yön)`);
// iki oyuncu arenanın ortasına yakın kalacak biçimde döner, yönü ara sıra değişir
const weave = (c, phase) => () => {
  const k = c.session.mine.kart, d = Math.hypot(k.x, k.z);
  const inward = Math.atan2(-k.x, -k.z), diff = Math.atan2(Math.sin(inward - k.heading), Math.cos(inward - k.heading));
  const wave = Math.sin(performance.now() / 700 + phase) > 0 ? 0.6 : -0.6;
  const steer = d > ARENA.radius * 0.65 ? Math.sign(diff) : Math.sign(wave);
  return { ...idle, steer };
};
host.input = weave(host, 0); guest.input = weave(guest, 2);
await until(() => world().time > 6, 15000, 'sürüş');
for (const c of [host, guest]) {
  const s = c.session.stats;
  console.log(`    ${c === host ? 'sahip' : 'konuk'}: kendi düzeltme ort. ${(s.totalCorrection / Math.max(1, s.corrections)).toFixed(2)} / en çok ${s.maxCorrection.toFixed(2)}, diğerleri ort. ${(s.otherTotal / Math.max(1, s.otherSnaps)).toFixed(2)} / en çok ${s.otherMax.toFixed(2)}, tick önde ${c.session.tick - state().race.tick}`);
  ok(s.maxCorrection < 2.5 && s.hardSnaps === 0, 'kendi aracında sıçrama yok');
  ok(s.otherTotal / Math.max(1, s.otherSnaps) < 0.5, 'diğer araçların tahmini sunucuya yakın');
  ok(c.session.tick > state().race.tick, 'istemci saati sunucunun önünde');
}
{
  // istemcideki onaylı izler sunucununkiyle aynı olmalı
  const snap = host.session.stats.snaps;
  await until(() => host.session.stats.snaps > snap + 3, 3000, 'paket');
  let compared = 0, wrong = 0;
  for (const car of host.session.world.cars) {
    const theirs = new Map(world().cars[car.id].trail.map(p => [p.t, p]));
    for (const p of car.confirmed) {
      const q = theirs.get(p.t);
      if (!q) continue;                       // sunucuda süresi bu arada dolmuş
      compared++;
      if (Math.hypot(q.x - p.x, q.z - p.z) > 0.02) wrong++;
    }
  }
  ok(compared > 100 && wrong === 0, `izler sunucuyla aynı (${compared} nokta)`);
}

console.log('Güçler');
{
  const mine = () => host.session.mine, theirs = () => world().cars[0];
  world().boxes = [{ id: 900, x: 10, z: 10 }];
  await until(() => host.session.world.boxes.some(b => b.id === 900) || !world().boxes.length, 3000, 'kutu');
  ok(true, 'kutular istemciye geliyor');
  Object.assign(theirs(), { power: 'ghost', shield: 0 });
  await until(() => mine().power === 'ghost', 3000, 'güç');
  const drive = host.input;
  host.input = () => ({ ...drive(), use: true });
  // olay, paketten sonraki ilk oyun karesinde teslim edilir: o da beklenir
  await until(() => mine().ghost > 0 && theirs().ghost > 0 && host.events.some(e => e.type === 'power' && e.power === 'ghost'), 3000, 'kullanma');
  ok(!theirs().power && host.events.some(e => e.type === 'power' && e.power === 'ghost'), 'E ile kullanılan güç sunucuda işliyor');
  host.input = drive;
  await sleep(200);
  Object.assign(theirs(), { power: 'wipe', ghost: 3 });
  await until(() => mine().power === 'wipe', 3000, 'silici');
  host.input = () => ({ ...drive(), use: true });
  await until(() => host.events.some(e => e.type === 'power' && e.power === 'wipe'), 3000, 'silme');
  host.input = drive;
  const before = host.session.stats.snaps;
  await until(() => host.session.stats.snaps > before + 3, 3000, 'paket');
  let extra = 0;
  for (const car of host.session.world.cars) {
    const real = new Set(world().cars[car.id].trail.map(p => p.t));
    const oldest = world().cars[car.id].trail[0]?.t ?? Infinity;
    extra += car.confirmed.filter(p => p.t >= oldest && !real.has(p.t)).length;
  }
  ok(extra === 0, 'silinen izler istemcide de siliniyor');
}

console.log('Hüküm sunucuda');
{
  const target = world().cars[guest.session.mine.id];
  if (!target.out) Object.assign(target.kart, { x: 0, z: ARENA.radius - 1.5, heading: 0, moveDir: 0 });
  await until(() => guest.session.mine.out && host.session.world.cars[1].out, 3000, 'elenme');
  // olaylar paket geldikten sonraki ilk oyun karesinde teslim edilir
  const told = c => c.events.some(e => e.type === 'out' && e.car === 1);
  await until(() => told(host) && told(guest), 1000, 'elenme olayı');
  ok(told(host) && told(guest), 'elenme iki tarafa da bildirildi');
  await until(() => guest.session.spectator, 4000, 'izleme');
  ok(guest.session.me !== guest.session.mine && !guest.session.me.out, 'elenen sağ kalan bir aracı izliyor');
}

console.log('Maç akışı');
await finish(0);
ok(host.room.cup.scored && host.room.cup.table[0].name === 'Sahip' && host.room.cup.table[0].wins === 1 && host.room.cup.nextIn > 0, 'galibiyet yazıldı, sonraki tur sayılıyor');
await until(() => host.starts.length === 2 && guest.starts.length === 2, 6000, '2. tur');
ok(host.room.cup.race === 2 && host.session.mine.id === 0, 'sıradaki tur kendiliğinden başladı');
await sleep(3300);
host.socket.emit('restart');
await until(() => host.starts.length === 3, 4000, 'yeniden başlatma');
ok(host.room.cup.race === 2 && host.room.cup.table[0].wins === 1, 'yeniden başlatma turu puan yazmadan yineliyor');

console.log('Sonradan katılan ve kopan');
await until(() => world().time > 2, 10000, 'izler');
const late = await client();
clients.push(late);
await late.call('join', { code: made.code, name: 'Geç' });
await until(() => late.session && late.session.stats.snaps > 3, 4000, 'izleyici');
ok(!late.session.mine && late.starts[0].spectate, 'tur ortasında katılan izliyor');
ok(late.session.world.cars.every((c, i) => c.out || c.confirmed.length >= world().cars[i].trail.length * 0.8), 'izleyiciye izlerin tamamı geliyor');
await until(() => late.session.spectator, 2000, 'izlenen araç');
guest.session = null;
guest.socket.io.engine.close();
await until(() => host.room.players.some(p => p.away), 4000, 'kopma');
ok(world().cars[1].bot && !world().cars[1].human, 'kopanın aracını bot sürüyor');
const back = await client();
clients.push(back);
await back.call('rejoin', { code: made.code, token: joined.token });
await until(() => back.session && back.session.stats.snaps > 2, 4000, 'dönüş');
ok(back.session.mine?.id === 1 && !world().cars[1].bot && back.session.world.cars.some(c => c.confirmed.length > 20), 'dönen oyuncu aracını ve izleri geri alıyor');

console.log('Şampiyon');
await finish(0);
await until(() => late.session.ended, 3000, 'izleyiciye tur sonu');
await until(() => host.starts.length === 4, 6000, '3. tur');
// her istemciye paket ayrı gecikmeyle varır: katılanınki de beklenir
await until(() => late.session.mine && late.room.state === 'racing', 3000, 'katılanın turu');
ok(late.room.players.find(p => p.id === late.room.youId).car !== null && late.session.mine, 'sonradan katılan sıradaki turda sürüyor');
await finish(0);
await sleep(2600);
ok(host.room.cup.final && host.room.cup.table[0].wins === MATCH.target && host.starts.length === 4, `${MATCH.target} galibiyette maç bitiyor, yeni tur başlamıyor`);
host.socket.emit('start');
await until(() => host.starts.length === 5, 4000, 'yeni maç');
ok(host.room.cup.race === 1 && host.room.cup.table.every(s => s.wins === 0), 'yeni maç sıfırdan');
host.socket.emit('toLobby');
await until(() => host.room.state === 'lobby', 3000, 'lobi');
ok(!host.room.cup && host.room.format === 'arena', 'lobiye dönünce maç siliniyor, seçim kalıyor');
host.socket.emit('setBots', false);
host.socket.emit('start');
await until(() => host.starts.length === 6, 4000, 'botsuz maç');
ok(host.starts[5].roster.length === 3 && host.starts[5].roster.every(r => r.human), 'botsuz maçta yalnızca oyuncular var');
ok(createArenaTrack().radius === ARENA.radius && server.rooms.stats().droppedTicks === 0, 'sunucu adım atlamadı');

clearInterval(loop);
for (const c of [host, late, back]) c.socket.close();
await server.close();
console.log(`\n${passed} kontrol geçti`);
process.exit(0);
