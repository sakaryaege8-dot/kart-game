// Altın Avı online: oda, yapay gecikmeli sürüş, altınların sunucuyla aynı kalması, toplama / soygun / kasaya sunucunun
// karar vermesi, tur sonu, maç akışı, sonradan katılan ve kopan oyuncu.
// Çalıştırma: npm run test:gold-online   (yaklaşık yarım dakika)
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { startServer } from '../server/index.js';
import { createOnlineArenaSession } from '../public/arena-net.js';
import { GOLD, MATCH, vaultOf } from '../shared/gold.js';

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
const ids = w => w.coins.map(c => c.id).sort((a, b) => a - b).join();
const differ = (a, b) => { const A = new Set(a.coins.map(c => c.id)), B = new Set(b.coins.map(c => c.id)); return [...A].filter(i => !B.has(i)).length + [...B].filter(i => !A.has(i)).length; };
const count = (c, type) => c.events.filter(e => e.type === type).length;
// sahayı boşaltır ve yeni altın düşmesini durdurur
const quiet = w => { w.coins = []; w.nextCoin = w.nextNugget = 1e9; w.rained = true; };
const put = (car, x, z, heading = 0, speed = 0) => { Object.assign(car.kart, { x, z, heading, moveDir: heading, speed }); car.kx = car.kz = 0; };
async function finish(winner) {
  const w = world();
  w.over = true; w.winner = winner;
  await until(() => state().state === 'results', 5000, 'tur sonu');
  await until(() => host.room.state === 'results', 3000, 'sonuç bilgisi');
}

console.log('Oda ve başlangıç');
host.socket.emit('setFormat', 'gold');
await until(() => guest.room?.format === 'gold', 3000, 'seçim');
host.socket.emit('start');
await until(() => host.session && guest.session, 4000, 'tur başlangıcı');
ok(host.starts[0].gold && host.starts[0].map === 'gold' && host.starts[0].roster.length === 8, 'Altın Avı turu 8 araçla başladı');
ok(host.room.cup.arena && host.room.cup.gold && host.room.cup.total === MATCH.target, 'maç kuruldu');
ok(host.session.world.gold && host.session.mine.id === 0 && guest.session.mine.id === 1, 'herkesin kendi aracı var');
ok([host, guest].every(c => c.session.world.vaults.join() === world().vaults.join()), 'kasaların yeri herkeste aynı');

console.log(`Gecikmeli sürüş (${LAG}+${JITTER} ms tek yön)`);
await until(() => world().time > 1.5, 10000, 'GO');
ok(differ(host.session.world, world()) < 8 && differ(guest.session.world, world()) < 8, `altınlar istemcilerde (fark ${differ(host.session.world, world())} / ${differ(guest.session.world, world())}; yoldaki paketler)`);
// botlar kenarlarda sürücüsüz durur; iki oyuncu yükleriyle daire çizer
const spots = [[-38, -20], [38, -20], [-38, 20], [38, 20], [-20, -38], [20, 38]];
for (const car of world().cars.slice(2)) { car.bot = null; car.carried = 0; put(car, ...spots[car.id - 2]); }
quiet(world());
world().cars[0].carried = 20; world().cars[1].carried = 0;
put(world().cars[0], -16, 0); put(world().cars[1], 16, 0);
host.input = () => ({ ...idle, throttle: true, steer: 0.6 }); guest.input = () => ({ ...idle, throttle: true, steer: -0.6 });
await sleep(1000);
for (const c of [host, guest]) Object.assign(c.session.stats, { corrections: 0, maxCorrection: 0, totalCorrection: 0, otherSnaps: 0, otherMax: 0, otherTotal: 0, hardSnaps: 0 });
await sleep(4000);
for (const c of [host, guest]) {
  const s = c.session.stats;
  console.log(`    ${c === host ? 'sahip' : 'konuk'}: kendi düzeltme en çok ${s.maxCorrection.toFixed(2)}, diğerleri ort. ${(s.otherTotal / Math.max(1, s.otherSnaps)).toFixed(2)}, sert ${s.hardSnaps}`);
  ok(s.maxCorrection < 2.5 && s.hardSnaps === 0, 'kendi aracında büyük düzeltme yok');
}
ok([host, guest].every(c => c.session.stats.otherTotal / Math.max(1, c.session.stats.otherSnaps) < 0.5), 'diğer araçların tahmini sunucuya yakın');
ok(world().cars[0].kart.speed < world().cars[1].kart.speed * 0.92, `yüklü araç yavaş (${world().cars[0].kart.speed.toFixed(1)} / ${world().cars[1].kart.speed.toFixed(1)})`);

console.log('Hüküm sunucuda');
host.input = guest.input = () => idle;
await sleep(700);
{
  const w = world(), [a, b] = w.cars;
  a.carried = b.carried = 0;
  for (const c of [host, guest]) c.events.length = 0;
  put(a, -20, 0); put(b, 20, 0);
  await sleep(300);
  w.coins.push({ id: ++w.coinSeq, x: 20, z: 1, v: 1, wait: 0 }, { id: ++w.coinSeq, x: 0, z: 15, v: GOLD.nugget, wait: 0 });
  await until(() => told(host, 'coin', 1) && told(guest, 'coin', 1), 3000, 'altın');
  await sleep(200);
  ok(count(host, 'coin') === 1 && count(guest, 'coin') === 1 && guest.session.mine.carried === 1, 'altını konuk aldı; olay bir kez geldi');
  ok(ids(host.session.world) === ids(w) && ids(guest.session.world) === ids(w) && w.coins.length === 1, 'alınan altın iki tarafta da kayboldu, külçe duruyor');
  // sahip, 10 altın taşıyan konuğa hızla çarpar
  b.carried = 10; b.guard = 0; w.rams.clear();
  put(b, 10, -20, -Math.PI / 2); put(a, 6.5, -20, Math.PI / 2, 24);
  await until(() => told(host, 'rob', 1) && told(guest, 'rob', 1), 3000, 'soygun');
  const rob = host.events.find(e => e.type === 'rob');
  ok(rob.other === 0 && rob.amount === 5 && count(host, 'rob') === 1 && count(guest, 'rob') === 1, 'soygunu sunucu bildirdi, iki taraf da bir kez gördü');
  await sleep(1200);
  ok(ids(host.session.world) === ids(w) && ids(guest.session.world) === ids(w), 'saçılan altınlar iki tarafta da aynı');
  // konuk kendi kasasına girer
  const v = vaultOf(w, b), load = b.carried;
  put(b, v.x, v.z);
  await until(() => told(guest, 'bank', 1) && told(host, 'bank', 1), 3000, 'kasa');
  await sleep(200);
  ok(load > 0 && guest.session.mine.banked === load && host.session.world.cars[1].banked === load && guest.session.mine.carried === 0, `kasaya ${load} altın yazıldı, iki taraf da gördü`);
}

console.log('Tur sonu');
{
  const w = world();
  w.time = GOLD.time - 0.3;
  await until(() => told(host, 'arenaOver') && told(guest, 'arenaOver'), 4000, 'süre bitti');
  ok(w.over && w.winner === 1 && host.session.world.winner === 1 && guest.session.world.winner === 1, 'süre bitince kasası en dolu olan kazandı');
  await until(() => host.room.state === 'results', 5000, 'sonuç bilgisi');
  ok(host.room.cup.scored && host.room.cup.table[0].name === 'Konuk' && host.room.cup.table[0].wins === 1, 'galibiyet yazıldı');
}

console.log('Maç akışı');
await until(() => host.starts.length === 2 && guest.starts.length === 2, 6000, '2. tur');
await until(() => host.session.stats.snaps > 2, 3000, 'ilk paket');
ok(host.room.cup.race === 2 && host.starts[1].gold && host.session.world.cars.every(c => !c.banked && !c.carried) && host.session.world.vaults.join() === world().vaults.join(), 'sıradaki tur boş kasalarla kendiliğinden başladı');

console.log('Sonradan katılan ve kopan');
await until(() => world().time > 4, 12000, 'tur');
const late = await client();
clients.push(late);
await late.call('join', { code: made.code, name: 'Geç' });
await until(() => late.session && late.session.stats.snaps > 3, 4000, 'izleyici');
ok(!late.session.mine && late.starts[0].spectate && late.session.world.gold, 'tur ortasında katılan izliyor');
ok(world().coins.length > 5 && differ(late.session.world, world()) < 10, `geç katılan sahadaki altınları alıyor (fark ${differ(late.session.world, world())} / ${world().coins.length})`);
guest.session = null;
guest.socket.io.engine.close();
await until(() => host.room.players.some(p => p.away), 4000, 'kopma');
ok(world().cars[1].bot && !world().cars[1].human, 'kopanın aracını bot sürüyor');
const back = await client();
clients.push(back);
await back.call('rejoin', { code: made.code, token: joined.token });
await until(() => back.session && back.session.stats.snaps > 2, 4000, 'dönüş');
ok(back.session.mine?.id === 1 && !world().cars[1].bot && back.session.world.gold && differ(back.session.world, world()) < 10, 'dönen oyuncu aracını ve altınları geri alıyor');

console.log('Şampiyon');
await finish(1);
await until(() => host.starts.length === 3, 6000, '3. tur');
await finish(1);
await sleep(2600);
ok(host.room.cup.final && host.room.cup.table[0].wins === MATCH.target && host.starts.length === 3, `${MATCH.target} galibiyette maç bitiyor, yeni tur başlamıyor`);
host.socket.emit('toLobby');
await until(() => host.room.state === 'lobby', 3000, 'lobi');
ok(!host.room.cup && host.room.format === 'gold', 'lobiye dönünce maç siliniyor, seçim kalıyor');
host.socket.emit('setBots', false);
host.socket.emit('start');
await until(() => host.starts.length === 4, 4000, 'botsuz maç');
ok(host.starts[3].gold && host.starts[3].roster.length === 3 && host.starts[3].roster.every(r => r.human), 'botsuz maçta yalnızca oyuncular var');
ok(server.rooms.stats().droppedTicks === 0, 'sunucu adım atlamadı');

clearInterval(loop);
for (const c of [host, late, back]) c.socket.close();
await server.close();
console.log(`\n${passed} kontrol geçti`);
process.exit(0);
