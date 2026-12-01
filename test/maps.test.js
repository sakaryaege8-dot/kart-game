// Harita testleri: her pist geçerli mi, botlar yarışı bitiriyor mu, online'da harita seçimi çalışıyor mu.
// Çalıştırma: npm run test:maps
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { startServer } from '../server/index.js';
import { createOnlineSession } from '../public/net.js';
import {
  MAPS, DEFAULT_MAP, cleanMap, createMapTrack, createDefaultTrack, defaultTuning, createWorld, makeRoster, stepWorld, MECH, ITEM, NEUTRAL_INPUT, JUMP, angDiff, createBot, TRAPS, gumballAt, goTime, botInput, VEHICLES, inIce, inLake, holeAt, edgeAt, snowballAt, geyserAt, rockAt, dominoAt, createKartState, stepKart, beltAt, laserAt, heightAt, steepness, HILL, crossingAt, trainAt, stormAt, stormZone, tornadoAt,
} from '../shared/sim.js';

let passed = 0;
function ok(cond, label) { assert.ok(cond, label); passed++; console.log('  ✓ ' + label); }
const cfg = defaultTuning(), dt = 1 / 60;

console.log('Harita listesi');
ok(cleanMap('candy') === 'candy' && cleanMap('__proto__') === DEFAULT_MAP && cleanMap(7) === DEFAULT_MAP, 'geçersiz harita varsayılana döner');
ok(createDefaultTrack().id === DEFAULT_MAP, 'varsayılan pist Çayır Pisti');
ok(new Set(Object.values(MAPS).map(m => m.record)).size === Object.keys(MAPS).length, 'her haritanın rekoru ayrı');

console.log('Yokuşlar');
{
  const track = createMapTrack('desert');
  ok(track.hills.length === 2 && Object.keys(MAPS).every(id => id === 'desert' || createMapTrack(id).hills.length === 0), 'yalnızca Çöl Kasabası’nda 2 yokuş var');
  ok(track.pads.every(p => heightAt(track, p.x, p.z) === 0) && [-120, 125].every(z => [40, 60, 80].every(x => heightAt(track, x, z) === 0)), 'hız pedleri ve tren hizası düz zeminde');
  const hill = track.hills[1];
  // tepenin bir yanında doğuya (çıkış) ve batıya (iniş) tam gaz giden araç
  const speedOn = dir => {
    const k = createKartState(track), x = hill.x - hill.radius / 2, i = track.query(x, hill.z).idx;
    Object.assign(k, { x, z: track.pz[i], heading: dir, moveDir: dir, speed: cfg.maxSpeed, trackIdx: i, startClock: goTime() + 5 });
    for (let t = 0; t < 40; t++) stepKart(k, { ...NEUTRAL_INPUT, throttle: true }, dt, track, cfg);
    return k.speed;
  };
  const up = speedOn(Math.PI / 2), down = speedOn(-Math.PI / 2);
  ok(up < cfg.maxSpeed - 0.8 && up > cfg.maxSpeed * (1 - HILL.speed) - 0.5, `çıkarken biraz yavaş (${up.toFixed(1)} / ${cfg.maxSpeed})`);
  ok(down > cfg.maxSpeed + 0.5 && down < cfg.maxSpeed * (1 + HILL.speed) + 0.5, `inerken biraz hızlı (${down.toFixed(1)} / ${cfg.maxSpeed})`);
  ok(steepness(track, hill.x, hill.z, 0) === 0 && steepness(createMapTrack('meadow'), 0, 0, 0) === 0, 'tepenin üstü ve düz haritalar hızı değiştirmiyor');
}

console.log('Tren geçidi');
{
  const track = createMapTrack('desert'), T = TRAPS.train, rail = track.rail;
  ok(track.crossings.length === 2 && Object.keys(MAPS).every(id => id === 'desert' || createMapTrack(id).crossings.length === 0), 'yalnızca Çöl Kasabası’nda 2 geçit var');
  for (const c of track.crossings) {
    let warn = 0, pass = 0, hidden = true;
    for (let t = 0; t < T.period; t += 0.01) {
      const { state } = crossingAt(rail, c, t), train = trainAt(rail, t);
      if (state === 'warn') warn += 0.01;
      if (state === 'pass') pass += 0.01;
      if (state !== 'pass' && train.head >= c.z - 9 && train.tail <= c.z + 9) hidden = false;
    }
    ok(Math.abs(warn - T.warn) < 0.05 && pass > 1.5 && pass < 2.2 && hidden, `geçitte ${warn.toFixed(1)} sn uyarı, ${pass.toFixed(1)} sn tren; tren yalnızca o sırada yolda`);
  }
  const c = track.crossings[0], when = want => { for (let t = 0; t < T.period; t += 0.01) if (crossingAt(rail, c, t).state === want) return t; };
  // geçidin back birim gerisinden, d şeridinde, sn saniye boyunca sürer
  const run = ({ back, d, time, seconds, speed = 24, boost = false }) => {
    const x = c.x - c.tx * back + c.nx * d, z = c.z - c.tz * back + c.nz * d, heading = Math.atan2(c.tx, c.tz);
    const k = createKartState(track), events = [];
    Object.assign(k, { x, z, heading, moveDir: heading, speed, trackIdx: track.query(x, z).idx, startClock: goTime() + time, padTimer: boost ? MECH.pad.duration : 0 });
    for (let t = 0; t < seconds; t += dt) events.push(...stepKart(k, { ...NEUTRAL_INPUT, throttle: speed > 0 }, dt, track, cfg));
    return { k, types: events.map(e => e.type), along: (k.x - c.x) * c.tx + (k.z - c.z) * c.tz };
  };
  const standing = run({ back: 0, d: -3, time: when('pass') + 0.5, seconds: 0.2, speed: 0 });
  ok(standing.types.includes('train') && Math.abs(standing.along) > T.half, 'rayda duran araca tren çarpıp kenara atıyor');
  const closed = when('warn') + T.lower + 0.1;
  const right = run({ back: 14, d: 4, time: closed, seconds: 0.8 }), left = run({ back: 14, d: -1.2, time: closed, seconds: 0.8 });
  ok(right.along < -T.barrier.before && !right.types.includes('train'), 'inik bariyer sağ şeritteki aracı durduruyor');
  ok(left.along > 0, 'sol yarı açık: bariyerin yanından geçiliyor');
  for (const speed of [18, 25, 34]) {
    const flying = run({ back: 18, d: T.ramp.lane, time: when('pass') - 0.2, seconds: 2, speed });
    ok(flying.types.includes('spring') && flying.types.includes('leap') && !flying.types.includes('train') && flying.along > 5, `turbosuz ${speed} hızla rampadan trenin üstünden uçuluyor`);
  }
  ok(!run({ back: 16, d: T.ramp.lane, time: 0, seconds: 0.8, speed: 6 }).types.includes('spring'), 'çok yavaş araç rampadan uçmuyor');
  let hits = 0, jumps = 0;
  for (const seed of [1, 2, 3, 5]) {
    const world = createWorld(track, makeRoster([], 8, seed), seed);
    for (let t = 0; t < 60 * 300 && !world.cars.every(x => x.race.phase === 'finished'); t++) for (const e of stepWorld(world, {}, dt, track, cfg)) { if (e.type === 'train') hits++; if (e.type === 'spring') jumps++; }
  }
  ok(hits <= 16 && jumps > 0, `botlar trene seyrek yakalanıyor (4 yarışta ${hits}), rampayı da kullanıyor (${jumps})`);
}

console.log('Kum fırtınası');
{
  const track = createMapTrack('desert'), storm = track.storm, S = TRAPS.storm;
  ok(storm && Object.keys(MAPS).every(id => id === 'desert' || createMapTrack(id).storm === null), 'yalnızca Çöl Kasabası’nda fırtına var');
  const marks = track.crossings.map(c => c.i);
  ok(marks.every(i => i < storm.from - 10 || i > storm.to + 10), 'fırtına tren geçitleriyle çakışmıyor');
  const dirs = new Set(); let warn = 0, blow = 0;
  for (let t = 0; t < S.period * 3; t += 0.01) { const w = stormAt(storm, t); if (w.state === 'warn') warn += 0.01; if (w.state === 'blow') { blow += 0.01; dirs.add(w.dir); } }
  ok(stormAt(storm, 0).state === 'calm' && stormAt(storm, storm.delay - 1).state === 'warn' && dirs.size === 2 && blow > S.blow && warn > S.warn, 'önce uyarı geliyor, sonra esiyor, yönü bir sağa bir sola');
  const mid = Math.round((storm.from + storm.to) / 2);
  const drift = (i, time) => {
    const heading = Math.atan2(track.tx[i], track.tz[i]), k = createKartState(track);
    Object.assign(k, { x: track.px[i], z: track.pz[i], heading, moveDir: heading, speed: 25, trackIdx: i, startClock: goTime() + time });
    for (let t = 0; t < 60; t++) stepKart(k, { ...NEUTRAL_INPUT, throttle: true }, dt, track, cfg);
    return { d: track.query(k.x, k.z).d, heading: k.heading - heading, speed: k.speed };
  };
  const right = drift(mid, storm.delay + 3), left = drift(mid, storm.delay + S.period + 3), calm = drift(mid, 3);
  ok(right.d > 2 && right.d < S.push + 0.5 && left.d < -2 && Math.abs(calm.d) < 0.3, `rüzgar aracı yana kaydırıyor (1 sn'de ${right.d.toFixed(1)} / ${left.d.toFixed(1)} birim)`);
  ok(Math.abs(right.heading - calm.heading) < 1e-6 && Math.abs(right.speed - calm.speed) < 0.2, 'direksiyon yönü ve hız değişmiyor');
  ok(Math.abs(drift((storm.from - 80 + track.n) % track.n, storm.delay + 3).d) < 0.3 && stormZone(storm, storm.from) === 0, 'bölümün dışında rüzgar yok');
}

console.log('Kum hortumları');
{
  const track = createMapTrack('desert'), n = track.n, T = TRAPS.tornado;
  ok(track.tornadoes.length === 3 && Object.keys(MAPS).every(id => id === 'desert' || createMapTrack(id).tornadoes.length === 0), 'yalnızca Çöl Kasabası’nda 3 hortum var');
  const marks = [...track.pads.map(p => p.i), ...track.boxRows.map(f => Math.round(n * f)), ...track.crossings.map(c => c.i)];
  ok(track.tornadoes.every(o => o.i > 80 && o.i < n - 60 && marks.every(i => Math.abs(i - o.i) > 28) && (o.i < track.storm.from || o.i > track.storm.to)), 'start, ped, kutu, geçit ve fırtınayla çakışmıyor');
  const o = track.tornadoes[0];
  let reach = 0; for (let t = 0; t < T.period; t += 0.02) reach = Math.max(reach, Math.abs(tornadoAt(o, t).d));
  ok(reach > T.swing - 0.05 && reach + T.radius < track.roadHalf + 0.5, 'yolun içinde bir yandan öbürüne salınıyor');
  const at = (lane, time) => {
    const heading = Math.atan2(o.tx, o.tz), k = createKartState(track), events = [];
    Object.assign(k, { x: o.x + o.nx * lane, z: o.z + o.nz * lane, heading, moveDir: heading, speed: 0, trackIdx: o.i, startClock: goTime() + time });
    events.push(...stepKart(k, NEUTRAL_INPUT, dt, track, cfg));
    return { k, hit: events.some(e => e.type === 'tornado') };
  };
  const t = 2, d = tornadoAt(o, t + dt).d, caught = at(d, t);
  ok(caught.hit && caught.k.popTimer > 0 && caught.k.stunTimer > 0, 'yakalanan araç dönerek havalanıyor');
  ok(!at(d > 0 ? d - 7 : d + 7, t).hit, 'öteki yandan güvenle geçiliyor');
  let hits = 0;
  for (const seed of [1, 2, 3, 5]) {
    const world = createWorld(track, makeRoster([], 8, seed), seed);
    for (let k = 0; k < 60 * 300 && !world.cars.every(c => c.race.phase === 'finished'); k++) for (const e of stepWorld(world, {}, dt, track, cfg)) if (e.type === 'tornado') hits++;
  }
  ok(hits > 0 && hits < 4 * 8 * 3 * 3 * 0.2, `botlar çoğunlukla kaçıyor, ara sıra yakalanıyor (4 yarışta ${hits})`);
}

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
        for (const c of world.cars) {
          const q = track.query(c.kart.x, c.kart.z, c.kart.trackIdx);
          if (Math.abs(q.d) > Math.max(track.wallDist, edgeAt(track, q.idx, q.d))) outside++;
        }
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

console.log('Kaygan buz');
{
  const track = createMapTrack('ice'), n = track.n;
  const marks = [...track.pads.map(p => p.i), ...track.boxRows.map(f => Math.round(n * f))];
  ok(track.ice.length === 4 && track.ice.every(z => z.from > 60 && z.to < n - 60 && marks.every(i => i < z.from - 5 || i > z.to + 5)),
    '4 buzlu parça; start, hız pedi ve eşya kutularıyla çakışmıyor');
  const zone = track.ice[0];
  ok(inIce(track, zone.from + 5, 0) && !inIce(track, zone.from + 5, track.roadHalf + 1) && !inIce(track, zone.from - 5, 0), 'yalnızca buzlu yolun üstü kaygan');
  // aynı yerde aynı girdiler: buzlu ve buzsuz pisti karşılaştır
  const dry = { ...track, ice: [] };
  const run = (on, input, speed, frames = 30) => {
    const k = createKartState(on, undefined, 'car'), i = zone.from + 3;
    const road = Math.atan2(on.tx[i], on.tz[i]);
    Object.assign(k, { x: on.px[i], z: on.pz[i], trackIdx: i, heading: road, moveDir: road, speed, startClock: 10 });
    for (let t = 0; t < frames; t++) stepKart(k, { ...NEUTRAL_INPUT, ...input }, dt, on, cfg);
    return k;
  };
  const slipIce = Math.abs(run(track, { steer: 1, throttle: true }, 22, 50).slip), slipDry = Math.abs(run(dry, { steer: 1, throttle: true }, 22, 50).slip);
  ok(slipIce > slipDry * 2.5, `buzda dönünce belirgin kayılıyor (${slipIce.toFixed(2)} / ${slipDry.toFixed(2)} rad)`);
  const road = Math.atan2(track.tx[zone.from + 3], track.tz[zone.from + 3]);
  const wander = Math.abs(angDiff(run(track, { throttle: true }, 27, 40).heading, road));
  ok(wander > 0.1 && angDiff(run(dry, { throttle: true }, 27, 40).heading, road) === 0, `direksiyona dokunmadan da buzda burun kayıyor (${wander.toFixed(2)} rad)`);
  const spin = k => Math.abs(angDiff(k.heading, road));
  const held = run(track, { steer: 1, throttle: true }, 22, 20), early = run(dry, { steer: 1, throttle: true }, 22, 20);
  ok(spin(held) < spin(early), 'buzda dönüş geç başlıyor');
  const brakeIce = run(track, { brake: true }, 25).speed, brakeDry = run(dry, { brake: true }, 25).speed;
  ok(brakeIce > brakeDry + 6, `buzda fren zayıf (yarım saniyede ${brakeIce.toFixed(0)} / ${brakeDry.toFixed(0)})`);
  const coast = run(track, {}, 20).speed, coastDry = run(dry, {}, 20).speed;
  ok(coast > coastDry + 1, 'ayağını çekince buzda daha az yavaşlanıyor');
}

console.log('Donmuş göl');
{
  const track = createMapTrack('ice'), lake = track.lake, n = track.n;
  const point = (i, d) => [track.px[i] + track.nx[i] * lake.side * d, track.pz[i] + track.nz[i] * lake.side * d];
  ok(lake.holes.length === 6 && createMapTrack('meadow').lake === null, 'Buz Diyarı’nda 6 delikli göl var, Çayır’da yok');
  let off = 0;
  for (let i = lake.from; i < lake.to; i += 3) for (let d = 10; d <= edgeAt(track, i, lake.side); d += 2) {
    const q = track.query(...point(i, d));
    off = Math.max(off, Math.abs(q.idx - i), Math.abs(q.d * lake.side - d));
  }
  ok(off <= 1.5, 'göldeki her nokta kendi pist noktasına eşleniyor');
  ok(lake.holes.every(h => h.d - h.radius > track.roadHalf), 'delikler ana yola taşmıyor');
  // deliklerin arasından sabit uzaklıkta dümdüz geçilemiyor (duvara yapışarak da)
  const straight = [];
  for (let d = 10; d <= track.wallDist + 26 - VEHICLES.moto.wallRadius; d += 0.5) {
    let hit = false;
    for (let i = lake.from; i < lake.to && !hit; i++) {
      const [x, z] = point(i, Math.min(d, edgeAt(track, i, lake.side) - VEHICLES.moto.wallRadius));
      hit = !!holeAt(track, x, z);
    }
    if (!hit) straight.push(d);
  }
  ok(!straight.length, 'her sabit çizgide en az bir delik var');
  const place = (i, d, speed = 20) => {
    const k = createKartState(track, undefined, 'car'), [x, z] = point(i, d), road = Math.atan2(track.tx[i], track.tz[i]);
    Object.assign(k, { x, z, trackIdx: i, heading: road, moveDir: road, speed, startClock: 10 });
    return k;
  };
  const clear = place(lake.from + 60, 24);
  stepKart(clear, NEUTRAL_INPUT, dt, track, cfg);
  ok(clear.icy && !clear.offroad && inLake(track, clear.trackIdx, lake.side * 24), 'göl kaygan, yol dışı sayılmıyor');
  const hole = lake.holes[2], k = place(hole.i, hole.d, 5), events = [];
  for (let t = 0; t < 120 && !events.some(e => e.type === 'respawn'); t++) events.push(...stepKart(k, NEUTRAL_INPUT, dt, track, cfg));
  ok(events.some(e => e.type === 'fall' && e.hole) && events.some(e => e.type === 'respawn'), 'deliğe giren düşüyor ve geri geliyor');
  ok(((lake.from - k.trackIdx + n) % n) === JUMP.respawnBack && Math.abs(track.query(k.x, k.z, k.trackIdx).d) <= 3, 'gölün başında, ana yolun üstünde beliriyor');
  // usta botun kestirmesi: aynı araç, gölden ve ana yoldan
  const lap = use => {
    const world = createWorld(track, makeRoster([], 1, 1), 1), car = world.cars[0];
    car.bot.skill = 0.99; car.bot.lane = 0; if (!use) car.bot.falls = 99;
    for (let t = 0; t < 60 * 300 && car.race.phase !== 'finished'; t++) stepWorld(world, {}, dt, track, cfg);
    return car.race.total;
  };
  const gain = (lap(false) - lap(true)) / 3;
  ok(gain > 0.5 && gain < 4, `kestirme tur başına ${gain.toFixed(1)} sn kazandırıyor`);
}

console.log('Kartopları');
{
  const track = createMapTrack('ice'), n = track.n, G = TRAPS.snowball;
  const marks = [...track.pads.map(p => p.i), ...track.boxRows.map(f => Math.round(n * f))];
  ok(track.snowballs.length === 3 && createMapTrack('candy').snowballs.length === 0, 'Buz Diyarı’nda 3 kartopu var, Şeker’de yok');
  ok(track.snowballs.every(b => b.from > 60 && b.to < n - 60 && marks.every(i => i < b.from - 8 || i > b.to + 8)
    && track.ice.every(z => z.to < b.from || z.from > b.to) && (b.to < track.lake.from || b.from > track.lake.to)),
    'kartopu yolları kutu, ped, buz, göl ve start ile çakışmıyor');
  const ball = track.snowballs[0];
  let inside = true, downhill = true, last = null;
  for (let t = 0; t < 30; t += 0.1) {
    const p = snowballAt(track, ball, t), q = track.query(p.x, p.z);
    if (Math.abs(q.d) + p.radius > track.wallDist) inside = false;
    if (last && p.u > last.u && p.along >= last.along) downhill = false;
    last = p;
  }
  ok(inside, 'kartopu duvarın içinde kalıyor');
  ok(downhill, 'kartopu sürüş yönüne karşı yuvarlanıyor');
  ok(snowballAt(track, ball, 3).x === snowballAt(track, ball, 3).x, 'yeri yalnızca saate bağlı');
  // t anında topun tam üstündeki ve uzağındaki araç
  const find = live => { for (let t = 0; t < 60; t += 0.05) { const p = snowballAt(track, ball, t); if (live ? p.live && p.u > 0.5 : !p.live && p.u < G.drop / 2) return { t, p }; } };
  const touch = ({ t, p }, shift = 0, vehicle = 'car') => {
    const k = createKartState(track, undefined, vehicle);
    Object.assign(k, { x: p.x + p.tx * shift, z: p.z + p.tz * shift, trackIdx: p.i, heading: Math.atan2(p.tx, p.tz), moveDir: Math.atan2(p.tx, p.tz), speed: 0, startClock: goTime() + t - dt });
    const events = stepKart(k, NEUTRAL_INPUT, dt, track, cfg);
    return { k, hit: events.some(e => e.type === 'snow') };
  };
  ok(touch(find(true)).hit, 'topun yolundaki araç savruluyor');
  ok(!touch(find(true), 9).hit, 'uzağındaki araca dokunmuyor');
  ok(!touch(find(false)).hit, 'gökten inerken çarpmıyor');
  ok(Math.abs(touch(find(true), 0.5, 'truck').k.speed) < Math.abs(touch(find(true), 0.5, 'moto').k.speed), 'kamyon motosikletten daha az savruluyor');
  let hits = 0, laps = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const world = createWorld(track, makeRoster([], 8, seed), seed);
    for (let t = 0; t < 60 * 400 && !world.cars.every(c => c.race.phase === 'finished'); t++) hits += stepWorld(world, {}, dt, track, cfg).filter(e => e.type === 'snow').length;
    laps += world.cars.reduce((sum, c) => sum + c.race.lapTimes.length, 0);
  }
  console.log(`    botlar: ${laps} turda ${hits} kartopu çarpması`);
  ok(hits < laps * 0.35, 'botlar çoğunlukla kaçıyor');
}

console.log('Lav ağızları');
{
  const track = createMapTrack('volcano'), n = track.n, G = TRAPS.geyser;
  const marks = [...track.pads.map(p => p.i), ...track.boxRows.map(f => Math.round(n * f))];
  ok(track.geysers.length === 11 && createMapTrack('ice').geysers.length === 0, 'Yanardağ’da 11 lav ağzı var, Buz’da yok');
  ok(track.geysers.every(v => v.i > 60 && v.i < n - 60 && marks.every(i => Math.abs(i - v.i) > 30) && Math.abs(v.lane) + v.radius <= track.roadHalf),
    'ağızlar yolun içinde; start, kutu ve pedle çakışmıyor');
  const rows = [...new Set(track.geysers.map(v => v.i))].map(i => track.geysers.filter(v => v.i === i));
  let open = true;
  for (const row of rows) for (let t = 0; t < G.period * 2; t += 0.05) {
    if (![-7.5, -3.5, 0, 3.5, 7.5].some(x => row.every(v => Math.abs(x - v.lane) > v.radius + 0.5 || geyserAt(v, t).state !== 'blast'))) open = false;
  }
  ok(open, 'her an her sırada geçilebilecek bir boşluk var');
  const vent = track.geysers[0];
  const when = state => { for (let t = 0; t < 20; t += 0.01) { const p = geyserAt(vent, t); if (p.state === state && p.k > 0.4) return t; } };
  const touch = (t, shift = 0, vehicle = 'car') => {
    const k = createKartState(track, undefined, vehicle), road = Math.atan2(track.tx[vent.i], track.tz[vent.i]);
    Object.assign(k, { x: vent.x + track.nx[vent.i] * shift, z: vent.z + track.nz[vent.i] * shift, trackIdx: vent.i, heading: road, moveDir: road, speed: 20, startClock: goTime() + t - dt });
    const events = stepKart(k, NEUTRAL_INPUT, dt, track, cfg);
    return { k, hit: events.some(e => e.type === 'lava') };
  };
  ok(!touch(when('calm')).hit && !touch(when('warn')).hit, 'sakin ve uyarı halindeyken geçilebiliyor');
  const caught = touch(when('blast'));
  ok(caught.hit && caught.k.speed < 10, 'fışkırırken yakalanan yavaşlıyor');
  let high = 0;
  for (let t = 0; t < 60; t++) { stepKart(caught.k, NEUTRAL_INPUT, dt, track, cfg); high = Math.max(high, caught.k.y); }
  ok(high > 2.5 && caught.k.y === 0 && caught.k.popTimer === 0, 'havaya fırlayıp yere iniyor');
  ok(!touch(when('blast'), vent.lane > 0 ? -7 : 7).hit, 'uzağındaki araca dokunmuyor');
  ok(touch(when('blast'), 0, 'truck').k.speed > touch(when('blast'), 0, 'moto').k.speed, 'kamyon motosikletten daha az yavaşlıyor');
  let hits = 0, laps = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const world = createWorld(track, makeRoster([], 8, seed), seed);
    for (let t = 0; t < 60 * 400 && !world.cars.every(c => c.race.phase === 'finished'); t++) hits += stepWorld(world, {}, dt, track, cfg).filter(e => e.type === 'lava' && world.cars[e.car].race.phase === 'racing').length;   // bitirip duranlar sayılmaz
    laps += world.cars.reduce((sum, c) => sum + c.race.lapTimes.length, 0);
  }
  console.log(`    botlar: ${laps} turda ${hits} lav yakalaması`);
  ok(hits > 0 && hits < laps * 0.8, 'botlar çoğunlukla kaçıyor, ara sıra yakalanıyor');
}

console.log('Lav nehri');
{
  const track = createMapTrack('volcano'), n = track.n, river = track.sections[0], R = TRAPS.river;
  const marks = [...track.pads.map(p => p.i), ...track.boxRows.map(f => Math.round(n * f)), ...track.geysers.map(v => v.i)];
  ok(track.sections.length === 1 && river.type === 'river' && marks.every(i => i < river.from - R.respawnBack - 5 || i > river.to + 20),
    'bir lav nehri var; kutu, ped ve lav ağızlarıyla çakışmıyor');
  const drive = (lane, speed, vehicle = 'car', throttle = true) => {
    const k = createKartState(track, undefined, vehicle), i = river.from - 12, road = Math.atan2(track.tx[i], track.tz[i]);
    Object.assign(k, { x: track.px[i] + track.nx[i] * lane, z: track.pz[i] + track.nz[i] * lane, trackIdx: i, heading: road, moveDir: road, speed, startClock: 10 });
    const events = []; let high = 0;
    for (let t = 0; t < 240; t++) {
      events.push(...stepKart(k, { ...NEUTRAL_INPUT, throttle }, dt, track, cfg)); high = Math.max(high, k.y);
      if (events.some(e => e.type === 'fall' || e.type === 'respawn') || k.trackIdx > river.to + 12) break;
    }
    const saw = type => events.some(e => e.type === type);
    return { k, events, saw, high, across: k.trackIdx > river.to && !saw('fall') };
  };
  for (const vehicle of Object.keys(VEHICLES)) {
    const r = drive(river.ramp.lane, 26, vehicle);
    ok(r.across && r.saw('ramp') && r.saw('leap') && r.high > 2.5, `${VEHICLES[vehicle].name}: hızlıyken rampadan karşıya uçuyor`);
  }
  const slow = drive(river.ramp.lane, 12, 'car', false);
  ok(slow.saw('ramp') && slow.events.some(e => e.type === 'fall' && e.lava), 'yavaşken rampadan lava düşüyor');
  const walk = drive(river.bridge.lane, 14);
  ok(walk.across && !walk.saw('ramp'), 'köprüden yavaş da olsa geçiliyor');
  ok(drive(-1, 24).saw('fall') && drive(8.5, 24).saw('fall'), 'rampa ve köprü dışında lava düşülüyor');
  // düşen araç yeniden belirdiği yerden gaza basınca rampayı geçebiliyor
  const back = slow.k;
  for (let t = 0; t < 600 && !slow.events.some(e => e.type === 'respawn'); t++) slow.events.push(...stepKart(back, NEUTRAL_INPUT, dt, track, cfg));
  ok(((river.from - back.trackIdx + n) % n) === R.respawnBack, 'nehrin gerisinde yeniden beliriyor');
  for (const vehicle of Object.keys(VEHICLES)) {
    const k = createKartState(track, undefined, vehicle), i = river.from - R.respawnBack, road = Math.atan2(track.tx[i], track.tz[i]);
    Object.assign(k, { x: track.px[i] + track.nx[i] * river.ramp.lane, z: track.pz[i] + track.nz[i] * river.ramp.lane, trackIdx: i, heading: road, moveDir: road, speed: JUMP.respawnSpeed, startClock: 10 });
    const events = [];
    for (let t = 0; t < 400 && k.trackIdx <= river.to + 8; t++) events.push(...stepKart(k, { ...NEUTRAL_INPUT, throttle: true }, dt, track, cfg));
    ok(events.some(e => e.type === 'leap'), `${VEHICLES[vehicle].name}: yeniden başlayınca rampaya yetecek hıza ulaşıyor`);
  }
  let leaps = 0, falls = 0, laps = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const world = createWorld(track, makeRoster([], 8, seed), seed);
    for (let t = 0; t < 60 * 400 && !world.cars.every(c => c.race.phase === 'finished'); t++) for (const e of stepWorld(world, {}, dt, track, cfg)) { if (e.type === 'leap') leaps++; if (e.type === 'fall') falls++; }
    laps += world.cars.reduce((sum, c) => sum + c.race.lapTimes.length, 0);
  }
  console.log(`    botlar: ${laps} turda ${leaps} rampa, ${falls} düşme`);
  ok(leaps > laps * 0.3 && falls < laps * 0.25, 'botlar iki yolu da kullanıyor, nadiren düşüyor');
}

console.log('Düşen kayalar');
{
  const track = createMapTrack('volcano'), n = track.n, R = TRAPS.rock, river = track.sections[0];
  const marks = [...track.pads.map(p => p.i), ...track.boxRows.map(f => Math.round(n * f)), ...track.geysers.map(v => v.i)];
  ok(track.rocks.length === 5 && createMapTrack('candy').rocks.length === 0, 'Yanardağ’da 5 kaya noktası var, Şeker’de yok');
  ok(track.rocks.every(s => s.i > 60 && s.i < n - 60 && marks.every(i => Math.abs(i - s.i) > 28) && (s.i < river.from - 60 || s.i > river.to + 40)
    && s.lanes.every(l => Math.abs(l) + R.radius <= track.roadHalf)), 'kayalar yola düşüyor; kutu, ped, lav ve nehirle çakışmıyor');
  const spot = track.rocks[0];
  const find = test => { for (let t = 0; t < 60; t += 0.01) if (test(rockAt(track, spot, t))) return t; };
  const lanes = new Set();
  for (let t = 0; t < R.period * 5; t += 0.2) lanes.add(rockAt(track, spot, t).lane);
  ok(lanes.size === 5, 'her döngüde başka bir şeride düşüyor');
  const falling = find(p => p.state === 'warn' && p.y < R.height * 0.8 && p.y > 0);
  ok(rockAt(track, spot, falling + 0.1).y < rockAt(track, spot, falling).y, 'kaya yukarıdan iniyor');
  const touch = (t, shift = 0, vehicle = 'car', speed = 0) => {
    const p = rockAt(track, spot, t), k = createKartState(track, undefined, vehicle), road = Math.atan2(track.tx[spot.i], track.tz[spot.i]);
    Object.assign(k, { x: p.x + track.tx[spot.i] * shift, z: p.z + track.tz[spot.i] * shift, trackIdx: spot.i, heading: road, moveDir: road, speed, startClock: goTime() + t - dt });
    const events = stepKart(k, NEUTRAL_INPUT, dt, track, cfg);
    return { k, p, hit: events.some(e => e.type === 'rock'), moved: Math.hypot(k.x - p.x, k.z - p.z) };
  };
  const impact = find(p => p.state === 'down' && p.t > 0.02);
  ok(touch(impact, 0.5).hit, 'altında kalan savruluyor');
  ok(!touch(impact, 9).hit && !touch(find(p => p.state === 'warn' && p.t > 0.3), 0.5).hit, 'uzaktaki ve gölgenin altından önceden geçen etkilenmiyor');
  const solid = touch(find(p => p.state === 'down' && p.t > 0.6), -2.5, 'car', 10);
  ok(!solid.hit && solid.moved >= R.radius + VEHICLES.car.wallRadius - 0.2, 'yere inen kaya engel oluyor');
  const gone = touch(find(p => p.state === 'down' && p.t > R.stay - R.crumble + 0.05), 0.5);
  ok(!gone.hit && gone.moved < 1, 'dağılan kaya engel olmuyor');
  ok(Math.abs(touch(impact, 0.5, 'truck').k.speed) < Math.abs(touch(impact, 0.5, 'moto').k.speed), 'kamyon motosikletten daha az savruluyor');
  let hits = 0, laps = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const world = createWorld(track, makeRoster([], 8, seed), seed);
    for (let t = 0; t < 60 * 400 && !world.cars.every(c => c.race.phase === 'finished'); t++) hits += stepWorld(world, {}, dt, track, cfg).filter(e => e.type === 'rock' && world.cars[e.car].race.phase === 'racing').length;
    laps += world.cars.reduce((sum, c) => sum + c.race.lapTimes.length, 0);
  }
  console.log(`    botlar: ${laps} turda ${hits} kaya çarpması`);
  ok(hits < laps * 0.35, 'botlar çoğunlukla kaçıyor');
}

console.log('Masa slalomu');
{
  const track = createMapTrack('toy'), n = track.n;
  const marks = [...track.pads.map(p => p.i), ...track.boxRows.map(f => Math.round(n * f))];
  ok(track.tables.length === 2 && createMapTrack('meadow').tables.length === 0, 'Oyuncak Odası’nda 2 masa var, Çayır’da yok');
  ok(track.tables.every(t => t.from > 60 && t.to < n - 60 && marks.every(i => i < t.from - 26 || i > t.to + 26)), 'masalar kutu, ped ve start ile çakışmıyor');
  ok(track.tables.every(t => t.legs.every(l => Math.abs(l.lane) + l.radius <= track.roadHalf && Math.abs(track.query(l.x, l.z).idx - l.i) <= 1)), 'ayaklar yolun içinde');
  for (const vehicle of Object.keys(VEHICLES)) {
    const r = VEHICLES[vehicle].wallRadius, straight = [];
    for (const table of track.tables) {
      for (let lane = -(table.edge - r); lane <= table.edge - r + 0.001; lane += 0.1) {
        if (table.legs.every(l => Math.abs(lane - l.lane) >= l.radius + r)) straight.push(lane.toFixed(1));
      }
    }
    ok(!straight.length, `${VEHICLES[vehicle].name}: masanın altından dümdüz geçilemiyor`);
  }
  ok(track.tables.every(t => t.rows.every((r, k) => k === 0 || r.side === -t.rows[k - 1].side)), 'sıralar bir sağı bir solu kapatıyor');
  const table = track.tables[0], leg = table.legs[2];
  const k = createKartState(track, undefined, 'car'), i = leg.i - 6, road = Math.atan2(track.tx[i], track.tz[i]);
  Object.assign(k, { x: track.px[i] + track.nx[i] * leg.lane, z: track.pz[i] + track.nz[i] * leg.lane, trackIdx: i, heading: road, moveDir: road, speed: 24, startClock: 10 });
  let hit = false, closest = Infinity;
  for (let t = 0; t < 60; t++) {
    if (stepKart(k, { ...NEUTRAL_INPUT, throttle: true }, dt, track, cfg).some(e => e.type === 'wall')) hit = true;
    closest = Math.min(closest, Math.hypot(k.x - leg.x, k.z - leg.z));
  }
  ok(hit && closest >= leg.radius + VEHICLES.car.wallRadius - 0.25, 'ayağa çarpan sekiyor, içinden geçemiyor');
  for (const vehicle of Object.keys(VEHICLES)) {
    let bumps = 0, passes = 0;
    for (const skill of [0.9, 0.95, 0.99]) {
      const world = createWorld(track, makeRoster([], 1, 1), 1), car = world.cars[0];
      car.kart.vehicle = vehicle; car.bot.skill = skill;
      for (let t = 0; t < 60 * 300 && car.race.phase !== 'finished'; t++) {
        const inside = track.tables.some(tb => car.kart.trackIdx >= tb.from && car.kart.trackIdx < tb.to);
        for (const e of stepWorld(world, {}, dt, track, cfg)) if (e.type === 'wall' && inside) bumps++;
      }
      passes += car.race.lapTimes.length * 2;
    }
    console.log(`    ${VEHICLES[vehicle].name}: ${passes} masa geçişinde ${bumps} çarpma`);
    ok(bumps <= passes, 'tek bot slalomu çoğunlukla temiz geçiyor');
  }
}

console.log('Yaylar ve küp duvarlar');
{
  const track = createMapTrack('toy'), n = track.n, S = TRAPS.spring;
  const marks = [...track.pads.map(p => p.i), ...track.boxRows.map(f => Math.round(n * f))];
  ok(track.barriers.length === 2 && createMapTrack('meadow').barriers.length === 0, 'Oyuncak Odası’nda 2 küp duvar var, Çayır’da yok');
  ok(track.barriers.every(w => w.i > 80 && w.i < n - 60 && marks.every(i => Math.abs(i - w.i) > 30) && track.tables.every(t => w.i < t.from - 35 || w.i > t.to + 35)),
    'duvarlar kutu, ped, masa ve start ile çakışmıyor');
  const wall = track.barriers[0];
  const drive = (lane, speed, vehicle = 'car') => {
    const k = createKartState(track, undefined, vehicle), i = wall.i - 24, road = Math.atan2(track.tx[i], track.tz[i]);
    Object.assign(k, { x: track.px[i] + track.nx[i] * lane, z: track.pz[i] + track.nz[i] * lane, trackIdx: i, heading: road, moveDir: road, speed, startClock: 10 });
    const events = []; let high = 0;
    for (let t = 0; t < 200 && k.trackIdx <= wall.i + 26; t++) { events.push(...stepKart(k, { ...NEUTRAL_INPUT, throttle: true }, dt, track, cfg)); high = Math.max(high, k.y); }
    const saw = type => events.some(e => e.type === type);
    return { k, saw, high, past: k.trackIdx > wall.i + 10 };
  };
  for (const vehicle of Object.keys(VEHICLES)) {
    for (const speed of [8, 26]) {
      const r = drive(wall.springs[0].lane, speed, vehicle);
      ok(r.past && r.saw('spring') && r.saw('leap') && !r.saw('wall') && r.high > 4.5, `${VEHICLES[vehicle].name}: ${speed} hızla yaydan duvarın üstünden uçuyor`);
    }
  }
  const side = drive(wall.gap * 6.4, 24);
  ok(side.past && !side.saw('spring') && !side.saw('wall'), 'açık taraftan yaya basmadan geçiliyor');
  // iki yayın arasından giren duvara çarpar: yerdeyken duvarın içinden geçemez
  const lane = -wall.gap * 3.3, k = createKartState(track, undefined, 'car'), i = wall.i - 8, road = Math.atan2(track.tx[i], track.tz[i]);
  Object.assign(k, { x: track.px[i] + track.nx[i] * lane, z: track.pz[i] + track.nz[i] * lane, trackIdx: i, heading: road, moveDir: road, speed: 24, startClock: 10 });
  let bumped = false, deepest = Infinity;
  for (let t = 0; t < 30; t++) {
    if (stepKart(k, { ...NEUTRAL_INPUT, throttle: true }, dt, track, cfg).some(e => e.type === 'wall')) bumped = true;
    const q = track.query(k.x, k.z, k.trackIdx);
    if (k.y === 0 && q.d * wall.gap < 1) deepest = Math.min(deepest, wall.i - k.trackIdx);
  }
  ok(bumped && deepest > 0, 'yayların arasından giren duvara çarpıyor');
  let springs = 0, passes = 0, bumps = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const world = createWorld(track, makeRoster([], 8, seed), seed);
    for (let t = 0; t < 60 * 400 && !world.cars.every(c => c.race.phase === 'finished'); t++) for (const e of stepWorld(world, {}, dt, track, cfg)) {
      if (e.type === 'spring') springs++;
      if (e.type === 'wall' && track.barriers.some(w => Math.abs(world.cars[e.car].kart.trackIdx - w.i) < 8)) bumps++;
    }
    passes += world.cars.reduce((sum, c) => sum + c.race.lapTimes.length * 2, 0);
  }
  console.log(`    botlar: ${passes} duvar geçişinde ${springs} yay, ${bumps} çarpma`);
  ok(springs > passes * 0.25 && springs < passes * 0.9 && bumps < passes * 0.5, 'botlar iki yolu da kullanıyor, çoğunlukla çarpmadan geçiyor');
}

console.log('Devrilen dominolar');
{
  const track = createMapTrack('toy'), n = track.n, D = TRAPS.domino;
  const marks = [...track.pads.map(p => p.i), ...track.boxRows.map(f => Math.round(n * f))];
  ok(track.dominoes.length === 6 && createMapTrack('meadow').dominoes.length === 0, 'Oyuncak Odası’nda 6 domino var, Çayır’da yok');
  ok(track.dominoes.every(o => o.i > 80 && o.i < n - 60 && marks.every(i => Math.abs(i - o.i) > 30)
    && [...track.tables, ...track.barriers].every(t => o.i < t.from - 15 || o.i > t.to + 15)), 'dominolar kutu, ped, masa, duvar ve start ile çakışmıyor');
  const domino = track.dominoes[0];
  const find = test => { for (let t = 0; t < 30; t += 0.005) if (test(dominoAt(domino, t))) return t; };
  const touch = (t, lane, vehicle = 'car', back = 0, speed = 0) => {
    const i = domino.i - back, k = createKartState(track, undefined, vehicle), road = Math.atan2(track.tx[i], track.tz[i]);
    Object.assign(k, { x: track.px[i] + track.nx[i] * lane, z: track.pz[i] + track.nz[i] * lane, trackIdx: i, heading: road, moveDir: road, speed, startClock: goTime() + t - dt });
    const events = stepKart(k, NEUTRAL_INPUT, dt, track, cfg);
    return { k, hit: events.some(e => e.type === 'domino'), wall: events.some(e => e.type === 'wall') };
  };
  const impact = find(p => p.state === 'fall' && p.tilt > 0.8), mine = domino.side * 4.5, other = -domino.side * 4.5;
  ok(touch(impact, mine).hit, 'devrilen dominonun altında kalan savruluyor');
  ok(!touch(impact, other).hit, 'öbür yarıdan geçen etkilenmiyor');
  ok(['calm', 'warn', 'rise'].every(state => { const r = touch(find(p => p.state === state && p.t > 0.1), mine); return !r.hit && !r.wall; }), 'dik dururken, sallanırken ve kalkarken geçilebiliyor');
  const solid = touch(find(p => p.state === 'down' && p.t > 0.5), mine, 'car', 2, 15);
  ok(!solid.hit && solid.wall, 'yerdeki domino engel oluyor');
  ok(Math.abs(touch(impact, mine, 'truck').k.speed) < Math.abs(touch(impact, mine, 'moto').k.speed), 'kamyon motosikletten daha az savruluyor');
  let hits = 0, laps = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const world = createWorld(track, makeRoster([], 8, seed), seed);
    for (let t = 0; t < 60 * 400 && !world.cars.every(c => c.race.phase === 'finished'); t++) hits += stepWorld(world, {}, dt, track, cfg).filter(e => e.type === 'domino' && world.cars[e.car].race.phase === 'racing').length;
    laps += world.cars.reduce((sum, c) => sum + c.race.lapTimes.length, 0);
  }
  console.log(`    botlar: ${laps} turda ${hits} domino çarpması`);
  ok(hits < laps * 0.6, 'botlar çoğunlukla kaçıyor');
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

console.log('Yürüyen bantlar');
{
  const track = createMapTrack('space'), n = track.n, belts = track.belts;
  ok(belts.length === 4 && createMapTrack('meadow').belts.length === 0, 'Uzay İstasyonu’nda 4 bant bölümü var, Çayır’da yok');
  ok(belts.every((b, k) => k === 0 || (b.side === -belts[k - 1].side && b.from - belts[k - 1].to >= 12)), 'hızlı taraf her bölümde değişiyor, aralarda geçiş yeri var');
  const marks = [...track.pads.map(p => p.i), ...track.boxRows.map(r => Math.round(n * r))];
  ok(belts.every(b => b.from > 60 && b.to < n - 60 && marks.every(i => i < b.from - 8 || i > b.to + 8)), 'start, hız pedi ve eşya kutularıyla çakışmıyor');
  const road = i => Math.atan2(track.tx[i], track.tz[i]);
  ok(belts.every(b => Math.abs(angDiff(road(b.to - 1), road(b.from + 1))) < 0.05), 'bantlar dümdüz yolda');
  const b = belts[0];
  ok(beltAt(track, b.from + 3, b.side * 4) === 1 && beltAt(track, b.from + 3, -b.side * 4) === -1 && beltAt(track, b.from + 3, 0) === 0
    && beltAt(track, b.from + 3, b.side * 11) === 0 && beltAt(track, b.from - 3, 4) === 0, 'yarılar doğru yönde; orta şerit ve yol dışı sabit');
  const run = (d, speed, input, frames = 30) => {
    const k = createKartState(track, undefined, 'car'), i = b.from + 2;
    Object.assign(k, { x: track.px[i] + track.nx[i] * d, z: track.pz[i] + track.nz[i] * d, trackIdx: i, heading: road(i), moveDir: road(i), speed, startClock: 10 });
    const x = k.x, z = k.z, events = [];
    for (let t = 0; t < frames; t++) events.push(...stepKart(k, { ...NEUTRAL_INPUT, ...input }, dt, track, cfg));
    return { k, events, gone: (k.x - x) * track.tx[i] + (k.z - z) * track.tz[i] };
  };
  const gas = { throttle: true };
  const mid = run(0, 20, gas), fast = run(b.side * 4.5, 20, gas), slow = run(-b.side * 4.5, 20, gas);
  ok(fast.gone > mid.gone + 3 && slow.gone < mid.gone - 2, `yarım saniyede ileri bant ${fast.gone.toFixed(1)}, sabit ${mid.gone.toFixed(1)}, geri bant ${slow.gone.toFixed(1)} birim`);
  ok(Math.abs(fast.k.speed - mid.k.speed) < 0.01 && Math.abs(slow.k.speed - mid.k.speed) < 0.01, 'aracın kendi hızı değişmiyor');
  ok(fast.events.filter(e => e.type === 'belt' && e.fast).length === 1 && slow.events.filter(e => e.type === 'belt' && !e.fast).length === 1, 'banda girince tek uyarı');
  ok(Math.abs(run(-b.side * 4.5, 0, {}).gone) < 0.01, 'duran araç geri sürüklenmiyor');
  let right = 0, total = 0;
  const world = createWorld(track, makeRoster([], 8, 3), 3);
  for (let t = 0; t < 60 * 400 && !world.cars.every(c => c.race.phase === 'finished'); t++) {
    stepWorld(world, {}, dt, track, cfg);
    for (const c of world.cars) if (c.kart.belt) { total++; if (c.kart.belt > 0) right++; }
  }
  console.log(`    botlar bant üstündeki sürenin ileri yarıdaki oranı: %${(right / total * 100).toFixed(0)}`);
  ok(right / total > 0.65 && right / total < 0.99, 'botlar çoğunlukla ileri yarıda, ara sıra yanlış yarıda');
}

console.log('Düşük yerçekimi atlayışı');
{
  const track = createMapTrack('space'), n = track.n, gap = track.sections[0], R = TRAPS.river, G = TRAPS.gap;
  const marks = [...track.pads.map(p => p.i), ...track.boxRows.map(f => Math.round(n * f))];
  ok(track.sections.length === 1 && gap.space && marks.every(i => i < gap.from - R.respawnBack - 5 || i > gap.to + 20)
    && track.belts.every(b => b.from > gap.to + 40), 'bir boşluk var; kutu, ped ve bantlarla çakışmıyor');
  const road = i => Math.atan2(track.tx[i], track.tz[i]);
  ok(Math.abs(angDiff(road(gap.to + G.overshoot), road(gap.from - 30))) < 0.05, 'yaklaşma ve iniş dümdüz yolda');
  const start = (i, lane, speed, vehicle = 'car') => {
    const k = createKartState(track, undefined, vehicle);
    Object.assign(k, { x: track.px[i] + track.nx[i] * lane, z: track.pz[i] + track.nz[i] * lane, trackIdx: i, heading: road(i), moveDir: road(i), speed, startClock: 10 });
    return k;
  };
  const drive = (lane, speed, vehicle = 'car', input = { throttle: true }) => {
    const k = start(gap.from - 12, lane, speed, vehicle), events = []; let high = 0, air = 0;
    for (let t = 0; t < 360; t++) {
      events.push(...stepKart(k, { ...NEUTRAL_INPUT, ...input }, dt, track, cfg)); high = Math.max(high, k.y); if (k.jumpTime > 0) air += dt;
      if (events.some(e => e.type === 'fall' || e.type === 'respawn' || e.type === 'leap') || k.trackIdx > gap.to + 30) break;
    }
    const saw = type => events.some(e => e.type === type);
    return { k, events, saw, high, air, across: k.trackIdx > gap.to && !saw('fall') };
  };
  for (const vehicle of Object.keys(VEHICLES)) {
    for (const speed of [22, 40]) {
      const r = drive(gap.ramp.lane, speed, vehicle);
      ok(r.across && r.saw('leap') && r.high > 6 && r.air > 2.1 && !r.saw('ring'), `${VEHICLES[vehicle].name}: ${speed} hızla ${r.air.toFixed(1)} sn süzülüp karşıya iniyor`);
    }
  }
  // havada yön biraz düzeltilebiliyor ama çok değil
  const turned = steer => {
    const k = start(gap.from - 3, gap.ramp.lane, 28);
    for (let t = 0; t < 12; t++) stepKart(k, { ...NEUTRAL_INPUT, throttle: true }, dt, track, cfg);
    const before = k.heading;
    for (let t = 0; t < 60; t++) stepKart(k, { ...NEUTRAL_INPUT, steer }, dt, track, cfg);
    return Math.abs(angDiff(k.heading, before));
  };
  ok(turned(1) > 0.15 && turned(1) < 0.9, `havada bir saniyede ${turned(1).toFixed(2)} rad dönülüyor`);
  // boost halkası: rampanın sol yarısından girip havada sola kıran yakalar, sonra toparlayıp iner
  const grab = (speed, vehicle, aim) => {
    const k = start(gap.from - 12, 1.5, speed, vehicle), events = [];
    for (let t = 0; t < 420 && !events.some(e => e.type === 'fall' || e.type === 'leap'); t++) {
      let steer = 0;
      if (aim && k.floaty) {
        const j = k.trackIdx + 14, lane = k.trackIdx < gap.ring.i ? gap.ring.lane - 1 : 0;
        steer = Math.max(-1, Math.min(1, angDiff(Math.atan2(track.px[j] + track.nx[j] * lane - k.x, track.pz[j] + track.nz[j] * lane - k.z), k.heading) * 4));
      }
      events.push(...stepKart(k, { ...NEUTRAL_INPUT, throttle: true, steer }, dt, track, cfg));
    }
    return { k, events, caught: events.some(e => e.type === 'ring'), landed: events.find(e => e.type === 'leap') };
  };
  for (const vehicle of Object.keys(VEHICLES)) {
    const yes = grab(26, vehicle, true), no = grab(26, vehicle, false);
    ok(yes.caught && yes.landed?.ring && !no.caught && no.landed && !no.landed.ring, `${VEHICLES[vehicle].name}: havada sola kırınca halkayı yakalayıp iniyor, düz uçunca kaçırıyor`);
    const top = r => { let best = 0; for (let t = 0; t < 90; t++) { stepKart(r.k, { ...NEUTRAL_INPUT, throttle: true }, dt, track, cfg); best = Math.max(best, r.k.boostExtra); } return best; };
    const extra = top(yes), plain = top(no);
    ok(extra > plain + 0.1, `${VEHICLES[vehicle].name}: halka daha güçlü turbo veriyor (+%${Math.round(extra * 100)} / +%${Math.round(plain * 100)})`);
  }
  const slow = drive(gap.ramp.lane, 12, 'car', {});
  ok(slow.saw('ramp') && slow.events.some(e => e.type === 'fall' && e.space), 'yavaşken uzaya düşülüyor');
  const walk = drive(gap.bridge.lane, 14);
  ok(walk.across && !walk.saw('ramp'), 'bakım köprüsünden yavaş da olsa geçiliyor');
  ok(drive(-1, 24).saw('fall') && drive(8.5, 24).saw('fall'), 'rampa ve köprü dışında boşluğa düşülüyor');
  const back = slow.k;
  for (let t = 0; t < 600 && !slow.events.some(e => e.type === 'respawn'); t++) slow.events.push(...stepKart(back, NEUTRAL_INPUT, dt, track, cfg));
  ok(((gap.from - back.trackIdx + n) % n) === R.respawnBack && !back.floaty, 'boşluğun gerisinde yeniden beliriyor');
  for (const vehicle of Object.keys(VEHICLES)) {
    const k = start(gap.from - R.respawnBack, gap.ramp.lane, JUMP.respawnSpeed, vehicle), events = [];
    for (let t = 0; t < 500 && !events.some(e => e.type === 'leap' || e.type === 'fall'); t++) events.push(...stepKart(k, { ...NEUTRAL_INPUT, throttle: true }, dt, track, cfg));
    ok(events.some(e => e.type === 'leap'), `${VEHICLES[vehicle].name}: yeniden başlayınca rampaya yetecek hıza ulaşıyor`);
  }
  let leaps = 0, falls = 0, laps = 0, caught = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const world = createWorld(track, makeRoster([], 8, seed), seed);
    for (let t = 0; t < 60 * 400 && !world.cars.every(c => c.race.phase === 'finished'); t++) for (const e of stepWorld(world, {}, dt, track, cfg)) { if (e.type === 'leap') leaps++; if (e.type === 'fall') falls++; if (e.type === 'ring') caught++; }
    laps += world.cars.reduce((sum, c) => sum + c.race.lapTimes.length, 0);
  }
  console.log(`    botlar: ${laps} turda ${leaps} atlayış, ${caught} halka, ${falls} düşme`);
  ok(leaps > laps * 0.3 && falls < laps * 0.25, 'botlar iki yolu da kullanıyor, nadiren düşüyor');
  ok(caught > 0 && caught < leaps, 'usta botlar boost halkasını da alıyor');
}

console.log('Lazer kapıları');
{
  const track = createMapTrack('space'), n = track.n, L = TRAPS.laser, gate = track.lasers[0], gap = track.sections[0];
  ok(track.lasers.length === 2 && createMapTrack('meadow').lasers.length === 0, 'Uzay İstasyonu’nda 2 lazer kapısı var, Çayır’da yok');
  const marks = [...track.pads.map(p => p.i), ...track.boxRows.map(f => Math.round(n * f))];
  ok(track.lasers.every(o => o.i > 60 && o.i < n - 60 && marks.every(i => Math.abs(i - o.i) > 28)
    && (o.i < gap.from - 60 || o.i > gap.to + 40) && track.belts.every(b => o.i < b.from - 40 || o.i > b.to + 40)), 'kutu, ped, boşluk, bant ve start ile çakışmıyor');
  const seen = new Set(); let jumps = 0, last = laserAt(gate, 0).open;
  for (let t = 0; t < L.hold * 8; t += 0.05) { const p = laserAt(gate, t); seen.add(p.open); if (Math.abs(p.open - last) > 1) jumps++; last = p.open; }
  ok(seen.size === 3 && !jumps, 'açık şerit üçünü de dolaşıyor, hep yan şeride geçiyor');
  const find = test => { for (let t = 1; t < 60; t += 0.01) if (test(laserAt(gate, t))) return t; };
  // kapıdan time anında verilen şeritten geçiş
  const cross = (lane, time, speed = 20, vehicle = 'car') => {
    const k = createKartState(track, undefined, vehicle), road = Math.atan2(gate.tx, gate.tz), back = speed * 0.1;
    Object.assign(k, { x: gate.x + gate.nx * lane - gate.tx * back, z: gate.z + gate.nz * lane - gate.tz * back, trackIdx: gate.i - Math.round(back), heading: road, moveDir: road, speed, startClock: goTime() + time - 0.1 });
    const events = [];
    for (let t = 0; t < 14; t++) events.push(...stepKart(k, { ...NEUTRAL_INPUT, throttle: true }, dt, track, cfg));
    return { k, hits: events.filter(e => e.type === 'laser').length };
  };
  const middle = find(p => p.open === 0 && p.t > 0.5 && p.t < 0.7);
  ok(cross(0, middle).hits === 0, 'açık şeritten serbestçe geçiliyor');
  const bad = cross(6, middle);
  ok(bad.hits === 1 && cross(-6, middle).hits === 1 && cross(11, middle).hits === 1, 'kapalı şeritlerden (yol kenarı dahil) geçen çarpılıyor, bir kez');
  ok(bad.k.stunTimer > 0 && bad.k.speed < 12, 'çarpılan yavaşlayıp sersemliyor');
  for (const speed of [9, 45]) ok(cross(6, middle, speed).hits === 1, `${speed} hızla da ışından kaçılamıyor`);
  let hits = 0, laps = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const world = createWorld(track, makeRoster([], 8, seed), seed);
    for (let t = 0; t < 60 * 400 && !world.cars.every(c => c.race.phase === 'finished'); t++) for (const e of stepWorld(world, {}, dt, track, cfg)) if (e.type === 'laser') hits++;
    laps += world.cars.reduce((sum, c) => sum + c.race.lapTimes.length, 0);
  }
  console.log(`    botlar: ${laps * 2} kapı geçişinde ${hits} çarpılma`);
  ok(hits > 0 && hits < laps * 2 * 0.25, 'botlar çoğunlukla açık şeritten geçiyor, ara sıra yakalanıyor');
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

  await server.close();
  const slow = await startServer({ port: 0, host: '127.0.0.1', lag: 50, jitter: 10 });
  // istemci tahminiyle, bot sürücüyle haritanın goal noktasını geçene kadar sürer
  const drive = async (map, goal, seconds, watch) => {
    const socket = io(`http://127.0.0.1:${slow.port}`, { reconnection: false, transports: ['websocket'] });
    await new Promise((res, rej) => { socket.once('connect', res); socket.once('connect_error', rej); });
    const track = createMapTrack(map), events = [], at = goal(track);
    let session = null, bot = null, timer = null;
    socket.on('raceStart', start => {
      session = createOnlineSession({ track, start, rtt: 0.1, send: m => socket.emit('input', m) });
      bot = createBot(7, 3, 8); bot.skill = 0.99;
      let last = performance.now();
      timer = setInterval(() => {
        const now = performance.now(), step = Math.min(0.1, (now - last) / 1000); last = now;
        const input = botInput(bot, session.me.kart, track, session.cfg, step, session.world.cars.map(c => c.kart));
        events.push(...session.update(step, { ...input, use: false }).filter(e => e.car === session.me.id));
        watch?.(session.me.kart, track, step);
      }, 16);
    });
    socket.on('snap', snap => session?.onSnapshot(snap));
    await socket.timeout(3000).emitWithAck('create', { name: 'C', map });
    socket.emit('setItems', false);
    socket.emit('start');
    const end = Date.now() + seconds * 1000;
    // start gridi de pistin sonunda olduğundan ilk saniyeler sayılmaz
    const there = () => session && session.me.kart.startClock > 15 && session.me.kart.trackIdx > at && session.me.kart.trackIdx < at + 150;
    while (Date.now() < end && !there()) await sleep(100);
    clearInterval(timer);
    const reached = !!there(), stats = session.stats;
    socket.disconnect();
    return { reached, stats, count: type => events.filter(e => e.type === type).length };
  };

  console.log('Online parkur (gerçek zamanlı, 100 ms gecikme; yaklaşık 1 dakika)');
  {
    const { reached, stats, count } = await drive('candy', track => track.gumballs.at(-1).i + 20, 60);
    console.log(`    zıplama ${count('bounce')}, düşme ${count('fall')}, sakız ${count('gumball')}, düzeltme en çok ${stats.maxCorrection.toFixed(2)} birim, sert sıçrama ${stats.hardSnaps}`);
    ok(count('bounce') >= 6 && reached, 'online istemci parkuru, köprüyü ve sakızları geçiyor');
    ok(stats.hardSnaps === 0, 'tahmin ile sunucu uyumlu: sert sıçrama yok');
  }
  console.log('Online Buz Diyarı (gerçek zamanlı, 100 ms gecikme; yaklaşık 1 dakika)');
  {
    let onLake = 0;
    const watch = (k, track, step) => { const q = track.query(k.x, k.z, k.trackIdx); if (inLake(track, q.idx, q.d)) onLake += step; };
    const { reached, stats, count } = await drive('ice', track => Math.round(track.n * 0.9), 80, watch);
    console.log(`    buz ${count('ice')}, gölde ${onLake.toFixed(1)} sn, delik ${count('fall')}, kartopu ${count('snow')}, düzeltme en çok ${stats.maxCorrection.toFixed(2)} birim, sert sıçrama ${stats.hardSnaps}`);
    ok(reached && count('ice') >= 4 && onLake > 1, 'online istemci buzu, gölü ve kartopu yollarını geçiyor');
    ok(stats.hardSnaps === 0, 'tahmin ile sunucu uyumlu: sert sıçrama yok');
  }
  console.log('Online Yanardağ (gerçek zamanlı, 100 ms gecikme; yaklaşık 1 dakika)');
  {
    const { reached, stats, count } = await drive('volcano', track => Math.round(track.n * 0.93), 80);
    console.log(`    rampa ${count('ramp')}, uçuş ${count('leap')}, düşme ${count('fall')}, lav ${count('lava')}, kaya ${count('rock')}, düzeltme en çok ${stats.maxCorrection.toFixed(2)} birim, sert sıçrama ${stats.hardSnaps}`);
    ok(reached && count('leap') >= 1, 'online istemci lav ağızlarını, kayaları ve nehri geçiyor');
    ok(stats.hardSnaps === 0, 'tahmin ile sunucu uyumlu: sert sıçrama yok');
  }
  console.log('Online Oyuncak Odası (gerçek zamanlı, 100 ms gecikme; yaklaşık 1 dakika)');
  {
    let underTable = 0;
    const watch = (k, track, step) => { if (track.tables.some(t => k.trackIdx >= t.from && k.trackIdx < t.to)) underTable += step; };
    const { reached, stats, count } = await drive('toy', track => Math.round(track.n * 0.9), 80, watch);
    console.log(`    masa altında ${underTable.toFixed(1)} sn, yay ${count('spring')}, domino ${count('domino')}, çarpma ${count('wall')}, düzeltme en çok ${stats.maxCorrection.toFixed(2)} birim, sert sıçrama ${stats.hardSnaps}`);
    ok(reached && underTable > 4 && count('spring') >= 1, 'online istemci slalomu, yayları ve dominoları geçiyor');
    ok(stats.hardSnaps === 0, 'tahmin ile sunucu uyumlu: sert sıçrama yok');
  }
  console.log('Online Uzay İstasyonu (gerçek zamanlı, 100 ms gecikme; yaklaşık 1 dakika)');
  {
    let onBelt = 0;
    const watch = (k, track, step) => { if (k.belt) onBelt += step; };
    const { reached, stats, count } = await drive('space', track => Math.round(track.n * 0.9), 80, watch);
    console.log(`    bant üstünde ${onBelt.toFixed(1)} sn, atlayış ${count('ramp')}, düşme ${count('fall')}, lazer ${count('laser')}, düzeltme en çok ${stats.maxCorrection.toFixed(2)} birim, sert sıçrama ${stats.hardSnaps}`);
    ok(reached && onBelt > 1 && count('leap') >= 1, 'online istemci lazerleri, atlayışı ve bantları geçiyor');
    ok(stats.hardSnaps === 0, 'tahmin ile sunucu uyumlu: sert sıçrama yok');
  }
  console.log('Online Çöl Kasabası (gerçek zamanlı, 100 ms gecikme; yaklaşık 1 dakika)');
  {
    const { reached, stats, count } = await drive('desert', track => Math.round(track.n * 0.9), 80);
    console.log(`    rampa ${count('spring')}, uçuş ${count('leap')}, tren ${count('train')}, çarpma ${count('wall')}, düzeltme en çok ${stats.maxCorrection.toFixed(2)} birim, sert sıçrama ${stats.hardSnaps}`);
    ok(reached, 'online istemci yokuşları ve iki tren geçidini geçiyor');
    ok(stats.hardSnaps === 0, 'tahmin ile sunucu uyumlu: sert sıçrama yok');
  }
  await slow.close();
}

console.log(`\n${passed} kontrol geçti.`);
process.exit(0);
