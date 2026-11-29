// Yayındaki (ya da yerel) sunucuya duman testi: iki sahte oyuncu + botlarla kısa bir yarış.
// Kullanım: npm run smoke -- https://adres   (varsayılan http://localhost:5173)
import { io } from 'socket.io-client';
import { createDefaultTrack, createBot, botInput } from '../shared/sim.js';
import { createOnlineSession } from '../public/net.js';

const url = (process.argv[2] || 'http://localhost:5173').replace(/\/+$/, '');
const RACE_SEC = Number(process.argv[3]) || 45;
const track = createDefaultTrack();
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(check, ms, label) {
  const end = Date.now() + ms;
  while (!check()) { if (Date.now() > end) throw new Error('zaman aşımı: ' + label); await sleep(25); }
}
const health = async () => (await fetch(url + '/healthz')).json();

async function client(i) {
  const socket = io(url, { reconnection: false, timeout: 90000 });
  const c = { socket, room: null, session: null, snaps: 0, notice: null, timer: null, rtt: 0.1 };
  await new Promise((res, rej) => { socket.once('connect', res); socket.once('connect_error', rej); });
  const pings = [];
  for (let k = 0; k < 5; k++) { const t = performance.now(); await socket.timeout(10000).emitWithAck('ping_'); pings.push(performance.now() - t); }
  c.rtt = pings.sort((a, b) => a - b)[2] / 1000;
  socket.on('room', r => (c.room = r));
  socket.on('notice', n => (c.notice = n));
  socket.on('raceStart', start => {
    c.session = createOnlineSession({ track, start, rtt: c.rtt, send: m => socket.emit('input', m) });
    const bot = createBot(5 + i, 7 + i, 8);
    let last = performance.now();
    c.timer = setInterval(() => {
      const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
      const s = c.session;
      s.update(dt, botInput(bot, s.me.kart, track, s.cfg, dt, s.world.cars.map(x => x.kart)));
    }, 16);
  });
  socket.on('snap', s => { c.snaps++; c.session?.onSnapshot(s); });
  return c;
}

try {
  console.log('Hedef: ' + url + '  (uyuyan sunucu için ilk istek ~1 dk sürebilir)');
  const first = await health();
  console.log('Sağlık: ' + JSON.stringify(first));
  const a = await client(0), b = await client(1);
  const made = await a.socket.timeout(10000).emitWithAck('create', { name: 'Duman A', vehicle: 'car' });
  const joined = await b.socket.timeout(10000).emitWithAck('join', { name: 'Duman B', vehicle: 'truck', code: made.code });
  if (!made.ok || !joined.ok) throw new Error('oda kurulamadı: ' + JSON.stringify([made, joined]));
  await until(() => a.room?.players.length === 2, 10000, 'oyuncu listesi');
  a.socket.emit('start');
  await until(() => (a.session && b.session) || a.notice, 15000, 'yarış başlangıcı');
  if (a.notice) throw new Error(a.notice);
  const t0 = Date.now(), n0 = a.snaps;
  await sleep(RACE_SEC * 1000);
  const rate = (a.snaps - n0) / ((Date.now() - t0) / 1000);
  for (const [name, c] of [['A', a], ['B', b]]) {
    const s = c.session.stats;
    console.log(`${name}: ping ${(c.rtt * 1000).toFixed(0)} ms, düzeltme ort ${(s.totalCorrection / Math.max(1, s.snaps)).toFixed(3)} / en çok ${s.maxCorrection.toFixed(2)} birim, `
      + `sert sıçrama ${s.hardSnaps}, saat atlaması ${s.jumps}, hız ${(c.session.me.kart.speed * 3.6).toFixed(0)} km/sa`);
  }
  console.log(`Paket hızı: ${rate.toFixed(1)}/sn (hedef 30)`);
  const after = await health();
  console.log('Sağlık: ' + JSON.stringify(after));
  console.log(`Bu testte atlanan tick: ${after.droppedTicks - first.droppedTicks}`);
  for (const c of [a, b]) { clearInterval(c.timer); c.socket.disconnect(); }
} catch (error) {
  console.error('BAŞARISIZ: ' + error.message);
  setTimeout(() => process.exit(1), 500); // açık bağlantıları bekleme
}
