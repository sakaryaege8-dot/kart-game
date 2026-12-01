// Statik dosya sunumu + Socket.IO. Çalıştırma: npm start  (PORT, MAX_RACES, LAG_MS, JITTER_MS isteğe bağlı)
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import { createRoomManager } from './room.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// yapay gecikme (test için): paketleri sırasını bozmadan geciktirir
function delayLine(lag, jitter) {
  if (!lag && !jitter) return fn => fn();
  let last = 0;
  const queue = [];
  return fn => {
    const now = Date.now();
    last = Math.max(last, now + lag + Math.random() * jitter);
    queue.push(fn);
    // zamanlayıcılar aynı ana denk gelince ters sırada çalışabilir: her biri sıradakini teslim eder
    setTimeout(() => queue.shift()(), last - now);
  };
}

// tarayıcıdan gelen bağlantı yalnızca oyunun kendi sayfasından kabul edilir (Origin yoksa: tarayıcı dışı istemci)
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; } catch (e) { return false; }
}

export function startServer({ port = 5173, host = '0.0.0.0', lag = 0, jitter = 0, roomOptions = {} } = {}) {
  const app = express();
  app.disable('x-powered-by');
  const rooms = createRoomManager(roomOptions);
  // barındırma servisinin sağlık kontrolü ve yük ölçümü
  app.get('/healthz', (req, res) => res.set('Cache-Control', 'no-store').json({ ok: true, ...rooms.stats() }));
  // yalnızca oyunun ihtiyaç duyduğu klasörler yayınlanır
  // tarayıcı her açılışta güncel dosyayı sorsun
  const noCache = { cacheControl: false, setHeaders: res => res.setHeader('Cache-Control', 'no-cache') };
  app.use('/shared', express.static(path.join(root, 'shared'), noCache));
  app.use(express.static(path.join(root, 'public'), noCache));

  const server = http.createServer(app);
  // kopan bağlantı yaklaşık 20 saniyede fark edilsin (yer saklama ve bot devri o zaman başlar)
  const io = new Server(server, { pingInterval: 10000, pingTimeout: 10000, maxHttpBufferSize: 4096, allowRequest: (req, done) => done(null, sameOrigin(req)) });

  io.on('connection', socket => {
    const inbound = delayLine(lag, jitter), outbound = delayLine(lag, jitter);
    if (lag || jitter) socket.use((packet, next) => inbound(next));
    // gecikmeli gönderimde veri o anki haliyle kopyalanmalı
    const send = (event, data) => {
      if (!lag && !jitter) { socket.emit(event, data); return; }
      const copy = structuredClone(data);
      outbound(() => socket.emit(event, copy));
    };
    rooms.connect(socket, send, outbound);
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve({
      port: server.address().port,
      rooms,
      close: () => new Promise(done => { rooms.closeAll(); io.close(() => done()); }),
    }));
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const port = Number(process.env.PORT) || 5173;
  const lag = Number(process.env.LAG_MS) || 0, jitter = Number(process.env.JITTER_MS) || 0;
  const maxRaces = Number(process.env.MAX_RACES) || undefined;
  await startServer({ port, lag, jitter, roomOptions: { maxRaces } });
  console.log(`Kart sunucusu çalışıyor: http://localhost:${port}`);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) console.log(`  Aynı ağdan: http://${a.address}:${port}`);
  }
  if (lag || jitter) console.log(`  Yapay gecikme: ${lag} ms + ${jitter} ms (tek yön)`);
}
