// Turnuva testleri: yarış tipi seçimi, puanlama, yarışlar arası geçiş, katılma/ayrılma.
// Çalıştırma: npm run test:cup   (yarım dakikadan kısa; yarışlar sunucuda elle bitirilir)
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { startServer } from '../server/index.js';
import { POINTS, createCup, cupRoster, scoreCup, cupOrder } from '../server/cup.js';
import { MAPS, createMapTrack } from '../shared/sim.js';
import { createSpectatorSession } from '../public/net.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(check, ms, label) {
  const end = Date.now() + ms;
  while (!check()) { if (Date.now() > end) throw new Error('zaman aşımı: ' + label); await sleep(20); }
}
let passed = 0;
function ok(cond, label) { assert.ok(cond, label); passed++; console.log('  ✓ ' + label); }

console.log('Puanlama');
{
  const players = [{ id: 1, name: 'A', vehicle: 'car' }, { id: 2, name: 'B', vehicle: 'moto' }];
  const cup = createCup(7, players, true, 5);
  ok(cup.slots.length === 8 && new Set(cup.maps).size === 7 && cup.maps.every(m => MAPS[m]), '7 yarışta yedi harita da bir kez geliyor');
  ok(createCup(3, players, false, 5).slots.length === 2, 'botsuz turnuvada yalnızca oyuncular var');
  const { roster, carIds } = cupRoster(cup, players);
  ok(roster.length === 8 && carIds.get(1) === 0 && carIds.get(2) === 1 && roster[1].vehicle === 'moto' && !roster[2].human, 'oyuncular ve botlar yerinde');
  const order = (ids, unfinished = []) => ids.map(id => ({ id, race: { phase: unfinished.includes(id) ? 'racing' : 'finished' } }));
  scoreCup(cup, order([2, 0, 1, 3, 4, 5, 6, 7], [7]));
  ok(cup.slots[2].points === POINTS[0] && cup.slots[0].points === POINTS[1] && cup.slots[7].points === 0 && !cup.final, 'sıraya göre puan, bitiremeyene 0');
  cup.index = 1; cup.scored = false;
  scoreCup(cup, order([0, 2, 1, 3, 4, 5, 6, 7]));
  ok(cup.slots[0].points === 18 && cup.slots[2].points === 18 && cupOrder(cup)[0].car === 0, 'puan ve birincilik eşitse son yarışta önde biten üstte');
  const left = cupRoster(cup, [players[1]]);
  ok(!left.roster[0].human && cup.slots[0].points === 18, 'ayrılanın koltuğu bota geçiyor, puan koltukta kalıyor');
  const late = cupRoster(cup, [players[1], { id: 9, name: 'Geç', vehicle: 'truck' }]);
  ok(late.carIds.get(9) === 0 && late.carIds.get(2) === 1 && late.roster[0].name === 'Geç', 'sonradan katılan boş koltuğu ve puanını devralıyor');
}

console.log('Eleme kuralı');
{
  const players = [{ id: 1, name: 'A', vehicle: 'car' }, { id: 2, name: 'B', vehicle: 'moto' }];
  const cup = createCup('ko', players, true, 5);
  ok(cup.ko && cup.total === 7 && cup.maps.join() === Object.keys(MAPS).join() && cup.slots.length === 8, '8 yarışçıyla 7 haritada sırayla 7 eleme');
  ok(createCup('ko', [...players, { id: 3 }], false, 5).total === 2, 'botsuz 3 kişide 2 yarış');
  let field = 8;
  for (let race = 0; race < 7; race++) {
    const { roster, carIds } = cupRoster(cup, players);
    assert.ok(roster.length === field && roster.every((r, i) => r.id === i));
    // oyuncu A hep sonuncu olmaz, ilk yarışta B sonuncu
    const order = roster.map(r => ({ id: r.id, race: { phase: 'finished' } }));
    if (race === 0) order.push(...order.splice(carIds.get(2), 1));
    scoreCup(cup, order);
    field--;
    if (race === 0) assert.ok(cup.slots[1].out === 1 && !cup.final);
    cup.index++; cup.scored = false;
  }
  ok(cup.slots[1].out === 1 && cup.slots.filter(s => s.out === null).length === 1 && cup.final, 'her yarışta sonuncu elendi, tek kişi kaldı');
  ok(cupOrder(cup)[0].out === null && cupOrder(cup)[1].out === 7 && cupOrder(cup).at(-1).out === 1, 'sıralama: kazanan, sonra en geç elenenden en erkene');
  ok(!cupRoster(cup, [...players, { id: 9, name: 'Geç' }]).carIds.has(9), 'sonradan katılan elemeye girmiyor');
}

console.log('Sunucuda turnuva akışı');
const server = await startServer({ port: 0, host: '127.0.0.1', roomOptions: { cupBreak: 2, reconnectGrace: 30 } });
const url = `http://127.0.0.1:${server.port}`;
async function client() {
  const socket = io(url, { reconnection: false, transports: ['websocket'] });
  const c = { socket, room: null, starts: [], snaps: [], ends: 0, session: null };
  socket.on('snap', s => { c.snaps.push(s); c.session?.onSnapshot(s); });
  socket.on('raceEnd', () => { c.ends++; c.session?.end(); });
  socket.on('room', r => (c.room = r));
  socket.on('raceStart', s => c.starts.push(s));
  await new Promise((res, rej) => { socket.once('connect', res); socket.once('connect_error', rej); });
  c.call = (ev, data) => socket.timeout(3000).emitWithAck(ev, data);
  return c;
}
const host = await client(), guest = await client();
const made = await host.call('create', { name: 'Sahip' });
const joined = await guest.call('join', { code: made.code, name: 'Konuk' });
const state = () => server.rooms.rooms.get(made.code);
// süren yarışı verilen sırayla bitirir
const finish = async order => {
  const { world } = state().race;
  order.forEach((id, k) => Object.assign(world.cars[id].race, { phase: 'finished', total: 60 + k }));
  await until(() => state().state === 'results', 4000, 'yarış sonu');
  await until(() => host.room.state === 'results', 2000, 'sonuç bilgisi');
};
guest.socket.emit('setFormat', 3);
host.socket.emit('setFormat', 4);
await sleep(200);
ok(host.room.format === 1 && !host.room.cup, 'yalnızca oda sahibi seçebiliyor, geçersiz sayı tek yarış');
host.socket.emit('setFormat', 3);
await until(() => guest.room.format === 3, 2000, 'seçim');
host.socket.emit('start');
await until(() => host.starts.length === 1 && guest.starts.length === 1, 3000, '1. yarış');
const maps = [host.starts[0].map];
ok(host.room.cup.race === 1 && host.room.cup.total === 3 && host.starts[0].roster.length === 8, '3 yarışlık turnuva başladı');
await finish([1, 0, 2, 3, 4, 5, 6, 7]);
ok(host.room.cup.table[0].name === 'Konuk' && host.room.cup.table[0].points === 10 && host.room.cup.nextIn > 0, 'puan tablosu ve geri sayım geliyor');
host.socket.emit('setFormat', 1);
host.socket.emit('setItems', false);
await sleep(200);
ok(host.room.format === 3 && host.room.items === true, 'turnuva sürerken ayarlar değişmiyor');
await until(() => host.starts.length === 2, 4000, 'kendiliğinden 2. yarış');
maps.push(host.starts[1].map);
ok(host.room.cup.race === 2 && guest.starts[1].carId === 1, 'süre dolunca sıradaki yarış başladı, herkes aynı arabada');
await sleep(3200);
host.socket.emit('restart');
await until(() => host.starts.length === 3, 3000, 'yeniden başlatma');
ok(host.room.cup.race === 2 && host.starts[2].map === maps[1] && host.room.cup.table[0].points === 10, 'yeniden başlatma aynı yarışı puan yazmadan yineliyor');
guest.socket.io.engine.close();                    // 2. yarışta bağlantı kopuyor
await until(() => host.room.players.some(p => p.away), 3000, 'kopma');
await finish([1, 0, 2, 3, 4, 5, 6, 7]);
ok(host.room.cup.table[0].points === 20, 'kopan oyuncunun arabasına puan yazılıyor');
const back = await client();
await back.call('rejoin', { code: made.code, token: joined.token });
await until(() => back.room?.cup, 3000, 'dönüş');
ok(back.room.cup.table[0].owner === back.room.youId, 'dönen oyuncu puanıyla devam ediyor');
host.socket.emit('start');                          // beklemeden sıradaki
await until(() => host.starts.length === 4, 3000, '3. yarış');
maps.push(host.starts[3].map);
ok(host.room.cup.race === 3 && new Set(maps).size === 3, 'oda sahibi beklemeden geçebiliyor, harita tekrar etmiyor');
await finish([0, 1, 2, 3, 4, 5, 6, 7]);
await sleep(2600);
ok(host.room.cup.final && host.starts.length === 4 && host.room.cup.nextIn === null, 'son yarıştan sonra turnuva bitiyor, yeni yarış başlamıyor');
ok(host.room.cup.table[0].name === 'Konuk' && host.room.cup.table[0].points === 28 && host.room.cup.table[1].points === 26, 'genel sıralama doğru');
host.socket.emit('toLobby');
await until(() => host.room.state === 'lobby', 2000, 'lobi');
ok(!host.room.cup && host.room.format === 3, 'lobiye dönünce turnuva temizleniyor, seçim kalıyor');
host.socket.emit('start');
await until(() => host.starts.length === 5, 3000, 'yeni turnuva');
host.socket.emit('toLobby');
await until(() => host.room.state === 'lobby', 2000, 'iptal');
ok(!host.room.cup, 'oda sahibi turnuvayı yarıda iptal edebiliyor');

console.log('Sunucuda eleme akışı');
host.socket.emit('setFormat', 'ko');
await until(() => host.room.format === 'ko', 2000, 'eleme seçimi');
const before = host.starts.length;
host.socket.emit('start');
await until(() => host.starts.length === before + 1 && back.room.cup?.ko, 3000, 'eleme başlangıcı');
ok(host.room.cup.total === 7 && host.starts.at(-1).roster.length === 8 && host.starts.at(-1).map === Object.keys(MAPS)[0], 'eleme 8 yarışçıyla ilk haritada başladı');
{ // konuk sonuncu; sondan bir önceki bitirince yarış biter
  const { world } = state().race, last = back.starts.at(-1).carId;
  world.cars.filter(c => c.id !== last).forEach((c, k) => Object.assign(c.race, { phase: 'finished', total: 60 + k }));
  await until(() => state().state === 'results' && host.room.state === 'results', 4000, 'erken bitiş');
  ok(world.cars[last].race.phase !== 'finished', 'sonuncu beklenmeden yarış bitti');
}
ok(host.room.cup.table.at(-1).name === 'Konuk' && host.room.cup.table.at(-1).out === 1, 'sonuncu elendi');
const guestStarts = back.starts.length, hostStarts = host.starts.length;
await until(() => host.starts.length === hostStarts + 1, 4000, 'sıradaki eleme');
await sleep(200);
const watch = back.starts.at(-1);
ok(host.starts.at(-1).map === Object.keys(MAPS)[1] && host.starts.at(-1).roster.length === 7 && back.starts.length === guestStarts + 1 && watch.spectate && watch.carId === null, 'elenen sonraki yarışa girmiyor, izleyici olarak alıyor');
{ // izleyici oturumu: arabaları sunucudan izler, araç değiştirir
  back.session = createSpectatorSession({ track: createMapTrack(watch.map), start: watch });
  await sleep(6500);
  const s = back.session, first = s.me.id, from = { x: s.me.kart.x, z: s.me.kart.z };
  for (let k = 0; k < 60; k++) { s.update(1 / 60, {}); await sleep(16); }
  ok(s.stats.snaps > 20 && Math.hypot(s.me.kart.x - from.x, s.me.kart.z - from.z) > 3, 'izlenen araç hareket ediyor');
  s.watchNext(1);
  const second = s.me.id; s.watchNext(-1);
  ok(second !== first && s.me.id === first, 'izlenen araç ileri geri değiştirilebiliyor');
  const car = state().race.world.cars[0], before = { x: car.kart.x, z: car.kart.z, bits: 0 };
  back.socket.emit('input', [watch.raceId, state().race.tick + 2, 1]);
  const late = await client();
  await late.call('join', { code: made.code, name: 'Geç' });
  await until(() => late.starts.length === 1 && late.snaps.length > 0, 3000, 'sonradan izleme');
  ok(late.starts[0].spectate && state().race.world.cars.length === 7, 'sonradan katılan da yarışı izliyor, piste araba eklenmiyor');
  late.socket.emit('leave');
  const ends = back.ends;
  const { world } = state().race;
  world.cars.slice(0, 6).forEach((c, k) => Object.assign(c.race, { phase: 'finished', total: 60 + k }));
  await until(() => back.ends === ends + 1, 4000, 'izleyiciye sonuç');
  ok(s.ended, 'yarış bitince izleyiciye de sonuç geliyor');
}
host.socket.emit('toLobby');
await until(() => host.room.state === 'lobby', 2000, 'iptal');
console.log('Baştan sona eleme');
back.session = null;
host.socket.emit('start');
const field = [];
for (let race = 1; race <= 7; race++) {
  await until(() => host.room.state === 'racing' && host.room.cup.race === race, 5000, race + '. yarış');
  const { world } = state().race, mine = host.starts.at(-1).carId, guestCar = back.starts.at(-1).carId;
  field.push(world.cars.length);
  // ev sahibi hep birinci; konuk ikinci yarışta sonuncu olur
  const rank = c => c.id === mine ? 0 : race === 2 && c.id === guestCar ? 2 : 1;
  [...world.cars].sort((a, b) => rank(a) - rank(b)).slice(0, -1).forEach((c, k) => Object.assign(c.race, { phase: 'finished', total: 60 + k }));
  await until(() => host.room.state === 'results' && host.room.cup.scored && host.room.cup.race === race, 4000, race + '. sonuç');
  if (race === 2) ok(host.room.cup.table.find(s => s.name === 'Konuk').out === 2, 'insan oyuncu sonuncu olunca eleniyor');
  if (race < 7) host.socket.emit('start');
}
ok(field.join() === '8,7,6,5,4,3,2', 'her yarışta bir araç eksiliyor: 8’den 2’ye');
await sleep(2600);
ok(host.room.cup.final && host.room.state === 'results' && host.room.cup.nextIn === null, 'yedinci yarıştan sonra eleme bitiyor');
ok(host.room.cup.table[0].name === 'Sahip' && host.room.cup.table[0].out === null && host.room.cup.table[1].out === 7 && host.room.cup.table[2].out === 6, 'kürsü: şampiyon, son elenen, ondan önce elenen');
ok(back.room.cup.final && back.ends > 0, 'elenen oyuncu da finali görüyor');
const next = host.starts.length;
host.socket.emit('start');
await until(() => host.starts.length === next + 1, 3000, 'yeni eleme');
ok(host.room.cup.race === 1 && host.starts.at(-1).roster.length === 8 && !back.starts.at(-1).spectate, 'yeni elemede herkes yeniden yarışıyor');
host.socket.emit('toLobby');
await until(() => host.room.state === 'lobby', 2000, 'iptal');
host.socket.emit('setBots', false);
back.socket.emit('leave');
await until(() => host.room.players.length === 1 && !host.room.bots, 2000, 'tek kişi');
const alone = host.starts.length;
host.socket.emit('start');
await sleep(300);
ok(host.starts.length === alone && host.room.state === 'lobby', 'botsuz tek kişiyle eleme başlamıyor');

host.socket.disconnect(); back.socket.disconnect(); guest.socket.disconnect();
await server.close();
console.log(`\n${passed} kontrol geçti.`);
process.exit(0);
