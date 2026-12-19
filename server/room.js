// Odalar, lobi ve sunucu yetkili yarış döngüsü
import { randomBytes } from 'node:crypto';
import {
  createMapTrack, cleanMap, defaultTuning, cleanVehicle, createWorld, makeRoster, createBot, stepWorld, standings, decodeInput, NEUTRAL_INPUT,
} from '../shared/sim.js';
import { createArenaFromRoster, arenaTakeover, stepArena, matchTable } from '../shared/arena.js';
import { createBombFromRoster, bombTakeover, stepBomb } from '../shared/bomb.js';
import { createSumoFromRoster, sumoTakeover, stepSumo } from '../shared/sumo.js';
import { createEscapeFromRoster, escapeTakeover, stepEscape } from '../shared/escape.js';
import { createPaintFromRoster, paintTakeover, stepPaint } from '../shared/paint.js';
import { createGoldFromRoster, goldTakeover, stepGold } from '../shared/gold.js';
import { createFootballFromRoster, footballTakeover, stepFootball } from '../shared/football.js';
import { cleanFormat, createCup, cupRoster, scoreCup, cupView } from './cup.js';

const STEP = 1 / 60;
const MAX_PLAYERS = 8, MAX_ROOMS = 100, SNAPSHOT_EVERY = 2;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const INPUT_TIMEOUT = 60;           // bu kadar tick girdi gelmezse tuşlar bırakılmış sayılır
const MAX_INPUTS_PER_SEC = 240;
const RESTART_COOLDOWN_MS = 3000;   // art arda "yeniden başlat" yok sayılır

const tracks = new Map(); // harita → pist (bir kez kurulur, odalar paylaşır)
function trackFor(map) {
  if (!tracks.has(map)) tracks.set(map, createMapTrack(map));
  return tracks.get(map);
}
const cfg = Object.freeze(defaultTuning()); // online'da herkes varsayılan sürüş ayarlarını kullanır

function cleanName(raw) {
  const name = typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮]/g, '').trim().slice(0, 14) : '';
  return name || 'Sürücü';
}

export function createRoomManager({ finishGrace = 60, allHumansGrace = 60, maxRaceSec = 600, maxRaces = 5, reconnectGrace = 60, cupBreak = 20, arenaBreak = 10 } = {}) {
  const rooms = new Map();
  // yük ölçümü (sunucu açıldığından beri): tick süresi ve yetişilemeyip atlanan tick sayısı
  const load = { ticks: 0, totalMs: 0, maxMs: 0, dropped: 0 };
  const activeRaces = () => [...rooms.values()].filter(r => r.state === 'racing').length;

  function newCode() {
    let code;
    do code = Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
    while (rooms.has(code));
    return code;
  }

  function createRoom(map) {
    const room = { code: newCode(), players: [], hostId: null, bots: true, items: true, map: cleanMap(map), format: 1, cup: null, state: 'lobby', race: null, raceCounter: 0, nextPlayerId: 1 };
    rooms.set(room.code, room);
    return room;
  }

  function broadcastRoom(room) {
    for (const p of room.players) {
      p.send('room', {
        code: room.code, state: room.state, hostId: room.hostId, youId: p.id, bots: room.bots, items: room.items, map: room.map,
        format: room.format, cup: cupView(room.cup, room.players),
        players: room.players.map(o => ({ id: o.id, name: o.name, vehicle: o.vehicle, car: o.carId, away: o.away, racing: room.state === 'racing' && o.carId !== null })),
      });
    }
  }

  /* ---------- yarış ---------- */
  // sürücüsü olmayan arabayı bot devralır
  function botTakeover(world, car) {
    if (world.bomb) { bombTakeover(world, car); return; }
    if (world.sumo) { sumoTakeover(world, car); return; }
    if (world.escape) { escapeTakeover(world, car); return; }
    if (world.painting) { paintTakeover(world, car); return; }
    if (world.gold) { goldTakeover(world, car); return; }
    if (world.football) { footballTakeover(world, car); return; }
    if (world.arena) { arenaTakeover(world, car); return; }
    car.human = false;
    car.bot = createBot(car.id, world.seed, world.cars.length);
    car.bot.startPress = Math.max(car.bot.startPress, car.kart.startClock);
  }

  function resetInputs(player, tick = 0) {
    player.inputs = new Map(); player.bits = 0; player.maxInputTick = 0; player.lastInputAt = tick;
  }

  const raceStartData = (room, player) => ({ raceId: room.race.id, roster: room.race.roster, carId: player.carId, tick: room.race.tick, items: room.items, map: room.race.world.map, arena: !!room.race.world.arena, bomb: !!room.race.world.bomb, sumo: !!room.race.world.sumo, escape: !!room.race.world.escape, paint: !!room.race.world.painting, gold: !!room.race.world.gold, football: !!room.race.world.football, seed: room.race.world.seed });

  // yeni yarış isteği: turnuva yoksa kurulur, bir yarışı bittiyse sıradakine geçilir
  function beginRace(room) {
    if (room.cup?.final) room.cup = null;
    if (!room.cup && room.format !== 1) room.cup = createCup(room.format, room.players, room.bots, 1 + Math.floor(Math.random() * 100000));
    else if (room.cup?.scored) { room.cup.index++; room.cup.scored = false; }
    startRace(room);
  }

  // sıradaki (ya da baştan alınan) yarışı çalıştırır
  // elemede ve arenada arabası olmayanlar (elenen ya da sonradan katılan) yarışı izler
  const series = room => !!(room.cup?.ko || room.cup?.arena);
  const watching = (room, p) => series(room) && !!room.race && p.carId === null && !p.away;
  const sendWatch = (room, p) => {
    p.send('raceStart', { ...raceStartData(room, p), spectate: true });
    // arenada o ana kadarki izlerin tamamı gerekir
    if (room.race.world.arena) sendState(room, p);
  };
  // tek oyuncuya yarışın o anki bütün hali
  const sendState = (room, p) => p.send('snap', { ...snapshotData(room.race, true), m: null, ev: [] });

  function startRace(room) {
    stopLoop(room);
    stopBreak(room);
    const seed = 1 + Math.floor(Math.random() * 100000);
    const cup = room.cup, map = cup?.bomb ? 'bomb' : cup?.sumo ? 'sumo' : cup?.escape ? 'escape' : cup?.paint ? 'paint' : cup?.gold ? 'gold' : cup?.football ? 'football' : cup?.arena ? 'arena' : cup ? cup.maps[cup.index] : room.map;
    // turnuvada herkes aynı araba numarasını (rengi ve puanı) korur
    const { roster, carIds } = cup ? cupRoster(cup, room.players)
      : { roster: makeRoster(room.players.map(p => ({ name: p.name, vehicle: p.vehicle })), room.bots ? MAX_PLAYERS : 0, seed), carIds: new Map(room.players.map((p, i) => [p.id, i])) };
    const world = cup?.bomb ? createBombFromRoster(roster, seed) : cup?.sumo ? createSumoFromRoster(roster, seed) : cup?.escape ? createEscapeFromRoster(roster, seed) : cup?.paint ? createPaintFromRoster(roster, seed) : cup?.gold ? createGoldFromRoster(roster, seed) : cup?.football ? createFootballFromRoster(roster, seed) : cup?.arena ? createArenaFromRoster(roster, seed) : createWorld(trackFor(map), roster, seed, { items: room.items });
    const track = world.arena ? world.track : trackFor(map);
    room.state = 'racing';
    world.map = map;          // lobide harita sonradan değişse de yarışınki bilinir
    room.race = { id: ++room.raceCounter, world, roster, track, tick: 0, events: [], firstFinish: null, allHumansFinish: null, allFinish: null, overTick: null, sentAt: -Infinity, timer: null, due: process.hrtime.bigint(), startedAt: Date.now() };
    for (const p of room.players) {
      p.carId = carIds.get(p.id) ?? null;
      resetInputs(p);
      if (p.away && p.carId !== null) botTakeover(world, world.cars[p.carId]);   // dönerse arabasını geri alır
    }
    broadcastRoom(room);
    for (const p of room.players) {
      if (p.carId !== null) p.send('raceStart', raceStartData(room, p));
      else if (watching(room, p)) sendWatch(room, p);
    }
    room.race.timer = setInterval(() => pump(room), 4);
  }

  function pump(room) {
    const race = room.race;
    const stepNs = 16666667n;
    let now = process.hrtime.bigint();
    if (now - race.due > stepNs * 60n) { // uzun takılmada geriyi bırak
      load.dropped += Number((now - race.due) / stepNs - 60n);
      race.due = now - stepNs * 60n;
    }
    while (room.race === race && room.state === 'racing' && race.due <= now) {
      race.due += stepNs;
      const before = now;
      tickRace(room);
      now = process.hrtime.bigint();
      const ms = Number(now - before) / 1e6;
      load.ticks++; load.totalMs += ms; load.maxMs = Math.max(load.maxMs, ms);
    }
  }

  function tickRace(room) {
    const race = room.race, world = race.world;
    const tick = ++race.tick;
    const inputs = {};
    for (const p of room.players) {
      if (p.carId === null) continue;
      if (p.inputs.has(tick)) { p.bits = p.inputs.get(tick); p.inputs.delete(tick); }
      else if (tick - p.lastInputAt > INPUT_TIMEOUT && p.inputs.size === 0) p.bits = 0;
      inputs[p.carId] = p.bits ? decodeInput(p.bits) : NEUTRAL_INPUT;
    }
    if (world.arena) { tickArena(room, inputs, tick); return; }
    race.events.push(...stepWorld(world, inputs, STEP, race.track, cfg));

    const finished = c => c.race.phase === 'finished';
    const humans = world.cars.filter(c => !c.bot);
    if (race.firstFinish === null && humans.some(finished)) race.firstFinish = tick;
    if (race.allHumansFinish === null && humans.length && humans.every(finished)) race.allHumansFinish = tick;
    if (race.allFinish === null && world.cars.every(finished)) race.allFinish = tick;
    // elemede sondan bir önceki bitirince elenen bellidir: sonuncu beklenmez
    if (room.cup?.ko && race.allFinish === null && world.cars.filter(finished).length >= world.cars.length - 1) race.allFinish = tick;
    const over = (race.allFinish !== null && tick - race.allFinish >= 60)
      || (race.allHumansFinish !== null && tick - race.allHumansFinish >= allHumansGrace * 60)
      || (race.firstFinish !== null && tick - race.firstFinish >= finishGrace * 60)
      || tick >= maxRaceSec * 60;

    if (over || tick % SNAPSHOT_EVERY === 0) sendSnapshot(room);
    if (over) endRace(room);
  }

  // arena (ve Bomba Parkı) turu: kazanan belli olduktan bir saniye sonra biter
  function tickArena(room, inputs, tick) {
    const race = room.race, world = race.world;
    const events = (world.bomb ? stepBomb : world.sumo ? stepSumo : world.escape ? stepEscape : world.painting ? stepPaint : world.gold ? stepGold : world.football ? stepFootball : stepArena)(world, inputs, STEP, cfg);
    if (events.some(e => e.type === 'power' && e.power === 'wipe')) race.wiped = true;
    race.events.push(...events);
    if (world.over) race.overTick ??= tick;
    const over = (race.overTick !== null && tick - race.overTick >= 60) || tick >= maxRaceSec * 60;
    if (over || tick % SNAPSHOT_EVERY === 0) sendSnapshot(room);
    if (over) endRace(room);
  }

  // arenada izlerin yalnızca son paketten bu yana eklenen noktaları gider (full: tamamı)
  // Bomba Parkı: izsiz; bombalar, tünel ve havadaki araçlar gider
  function bombData(race) {
    const world = race.world;
    return {
      r: race.id, t: race.tick, time: world.time, over: world.over, winner: world.winner, full: true,
      cars: world.cars.map(c => ({ k: c.kart, b: c.bot ? 1 : 0, i: c.bits, o: c.out, x: [c.air, c.tunnel, c.tunnelTo, c.tunnelWait] })),
      bo: { bombs: world.bombs, blasts: world.blasts, next: world.nextBomb, given: world.given },
    };
  }
  // Sumo: izsiz; savrulma, düşme ve itme beklemeleri gider
  function sumoData(race) {
    const world = race.world;
    return {
      r: race.id, t: race.tick, time: world.time, over: world.over, winner: world.winner, full: true,
      cars: world.cars.map(c => ({ k: c.kart, b: c.bot ? 1 : 0, i: c.bits, o: c.out, x: [c.kx, c.kz, c.fall, c.fallAt, c.fvx, c.fvz, c.hitBy, c.pushedBy] })),
      su: { pushed: world.pushed, rams: [...world.rams] },
    };
  }
  // Kaçış: izsiz; lav, savrulma ve en uzak mesafe gider (engeller tohumdan, istemcide aynı üretilir)
  function escapeData(race) {
    const world = race.world;
    return {
      r: race.id, t: race.tick, time: world.time, over: world.over, winner: world.winner, full: true,
      cars: world.cars.map(c => ({ k: c.kart, b: c.bot ? 1 : 0, i: c.bits, o: c.out, x: [c.kx, c.kz, c.hitWait, c.best] })),
      es: { lava: world.lava },
    };
  }
  // Boya Meydanı: araçlar ve güçler; karolardan yalnızca son paketten bu yana rengi değişenler [sıra, sahip] (full: hepsi)
  function paintData(race, full) {
    const world = race.world, sent = race.paintSent;
    if (!sent || sent.length !== world.paint.length) full = true;
    const cells = [];
    for (let i = 0; i < world.paint.length; i++) if (full || world.paint[i] !== sent[i]) cells.push(i, world.paint[i]);
    return {
      r: race.id, t: race.tick, time: world.time, over: world.over, winner: world.winner, full,
      cars: world.cars.map(c => ({ k: c.kart, b: c.bot ? 1 : 0, i: c.bits, o: c.out, x: [c.power, c.wide, c.wasUse] })),
      pa: { cells, bx: world.boxes, next: world.nextBox },
    };
  }
  // Altın Avı: araçlar, yükler ve kasalar; altınlardan yalnızca son paketten bu yana düşenler (add) ve alınanlar (gone) (full: hepsi)
  function goldData(race, full) {
    const world = race.world, sent = race.goldSent, round = v => Math.round(v * 100) / 100;
    full ||= !sent;
    const now = new Set(world.coins.map(c => c.id));
    return {
      r: race.id, t: race.tick, time: world.time, over: world.over, winner: world.winner, full,
      cars: world.cars.map(c => ({ k: c.kart, b: c.bot ? 1 : 0, i: c.bits, o: c.out, x: [c.carried, c.banked, c.guard, c.kx, c.kz] })),
      go: {
        add: world.coins.filter(c => full || !sent.has(c.id)).map(c => [c.id, round(c.x), round(c.z), c.v, round(c.wait)]),
        gone: full ? [] : [...sent].filter(id => !now.has(id)),
      },
    };
  }
  // Araba Futbolu: araçlar, top, skor ve süre (her pakette tümü)
  function footballData(race) {
    const world = race.world, { x, y, z, vx, vy, vz } = world.ball;
    return {
      r: race.id, t: race.tick, time: world.time, over: world.over, winner: world.winner, full: true,
      cars: world.cars.map(c => ({ k: c.kart, b: c.bot ? 1 : 0, i: c.bits, o: c.out, x: [c.h, c.vy, c.wasJump] })),
      fb: { ball: [x, y, z, vx, vy, vz], clock: world.clock, golden: world.golden, score: world.score, celebrate: world.celebrate, lastGoal: world.lastGoal },
    };
  }
  function arenaData(race, full) {
    if (race.world.football) return footballData(race);
    if (race.world.bomb) return bombData(race);
    if (race.world.sumo) return sumoData(race);
    if (race.world.escape) return escapeData(race);
    if (race.world.painting) return paintData(race, full);
    if (race.world.gold) return goldData(race, full);
    full ||= race.wiped;                      // iz silindiyse istemcinin kopyası baştan yazılır
    const world = race.world, round = v => Math.round(v * 100) / 100;
    return {
      r: race.id, t: race.tick, time: world.time, over: world.over, winner: world.winner, full,
      cars: world.cars.map(c => ({ k: c.kart, b: c.bot ? 1 : 0, i: c.bits, d: c.dist, o: c.out, pw: [c.power, c.shield, c.ghost, c.giant, c.jump, c.broken] })),
      tr: world.cars.map(c => c.trail.filter(p => full || p.t > race.sentAt).map(p => [round(p.x), round(p.z), round(p.s), p.t, p.w ? 1 : 0, p.cut ? 1 : 0])),
      bx: world.boxes,
    };
  }

  function snapshotData(race, full = false) {
    if (race.world.arena) return arenaData(race, full);
    const cars = race.world.cars.map(c => ({ k: c.kart, r: c.race, b: c.bot ? 1 : 0 }));
    const order = standings(race.world, race.track).map(c => c.id);
    return { r: race.id, t: race.tick, cars, order, it: race.world.items };
  }

  function sendSnapshot(room) {
    const race = room.race, data = snapshotData(race);
    for (const p of room.players) {
      if (p.carId === null && !watching(room, p)) continue;
      // m: oyuncunun girdileri sunucunun kaç tick önünde (istemci saatini buna göre ayarlar)
      p.send('snap', { ...data, m: p.maxInputTick ? p.maxInputTick - race.tick : null, ev: race.events });
    }
    race.events = [];
    if (race.world.arena) { race.sentAt = race.world.time; race.wiped = false; }
    if (race.world.painting) race.paintSent = Int8Array.from(race.world.paint);
    if (race.world.gold) race.goldSent = new Set(race.world.coins.map(c => c.id));
  }

  function stopLoop(room) { if (room.race && room.race.timer) { clearInterval(room.race.timer); room.race.timer = null; } }

  function stopBreak(room) { if (room.cup) { clearTimeout(room.cup.timer); room.cup.timer = null; room.cup.nextAt = null; } }

  // yarış arası: süre dolunca sıradaki yarış kendiliğinden başlar
  function scheduleNext(room, seconds) {
    const cup = room.cup;
    cup.nextAt = Date.now() + seconds * 1000;
    cup.timer = setTimeout(() => {
      if (room.cup !== cup || room.state !== 'results') return;
      if (activeRaces() >= maxRaces) { scheduleNext(room, 5); broadcastRoom(room); return; }
      beginRace(room);
    }, seconds * 1000);
  }

  function endRace(room) {
    stopLoop(room);
    room.state = 'results';
    if (room.cup) {
      const { world, track } = room.race;
      if (world.football) scoreCup(room.cup, world.cars, world.winner);
      else if (world.arena) {
        const wins = world.cars.map(c => room.cup.slots[room.cup.cars[c.id]].wins);
        scoreCup(room.cup, matchTable({ wins }, world).map(row => world.cars[row.id]), world.winner);
      } else scoreCup(room.cup, standings(world, track));
      if (!room.cup.final) scheduleNext(room, room.cup.arena ? arenaBreak : cupBreak);
    }
    for (const p of room.players) if (p.carId !== null || watching(room, p)) p.send('raceEnd', { raceId: room.race.id });
    broadcastRoom(room);
  }

  function toLobby(room) {
    stopLoop(room);
    stopBreak(room);
    room.cup = null;               // lobiye dönmek turnuvayı bitirir
    room.state = 'lobby';
    room.race = null;
    for (const p of room.players) p.carId = null;
    broadcastRoom(room);
  }

  /* ---------- oyuncu giriş / çıkış ---------- */
  // sahip yoksa ya da bağlantısı koptuysa sahiplik bağlı olan ilk oyuncuya geçer
  function fixHost(room) {
    const host = room.players.find(p => p.id === room.hostId);
    if (host && !host.away) return;
    const next = room.players.find(p => !p.away) || host || room.players[0];
    room.hostId = next ? next.id : null;
  }

  function addPlayer(room, send, name, vehicle) {
    const player = { id: room.nextPlayerId++, token: randomBytes(16).toString('hex'), name, vehicle, send, away: false, timer: null, detach: null, carId: null };
    resetInputs(player);
    room.players.push(player);
    fixHost(room);
    return player;
  }

  function removePlayer(room, player) {
    const i = room.players.indexOf(player);
    if (i < 0) return;
    room.players.splice(i, 1);
    clearTimeout(player.timer);
    if (!room.players.length) { stopLoop(room); stopBreak(room); rooms.delete(room.code); return; }
    fixHost(room);
    if (room.state === 'racing' && player.carId !== null) {
      const car = room.race.world.cars[player.carId];
      // yarışta kimse kalmadı (elemede herkes elenmiş olabilir; izleyenler için yarış sürer)
      if (!series(room) && room.players.every(p => p.carId === null)) { toLobby(room); return; }
      if (!car.bot) botTakeover(room.race.world, car);
    }
    broadcastRoom(room);
  }

  // bağlantı kendiliğinden koptu: yer bir süre saklanır, arabayı o sırada bot sürer
  function holdSeat(room, player) {
    if (rooms.get(room.code) !== room || !room.players.includes(player)) return;
    if (!(reconnectGrace > 0)) { removePlayer(room, player); return; }
    player.away = true;
    player.send = () => {};
    player.detach = null;
    resetInputs(player);
    if (room.state === 'racing' && player.carId !== null) botTakeover(room.race.world, room.race.world.cars[player.carId]);
    player.timer = setTimeout(() => removePlayer(room, player), reconnectGrace * 1000);
    fixHost(room);
    broadcastRoom(room);
  }

  // saklanan yere dönüş: oyuncuya odanın ve (varsa) yarışın güncel hali gönderilir
  function resumeSeat(room, player, send) {
    clearTimeout(player.timer);
    // eski bağlantı henüz koptuğunu fark etmediyse yerini bırakır
    if (player.detach) { player.send('replaced'); player.detach(); }
    player.away = false;
    player.send = send;
    const racing = room.state !== 'lobby' && player.carId !== null;
    if (racing) {
      const car = room.race.world.cars[player.carId];
      car.human = true; car.bot = null;
      resetInputs(player, room.race.tick);
    }
    fixHost(room);
    broadcastRoom(room);
    if (!racing) {
      if (room.state === 'racing' && watching(room, player)) sendWatch(room, player);
      return;
    }
    player.send('raceStart', { ...raceStartData(room, player), resume: true });
    sendState(room, player);
    if (room.state === 'results') player.send('raceEnd', { raceId: room.race.id });
  }

  /* ---------- socket olayları ---------- */
  function connect(socket, send, outbound) {
    let room = null, player = null, windowStart = 0, windowCount = 0;
    const reply = (ack, data) => { if (typeof ack === 'function') outbound(() => ack(data)); };
    const leave = () => { if (room) removePlayer(room, player); room = player = null; };
    const isHost = () => room && room.hostId === player.id;
    const bind = (target, seat) => {
      room = target; player = seat;
      seat.detach = () => { room = player = null; };
    };
    const enter = (target, data, ack) => {
      bind(target, addPlayer(target, send, cleanName(data?.name), cleanVehicle(data?.vehicle)));
      reply(ack, { ok: true, code: room.code, token: player.token });
      broadcastRoom(room);
      if (room.state === 'racing' && watching(room, player)) sendWatch(room, player);
    };

    socket.on('create', (data, ack) => {
      leave();
      if (rooms.size >= MAX_ROOMS) { reply(ack, { ok: false, error: 'Sunucu dolu, biraz sonra dene.' }); return; }
      enter(createRoom(data?.map), data, ack);
    });
    socket.on('join', (data, ack) => {
      leave();
      const code = typeof data?.code === 'string' ? data.code.trim().toUpperCase() : '';
      const target = rooms.get(code);
      if (!target) { reply(ack, { ok: false, error: 'Bu kodla bir oda yok.' }); return; }
      if (target.players.length >= MAX_PLAYERS) { reply(ack, { ok: false, error: 'Oda dolu (8 kişi).' }); return; }
      enter(target, data, ack);
    });
    socket.on('rejoin', (data, ack) => {
      const target = rooms.get(typeof data?.code === 'string' ? data.code : '');
      const seat = target?.players.find(p => p.token === data?.token);
      if (!seat) { reply(ack, { ok: false, error: target ? 'Odadaki yerin artık saklanmıyor. Kodla yeniden katılabilirsin.' : 'Oda artık yok (sunucu yeniden başlamış olabilir).' }); return; }
      if (seat !== player) {
        leave();
        resumeSeat(target, seat, send);
        bind(target, seat);
      } else broadcastRoom(room);
      reply(ack, { ok: true, code: room.code, token: seat.token });   // oda ve yarış bilgisinden sonra gider
    });
    socket.on('leave', leave);
    // turnuva sürerken ayarlar sabittir
    const canSet = () => isHost() && room.state !== 'racing' && !(room.cup && !room.cup.final);
    socket.on('setFormat', value => { if (canSet()) { room.format = cleanFormat(value); broadcastRoom(room); } });
    socket.on('setItems', value => { if (canSet()) { room.items = !!value; broadcastRoom(room); } });
    socket.on('setMap', value => { if (canSet()) { room.map = cleanMap(value); broadcastRoom(room); } });
    // seçim bir sonraki yarışta geçerli olur
    socket.on('setVehicle', value => { if (room) { player.vehicle = cleanVehicle(value); broadcastRoom(room); } });
    socket.on('setBots', value => { if (canSet()) { room.bots = !!value; broadcastRoom(room); } });
    socket.on('start', () => {
      if (!isHost() || room.state === 'racing') return;
      if (activeRaces() >= maxRaces) { send('notice', 'Sunucuda şu an çok fazla yarış var. Biraz sonra tekrar dene.'); return; }
      if (['ko', 'arena', 'bomb', 'sumo', 'escape', 'paint', 'gold', 'football'].includes(room.format) && !room.bots && room.players.length < 2 && !(room.cup && !room.cup.final)) { send('notice', `${{ ko: 'Eleme', arena: 'İz Arenası', bomb: 'Bomba Parkı', sumo: 'Sumo', escape: 'Kaçış', paint: 'Boya Meydanı', gold: 'Altın Avı', football: 'Araba Futbolu' }[room.format]} için en az 2 yarışçı gerekir: bir arkadaşını çağır ya da botları aç.`); return; }
      beginRace(room);
    });
    // oda sahibi süren yarışı herkes için baştan başlatır
    socket.on('restart', () => {
      if (!isHost() || room.state !== 'racing' || Date.now() - room.race.startedAt < RESTART_COOLDOWN_MS) return;
      startRace(room);
    });
    socket.on('toLobby', () => { if (isHost() && room.state !== 'lobby') toLobby(room); });
    socket.on('ping_', ack => reply(ack, true));
    socket.on('input', msg => {
      if (!room || room.state !== 'racing' || player.carId === null) return;
      const now = Date.now();
      if (now - windowStart >= 1000) { windowStart = now; windowCount = 0; }
      if (++windowCount > MAX_INPUTS_PER_SEC) return;
      if (!Array.isArray(msg) || msg.length !== 3) return;
      const [raceId, tick, bits] = msg, current = room.race.tick;
      if (raceId !== room.race.id || !Number.isInteger(tick) || !Number.isInteger(bits) || bits < 0 || bits > 127) return;
      if (tick < current - 600 || tick > current + 240) return;
      player.lastInputAt = current;
      player.maxInputTick = Math.max(player.maxInputTick, tick);
      if (tick > current) player.inputs.set(tick, bits);
      else player.bits = bits; // geç geldi: en azından basılı tuş durumu güncellensin
    });
    // oyuncu kendisi kapattıysa yer hemen boşalır; bağlantı koptuysa saklanır
    socket.on('disconnect', reason => {
      if (reason === 'client namespace disconnect') { leave(); return; }
      if (room) holdSeat(room, player);
      room = player = null;
    });
  }

  return {
    connect, rooms,
    stats: () => ({
      rooms: rooms.size, races: activeRaces(), ticks: load.ticks,
      tickMsAvg: Number((load.totalMs / Math.max(1, load.ticks)).toFixed(3)), tickMsMax: Number(load.maxMs.toFixed(2)),
      droppedTicks: load.dropped,
    }),
    closeAll() { for (const r of rooms.values()) { stopLoop(r); stopBreak(r); for (const p of r.players) clearTimeout(p.timer); } rooms.clear(); },
  };
}
