// Seri yarışlar. Turnuva: sıraya göre puan ve genel sıralama. Eleme ('ko'): her yarışın sonuncusu elenir,
// son kalan kazanır. İz Arenası ('arena'), Bomba Parkı ('bomb'), Sumo ('sumo'), Kaçış ('escape'), Boya Meydanı ('paint') ve Altın Avı ('gold') maçı: belli sayıda tur kazanan alır. Puan, galibiyet ve elenme koltuğa (renge) yazılır; oyuncu koltuğunu seri boyunca korur.
import { MAPS, DRIVERS, makeRoster, cleanVehicle } from '../shared/sim.js';
import { MATCH } from '../shared/arena.js';
import { footballCars } from '../shared/football.js';

export const FORMATS = [1, 3, 5, 7, 'ko', 'arena', 'bomb', 'sumo', 'escape', 'paint', 'gold', 'football']; // 1: tek yarış, 'ko': eleme, 'arena': İz Arenası, 'bomb': Bomba Parkı, 'sumo': Sumo, 'escape': Kaçış, 'paint': Boya Meydanı, 'gold': Altın Avı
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
// out: elemede kaçıncı yarışta elendiği (null: hâlâ yarışıyor)
const slot = (owner, botVehicle) => ({ owner, botVehicle, vehicle: botVehicle, name: '', human: false, points: 0, wins: 0, gained: 0, place: 0, out: null });

export function createCup(total, players, bots, seed) {
  // Bomba Parkı, Sumo ve Kaçış maçı, İz Arenası maçıyla aynı işler (arena: true); yalnızca oynanan oyun başkadır
  const ko = total === 'ko', bomb = total === 'bomb', sumo = total === 'sumo', escape = total === 'escape', paint = total === 'paint', gold = total === 'gold', football = total === 'football', arena = total === 'arena' || bomb || sumo || escape || paint || gold || football;
  // Araba Futbolu tek maçtır ve takımlar eşit olsun diye araç sayısı oyuncu sayısına göre belirlenir
  const size = !bots ? players.length : football ? footballCars(players.length) : DRIVERS.length;
  const vehicles = makeRoster([], DRIVERS.length, seed).map(r => r.vehicle);   // botların aracı turnuva boyunca aynı
  // elemede tek kişi kalana dek yarışılır
  // arenada total, maçı almak için gereken galibiyettir; tur sayısı önceden belli değildir
  const races = football ? 1 : arena ? MATCH.target : ko ? Math.min(size - 1, Object.keys(MAPS).length) : total;
  return {
    ko, arena, bomb, sumo, escape, paint, gold, football, total: races, index: 0, scored: false, final: false, timer: null, nextAt: null, cars: [],
    // elemede haritalar menüdeki sırayla gelir, turnuvada rastgele ve tekrarsız
    maps: arena ? [] : (ko ? Object.keys(MAPS) : shuffle(Object.keys(MAPS))).slice(0, races),
    slots: Array.from({ length: size }, (_, k) => slot(players[k]?.id ?? null, vehicles[k])),
  };
}

// sıradaki yarışın sürücü listesi. Turnuvada sonradan katılan bir botun koltuğunu (ve puanını) devralır;
// elemede yalnızca elenmemiş koltuklar yarışır, sonradan katılan izler. cup.cars: yarıştaki arabaların koltukları
export function cupRoster(cup, players) {
  for (const s of cup.slots) if (s.owner !== null && !players.some(p => p.id === s.owner)) s.owner = null;
  for (const p of cup.ko ? [] : players) {
    if (cup.slots.some(s => s.owner === p.id)) continue;
    const free = cup.slots.find(s => s.owner === null);
    if (free) free.owner = p.id;
    else if (cup.slots.length < DRIVERS.length) cup.slots.push(slot(p.id, 'car'));
  }
  const carIds = new Map();
  cup.cars = cup.slots.map((s, k) => k).filter(k => cup.slots[k].out === null);
  const roster = cup.cars.map((k, id) => {
    const s = cup.slots[k], p = players.find(o => o.id === s.owner);
    if (p) carIds.set(p.id, id);
    s.human = !!p;
    s.name = p ? p.name : DRIVERS[k].name;
    s.vehicle = p ? cleanVehicle(p.vehicle) : s.botVehicle;
    return { id, name: s.name, color: DRIVERS[k].color, human: !!p, vehicle: s.vehicle };
  });
  return { roster, carIds };
}

// biten yarışın sıralamasına göre puan yazar (order: sıralanmış arabalar; winner: arenada turu alan araba)
export function scoreCup(cup, order, winner = null) {
  const slotOf = car => cup.slots[cup.cars.length ? cup.cars[car.id] : car.id];
  // Araba Futbolu: winner kazanan takımdır; takımın bütün koltukları galip sayılır ve maç biter
  if (cup.football) {
    for (const car of order) { const s = slotOf(car); s.wins = car.team === winner ? 1 : 0; s.place = s.wins ? 1 : 2; }
    cup.scored = cup.final = true;
    return;
  }
  if (cup.arena) {
    order.forEach((car, k) => {
      const s = slotOf(car);
      s.place = k + 1;
      if (car.id === winner) s.wins++;
    });
    cup.scored = true;
    cup.final = cup.slots.some(s => s.wins >= cup.total);
    return;
  }
  if (cup.ko) {
    order.forEach((car, k) => { slotOf(car).place = k + 1; });
    slotOf(order[order.length - 1]).out = cup.index + 1;           // sonuncu elenir
    cup.scored = true;
    cup.final = cup.slots.filter(s => s.out === null).length <= 1 || cup.index >= cup.total - 1;
    return;
  }
  order.forEach((car, k) => {
    const s = slotOf(car), finished = car.race.phase === 'finished';
    s.place = k + 1;
    s.gained = finished ? POINTS[k] ?? 0 : 0;
    s.points += s.gained;
    if (finished && k === 0) s.wins++;
  });
  cup.scored = true;
  cup.final = cup.index >= cup.total - 1;
}

// genel sıralama. Turnuva: puan, eşitse birincilik sayısı, o da eşitse son yarışta önde biten.
// Eleme: kalanlar (son yarıştaki sırayla), sonra en geç elenenden en erken elenene
const still = s => s.out ?? Infinity;
export const cupOrder = cup => cup.slots.map((s, car) => ({ ...s, car }))
  .sort(cup.arena ? (a, b) => b.wins - a.wins || a.place - b.place || a.car - b.car
    : cup.ko ? (a, b) => (still(b) > still(a)) - (still(a) > still(b)) || a.place - b.place || a.car - b.car
    : (a, b) => b.points - a.points || b.wins - a.wins || a.place - b.place || a.car - b.car);

// oyunculara gönderilen özet
export function cupView(cup, players) {
  if (!cup) return null;
  return {
    ko: cup.ko, arena: cup.arena, bomb: cup.bomb, sumo: cup.sumo, escape: cup.escape, paint: cup.paint, gold: cup.gold, football: cup.football, total: cup.total, race: cup.index + 1, scored: cup.scored, final: cup.final,
    map: cup.maps[cup.index], nextMap: cup.final ? null : cup.maps[cup.index + (cup.scored ? 1 : 0)],
    nextIn: cup.nextAt ? Math.max(0, (cup.nextAt - Date.now()) / 1000) : null,
    table: cupOrder(cup).map(s => ({
      car: s.car, color: DRIVERS[s.car].color, name: s.name, owner: players.some(p => p.id === s.owner) ? s.owner : null,
      away: players.some(p => p.id === s.owner && p.away),
      points: s.points, gained: s.gained, wins: s.wins, out: s.out, vehicle: s.vehicle,
    })),
  };
}
