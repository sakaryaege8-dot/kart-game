// Harita testleri: her pist geçerli mi, botlar yarışı bitiriyor mu, online'da harita seçimi çalışıyor mu.
// Çalıştırma: npm run test:maps
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { startServer } from '../server/index.js';
import { createOnlineSession } from '../public/net.js';
import {
  MAPS, DEFAULT_MAP, cleanMap, createMapTrack, createDefaultTrack, defaultTuning, createWorld, makeRoster, stepWorld, MECH, ITEM, NEUTRAL_INPUT, JUMP, angDiff, createBot, TRAPS, gumballAt, goTime, botInput, VEHICLES,
} from '../shared/sim.js';

let passed = 0;
function ok(cond, label) { assert.ok(cond, label); passed++; console.log('  ✓ ' + label); }
const cfg = defaultTuning(), dt = 1 / 60;

console.log('Harita listesi');
ok(cleanMap('candy') === 'candy' && cleanMap('__proto__') === DEFAULT_MAP && cleanMap(7) === DEFAULT_MAP, 'geçersiz harita varsayılana döner');
ok(createDefaultTrack().id === DEFAULT_MAP, 'varsayılan pist Çayır Pisti');
ok(new Set(Object.values(MAPS).map(m => m.record)).size === Object.keys(MAPS).length, 'her haritanın rekoru ayrı');

for (const [id, map] of Object.entries(MAPS)) {
  console.log(map.name);
  const warnings = [], warn = console.warn;
  console.warn = text => warnings.push(text);
  const track = createMapTrack(id), n = track.n;
  console.warn = warn;
  ok(!warnings.length, 'virajlar kenarlara sığıyor');

  let close = Infinity;
  for (let i = 0; i < n; i += 2) for (let j = i + 2; j < n; j += 2) {
    if (Math.min(j - i, n - (j - i)) < 60) continue;
    close = Math.min(close, Math.hypot(track.px[i] - track.px[j], track.pz[i] - track.pz[j]));
  }
  ok(close > track.wallDist * 2 + 2, `pistin kolları birbirine girmiyor (en yakın ${close.toFixed(1)})`);

  const boxes = (track.boxRows || ITEM.boxRows).map(f => Math.round(n * f));
  ok(track.pads.length === 4 && track.pads.every(p => Math.abs(track.query(p.x, p.z).d) + MECH.pad.halfWidth <= track.roadHalf + 0.1), '4 hız pedi, hepsi yolun içinde');
  ok(track.pads.every(p => boxes.every(b => Math.abs(b - p.i) > 30) && p.i > 40 && p.i < n - 60), 'pedler eşya kutusu ve start gridiyle çakışmıyor');

  for (const items of [false, true]) {
    let stuck = 0, outside = 0, rejected = 0, unfinished = 0, boxesTaken = 0;
    const times = [];
    for (let seed = 1; seed <= 6; seed++) {
      const world = createWorld(track, makeRoster([], 8, seed), seed, { items });
      for (let t = 0; t < 60 * 400 && !world.cars.every(c => c.race.phase === 'finished'); t++) {
        for (const e of stepWorld(world, {}, dt, track, cfg)) {
          if (e.type === 'lapRejected') rejected++;
          if (e.type === 'itemGet') boxesTaken++;
        }
        for (const c of world.cars) if (Math.abs(track.query(c.kart.x, c.kart.z, c.kart.trackIdx).d) > track.wallDist) outside++;
      }
      for (const c of world.cars) {
        stuck += c.bot.resets;
        if (c.race.phase === 'finished') times.push(c.race.total); else unfinished++;
      }
    }
    times.sort((a, b) => a - b);
    console.log(`    ${items ? 'eşyalı' : 'eşyasız'}: en hızlı ${times[0]?.toFixed(0)}, ortanca ${times[times.length >> 1]?.toFixed(0)} sn, sıkışma ${stuck}, tur reddi ${rejected}`);
    ok(!unfinished && !outside, `${items ? 'eşyalı' : 'eşyasız'} yarış: bütün botlar bitiriyor, pist dışına çıkan yok`);
    ok(stuck <= 1 && !rejected, 'sıkışma ve geçersiz tur yok denecek kadar az');
    if (items) ok(boxesTaken > 50, 'eşya kutuları toplanıyor');
  }
}

console.log('Şeker tuzakları');
{
  const track = createMapTrack('candy'), n = track.n;
  const boxes = track.boxRows.map(f => Math.round(n * f)), traps = [...track.canes, ...track.caramel];
  ok(track.canes.length === 2 && track.caramel.length === 3, '2 devrilmiş şeker, 3 karamel göleti');
  ok(traps.every(t => boxes.every(b => Math.abs(b - t.i) > 25) && track.pads.every(p => Math.abs(p.i - t.i) > 25) && t.i > 60 && t.i < n - 60),
    'tuzaklar eşya kutusu, hız pedi ve start ile çakışmıyor');
  ok(createDefaultTrack().canes.length === 0 && createDefaultTrack().caramel.length === 0, 'Çayır Pisti’nde tuzak yok');
  // tek araba, pist boyunca düz sürüş
  const run = (i, lane, speed, steps, input = { ...NEUTRAL_INPUT, throttle: true }) => {
    const world = createWorld(track, makeRoster(['A'], 0), 1), k = world.cars[0].kart;
    const heading = Math.atan2(track.tx[i], track.tz[i]);
    Object.assign(k, { x: track.px[i] + track.nx[i] * lane, z: track.pz[i] + track.nz[i] * lane, heading, moveDir: heading, speed, trackIdx: i, startClock: 10 });
    const events = [];
    for (let t = 0; t < steps; t++) {
      // follow: virajda şeridini koruyan basit direksiyon
      const j = (k.trackIdx + 12) % n;
      const steer = input.follow ? Math.max(-1, Math.min(1, angDiff(Math.atan2(track.px[j] + track.nx[j] * lane - k.x, track.pz[j] + track.nz[j] * lane - k.z), k.heading) * 4)) : 0;
      events.push(...stepWorld(world, { 0: { ...input, steer } }, dt, track, cfg));
    }
    return { k, events };
  };
  const cane = track.canes[0];
  const blocked = run(cane.i - 20, cane.side * 6, 20, 90);
  ok(blocked.k.trackIdx < cane.i && blocked.events.some(e => e.type === 'wall'), 'kapalı taraftan gelen araba şekere çarpıp geçemiyor');
  const open = run(cane.i - 20, -cane.side * 5, 20, 90);
  ok(open.k.trackIdx > cane.i + 5 && !open.events.some(e => e.type === 'wall'), 'boş taraftan sorunsuz geçiliyor');
  const pool = track.caramel[0];
  const sticky = run(pool.i - 6, pool.lane, 28, 20), dry = run(pool.i - 6, -pool.lane, 28, 20);
  ok(sticky.k.speed < dry.k.speed - 3 && sticky.events.filter(e => e.type === 'caramel').length === 1, `karamel yavaşlatıyor (${sticky.k.speed.toFixed(1)} / ${dry.k.speed.toFixed(1)}), tek uyarı`);
  const after = run(pool.i - 6, pool.lane, 28, 120, { ...NEUTRAL_INPUT, throttle: true, follow: true });
  ok(!after.k.sticky && after.k.speed > 20, 'göletten çıkınca hız geri geliyor');
}

console.log('Zıplama parkuru ve köprü');
{
  const track = createMapTrack('candy'), n = track.n;
  const jump = track.sections.find(s => s.type === 'jump'), bridge = track.sections.find(s => s.type === 'bridge');
  const marks = [...track.boxRows.map(f => Math.round(n * f)), ...track.pads.map(p => p.i), ...track.canes.map(o => o.i), ...track.caramel.map(o => o.i)];
  ok(jump && bridge && marks.every(i => track.sections.every(s => i < s.from - 25 || i > s.to + 10)), 'bölümlerde ve ağızlarında kutu, ped ve tuzak yok');
  ok(createDefaultTrack().sections.length === 0 && createDefaultTrack().edge.every(w => w === createDefaultTrack().wallDist), 'Çayır Pisti’nde bölüm yok');
  // aim: (kart) → direksiyon. Araba pist noktası i'den başlar.
  const drive = (vehicle, i, lane, steps, aim = () => 0, setup = {}) => {
    const world = createWorld(track, makeRoster([{ name: 'A', vehicle }], 0), 1, { items: true }), k = world.cars[0].kart;
    const heading = Math.atan2(track.tx[i], track.tz[i]);
    Object.assign(k, { x: track.px[i] + track.nx[i] * lane, z: track.pz[i] + track.nz[i] * lane, heading, moveDir: heading, speed: 24, trackIdx: i, startClock: 10, ...setup });
    const events = [], at = {};
    for (let t = 0; t < steps; t++) {
      for (const e of stepWorld(world, { 0: { ...NEUTRAL_INPUT, throttle: true, steer: aim(k), ...setup.input } }, dt, track, cfg)) {
        events.push(e.type); (at[e.type] ||= []).push(k.trackIdx);
      }
    }
    return { k, events, at, world };
  };
  const toward = (x, z, k) => Math.max(-1, Math.min(1, angDiff(Math.atan2(x - k.x, z - k.z), k.heading) * 4));
  const pilot = k => {
    const next = jump.platforms.find(p => p.i > k.trackIdx + 4), i = next ? next.i : jump.to + 8;
    return next ? toward(next.x, next.z, k) : toward(track.px[i], track.pz[i], k);
  };
  let crossed = 0, tries = 0;
  for (const vehicle of Object.keys(VEHICLES)) for (const lane of [-6, 0, 6]) {
    const r = drive(vehicle, jump.from - 24, lane, 420, pilot);
    tries++;
    if (!r.events.includes('fall') && r.events.includes('land') && r.k.trackIdx > jump.to && r.events.filter(e => e === 'bounce').length === jump.platforms.length + 1) crossed++;
  }
  ok(crossed === tries, `iyi nişan alan her araç her şeritten geçiyor (${crossed}/${tries})`);
  const landings = Object.keys(VEHICLES).map(v => drive(v, jump.from - 10, 0, 100).at.bounce[1]);
  ok(Math.max(...landings) - Math.min(...landings) <= 1, `bütün araçlar aynı yere zıplıyor (${landings.join(', ')})`);
  const lost = drive('car', jump.from - 24, 0, 260);
  ok(lost.events.includes('fall') && lost.events.includes('respawn'), 'yön vermeyen araba düşüyor');
  const back = lost.at.respawn[0];
  ok(Math.abs(back - (jump.from - JUMP.respawnBack)) <= 1 && lost.k.teleportSeq === 1 && lost.k.y === 0, 'parkurun başında yeniden beliriyor');
  const air = drive('car', jump.from - 2, 0, 20, () => 0, { item: 'fake', input: { use: true } });
  ok(air.k.y > 1 && air.k.item === 'fake' && !air.world.items.hazards.length, 'parkurda eşya kullanılmıyor, eşya elde kalıyor');
  const mid = drive('truck', bridge.from - 18, 0, 200);
  ok(!mid.events.includes('fall') && mid.k.trackIdx > bridge.to, 'köprünün ortasından geçiliyor');
  const funnel = drive('car', bridge.from - 20, 7, 90);
  ok(!funnel.events.includes('fall') && funnel.k.trackIdx > bridge.from + 10, 'köprü ağzındaki duvarlar kenardan geleni düşürmeden içeri yönlendiriyor');
  const off = drive('car', bridge.from + 8, 0, 160, k => (k.fallTimer > 0 || k.teleportSeq ? 0 : 1));
  ok(off.events.includes('fall') && Math.abs(off.at.respawn[0] - (bridge.from - JUMP.respawnBack)) <= 1, 'köprüden çıkan düşüyor, köprünün başına dönüyor');
}

console.log('Yuvarlanan sakız topları');
{
  const track = createMapTrack('candy'), n = track.n, G = TRAPS.gumball;
  const marks = [...track.boxRows.map(f => Math.round(n * f)), ...track.pads.map(p => p.i)];
  ok(track.gumballs.length === 2 && track.gumballs.every(b => marks.every(i => Math.abs(i - b.i) > 25) && !track.sections.some(s => b.i > s.from - 25 && b.i < s.to + 10)),
    '2 sakız topu; kutu, ped ve bölümlerle çakışmıyor');
  ok(createDefaultTrack().gumballs.length === 0, 'Çayır Pisti’nde top yok');
  const ball = track.gumballs[0];
  const across = Array.from({ length: 100 }, (_, k) => gumballAt(ball, k / 100 * G.period).d);
  ok(Math.min(...across) < -track.roadHalf && Math.max(...across) > track.roadHalf && Math.max(...across) + ball.radius < track.wallDist, 'top yolu boydan boya geçiyor, duvarı aşmıyor');
  ok(gumballAt(ball, 3.1).x === gumballAt(ball, 3.1).x && Math.abs(gumballAt(ball, 3.1).d - gumballAt(ball, 3.1 + G.period).d) < 1e-9, 'yeri yalnızca saate bağlı');
  // topun o an olacağı yerde duran / uzağında duran araç
  const put = (vehicle, lane, offset = 0) => {
    const world = createWorld(track, makeRoster([{ name: 'A', vehicle }], 0), 1), k = world.cars[0].kart;
    const clock = goTime() + 20, p = gumballAt(ball, 20 + dt), i = ball.i + offset;
    const heading = Math.atan2(track.tx[i], track.tz[i]), d = lane ?? p.d;
    Object.assign(k, { x: track.px[i] + track.nx[i] * d, z: track.pz[i] + track.nz[i] * d, heading, moveDir: heading, speed: 0, trackIdx: i, startClock: clock });
    const events = stepWorld(world, { 0: NEUTRAL_INPUT }, dt, track, cfg).map(e => e.type);
    return { k, events };
  };
  const struck = put('car');
  ok(struck.events.includes('gumball') && struck.k.stunTimer > 0 && Math.abs(struck.k.speed) > 8, 'topun yolundaki araç savruluyor');
  ok(!put('car', null, 20).events.includes('gumball') && !put('car', gumballAt(ball, 20).d > 0 ? -7 : 7).events.includes('gumball'), 'uzağındaki araca dokunmuyor');
  ok(Math.abs(put('truck').k.speed) < Math.abs(put('moto').k.speed), 'kamyon motosikletten daha az savruluyor');
  let hits = 0, laps = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const world = createWorld(track, makeRoster([], 8, seed), seed);
    for (let t = 0; t < 60 * 400 && !world.cars.every(c => c.race.phase === 'finished'); t++) {
      for (const e of stepWorld(world, {}, dt, track, cfg)) { if (e.type === 'gumball') hits++; if (e.type === 'lap') laps++; }
    }
  }
  console.log(`    botlar: ${laps} turda ${hits} sakız çarpması`);
  ok(hits > 0 && hits < laps * 0.5, 'botlar çoğunlukla kaçıyor, ara sıra yakalanıyor');
}

console.log('Online harita seçimi');
{
  const server = await startServer({ port: 0, host: '127.0.0.1' });
  const url = `http://127.0.0.1:${server.port}`;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const client = async () => {
    const socket = io(url, { reconnection: false, transports: ['websocket'] });
    const c = { socket, room: null, start: null };
    socket.on('room', r => (c.room = r));
    socket.on('raceStart', s => (c.start = s));
    await new Promise((res, rej) => { socket.once('connect', res); socket.once('connect_error', rej); });
    c.call = (ev, data) => socket.timeout(3000).emitWithAck(ev, data);
    return c;
  };
  const host = await client(), guest = await client();
  const made = await host.call('create', { name: 'A', map: 'candy' });
  await guest.call('join', { name: 'B', code: made.code, map: 'meadow' });
  await sleep(150);
  ok(host.room.map === 'candy' && guest.room.map === 'candy', 'oda, kuranın haritasıyla açılıyor');
  guest.socket.emit('setMap', 'meadow');
  await sleep(150);
  ok(host.room.map === 'candy', 'oda sahibi olmayan haritayı değiştiremiyor');
  host.socket.emit('setMap', 'yok-boyle-harita');
  await sleep(150);
  ok(guest.room.map === DEFAULT_MAP, 'geçersiz harita varsayılana dönüyor');
  host.socket.emit('setMap', 'candy');
  await sleep(100);
  host.socket.emit('start');
  await sleep(400);
  ok(host.start?.map === 'candy' && guest.start?.map === 'candy', 'yarış herkeste aynı haritayla başlıyor');
  host.socket.emit('setMap', 'meadow');
  await sleep(150);
  ok(host.room.map === 'candy', 'yarış sürerken harita değişmiyor');
  host.socket.disconnect(); guest.socket.disconnect();

  console.log('Online parkur (gerçek zamanlı, 100 ms gecikme; yaklaşık 1 dakika)');
  await server.close();
  const slow = await startServer({ port: 0, host: '127.0.0.1', lag: 50, jitter: 10 });
  const socket = io(`http://127.0.0.1:${slow.port}`, { reconnection: false, transports: ['websocket'] });
  await new Promise((res, rej) => { socket.once('connect', res); socket.once('connect_error', rej); });
  const track = createMapTrack('candy'), events = [];
  let session = null, bot = null, timer = null;
  socket.on('raceStart', start => {
    session = createOnlineSession({ track, start, rtt: 0.1, send: m => socket.emit('input', m) });
    bot = createBot(7, 3, 8); bot.skill = 0.99;
    let last = performance.now();
    timer = setInterval(() => {
      const now = performance.now(), step = Math.min(0.1, (now - last) / 1000); last = now;
      const input = botInput(bot, session.me.kart, track, session.cfg, step, session.world.cars.map(c => c.kart));
      events.push(...session.update(step, { ...input, use: false }).filter(e => e.car === session.me.id));
    }, 16);
  });
  socket.on('snap', snap => session?.onSnapshot(snap));
  await socket.timeout(3000).emitWithAck('create', { name: 'C', map: 'candy' });
  socket.emit('setItems', false);
  socket.emit('start');
  const end = Date.now() + 60000;
  const goal = track.gumballs.at(-1).i + 20;
  while (Date.now() < end && !(session && session.me.kart.trackIdx > goal && session.me.kart.trackIdx < goal + 150)) await sleep(100);
  clearInterval(timer);
  const count = type => events.filter(e => e.type === type).length, stats = session.stats;
  console.log(`    zıplama ${count('bounce')}, düşme ${count('fall')}, sakız ${count('gumball')}, düzeltme en çok ${stats.maxCorrection.toFixed(2)} birim, sert sıçrama ${stats.hardSnaps}`);
  ok(count('bounce') >= 6 && session.me.kart.trackIdx > goal, 'online istemci parkuru, köprüyü ve sakızları geçiyor');
  ok(stats.hardSnaps === 0, 'tahmin ile sunucu uyumlu: sert sıçrama yok');
  socket.disconnect();
  await slow.close();
}

console.log(`\n${passed} kontrol geçti.`);
process.exit(0);
