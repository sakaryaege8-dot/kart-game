// Başsız online testi: gerçek sunucu + sahte istemciler (tarayıcıdaki net.js ile aynı kod).
// Çalıştırma: npm test   (yaklaşık 3-4 dakika, gerçek zamanlı)
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { startServer } from '../server/index.js';
import { createDefaultTrack, createBot, botInput, RACE, START } from '../shared/sim.js';
import { createOnlineSession } from '../public/net.js';

const track = createDefaultTrack();
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(check, ms, label) {
  const end = Date.now() + ms;
  while (!check()) { if (Date.now() > end) throw new Error('zaman aşımı: ' + label); await sleep(20); }
}
let passed = 0;
function ok(cond, label) { assert.ok(cond, label); passed++; console.log('  ✓ ' + label); }

async function client(url, rtt) {
  const socket = io(url, { reconnection: false, transports: ['websocket'] });
  const c = { socket, room: null, session: null, ended: false, events: [], bot: null, drive: true, timer: null };
  socket.on('room', r => (c.room = r));
  socket.on('raceStart', start => {
    c.ended = false; c.events = [];
    c.session = createOnlineSession({ track, start, rtt, send: m => socket.emit('input', m) });
    c.bot = createBot(1 + start.carId, 100 + start.carId, 8);
    clearInterval(c.timer);
    let last = performance.now();
    c.timer = setInterval(() => {
      const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
      const s = c.session;
      const input = c.input ? c.input(s) : botInput(c.bot, s.me.kart, track, s.cfg, dt, s.world.cars.map(x => x.kart));
      c.events.push(...s.update(dt, input));
    }, 16);
  });
  socket.on('snap', s => c.session?.onSnapshot(s));
  socket.on('raceEnd', () => { c.ended = true; clearInterval(c.timer); c.session.end(); });
  await new Promise((res, rej) => { socket.once('connect', res); socket.once('connect_error', rej); });
  c.call = (ev, data) => socket.timeout(3000).emitWithAck(ev, data);
  c.close = () => { clearInterval(c.timer); socket.disconnect(); };
  return c;
}
const report = c => {
  const s = c.session.stats;
  return `düzeltme ort ${(s.totalCorrection / Math.max(1, s.snaps)).toFixed(3)} / en çok ${s.maxCorrection.toFixed(2)} birim, `
    + `sert sıçrama ${s.hardSnaps}, saat atlaması ${s.jumps}, pay ${c.session.margin}`;
};

RACE.laps = 1;

console.log('Lobi');
{
  const server = await startServer({ port: 0, host: '127.0.0.1', roomOptions: { finishGrace: 30 } });
  const url = `http://127.0.0.1:${server.port}`;
  const all = [];
  for (let i = 0; i < 9; i++) all.push(await client(url, 0.005));
  const [host, ...rest] = all;
  const made = await host.call('create', { name: '  <b>Ali</b> uzun bir takma ad  ' });
  ok(made.ok && /^[A-Z2-9]{5}$/.test(made.code), 'oda kuruldu, 5 karakterli kod');
  ok(!(await rest[0].call('join', { code: 'ZZZZZ' })).ok, 'yanlış kod reddedildi');
  for (let i = 0; i < 7; i++) assert.ok((await rest[i].call('join', { code: made.code.toLowerCase(), name: 'P' + (i + 2) })).ok);
  ok(true, '7 oyuncu katıldı (küçük harfli kodla)');
  const ninth = await rest[7].call('join', { code: made.code, name: 'P9' });
  ok(!ninth.ok && ninth.error.includes('dolu'), '9. oyuncu reddedildi');
  await until(() => host.room?.players.length === 8, 2000, 'oyuncu listesi');
  ok(host.room.players[0].name.length <= 14, 'takma ad kırpıldı');
  rest[0].socket.emit('setVehicle', 'truck');
  rest[1].socket.emit('setVehicle', 'moto');
  rest[2].socket.emit('setVehicle', '__proto__');
  rest[3].socket.emit('setVehicle', { speed: 99 });
  await until(() => host.room.players[2]?.vehicle === 'moto', 2000, 'araç seçimi');
  await sleep(200);
  ok(host.room.players.map(p => p.vehicle).join() === 'car,truck,moto,car,car,car,car,car', 'araç seçimi uygulandı, geçersiz seçim arabaya döndü');
  rest[0].socket.emit('start');
  await sleep(200);
  ok(host.room.state === 'lobby', 'sahip olmayan yarış başlatamıyor');

  console.log('8 oyunculu yarış (kopma, sahip devri, bozuk girdi)');
  host.socket.emit('start');
  const racers = all.slice(0, 8);
  await until(() => racers.every(c => c.session), 3000, 'yarış başlangıcı');
  ok(racers.every((c, i) => c.session.me.id === i), 'herkes kendi arabasını aldı');
  ok(racers[1].session.me.kart.vehicle === 'truck' && racers[0].session.world.cars[2].kart.vehicle === 'moto', 'araç türleri yarışa taşındı');
  const bad = [null, 5, 'x', [], [1, 2], [1, 'a', 3], [1, 1e12, 1], [1, 10, 999], { a: 1 }];
  for (let i = 0; i < 500; i++) rest[1].socket.emit('input', bad[i % bad.length]);
  await sleep(6000);
  const late = rest[7];
  ok((await late.call('join', { code: made.code, name: 'geç' })).ok === false, 'dolu odaya yarışta da girilemiyor');
  host.close();                                   // sahip yarışın ortasında kopuyor
  await until(() => rest[0].room.hostId === rest[0].room.youId, 3000, 'sahip devri');
  ok(true, 'sahiplik sıradaki oyuncuya geçti');
  await until(() => rest[0].session.world.cars[0].name.endsWith('(bot)'), 3000, 'bot devri');
  ok(true, 'kopan oyuncunun arabasını bot devraldı');
  ok((await late.call('join', { code: made.code, name: 'geç' })).ok, 'yarış sürerken boşalan yere katılındı');
  await sleep(500);
  ok(!late.session && late.room.state === 'racing', 'geç katılan sonraki yarışı bekliyor');
  const alive = racers.slice(1);
  await until(() => alive.every(c => c.ended), 150000, 'yarış bitişi');
  await sleep(300);
  const times = alive.map(c => c.session.me.race);
  console.log('    süreler: ' + times.map(r => r.phase === 'finished' ? r.total.toFixed(1) : '—').join(' '));
  ok(times.filter(r => r.phase === 'finished').length >= 6, 'insan sürücüler yarışı bitirdi');
  const world0 = alive[0].session.world;
  ok(world0.cars[0].race.phase === 'finished', 'botun devraldığı araba da bitirdi');
  const orders = new Set(alive.map(c => c.session.order().map(x => x.id).join()));
  ok(orders.size === 1, 'herkes aynı sıralamayı görüyor');
  for (const c of alive.slice(0, 3)) console.log('    ' + report(c));
  ok(alive.every(c => c.session.stats.hardSnaps === 0), 'sert sıçrama yok (yerel ağ)');
  await until(() => alive[0].room.state === 'results', 2000, 'sonuç durumu');

  console.log('Tekrar ve lobi');
  alive[0].socket.emit('start');
  await until(() => late.session && alive.every(c => c.session.raceId === 2), 3000, 'ikinci yarış');
  ok(late.session.world.cars.length === 8, 'ikinci yarışta geç katılan da yarışıyor');
  for (const c of [...alive, late]) c.close();
  await until(() => server.rooms.rooms.size === 0, 3000, 'oda silinmesi');
  ok(true, 'boş oda silindi');
  await server.close();
}

console.log('Yapay gecikme: 100 ms + 30 ms (tek yön)');
{
  const server = await startServer({ port: 0, host: '127.0.0.1', lag: 100, jitter: 30, roomOptions: { finishGrace: 20 } });
  const url = `http://127.0.0.1:${server.port}`;
  const a = await client(url, 0.23), b = await client(url, 0.23);
  // a: kendi ekranındaki "2"de gaza basar → sunucuda da süper kalkış sayılmalı
  const botA = createBot(5, 3, 8);
  a.input = s => {
    const k = s.me.kart;
    if (k.startClock < 3 * START.stepSec) return { throttle: k.startClock >= START.boostWindow[0] + 0.2, brake: false, steer: 0, drift: false, turbo: false };
    return botInput(botA, k, track, s.cfg, 1 / 60, s.world.cars.map(x => x.kart));
  };
  // b: "2" penceresinin en başında basar
  const botB = createBot(6, 4, 8);
  b.input = s => {
    const k = s.me.kart;
    if (k.startClock < 3 * START.stepSec) return { throttle: k.startClock >= START.boostWindow[0] + 0.05, brake: false, steer: 0, drift: false, turbo: false };
    return botInput(botB, k, track, s.cfg, 1 / 60, s.world.cars.map(x => x.kart));
  };
  const made = await a.call('create', { name: 'A' });
  await b.call('join', { code: made.code, name: 'B' });
  a.socket.emit('start');
  await until(() => a.session && b.session, 3000, 'gecikmeli başlangıç');
  await sleep(6000);
  ok(a.session.me.kart.startResult === 'armed' && b.session.me.kart.startResult === 'armed', 'süper kalkış zamanlaması gecikmede de tutuyor');
  ok(a.session.world.cars.length === 8, 'boş yerler botla doldu');
  await until(() => a.ended && b.ended, 150000, 'gecikmeli bitiş');
  ok(a.session.me.race.phase === 'finished' && b.session.me.race.phase === 'finished', 'gecikmeyle yarış tamamlandı');
  console.log('    A: ' + report(a));
  console.log('    B: ' + report(b));
  a.close(); b.close();
  await server.close();
}

console.log(`\n${passed} kontrol geçti.`);
process.exit(0);
