// Turnuva: art arda yarışlar, sıraya göre puan ve genel sıralama. Puan araba numarasına (renge) yazılır;
// oyuncu o numarayı turnuva boyunca korur.
import { MAPS, DRIVERS, makeRoster, cleanVehicle } from '../shared/sim.js';

export const FORMATS = [1, 3, 5, 7];              // 1: tek yarış
export const POINTS = [10, 8, 6, 5, 4, 3, 2, 1];  // sıraya göre; yarışı bitiremeyen 0 alır
export const cleanFormat = value => FORMATS.includes(value) ? value : 1;

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// owner: koltuktaki oyuncunun numarası (null: bot sürer)
const slot = (owner, botVehicle) => ({ owner, botVehicle, name: '', human: false, points: 0, wins: 0, gained: 0, place: 0 });

export function createCup(total, players, bots, seed) {
  const size = bots ? DRIVERS.length : players.length;
  const vehicles = makeRoster([], DRIVERS.length, seed).map(r => r.vehicle);   // botların aracı turnuva boyunca aynı
  return {
    total, index: 0, scored: false, final: false, timer: null, nextAt: null,
    maps: shuffle(Object.keys(MAPS)).slice(0, total),
    slots: Array.from({ length: size }, (_, k) => slot(players[k]?.id ?? null, vehicles[k])),
  };
}

// sıradaki yarışın sürücü listesi; sonradan katılan bir botun koltuğunu (ve puanını) devralır
export function cupRoster(cup, players) {
  for (const s of cup.slots) if (s.owner !== null && !players.some(p => p.id === s.owner)) s.owner = null;
  for (const p of players) {
    if (cup.slots.some(s => s.owner === p.id)) continue;
    const free = cup.slots.find(s => s.owner === null);
    if (free) free.owner = p.id;
    else if (cup.slots.length < DRIVERS.length) cup.slots.push(slot(p.id, 'car'));
  }
  const carIds = new Map();
  const roster = cup.slots.map((s, id) => {
    const p = players.find(o => o.id === s.owner);
    if (p) carIds.set(p.id, id);
    s.human = !!p;
    s.name = p ? p.name : DRIVERS[id].name;
    return { id, name: s.name, color: DRIVERS[id].color, human: !!p, vehicle: p ? cleanVehicle(p.vehicle) : s.botVehicle };
  });
  return { roster, carIds };
}

// biten yarışın sıralamasına göre puan yazar (order: sıralanmış arabalar)
export function scoreCup(cup, order) {
  order.forEach((car, k) => {
    const s = cup.slots[car.id], finished = car.race.phase === 'finished';
    s.place = k + 1;
    s.gained = finished ? POINTS[k] ?? 0 : 0;
    s.points += s.gained;
    if (finished && k === 0) s.wins++;
  });
  cup.scored = true;
  cup.final = cup.index >= cup.total - 1;
}

// genel sıralama: puan, eşitse birincilik sayısı, o da eşitse son yarışta önde biten
export const cupOrder = cup => cup.slots.map((s, car) => ({ ...s, car }))
  .sort((a, b) => b.points - a.points || b.wins - a.wins || a.place - b.place || a.car - b.car);

// oyunculara gönderilen özet
export function cupView(cup, players) {
  if (!cup) return null;
  return {
    total: cup.total, race: cup.index + 1, scored: cup.scored, final: cup.final,
    map: cup.maps[cup.index], nextMap: cup.final ? null : cup.maps[cup.index + (cup.scored ? 1 : 0)],
    nextIn: cup.nextAt ? Math.max(0, (cup.nextAt - Date.now()) / 1000) : null,
    table: cupOrder(cup).map(s => ({
      car: s.car, color: DRIVERS[s.car].color, name: s.name, owner: players.some(p => p.id === s.owner) ? s.owner : null,
      away: players.some(p => p.id === s.owner && p.away),
      points: s.points, gained: s.gained, wins: s.wins,
    })),
  };
}
