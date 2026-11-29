// Odalar, lobi ve sunucu yetkili yarış döngüsü
import {
  createMapTrack, cleanMap, defaultTuning, cleanVehicle, createWorld, makeRoster, createBot, stepWorld, standings, decodeInput, NEUTRAL_INPUT,
} from '../shared/sim.js';

const STEP = 1 / 60;
const MAX_PLAYERS = 8, MAX_ROOMS = 100, SNAPSHOT_EVERY = 2;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const INPUT_TIMEOUT = 60;           // bu kadar tick girdi gelmezse tuşlar bırakılmış sayılır
const MAX_INPUTS_PER_SEC = 240;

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

export function createRoomManager({ finishGrace = 60, allHumansGrace = 60, maxRaceSec = 600, maxRaces = 5 } = {}) {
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
    const room = { code: newCode(), players: [], hostId: null, bots: true, items: true, map: cleanMap(map), state: 'lobby', race: null, raceCounter: 0, nextPlayerId: 1 };
    rooms.set(room.code, room);
    return room;
  }

  function broadcastRoom(room) {
    for (const p of room.players) {
      p.send('room', {
        code: room.code, state: room.state, hostId: room.hostId, youId: p.id, bots: room.bots, items: room.items, map: room.map,
        players: room.players.map(o => ({ id: o.id, name: o.name, vehicle: o.vehicle, racing: room.state === 'racing' && o.carId !== null })),
      });
    }
  }

  /* ---------- yarış ---------- */
  function startRace(room) {
    stopLoop(room);
    const seed = 1 + Math.floor(Math.random() * 100000);
    const roster = makeRoster(room.players.map(p => ({ name: p.name, vehicle: p.vehicle })), room.bots ? MAX_PLAYERS : 0, seed);
    const track = trackFor(room.map);
    const world = createWorld(track, roster, seed, { items: room.items });
    room.state = 'racing';
    room.race = { id: ++room.raceCounter, world, track, tick: 0, events: [], firstFinish: null, allHumansFinish: null, allFinish: null, timer: null, due: process.hrtime.bigint() };
    room.players.forEach((p, i) => {
      p.carId = i;
      p.inputs = new Map(); p.bits = 0; p.maxInputTick = 0; p.lastInputAt = 0;
    });
    broadcastRoom(room);
    for (const p of room.players) p.send('raceStart', { raceId: room.race.id, roster, carId: p.carId, tick: 0, items: room.items, map: room.map });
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
    race.events.push(...stepWorld(world, inputs, STEP, race.track, cfg));

    const finished = c => c.race.phase === 'finished';
    const humans = world.cars.filter(c => !c.bot);
    if (race.firstFinish === null && humans.some(finished)) race.firstFinish = tick;
    if (race.allHumansFinish === null && humans.length && humans.every(finished)) race.allHumansFinish = tick;
    if (race.allFinish === null && world.cars.every(finished)) race.allFinish = tick;
    const over = (race.allFinish !== null && tick - race.allFinish >= 60)
      || (race.allHumansFinish !== null && tick - race.allHumansFinish >= allHumansGrace * 60)
      || (race.firstFinish !== null && tick - race.firstFinish >= finishGrace * 60)
      || tick >= maxRaceSec * 60;

    if (over || tick % SNAPSHOT_EVERY === 0) sendSnapshot(room);
    if (over) endRace(room);
  }

  function sendSnapshot(room) {
    const race = room.race;
    const cars = race.world.cars.map(c => ({ k: c.kart, r: c.race, b: c.bot ? 1 : 0 }));
    const order = standings(race.world, race.track).map(c => c.id);
    for (const p of room.players) {
      if (p.carId === null) continue;
      // m: oyuncunun girdileri sunucunun kaç tick önünde (istemci saatini buna göre ayarlar)
      p.send('snap', { r: race.id, t: race.tick, m: p.maxInputTick ? p.maxInputTick - race.tick : null, cars, order, it: race.world.items, ev: race.events });
    }
    race.events = [];
  }

  function stopLoop(room) { if (room.race && room.race.timer) { clearInterval(room.race.timer); room.race.timer = null; } }

  function endRace(room) {
    stopLoop(room);
    room.state = 'results';
    for (const p of room.players) if (p.carId !== null) p.send('raceEnd', { raceId: room.race.id });
    broadcastRoom(room);
  }

  function toLobby(room) {
    stopLoop(room);
    room.state = 'lobby';
    room.race = null;
    for (const p of room.players) p.carId = null;
    broadcastRoom(room);
  }

  /* ---------- oyuncu giriş / çıkış ---------- */
  function addPlayer(room, send, name, vehicle) {
    const player = { id: room.nextPlayerId++, name, vehicle, send, carId: null, inputs: new Map(), bits: 0, maxInputTick: 0, lastInputAt: 0 };
    room.players.push(player);
    if (room.hostId === null) room.hostId = player.id;
    return player;
  }

  function removePlayer(room, player) {
    const i = room.players.indexOf(player);
    if (i < 0) return;
    room.players.splice(i, 1);
    if (!room.players.length) { stopLoop(room); rooms.delete(room.code); return; }
    if (room.hostId === player.id) room.hostId = room.players[0].id;
    if (room.state === 'racing' && player.carId !== null) {
      const car = room.race.world.cars[player.carId];
      if (room.players.every(p => p.carId === null)) { toLobby(room); return; } // yarışta kimse kalmadı
      car.human = false;
      car.bot = createBot(car.id, room.race.world.seed, room.race.world.cars.length); // arabayı bot devralır
      car.bot.startPress = Math.max(car.bot.startPress, car.kart.startClock);
    }
    broadcastRoom(room);
  }

  /* ---------- socket olayları ---------- */
  function connect(socket, send, outbound) {
    let room = null, player = null, windowStart = 0, windowCount = 0;
    const reply = (ack, data) => { if (typeof ack === 'function') outbound(() => ack(data)); };
    const leave = () => { if (room) removePlayer(room, player); room = player = null; };
    const isHost = () => room && room.hostId === player.id;
    const enter = (target, data, ack) => {
      room = target; player = addPlayer(room, send, cleanName(data?.name), cleanVehicle(data?.vehicle));
      reply(ack, { ok: true, code: room.code });
      broadcastRoom(room);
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
    socket.on('leave', leave);
    socket.on('setItems', value => { if (isHost() && room.state !== 'racing') { room.items = !!value; broadcastRoom(room); } });
    socket.on('setMap', value => { if (isHost() && room.state !== 'racing') { room.map = cleanMap(value); broadcastRoom(room); } });
    // seçim bir sonraki yarışta geçerli olur
    socket.on('setVehicle', value => { if (room) { player.vehicle = cleanVehicle(value); broadcastRoom(room); } });
    socket.on('setBots', value => { if (isHost() && room.state !== 'racing') { room.bots = !!value; broadcastRoom(room); } });
    socket.on('start', () => {
      if (!isHost() || room.state === 'racing') return;
      if (activeRaces() >= maxRaces) { send('notice', 'Sunucuda şu an çok fazla yarış var. Biraz sonra tekrar dene.'); return; }
      startRace(room);
    });
    socket.on('toLobby', () => { if (isHost() && room.state === 'results') toLobby(room); });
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
    socket.on('disconnect', leave);
  }

  return {
    connect, rooms,
    stats: () => ({
      rooms: rooms.size, races: activeRaces(), ticks: load.ticks,
      tickMsAvg: Number((load.totalMs / Math.max(1, load.ticks)).toFixed(3)), tickMsMax: Number(load.maxMs.toFixed(2)),
      droppedTicks: load.dropped,
    }),
    closeAll() { for (const r of rooms.values()) stopLoop(r); rooms.clear(); },
  };
}
