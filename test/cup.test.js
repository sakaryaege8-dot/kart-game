// Turnuva testleri: yarış tipi seçimi, puanlama, yarışlar arası geçiş, katılma/ayrılma.
// Çalıştırma: npm run test:cup   (yarım dakikadan kısa; yarışlar sunucuda elle bitirilir)
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { startServer } from '../server/index.js';
import { POINTS, createCup, cupRoster, scoreCup, cupOrder } from '../server/cup.js';
import { MAPS } from '../shared/sim.js';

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

console.log('Sunucuda turnuva akışı');
const server = await startServer({ port: 0, host: '127.0.0.1', roomOptions: { cupBreak: 2, reconnectGrace: 30 } });
const url = `http://127.0.0.1:${server.port}`;
async function client() {
  const socket = io(url, { reconnection: false, transports: ['websocket'] });
  const c = { socket, room: null, starts: [] };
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

host.socket.disconnect(); back.socket.disconnect(); guest.socket.disconnect();
await server.close();
console.log(`\n${passed} kontrol geçti.`);
process.exit(0);
