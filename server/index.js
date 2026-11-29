// Statik dosya sunumu + Socket.IO. Çalıştırma: npm start  (PORT, LAG_MS, JITTER_MS isteğe bağlı)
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
  return fn => {
    const now = Date.now();
    last = Math.max(last, now + lag + Math.random() * jitter);
    setTimeout(fn, last - now);
  };
}

export function startServer({ port = 5173, host = '0.0.0.0', lag = 0, jitter = 0, roomOptions = {} } = {}) {
  const app = express();
  app.disable('x-powered-by');
  // yalnızca oyunun ihtiyaç duyduğu klasörler yayınlanır
  // tarayıcı her açılışta güncel dosyayı sorsun
  const noCache = { cacheControl: false, setHeaders: res => res.setHeader('Cache-Control', 'no-cache') };
  app.use('/shared', express.static(path.join(root, 'shared'), noCache));
  app.use(express.static(path.join(root, 'public'), noCache));

  const server = http.createServer(app);
  const io = new Server(server, { maxHttpBufferSize: 4096 });
  const rooms = createRoomManager(roomOptions);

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
  await startServer({ port, lag, jitter });
  console.log(`Kart sunucusu çalışıyor: http://localhost:${port}`);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) console.log(`  Aynı ağdan: http://${a.address}:${port}`);
  }
  if (lag || jitter) console.log(`  Yapay gecikme: ${lag} ms + ${jitter} ms (tek yön)`);
}
