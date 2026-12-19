// Arayüz, klavye, HUD, harita ve oyun döngüsü
import { createGlitch } from './glitch.js';
import {
  TUNABLES, F, START, goTime, defaultTuning, clamp, MAPS, cleanMap, createMapTrack,
  RACE, BOTS, makeRoster, createWorld, resetWorld, stepWorld, standings, NEUTRAL_INPUT,
  VEHICLES, cleanVehicle, vehicleCfg, ITEMS, MECH, DRIVERS, TRAPS, crossingAt, stormAt,
} from '/shared/sim.js';
import { ARENA, createArena, resetArena, stepArena, createArenaTrack, createMatch, scoreRound, nextRound, matchTable, trailGap, radiusAt, POWERS } from '/shared/arena.js';
import { createAudio, isStalled } from './audio.js';
import { createRenderer } from './render.js';
import { createQuality, gpuName, isWeakGpu } from './quality.js';
import { createOnlineSession, createSpectatorSession } from './net.js';
import { BOMB, PARK, armsAt, bombOf, createBomb, resetBomb, stepBomb, createBombTrack } from '/shared/bomb.js';
import { SUMO, radiusAt as sumoRadiusAt, standing as sumoStanding, createSumo, resetSumo, stepSumo, createSumoTrack } from '/shared/sumo.js';
import { ESCAPE, solidsOf as escapeSolids, hittersOf as escapeHitters, createEscape, resetEscape, stepEscape, createEscapeTrack } from '/shared/escape.js';
import { PAINT, PAINT_POWERS, PAINT_HALF, shareOf, createPaint, resetPaint, stepPaint, createPaintTrack } from '/shared/paint.js';
import { GOLD, VAULTS as GOLD_VAULTS, vaultOf, createGold, resetGold, stepGold, createGoldTrack } from '/shared/gold.js';
import { FOOTBALL, TEAMS, createFootball, resetFootball, stepFootball, createFootballTrack, teamSize } from '/shared/football.js';
import { createOnlineArenaSession, createWatcher, RESULT_DELAY } from './arena-net.js';
import { vehiclePreviews, kartPictures, mapPreview } from './previews.js';

const STEP = 1 / 60;
const el = id => document.getElementById(id);
const store = {
  get(key) { try { return localStorage.getItem(key); } catch (e) { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch (e) { /* yoksay */ } },
};
const hex = color => '#' + color.toString(16).padStart(6, '0');
const esc = text => String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function setText(node, text) { if (node.textContent !== text) node.textContent = text; }

const tracks = new Map();
function trackFor(id) {
  if (!tracks.has(id)) tracks.set(id, createMapTrack(id));
  return tracks.get(id);
}
let myMap = cleanMap(store.get('kartProto.map'));   // menüde seçilen harita
let track = trackFor(myMap);                        // şu an ekranda olan harita
const audio = createAudio();
const view = createRenderer(el('c'), track);
const gpu = gpuName(view.renderer.getContext()), weakGpu = isWeakGpu(gpu);
const quality = createQuality({ apply: view.setQuality, weak: weakGpu, choice: store.get('kartProto.graphics') || 'auto' });
el('graphicsSel').value = quality.mode;
el('graphicsSel').addEventListener('change', e => { quality.choose(e.target.value); store.set('kartProto.graphics', quality.mode); e.target.blur(); });
el('gpuNote').hidden = !weakGpu;
el('gpuHint').hidden = !weakGpu;
setText(el('gpuName'), gpu);
// görünümü ve küçük haritayı verilen haritaya geçirir (ardından yeni oturum kurulmalı)
function useMap(id) {
  const next = trackFor(cleanMap(id));
  if (next === track) return false;
  track = next;
  view.setTrack(track);
  drawMapBase();
  return true;
}

/* ===================== ayarlar (yalnızca tek başına modda kullanılır) ===================== */
const STORAGE_KEY = 'kartProto.tuning.v1';
function loadTuning() {
  const cfg = defaultTuning();
  try {
    const saved = JSON.parse(store.get(STORAGE_KEY));
    for (const [k, t] of Object.entries(TUNABLES)) {
      if (saved && typeof saved[k] === 'number' && Number.isFinite(saved[k])) cfg[k] = clamp(saved[k], t.min, t.max);
    }
  } catch (e) { /* varsayılanlar */ }
  return cfg;
}
const soloCfg = loadTuning();
const saveTuning = () => store.set(STORAGE_KEY, JSON.stringify(soloCfg));
const isTuningModified = () => Object.entries(TUNABLES).some(([k, t]) => Math.abs(soloCfg[k] - t.def) > 1e-9);

/* ===================== araç seçimi ===================== */
let myVehicle = cleanVehicle(store.get('kartProto.vehicle'));
let soloItems = store.get('kartProto.items') !== '0';  // tek başına modda eşyalar

/* ===================== tek başına oturum (yerel simülasyon) ===================== */
let soloSeed = 1 + Math.floor(Math.random() * 100000);
function createSoloSession(running) {
  const world = createWorld(track, makeRoster([{ name: 'Sen', vehicle: myVehicle }], BOTS.count, soloSeed), soloSeed, { items: soloItems });
  const me = world.cars[0];
  let acc = 0;
  return {
    online: false, world, me, cfg: soloCfg, running, offset: null,
    get alpha() { return acc / STEP; },
    order: () => standings(world, track),
    raceTime: () => me.race.time,
    restart() { resetWorld(world, track, ++soloSeed); acc = 0; },
    update(dt, input, beforeStep) {
      const events = [];
      if (this.running) acc += dt;
      while (acc >= STEP) {
        beforeStep(world.cars);
        events.push(...stepWorld(world, { [me.id]: input }, STEP, track, soloCfg, isTuningModified()));
        acc -= STEP;
      }
      return events;
    },
  };
}

/* ===================== İz Arenası (tek başına; online oturum arena-net.js içinde) ===================== */
const arenaTrack = createArenaTrack(), bombTrack = createBombTrack(), sumoTrack = createSumoTrack(), escapeTrack = createEscapeTrack(), paintTrack = createPaintTrack(), goldTrack = createGoldTrack(), footballTrack = createFootballTrack();
const kindTrack = kind => ({ bomb: bombTrack, sumo: sumoTrack, escape: escapeTrack, paint: paintTrack, gold: goldTrack, football: footballTrack })[kind] || arenaTrack;
const ARENA_CARS = 8;
const NEXT_ROUND_AFTER = 8;         // puan tablosundan bu kadar sonra sıradaki tur kendiliğinden başlar
// kind: 'trail' (İz Arenası), 'bomb' (Bomba Parkı) ya da 'sumo'; hepsi aynı maç ve izleme düzenini kullanır
function createArenaSession(kind = 'trail') {
  let seed = 1 + Math.floor(Math.random() * 100000);
  if (kind === 'football') return createFootballSession(seed);
  const [create, reset, step] = kind === 'bomb' ? [createBomb, resetBomb, stepBomb] : kind === 'sumo' ? [createSumo, resetSumo, stepSumo] : kind === 'escape' ? [createEscape, resetEscape, stepEscape] : kind === 'paint' ? [createPaint, resetPaint, stepPaint] : kind === 'gold' ? [createGold, resetGold, stepGold] : [createArena, resetArena, stepArena];
  const world = create([{ name: 'Sen', vehicle: myVehicle }], ARENA_CARS, seed);
  const mine = world.cars[0];
  let acc = 0, match = createMatch(world);
  const watcher = createWatcher(world, mine, () => view.cut());
  return {
    online: false, arena: true, world, mine, cfg: soloCfg, offset: null, endedAt: null, overFor: 0,
    get match() { return match; },
    get running() { return this.overFor < RESULT_DELAY; },   // puan tablosu açıkken motor sesi susar
    get me() { return watcher.watched || mine; },
    get spectator() { return !!watcher.watched; },
    get alpha() { return acc / STEP; },
    order: () => world.cars,
    raceTime: () => Math.max(0, world.time),
    watchNext(direction) { watcher.next(direction); },
    // bitmiş turdan sonra sıradakine (maç bittiyse yeni maça) geçer; süren turu puan yazmadan yineler
    restart() {
      if (match.champion !== null) match = createMatch(world);
      else if (match.scored) nextRound(match);
      reset(world, ++seed);
      acc = 0; watcher.reset(); this.endedAt = null; this.overFor = 0;
    },
    update(dt, input, beforeStep) {
      const events = [];
      acc += dt;
      while (acc >= STEP) {
        beforeStep(world.cars);
        events.push(...step(world, { [mine.id]: input }, STEP, soloCfg));
        acc -= STEP;
      }
      scoreRound(match, world);
      if (world.over) this.overFor += dt;
      watcher.update(dt);
      return events;
    },
  };
}
// görünümü ve küçük haritayı arenaya geçirir (ardından yeni oturum kurulmalı)
function useArena(next = arenaTrack) {
  track = next;
  view.setTrack(track);
  drawMapBase();
}
// o anki maç durumu: tek başına modda oturumdan, online'da oda bilgisinden
function arenaMatch() {
  if (!session.online) return session.match;
  const cup = room?.cup?.arena ? room.cup : null;
  const wins = session.world.cars.map(c => cup?.table.find(s => s.car === c.id)?.wins ?? 0);
  return {
    round: cup?.race ?? 1, target: cup?.total ?? 3, wins,
    scored: !!cup?.scored && room.state === 'results' && session.ended,
    champion: cup?.final ? cup.table[0].car : null,
  };
}
function startArena(kind = 'trail') {
  audio.unlock();
  leaveRoom();
  useArena(kindTrack(kind));
  setPanelMode(false);
  useSession(createArenaSession(kind));
  showScreen('game');
}

// lav yaklaşınca ekran kenarlarında kızıl parıltı (kamera lavın içinde kalsa da tehlike belli olsun)
const lavaGlow = document.createElement('div');
lavaGlow.id = 'lavaGlow';
Object.assign(lavaGlow.style, { position: 'fixed', inset: '0', pointerEvents: 'none', opacity: '0',
  background: 'radial-gradient(ellipse at 50% 45%, rgba(255,90,20,0) 52%, rgba(255,80,20,.55) 85%, rgba(200,30,10,.85) 100%), linear-gradient(to top, rgba(255,90,20,.55), rgba(255,90,20,0) 32%)' });
el('c').after(lavaGlow);                          // oyun görüntüsünün hemen üstünde, HUD'un altında

let session = null;
function useSession(next) {
  session = next;
  audio.setFuse(0);                                  // önceki turdan kalan fitil cızırtısı susar
  view.setCars(session.world.cars, session.me.id);
  quality.rest();
  const type = session.me.kart.vehicle;
  record = next.arena ? null : loadRecord(type);
  document.body.classList.toggle('arena', !!next.arena);
  document.body.classList.toggle('bombpark', !!next.world.bomb);
  document.body.classList.toggle('sumo', !!next.world.sumo);
  document.body.classList.toggle('escape', !!next.world.escape);
  document.body.classList.toggle('paint', !!next.world.painting);
  document.body.classList.toggle('gold', !!next.world.gold);
  document.body.classList.toggle('football', !!next.world.football);
  lavaGlow.style.opacity = '0';
  audio.setLava(0);                                  // önceki Kaçış turundan kalan gürleme susar
  setText(el('help'), next.world.bomb ? BOMB_HELP : next.world.sumo ? SUMO_HELP : next.world.escape ? ESCAPE_HELP : next.world.painting ? PAINT_HELP : next.world.gold ? GOLD_HELP : next.world.football ? FOOTBALL_HELP : next.arena ? ARENA_HELP : RACE_HELP);
  // turbo halkasının boyu deponun büyüklüğünü gösterir
  barEl.style.setProperty('--tank', (VEHICLES[type].tank / MAX_TANK).toFixed(3));
  setText(el('vehicleName'), VEHICLES[type].name.toLocaleUpperCase('tr'));
  newRecordThisRace = false;
  resultsEl.hidden = true;
  standingsHtml = ''; cupHtml = ''; championAt = null; championShown = false;
  el('card').classList.remove('champion'); el('standTable').hidden = false;
  el('podium').hidden = false; el('resTable').hidden = false; el('cupTable').hidden = true;
  el('again').disabled = false; el('toLobbyBtn').hidden = true;
  scoreHtml = '';
  flashText = ''; flashTimer = 0;
}

/* ===================== klavye ===================== */
const keys = new Set();
let ballCam = false;                // Araba Futbolu: kamera topa kilitli mi (F)
const GAME_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Space', 'ShiftLeft', 'ShiftRight', 'KeyQ', 'KeyE', 'KeyR', 'KeyF', 'KeyH', 'KeyM', 'Escape']);

addEventListener('keydown', e => {
  if (e.target instanceof HTMLInputElement && e.target.type === 'text') {
    // davetle gelen oyuncu adını yazıp Enter'a basınca da odaya katılır
    if (e.code === 'Enter') { e.preventDefault(); if (e.target.id === 'codeInput' || invited) el('joinBtn').click(); else openView('friends', 'createBtn'); }
    if (e.code === 'Escape' && screen === 'menu') { e.target.blur(); goBack(); }
    return;
  }
  // arenanın puan tablosunda Enter sıradaki tura geçer
  if (e.code === 'Enter' && screen === 'game' && session.arena && !resultsEl.hidden) {
    e.preventDefault();
    if (!e.repeat) { if (!session.online) restartSolo(); else if (!el('again').disabled) socket.emit('start'); }
    return;
  }
  if (e.code === 'Escape' && screen === 'menu') { goBack(); return; }
  if (!GAME_CODES.has(e.code) || screen !== 'game') return;
  e.preventDefault();
  // kaydırıcı/buton odaktaysa oklar ve Space onları değiştirmesin
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  if (e.code === 'KeyR' && !e.repeat) { if (session.online) askHost('restart'); else restartSolo(); }
  // izlerken ← → (A D) izlenen aracı değiştirir
  if (session.spectator && !e.repeat) {
    const direction = e.code === 'ArrowLeft' || e.code === 'KeyA' ? -1 : e.code === 'ArrowRight' || e.code === 'KeyD' ? 1 : 0;
    if (direction) { session.watchNext(direction); view.cut(); }
  }
  if (e.code === 'KeyF' && !e.repeat && session.world.football) {
    ballCam = !ballCam;
    flashText = ballCam ? 'topa kilitlendi' : 'kilit kapalı'; flashTimer = 0.9;
  }
  if (e.code === 'KeyH' && !e.repeat) togglePanel();
  if (e.code === 'KeyM' && !e.repeat) { audio.toggleMute(); showVolume(); }
  if (e.code === 'Escape' && !e.repeat) goMenu();
  keys.add(e.code);
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
document.addEventListener('visibilitychange', () => audio.setHidden(document.hidden));

function readInput() {
  if (screen !== 'game') return NEUTRAL_INPUT;
  const left = keys.has('KeyA') || keys.has('ArrowLeft');
  const right = keys.has('KeyD') || keys.has('ArrowRight');
  return {
    throttle: keys.has('KeyW') || keys.has('ArrowUp'),
    brake: keys.has('KeyS') || keys.has('ArrowDown'),
    steer: (left ? 1 : 0) - (right ? 1 : 0),
    drift: keys.has('Space'),
    turbo: keys.has('ShiftLeft') || keys.has('ShiftRight'),
    use: keys.has('KeyE'),
  };
}

/* ===================== ekranlar: menü / lobi / oyun ===================== */
let screen = 'menu';
let helpTimer = 0;
const HELP_MS = 9000;
const RACE_HELP = el('help').textContent;
const BOMB_HELP = `Bombalıysan birine çarp, bomba ona geçer · Süre bitince bomba kimdeyse elenir · Korku tüneline gir, öbür kapıdan çık · W gaz · S fren · A D / ← → dönüş · Space drift · Shift turbo · R turu yinele · M ses · H panel · Esc menü`;
const GOLD_HELP = `Altınları topla, kendi rengindeki kasaya götür · Taşıdıkça yavaşlarsın · Hızla çarpan elindekinin yarısını saçar · ${GOLD.time} saniye sonunda kasası en dolu olan kazanır · W gaz · S fren · A D / ← → dönüş · Space drift · Shift turbo · R turu yinele · M ses · H panel · Esc menü`;
const PAINT_HELP = `Karelerin üstünden geçip onları kendi rengine boya · Rakibin karesi de senin olur · ${PAINT.time} saniye sonunda en çok boyayan kazanır · Kutulardan güç al, E ile kullan · Drift ve turbo yok · W gaz · S fren · A D / ← → dönüş · R turu yinele · M ses · H panel · Esc menü`;
const ESCAPE_HELP = 'Arkandan lav geliyor: hep ileri! · Engellere çarpma, yavaşlarsın · Lav yakalarsa elenirsin · Drift ve turbo yok · W gaz · S fren · A D / ← → dönüş · R turu yinele · M ses · H panel · Esc menü';
const SUMO_HELP = `Rakiplerini platformdan aşağı it · Turboyla çarpmak çok sert iter · ${SUMO.shrinkAfter}. saniyeden sonra platform küçülür · W gaz · S fren · A D / ← → dönüş · Space drift · Shift turbo · R turu yinele · M ses · H panel · Esc menü`;
const ARENA_HELP = `İze ya da duvara çarpan elenir · ${ARENA.shrinkAfter}. saniyede alan daralır · Gaz kendiliğinden · A D / ← → dönüş · Shift turbo · E güç · R turu yinele · M ses · H panel · Esc menü`;
function showScreen(name) {
  screen = name;
  el('menu').hidden = name !== 'menu';
  el('lobby').hidden = name !== 'lobby';
  document.body.classList.toggle('ingame', name === 'game');
  // tuş yazısı yarışa girince bir süre görünür
  clearTimeout(helpTimer);
  document.body.classList.remove('helpgone');
  if (name === 'game') helpTimer = setTimeout(() => document.body.classList.add('helpgone'), HELP_MS);
  if (name !== 'game') { keys.clear(); resultsEl.hidden = true; }
}
function setMenuError(text) { el('menuError').textContent = text || ''; }
/* ---------- ana menünün ekranları: 'home', 'friends', 'solo', 'settings' ---------- */
// Geri (ve Esc): bir üst ekran ve oradayken odaklanacak düğme
const BACK = { friends: ['home', 'friendsBtn'], solo: ['home', 'aloneBtn'], settings: ['home', 'settingsBtn'], race: ['solo', 'soloBtn'] };
const goBack = () => { const to = BACK[menuBox.dataset.view]; if (to) openView(...to); };
const menuBox = el('menu').querySelector('.menubox');
function showView(name) {
  if (menuBox.dataset.view === name) return;
  menuBox.dataset.view = name;
  for (const view of menuBox.querySelectorAll('.view')) view.hidden = view.dataset.view !== name;
  setMenuError('');
  menuBox.scrollTop = 0;
}
// klavyeyle gezen oyuncu yeni ekranın ilk düğmesinden devam eder
const openView = (name, focus) => { showView(name); el(focus).focus({ preventScroll: true }); };

// odadan isteyerek çıkış: saklanan yer de bırakılır
function leaveRoom() {
  if (!room && !reconnecting) return;
  if (socket?.connected) socket.emit('leave');
  forgetSeat();
  room = null;
  stopReconnect();
}

function goMenu(message) {
  leaveRoom();
  useMap(myMap);
  showMap(myMap);
  useSession(createSoloSession(false));
  setPanelMode(false);
  showScreen('menu');
  setMenuError(message);
}

function pickVehicle(type) {
  myVehicle = cleanVehicle(type);
  store.set('kartProto.vehicle', myVehicle);
  showVehicle();
  if (socket && room) socket.emit('setVehicle', myVehicle);
  if (screen !== 'game') useSession(createSoloSession(false)); // arkadaki önizleme
}
function showVehicle() {
  for (const b of document.querySelectorAll('.vehicle')) b.setAttribute('aria-pressed', String(b.dataset.type === myVehicle));
  showGarage?.();
}
let showGarage = null;                  // ana menünün sağındaki büyük araç (aşağıda kurulur)
const MAX_TANK = Math.max(...Object.values(VEHICLES).map(v => v.tank));
{
  // özellik çubukları VEHICLES tablosundan hesaplanır
  const stats = [['Hız', v => v.speed], ['Turbo', v => v.tank * v.boost], ['Dönüş', v => v.turn], ['Ağırlık', v => v.weight]];
  const max = stats.map(([, f]) => Math.max(...Object.values(VEHICLES).map(f)));
  const min = stats.map(([, f]) => Math.min(...Object.values(VEHICLES).map(f)));
  const pictures = vehiclePreviews();
  for (const box of document.querySelectorAll('.vehicles')) {
    box.innerHTML = Object.entries(VEHICLES).map(([type, v]) =>
      `<button type="button" class="vehicle" data-type="${type}">${pictures[type] ? `<img src="${pictures[type]}" alt="">` : ''}<b>${v.name}</b>` +
      stats.map(([label, f], i) => `<span>${label}<i><u style="width:${Math.round(30 + 70 * (f(v) - min[i]) / (max[i] - min[i]))}%"></u></i></span>`).join('') +
      '</button>').join('');
    box.addEventListener('click', e => {
      const button = e.target.closest('.vehicle');
      if (button) { button.blur(); pickVehicle(button.dataset.type); }
    });
  }
  // ana menü: büyük resim, oklarla değişir
  const types = Object.keys(VEHICLES), large = kartPictures(types.map(type => ({ color: 0xff8a1f, type })), 900, 585);
  showGarage = () => {
    const v = VEHICLES[myVehicle];
    el('garageImg').src = large[types.indexOf(myVehicle)];
    setText(el('garageName'), v.name);
    el('garageStats').innerHTML = stats.map(([label, f], i) => `<span>${label}<i><u style="width:${Math.round(30 + 70 * (f(v) - min[i]) / (max[i] - min[i]))}%"></u></i></span>`).join('');
  };
  for (const arrow of el('garage').querySelectorAll('.arrow')) arrow.addEventListener('click', () =>
    pickVehicle(types[(types.indexOf(myVehicle) + Number(arrow.dataset.step) + types.length) % types.length]));
  showVehicle();
}

function startSolo() {
  audio.unlock();
  leaveRoom();
  useMap(myMap);
  setPanelMode(false);
  useSession(createSoloSession(true));
  showScreen('game');
}
function restartSolo() { session.restart(); useSession(session); }

/* ===================== harita seçimi ===================== */
// menüde herkes kendi haritasını, lobide yalnızca oda sahibi seçer
function showMap(id, locked = false) {
  for (const box of document.querySelectorAll('.maps')) {
    for (const b of box.children) {
      b.setAttribute('aria-pressed', String(b.dataset.map === id));
      b.disabled = locked && !!box.closest('#lobby');
    }
  }
}
function pickMap(id, inLobby) {
  myMap = cleanMap(id);
  store.set('kartProto.map', myMap);
  if (inLobby) { socket.emit('setMap', myMap); return; } // görünüm sunucu onaylayınca değişir
  showMap(myMap);
  // arkadaki sahne burada yeniden kurulmaz (1-2 sn donduruyordu): harita yarış başlarken yüklenir
}
for (const box of document.querySelectorAll('.maps')) {
  box.innerHTML = Object.entries(MAPS).map(([id, m]) => `<button type="button" class="map" data-map="${id}">${mapPreview(trackFor(id))}${m.name}</button>`).join('');
  box.addEventListener('click', e => {
    const button = e.target.closest('.map');
    if (button) { button.blur(); pickMap(button.dataset.map, !!box.closest('#lobby')); }
  });
}

/* ===================== online ===================== */
let socket = null, room = null, rtt = 0.05;
const nameInput = el('nameInput'), codeInput = el('codeInput');
nameInput.value = store.get('kartProto.name') || '';

async function connect() {
  if (socket?.connected) return socket;
  if (!socket) {
    const { io } = await import('/socket.io/socket.io.esm.min.js');
    socket = io({ autoConnect: false, reconnection: false });
    socket.on('room', onRoom);
    socket.on('notice', text => { if (screen === 'lobby') setText(el('lobbyStatus'), String(text)); else setText(el('again'), String(text)); });
    socket.on('raceStart', start => {
      setPanelMode(true);
      const net = {
        start, rtt,
        send: msg => { if (socket.connected) socket.emit('input', msg); },
        onCorrection: (id, dx, dz, dh, dm) => view.shiftPrevious(id, dx, dz, dh, dm),
      };
      if (start.arena) {
        useArena(start.bomb ? bombTrack : start.sumo ? sumoTrack : start.escape ? escapeTrack : start.paint ? paintTrack : start.gold ? goldTrack : start.football ? createFootballTrack(teamSize(start.roster.length)) : arenaTrack);
        useSession(createOnlineArenaSession({ ...net, onSwitch: () => view.cut() }));
      } else {
        useMap(start.map);
        useSession(start.spectate ? createSpectatorSession({ track, start }) : createOnlineSession({ ...net, track }));
      }
      showScreen('game');
      resumed = !!start.resume;
      updateHostButtons();
    });
    socket.on('snap', snap => {
      if (!session.online) return;
      noteSnap();
      session.onSnapshot(snap);
      // yokken yarışı bitirmişsek sonuç ekranı açılır
      if (resumed) { resumed = false; if (!session.arena && !session.spectator && session.me.race.phase === 'finished') showResults(); }
    });
    socket.on('replaced', () => { forgetSeat(); room = null; goMenu('Odadaki yerin başka bir pencerede açıldı.'); });
    socket.on('raceEnd', ({ raceId }) => {
      if (!session.online || session.raceId !== raceId) return;
      session.end();
      if (!session.arena) showResults();               // arenada tablo kısa bir süre sonra kendisi açılır
    });
    socket.on('disconnect', () => { if (room && !reconnecting) startReconnect('Bağlantı koptu, yeniden bağlanılıyor…'); });
  }
  await new Promise((resolve, reject) => {
    const ok = () => { socket.off('connect_error', fail); resolve(); };
    const fail = err => { socket.off('connect', ok); reject(err); };
    socket.once('connect', ok); socket.once('connect_error', fail);
    socket.connect();
  });
  measurePing();
  return socket;
}
/* ---------- akıcılık ve bağlantı göstergesi ---------- */
// takılma: sunucudan paketler arasında son birkaç saniyede görülen en uzun boşluk (normali ~33 ms)
let frames = 0, perfAt = performance.now(), lastSnap = 0, gaps = [];
function noteSnap() {
  const now = performance.now();
  if (lastSnap && !document.hidden) gaps.push({ at: now, ms: now - lastSnap });
  lastSnap = now;
}
// value mid'i geçerse sarı, bad'i geçerse kırmızı (low: küçüldükçe kötü)
function showValue(id, text, value, mid, bad, low = false) {
  const node = el(id), worse = limit => low ? value < limit : value > limit;
  setText(node, text);
  node.className = worse(bad) ? 'bad' : worse(mid) ? 'mid' : '';
}
function updatePerf(now) {
  frames++;
  if (now - perfAt < 500) return;
  const fps = Math.round(frames * 1000 / (now - perfAt));
  frames = 0; perfAt = now;
  showValue('fpsNo', String(fps), fps, 50, 30, true);
  const online = !!session.online;
  const racing = online && session.running && !reconnecting;
  el('pingRow').hidden = !online;
  if (online) showValue('pingNo', `${Math.round(rtt * 1000)} ms`, rtt * 1000, 120, 220);
  if (!racing) { gaps = []; lastSnap = 0; }
  gaps = gaps.filter(g => now - g.at < 3000);
  const gap = Math.max(0, ...gaps.map(g => g.ms));
  el('gapRow').hidden = !racing;
  if (racing) showValue('gapNo', `${Math.round(gap)} ms`, gap, 100, 220);
}
document.addEventListener('visibilitychange', () => { lastSnap = 0; gaps = []; frames = 0; perfAt = performance.now(); });

function measurePing() {
  if (!socket?.connected) return;
  const t0 = performance.now();
  socket.emit('ping_', () => { rtt = (performance.now() - t0) / 1000; });
}
setInterval(measurePing, 2000);

async function enterRoom(event, data) {
  audio.unlock();
  setMenuError('');
  store.set('kartProto.name', nameInput.value.trim());
  try { await connect(); }
  catch (e) { setMenuError('Sunucuya bağlanılamadı. Sunucu uyanıyor olabilir; yaklaşık 1 dakika sonra tekrar dene.'); return; }
  socket.timeout(5000).emit(event, { ...data, vehicle: myVehicle, map: myMap }, (err, reply) => {
    if (err) setMenuError('Sunucu yanıt vermedi.');
    else if (!reply.ok) setMenuError(reply.error);
    else saveSeat(reply);
  });
}

/* ---------- yeniden bağlanma ---------- */
// oda kodu ve gizli anahtar yalnızca bu sekmede tutulur (sayfa yenilenince geri dönmek için)
const SEAT_KEY = 'kartProto.seat';
const RECONNECT_MS = 75000;         // sunucu yeri 60 sn saklar; kopmayı geç fark etme payıyla
let seat = null, reconnecting = null, resumed = false;
function saveSeat({ code, token }) {
  seat = { code, token };
  try { sessionStorage.setItem(SEAT_KEY, JSON.stringify(seat)); } catch (e) { /* yoksay */ }
}
function forgetSeat() {
  seat = null;
  try { sessionStorage.removeItem(SEAT_KEY); } catch (e) { /* yoksay */ }
}
function stopReconnect() { reconnecting = null; el('netBanner').hidden = true; }

async function startReconnect(message) {
  if (!seat) { room = null; goMenu('Sunucu bağlantısı koptu.'); return; }
  const attempt = reconnecting = {};
  const until = performance.now() + RECONNECT_MS;
  setText(el('netText'), message);
  el('netBanner').hidden = false;
  keys.clear();
  let error = 'Sunucuya yeniden bağlanılamadı.';
  while (reconnecting === attempt && performance.now() < until) {
    try {
      await connect();
      if (reconnecting !== attempt) return;
      const reply = await socket.timeout(5000).emitWithAck('rejoin', seat);
      if (reconnecting !== attempt) return;
      if (reply.ok) { stopReconnect(); return; }
      error = reply.error;
      break;
    } catch (e) { await new Promise(done => setTimeout(done, 1500)); }
  }
  if (reconnecting !== attempt) return;
  forgetSeat();
  stopReconnect();
  room = null;
  goMenu(error);
}

// sayfa yenilendiyse odaya geri dön (kopyalanan sekme yeri elinden almasın diye yalnızca yenilemede)
function resumeAfterReload() {
  if (invited || performance.getEntriesByType('navigation')[0]?.type !== 'reload') return;
  try { seat = JSON.parse(sessionStorage.getItem(SEAT_KEY)); } catch (e) { seat = null; }
  if (seat) startReconnect('Odaya geri dönülüyor…');
}

/* ---------- oda sahibinin yarış içi düğmeleri ---------- */
const HOST_ACTIONS = {
  restart: { button: 'restartBtn', ask: 'Yarışı baştan başlatmak için<small>tekrar R ya da düğmeye bas</small>' },
  toLobby: { button: 'allLobbyBtn', ask: 'Herkesi lobiye döndürmek için<small>düğmeye tekrar bas</small>' },
};
// onay yazısı: süren turnuvada lobiye dönmenin turnuvayı sileceği söylenir
const seriesName = () => room?.cup?.arena ? 'Maç' : room?.cup?.ko ? 'Eleme' : 'Turnuva';
const mySlot = () => room?.cup?.table.find(s => s.owner === room.youId);
const racingInKo = () => !!mySlot() && !mySlot().out;
const askText = action => action === 'toLobby' && cupRunning() ? `${seriesName()} iptal olacak<small>emin misin? düğmeye tekrar bas</small>` : HOST_ACTIONS[action]?.ask;
const CONFIRM_MS = 2500;
let pending = null;                 // onay bekleyen işlem
const isHost = () => !!room && room.hostId === room.youId;
// kazara basılmasın diye iki kez istenir
function askHost(action) {
  if (reconnecting || !isHost() || room.state !== 'racing') return;
  if (pending?.action === action && performance.now() < pending.until) { pending = null; socket.emit(action); }
  else pending = { action, until: performance.now() + CONFIRM_MS };
  updateHostButtons();
}
function updateHostButtons() {
  el('hostBtns').hidden = !(session?.online && isHost() && room.state === 'racing');
  if (pending && performance.now() >= pending.until) pending = null;
  for (const [action, a] of Object.entries(HOST_ACTIONS)) {
    const btn = el(a.button);
    setText(btn, pending?.action === action ? 'Emin misin? Tekrar bas' : btn.dataset.label);
  }
}
for (const [action, a] of Object.entries(HOST_ACTIONS)) {
  el(a.button).dataset.label = el(a.button).textContent;
  el(a.button).addEventListener('click', e => { e.currentTarget.blur(); askHost(action); });
}
el('netCancel').addEventListener('click', () => goMenu());

// yarışçı listesi: renk, yarışta alacağı aracın rengidir; boş yerler botla dolacaksa öyle yazar
function showPlayers() {
  const rows = room.players.map((p, k) =>
    `<li class="${p.id === room.youId ? 'me' : ''}" style="--car:${hex(room.cup?.table.find(s => s.owner === p.id)?.color ?? DRIVERS[k].color)}"><i></i><span class="who">${esc(p.name)}${p.id === room.youId ? ' (sen)' : ''}</span>`
    + `<small>${VEHICLES[cleanVehicle(p.vehicle)].name}</small>${p.id === room.hostId ? '<b>Oda sahibi</b>' : ''}${p.away ? '<b class="away">Bağlantı koptu</b>' : p.racing ? '<b class="racing">Yarışta</b>' : ''}</li>`);
  while (rows.length < DRIVERS.length) rows.push(`<li class="empty"><i></i><span class="who">${room.bots ? 'Bot' : 'Boş yer'}</span></li>`);
  el('playerList').innerHTML = rows.join('');
}

/* ---------- davet linki: .../?oda=ABCDE ---------- */
let invited = false;
// davet görünümü: kod hazır dolu, "Katıl" ana düğme
function showInvite(code) {
  invited = !!code;
  const note = el('inviteNote');
  note.hidden = !invited;
  menuBox.classList.toggle('invited', invited);
  note.textContent = invited ? `${code} odasına davet edildin. Takma adını yazıp Odaya katıl'a bas.` : '';
  el('joinBtn').classList.toggle('primary', invited);
  el('createBtn').classList.toggle('primary', !invited);
  el('inviteJoinBtn').hidden = !invited;
  if (invited) showView('home');
}
function readInvite() {
  const url = new URL(location.href);
  if (!url.searchParams.has('oda')) return;
  const code = url.searchParams.get('oda').trim().toUpperCase();
  // adres temizlenir: sayfa yenilenince eski davet geri gelmesin
  url.searchParams.delete('oda');
  history.replaceState(null, '', url);
  if (!/^[A-Z0-9]{5}$/.test(code)) { setMenuError('Davet linki hatalı. Oda kodunu elle yazabilirsin.'); return; }
  codeInput.value = code;
  showInvite(code);
  nameInput.focus({ preventScroll: true });   // dar pencerede davet notu yukarıda kalsın
}

function onRoom(next) {
  if (invited) showInvite(null);
  const previous = room;
  room = next;
  cupDeadline = room.cup?.nextIn != null ? performance.now() + room.cup.nextIn * 1000 : null;
  const host = room.hostId === room.youId;
  el('roomCode').textContent = room.code;
  showPlayers();
  el('botsBox').checked = room.bots;
  el('botsBox').disabled = !host || room.state === 'racing';
  el('itemsBox').checked = room.items;
  el('itemsBox').disabled = !host || room.state === 'racing';
  el('startBtn').hidden = !host;
  el('startBtn').disabled = room.state === 'racing';
  const tournament = room.format !== 1, ko = room.format === 'ko', bombs = room.format === 'bomb', sumo = room.format === 'sumo', escape = room.format === 'escape', paint = room.format === 'paint', gold = room.format === 'gold', football = room.format === 'football', arena = room.format === 'arena' || bombs || sumo || escape || paint || gold || football;
  const locked = !host || room.state === 'racing' || cupRunning();
  for (const b of el('formats').children) {
    b.setAttribute('aria-pressed', String(b.dataset.format === String(room.format)));
    b.disabled = locked;
  }
  const racing = !arena;                              // yarış (tek, seri, eleme) mi, ayrı bir oyun mu
  if (racing) raceFormat = room.format;
  for (const b of el('modes').children) {
    b.setAttribute('aria-pressed', String(b.dataset.mode === (racing ? 'race' : room.format)));
    b.disabled = locked;
  }
  // seçili oyunun adı, resmi ve açıklaması tek başına ekranındaki kartından gelir
  const gameId = racing ? 'race' : room.format, card = el(gameId === 'race' ? 'soloBtn' : `${gameId}Btn`);
  el('gameArt').src = `/modes/art-${gameId}.jpg`;
  setText(el('gameName'), card.querySelector('b').textContent);
  setText(el('gameDesc'), card.querySelector('small').textContent);
  el('changeGame').hidden = locked;
  // odayı kuran önce oyunu seçer (kartlar açık), sonra ayar ekranına geçer
  if (locked) pickGame(false);
  else if (host && previous?.code !== room.code) pickGame(true);
  else pickGame(!el('modes').hidden);
  el('mapNote').hidden = !tournament;
  setText(el('mapNote'), ko ? 'sırayla gelir' : 'rastgele ve tekrarsız gelir');
  el('botsBox').disabled = locked;
  el('itemsBox').disabled = locked || arena;
  setText(el('startBtn'), cupRunning() ? (room.cup.arena ? 'Sıradaki tur' : 'Sıradaki yarış') : football ? 'Futbol maçını başlat' : bombs ? 'Bomba maçını başlat' : sumo ? 'Sumo maçını başlat' : escape ? 'Kaçış maçını başlat' : paint ? 'Boya maçını başlat' : gold ? 'Altın maçını başlat' : arena ? 'Arena maçını başlat' : ko ? 'Elemeyi başlat' : tournament ? 'Turnuvayı başlat' : 'Yarışı başlat');
  showMap(tournament ? null : room.map, locked || tournament);
  setText(el('lobbyStatus'), cupRunning() && room.cup.football ? 'Futbol maçı sürüyor — bir sonrakinde sen de varsın.'
    : cupRunning() && room.cup.arena ? `${room.cup.bomb ? 'Bomba' : room.cup.sumo ? 'Sumo' : room.cup.escape ? 'Kaçış' : room.cup.paint ? 'Boya' : room.cup.gold ? 'Altın' : 'Arena'} maçı sürüyor (tur ${room.cup.race}) — sıradaki turda sen de varsın.`
    : cupRunning() && room.cup.ko ? `Eleme sürüyor (yarış ${room.cup.race}/${room.cup.total}) — ${racingInKo() ? 'sıradaki yarışta sen de varsın.' : 'yarışlar başlayınca izlersin.'}`
    : cupRunning() ? `Turnuva sürüyor (yarış ${room.cup.race}/${room.cup.total}) — sıradaki yarışta sen de varsın.`
    : room.state === 'racing' ? 'Yarış sürüyor — bir sonrakinde sen de varsın.'
    : host ? `${room.players.length}/8 oyuncu. Hazır olunca başlat.` : `${room.players.length}/8 oyuncu. Oda sahibi bekleniyor.`);

  // yeniden bağlanırken eski yarış ekranı bırakılır; yarış sürüyorsa sunucu hemen yeniden gönderir
  // elemede elenen (ya da izleyen) oyuncu yeni yarış başlayınca eski sonuç ekranında kalmaz
  const sittingOut = room.state === 'racing' && room.players.find(p => p.id === room.youId)?.car === null && !((session.spectator || (session.arena && !session.mine)) && !session.ended);
  const inRace = session.online && screen === 'game' && !reconnecting && !sittingOut;
  if (!inRace) {
    // lobide harita seçmek sahneyi yeniden kurmaz (donma olmasın); yalnızca ayrı bir oyundan dönülünce yarış pisti yüklenir
    if (track.arena && useMap(room.map)) useSession(createSoloSession(false));
    if (screen !== 'lobby') showScreen('lobby');
  }
  else if (room.state === 'lobby') { if (track.arena) useMap(room.map); useSession(createSoloSession(false)); showScreen('lobby'); }
  else if (previous?.state !== room.state || previous?.hostId !== room.hostId) updateResultButtons();
  if (inRace && !resultsEl.hidden) updateCupResults();
  updateHostButtons();
}

el('createBtn').addEventListener('click', () => enterRoom('create', { name: nameInput.value }));
el('joinBtn').addEventListener('click', () => {
  if (codeInput.value.trim().length !== 5) { setMenuError('Oda kodu 5 karakter olmalı.'); return; }
  enterRoom('join', { name: nameInput.value, code: codeInput.value });
});
el('friendsBtn').addEventListener('click', () => openView('friends', 'createBtn'));
el('aloneBtn').addEventListener('click', () => openView('solo', 'soloBtn'));
for (const back of menuBox.querySelectorAll('.back')) back.addEventListener('click', goBack);
el('settingsBtn').addEventListener('click', () => openView('settings', 'graphicsSel'));
el('inviteJoinBtn').addEventListener('click', () => el('joinBtn').click());
el('soloBtn').addEventListener('click', () => openView('race', 'raceGoBtn'));
el('raceGoBtn').addEventListener('click', e => { e.currentTarget.blur(); startSolo(); });
el('arenaBtn').addEventListener('click', e => { e.currentTarget.blur(); startArena(); });
el('bombBtn').addEventListener('click', e => { e.currentTarget.blur(); startArena('bomb'); });
el('sumoBtn').addEventListener('click', e => { e.currentTarget.blur(); startArena('sumo'); });
el('escapeBtn').addEventListener('click', e => { e.currentTarget.blur(); startArena('escape'); });
el('paintBtn').addEventListener('click', e => { e.currentTarget.blur(); startArena('paint'); });
el('goldBtn').addEventListener('click', e => { e.currentTarget.blur(); startArena('gold'); });
el('footballBtn').addEventListener('click', e => { e.currentTarget.blur(); startArena('football'); });
el('startBtn').addEventListener('click', e => { e.currentTarget.blur(); audio.unlock(); socket.emit('start'); });
// lobide oyun kartlarını açar / kapatır
function pickGame(open) {
  el('modes').hidden = !open;
  el('gameRow').hidden = open;
  el('changeGame').setAttribute('aria-expanded', String(open));
  el('raceOpts').hidden = open || !el('modes').querySelector('[data-mode="race"][aria-pressed="true"]');
  el('startBtn').hidden = open || !isHost();       // oyun seçilirken başlatma düğmesi görünmez
  if (open && isHost()) setText(el('lobbyStatus'), 'Önce bir oyun seç.');
}
el('changeGame').addEventListener('click', () => { pickGame(true); el('modes').querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true }); });
// yarış tipi ve oyun kartları aynı ayarı (format) değiştirir; "Yarış" kartı en son seçilen yarış tipine döner
let raceFormat = 1;
const sendFormat = value => socket.emit('setFormat', ['ko', 'arena', 'bomb', 'sumo', 'escape', 'paint', 'gold', 'football'].includes(value) ? value : Number(value));
el('formats').addEventListener('click', e => {
  const button = e.target.closest('button');
  if (button) { button.blur(); sendFormat(button.dataset.format); }
});
el('modes').addEventListener('click', e => {
  const button = e.target.closest('button');
  if (button) { button.blur(); sendFormat(button.dataset.mode === 'race' ? String(raceFormat) : button.dataset.mode); pickGame(false); }
});
el('botsBox').addEventListener('change', e => socket.emit('setBots', e.target.checked));
el('itemsBox').addEventListener('change', e => socket.emit('setItems', e.target.checked));
el('soloItemsBox').checked = soloItems;
el('soloItemsBox').addEventListener('change', e => {
  soloItems = e.target.checked;
  store.set('kartProto.items', soloItems ? '1' : '0');
  e.target.blur();
  useSession(createSoloSession(false));
});
el('leaveBtn').addEventListener('click', () => goMenu());
el('menuBtn').addEventListener('click', () => goMenu());
// panoya kopyalar ve sonucu düğmenin üstünde kısa süre gösterir
function copyButton(id, text, onFail) {
  const btn = el(id), label = btn.textContent;
  let timer = 0;
  btn.addEventListener('click', async () => {
    const value = text();
    try { await navigator.clipboard.writeText(value); btn.textContent = 'Kopyalandı ✓'; }
    catch (err) { btn.textContent = 'Kopyalanamadı'; onFail?.(value); }
    clearTimeout(timer);
    timer = setTimeout(() => (btn.textContent = label), 1400);
  });
}
copyButton('copyCode', () => room.code);
// pano kapalıysa (ör. http üzerinden yerel ağ) link elle kopyalanabilsin diye yazılır
copyButton('copyLink', () => `${location.origin}/?oda=${room.code}`, link => setText(el('lobbyStatus'), link));

/* ===================== ayar paneli ===================== */
const valEls = {}, inputs = {};
const decimals = step => (String(step).split('.')[1] || '').length;
function showTuning() {
  for (const [k, t] of Object.entries(TUNABLES)) { inputs[k].value = soloCfg[k]; valEls[k].textContent = t.fmt(soloCfg[k]); }
}
for (const [k, t] of Object.entries(TUNABLES)) {
  const row = document.createElement('label');
  row.className = 'row';
  row.innerHTML = `<span class="nm">${t.label}</span><span class="val"></span>
    <input type="range" min="${t.min}" max="${t.max}" step="${t.step}">`;
  const input = row.querySelector('input');
  valEls[k] = row.querySelector('.val');
  inputs[k] = input;
  input.addEventListener('input', () => {
    soloCfg[k] = Number((Math.round(parseFloat(input.value) / t.step) * t.step).toFixed(decimals(t.step)));
    valEls[k].textContent = t.fmt(soloCfg[k]);
    saveTuning();
  });
  input.addEventListener('change', () => input.blur());
  el('sliders').appendChild(row);
}
showTuning();
el('resetCfg').addEventListener('click', e => { Object.assign(soloCfg, defaultTuning()); showTuning(); saveTuning(); e.currentTarget.blur(); });
el('copyCfg').addEventListener('click', async e => {
  const btn = e.currentTarget; btn.blur();
  const text = JSON.stringify(soloCfg, null, 2);
  try { await navigator.clipboard.writeText(text); btn.textContent = 'Kopyalandı ✓'; }
  catch (err) { btn.textContent = 'Kopyalanamadı'; console.log(text); }
  setTimeout(() => (btn.textContent = 'Değerleri kopyala'), 1400);
});
function setPanelMode(online) {
  el('panel').classList.toggle('online', online);
  setText(el('panelTitle'), online ? 'ONLINE' : 'AYARLAR');
}
function togglePanel() {
  const p = el('panel'); p.classList.toggle('collapsed');
  el('toggle').textContent = p.classList.contains('collapsed') ? 'H' : '–';
}
el('toggle').addEventListener('click', e => { togglePanel(); e.currentTarget.blur(); });

const volInput = el('volume');
function showVolume() {
  volInput.value = audio.prefs.volume;
  el('volumeVal').textContent = audio.prefs.muted ? 'kapalı (M)' : Math.round(audio.prefs.volume * 100) + '%';
}
volInput.addEventListener('input', () => { audio.setVolume(parseFloat(volInput.value)); showVolume(); });
volInput.addEventListener('change', () => volInput.blur());
showVolume();

/* ===================== süreler, rekor, sonuç ekranı ===================== */
// en iyi tur her harita ve araç için ayrı; araba eski anahtarı kullanır (mevcut rekor korunur)
const recordKey = type => 'kartProto.bestLap.' + MAPS[track.id].record + (type === 'car' ? '' : '.' + type);
function loadRecord(type) { const v = parseFloat(store.get(recordKey(type))); return Number.isFinite(v) && v > 0 ? v : null; }
let record = null;
let newRecordThisRace = false;
function fmtTime(sec) {
  const cs = Math.max(0, Math.floor(sec * 100));
  return Math.floor(cs / 6000) + ':' + String(Math.floor(cs / 100) % 60).padStart(2, '0') + '.' + String(cs % 100).padStart(2, '0');
}
const lapNoEl = el('lapNo'), lapTimeEl = el('lapTime'), totalTimeEl = el('totalTime'), bestTimeEl = el('bestTime');
const resultsEl = el('results');

let standingsHtml = '';
// turnuva bitince son yarışın sonucu kısa süre görünür, ardından puanlara göre şampiyonluk kürsüsü gelir
const CHAMPION_DELAY = 6000;
let championAt = null, championShown = false;
const championDue = () => cupOn() && room.cup.final && room.cup.scored && room.state === 'results';
function championWait() {
  if (!championDue()) return null;
  championAt ??= performance.now() + CHAMPION_DELAY;
  return Math.max(0, championAt - performance.now());
}
function podiumRows(list) {
  const pictures = kartPictures(list.map(c => ({ color: c.color, type: c.type })));
  // kürsü: ikinci solda, birinci ortada, üçüncü sağda (okuma sırası 1-2-3 kalır, yerleşimi CSS yapar)
  return list.map((c, i) =>
    `<li class="p${i + 1}${c.me ? ' me' : ''}">${pictures[i] ? `<img src="${pictures[i]}" alt="">` : ''}`
    + `<span class="who">${esc(c.name)}</span><small>${c.detail}</small><div class="step">${i + 1}</div></li>`).join('');
}
function showChampion() {
  const podium = podiumRows(room.cup.table.slice(0, 3).map(s => ({
    color: s.color, type: s.vehicle, name: s.name, me: s.owner === room.youId,
    detail: !room.cup.ko ? `${s.points} puan` : s.out ? `${s.out}. yarışta elendi` : 'son kalan',
  })));
  el('standTable').hidden = true;
  if (podium !== standingsHtml) { standingsHtml = podium; el('podium').innerHTML = podium; }
  if (championShown) return;
  championShown = true;
  el('card').classList.add('champion');
  resultsEl.classList.add('enter');                 // basamaklar yeniden yükselir
  setTimeout(() => resultsEl.classList.remove('enter'), 1200);
  audio.go();
}

function updateStandingsTable() {
  if (championWait() === 0) { showChampion(); return; }
  const order = session.order();
  const time = c => c.race.phase === 'finished' ? fmtTime(c.race.total) : session.ended ? 'bitiremedi' : 'yarışıyor';
  const podium = podiumRows(order.slice(0, 3).map(c => ({ color: c.color, type: c.kart.vehicle, name: c.name, detail: time(c), me: !session.spectator && c === session.me })));
  const rest = order.slice(3).map((c, i) =>
    `<tr class="${c === session.me && !session.spectator ? 'me' : ''}"><td>${i + 4}. <i style="background:${hex(c.color)}"></i>${esc(c.name)} <small>${VEHICLES[c.kart.vehicle].name}</small></td><td>${time(c)}</td></tr>`).join('');
  const html = podium + rest;
  if (html !== standingsHtml) { standingsHtml = html; el('podium').innerHTML = podium; el('standTable').innerHTML = rest; }
}

/* ---------- turnuva: genel puan tablosu ve sıradaki yarış ---------- */
let cupHtml = '', cupDeadline = null;
const cupOn = () => !!(session.online && room?.cup);
const cupRunning = () => !!room?.cup && !room.cup.final;
function updateCupResults() {
  if (session.arena) return;                       // arenanın tablosu ayrı kurulur
  const on = cupOn();
  el('cupTable').hidden = !on;
  el('resTable').hidden = on;                      // turnuvada tur süreleri yerine puanlar
  if (!on) { el('recordNote').classList.remove('cup'); return; }
  const cup = room.cup, scored = cup.scored && room.state === 'results';
  const who = (s, i) => `<td>${i + 1}. <i style="background:${hex(s.color)}"></i>${esc(s.name)}${s.away ? '<small>bağlantı koptu</small>' : ''}</td>`;
  const me = s => s.owner === room.youId ? 'me' : '';
  const html = cup.ko
    ? '<tr><th>Eleme</th><th>Durum</th></tr>' + cup.table.map((s, i) =>
      `<tr class="${s.out ? (scored && s.out === cup.race ? 'fresh' : 'gone') : me(s)}">${who(s, i)}<td>${s.out ? (scored && s.out === cup.race ? 'ELENDİ' : `${s.out}. yarış`) : scored && cup.final ? 'ŞAMPİYON' : 'yarışta'}</td></tr>`).join('')
    : `<tr><th>Genel puan</th><th>${scored ? 'Bu yarış' : ''}</th><th>Toplam</th></tr>` + cup.table.map((s, i) =>
      `<tr class="${me(s)}">${who(s, i)}<td class="gain">${scored ? '+' + s.gained : ''}</td><td class="total">${s.points}</td></tr>`).join('');
  const gone = cup.ko && scored ? cup.table.find(s => s.out === cup.race) : null;
  if (html !== cupHtml) { cupHtml = html; el('cupTable').innerHTML = html; }
  const mine = session.order().indexOf(session.me) + 1;
  const finished = session.me.race.phase === 'finished';
  const wait = championWait(), champion = cup.table[0];
  setText(el('resTitle'), wait === 0 ? (champion.owner === room.youId ? 'ŞAMPİYON SENSİN!' : `ŞAMPİYON: ${champion.name}`)
    : gone?.owner === room.youId ? 'ELENDİN'
      : session.spectator ? `ELEME ${cup.race}/${cup.total} — izledin`
      : `${cup.ko ? 'ELEME' : 'YARIŞ'} ${cup.race}/${cup.total} — ${finished ? `${mine}. oldun` : cup.ko ? 'sürücü elendi' : 'süre doldu'}`);
  const note = el('recordNote');
  note.className = 'cup';
  const left = cupDeadline === null ? null : Math.max(0, Math.ceil((cupDeadline - performance.now()) / 1000));
  setText(note, !scored ? (cup.ko ? 'Elenen, yarış bitince belli olur' : 'Puanlar yarış herkes için bitince yazılır')
    : cup.final ? (wait > 0 ? `Şampiyonluk kürsüsü ${Math.ceil(wait / 1000)} sn sonra` : `${cup.total} yarışlık ${seriesName().toLocaleLowerCase('tr')} tamamlandı`)
      : `${gone ? `Elenen: ${gone.name} · ` : ''}Sıradaki: ${MAPS[cup.nextMap].name}${left === null ? '' : ` · ${left} sn sonra başlıyor`}`);
}

function updateResultButtons() {
  const again = el('again'), back = el('toLobbyBtn');
  if (!session.online) { again.hidden = false; again.disabled = false; again.textContent = 'Tekrar'; back.hidden = true; return; }
  const host = room && room.hostId === room.youId, over = room?.state === 'results';
  const cup = room?.cup;
  again.hidden = false;
  again.disabled = !(host && over);
  setText(again, !over ? 'Diğerleri bekleniyor…'
    : !host ? (cup && !cup.final ? (cup.arena ? 'Sıradaki tur bekleniyor…' : 'Sıradaki yarış bekleniyor…') : 'Oda sahibi bekleniyor…')
      : !cup ? 'Tekrar' : cup.final ? (cup.arena ? 'Yeni maç' : cup.ko ? 'Yeni eleme' : 'Yeni turnuva') : cup.arena ? 'Sonraki tur' : 'Sonraki yarış');
  back.hidden = !(host && over);
  setText(back, pending?.action === 'cancelCup' ? `Emin misin? ${seriesName()} silinir` : cupRunning() ? (cup.arena ? 'Maçı iptal et' : cup.ko ? 'Elemeyi iptal et' : 'Turnuvayı iptal et') : 'Lobiye dön');
}

function showResults() {
  const race = session.me.race, place = session.order().indexOf(session.me) + 1;
  setText(el('resTitle'), race.phase === 'finished' ? `YARIŞ BİTTİ — ${place}. oldun` : 'SÜRE DOLDU');
  standingsHtml = '';
  updateStandingsTable();
  // basamaklar yalnızca ekran açılırken yükselir (liste tazelenince yinelenmez)
  resultsEl.classList.add('enter');
  setTimeout(() => resultsEl.classList.remove('enter'), 1200);
  const best = race.lapTimes.length ? Math.min(...race.lapTimes) : null;
  el('resTable').innerHTML = race.lapTimes.map((t, i) =>
    `<tr class="${t === best ? 'best' : ''}"><td>Tur ${i + 1}${race.lapEligible[i] ? '' : ' *'}</td><td>${fmtTime(t)}</td></tr>`).join('') +
    (race.phase === 'finished' ? `<tr class="total"><td>Toplam</td><td>${fmtTime(race.total)}</td></tr>` : '');
  const note = el('recordNote');
  note.className = newRecordThisRace ? 'new' : '';
  let text = newRecordThisRace ? 'YENİ REKOR: ' + fmtTime(record) : record ? 'Rekor tur: ' + fmtTime(record) : 'Henüz rekor yok';
  if (race.lapEligible.includes(false)) text += session.world.items ? ' · * eşyalı yarışta rekor sayılmaz' : ' · * ayarlar değişik, rekor sayılmaz';
  note.textContent = text;
  updateResultButtons();
  updateCupResults();
  resultsEl.hidden = false;
}

el('again').addEventListener('click', e => {
  e.currentTarget.blur();
  if (session.online) socket.emit('start'); else restartSolo();
});
// süren turnuvayı iptal etmek iki kez istenir
el('toLobbyBtn').addEventListener('click', e => {
  e.currentTarget.blur();
  if (!cupRunning() || (pending?.action === 'cancelCup' && performance.now() < pending.until)) { pending = null; socket.emit('toLobby'); }
  else pending = { action: 'cancelCup', until: performance.now() + CONFIRM_MS };
  updateResultButtons();
});
el('resMenuBtn').addEventListener('click', () => goMenu());

function handleRaceEvent(ev) {
  if (ev.type === 'lap') {
    let msg = `tur ${ev.number}: ${fmtTime(ev.time)}`;
    if (!ev.eligible) msg += session.world.items ? '' : '<small>ayarlar değişik, rekor sayılmaz</small>';
    else if (record === null || ev.time < record) {
      record = ev.time; store.set(recordKey(session.me.kart.vehicle), String(record)); newRecordThisRace = true;
      msg += '<small>yeni rekor!</small>';
    }
    if (ev.number === RACE.laps - 1) msg += '<small>SON TUR</small>';
    flashText = msg; flashTimer = 2.2;
  }
  if (ev.type === 'lapRejected') { flashText = 'tur sayılmadı<small>kontrol noktası atlandı</small>'; flashTimer = 1.8; }
  if (ev.type === 'finish') { flashTimer = 0; showResults(); }
}

let flashText = '', flashTimer = 0;
function handleEvents(events) {
  for (const ev of events) {
    if (session.world.football && handleFootballEvent(ev)) continue;
    if (ev.type === 'arenaOver') { audio.roundEnd(ev.winner === session.mine?.id); continue; }
    if (session.world.bomb && handleBombEvent(ev)) continue;
    if (session.world.sumo && handleSumoEvent(ev)) continue;
    if (session.world.escape && handleEscapeEvent(ev)) continue;
    if (session.world.painting && handlePaintEvent(ev)) continue;
    if (session.world.gold && handleGoldEvent(ev)) continue;
    if (ev.type === 'box' || ev.type === 'power' || ev.type === 'shield') {
      const power = POWERS[ev.power || 'shield'], ours = ev.car === session.me.id;
      view.powerBurst(ev.x, ev.z, power.color, ev.type === 'power' && ev.power === 'wipe' ? 1.05 : 0.35);
      audio.onEvent(ev, ours);
      if (ev.car === session.mine?.id) {
        flashText = ev.type === 'shield' ? 'kalkan kırıldı!' : ev.type === 'box' ? (power.held ? power.name : 'kalkan aktif') : power.name;
        flashTimer = 1.2;
      }
      continue;
    }
    if (ev.type === 'out') {
      const car = session.world.cars[ev.car];
      view.outBurst(ev.car, car.color);
      audio.onEvent(ev, car === session.me);
      if (car === session.me) view.shake(0.8);
      continue;
    }
    const me = session.me.kart;
    const mine = ev.car === session.me.id || ev.other === session.me.id
      || (ev.type === 'itemBoom' && Math.hypot(ev.x - me.x, ev.z - me.z) < 35);
    if (ev.type === 'blowup') view.smokeBurst(ev.car, mine ? 18 : 10);
    if (ev.type === 'fall') view.splash(ev.car);
    if (ev.type.startsWith('item')) {
      view.itemEvent(ev);
      if (ev.type === 'itemHit') view.smokeBurst(ev.car, 6);
      if (ev.type === 'itemUse' && ev.item === 'lightning' && ev.car !== session.me.id) { flashText = 'yıldırım geliyor!'; flashTimer = 1.2; }
    }
    audio.onEvent(ev, mine);
    if (!mine || session.spectator) continue;      // izlerken sürücüye özel yazılar ve rekorlar işlemez
    if (ev.type === 'itemHit') {
      const name = ITEMS[ev.item].name;
      if (ev.car === session.me.id) { flashText = `vuruldun<small>${name}</small>`; flashTimer = 1.4; view.shake(['glitch', 'reverse', 'trampoline'].includes(ev.item) ? 0.2 : 0.5); }
      else { flashText = `isabet!<small>${name}</small>`; flashTimer = 1.0; }
    }
    if (ev.type === 'itemTeleport') { flashText = 'ışınlandın!'; flashTimer = 1.2; }
    if (ev.type === 'itemUse' && ev.item === 'missile') { flashText = 'füze ateşlendi'; flashTimer = 0.8; }
    if (ev.type === 'mini') { flashText = 'mini turbo'; flashTimer = 0.6; }
    if (ev.type === 'pad') { flashText = 'hız pedi'; flashTimer = 0.6; }
    if (ev.type === 'gumball' && ev.car === session.me.id) { flashText = 'sakız çarptı!'; flashTimer = 1.1; view.shake(0.55); }
    if (ev.type === 'snow') view.snowBurst(ev.car);
    if (ev.type === 'snow' && ev.car === session.me.id) { flashText = 'kartopu çarptı!'; flashTimer = 1.1; view.shake(0.55); }
    if (ev.type === 'ring' && ev.car === session.me.id) { flashText = 'boost halkası!'; flashTimer = 1.1; view.shake(0.2); }
    if (ev.type === 'leap' && ev.car === session.me.id) { flashText = ev.ring ? 'süper turbo!' : 'uçtun! turbo'; flashTimer = 0.9; if (ev.space) view.shake(0.35); }
    if (ev.type === 'leap' && ev.space) view.landBurst(ev.car);
    if (ev.type === 'domino') view.snowBurst(ev.car);
    if (ev.type === 'domino' && ev.car === session.me.id) { flashText = 'domino devrildi!'; flashTimer = 1.1; view.shake(0.6); }
    if (ev.type === 'laser') view.laserBurst(ev.car);
    if (ev.type === 'train') view.trainBurst(ev.car);
    if (ev.type === 'tornado') view.trainBurst(ev.car);
    if (ev.type === 'tornado' && ev.car === session.me.id) { flashText = 'hortuma kapıldın!'; flashTimer = 1.2; view.shake(0.6); }
    if (ev.type === 'train' && ev.car === session.me.id) { flashText = 'tren çarptı!'; flashTimer = 1.2; view.shake(0.8); }
    if (ev.type === 'laser' && ev.car === session.me.id) { flashText = 'lazer çarptı!'; flashTimer = 1.1; view.shake(0.55); }
    if (ev.type === 'rock') view.rockBurst(ev.car);
    if (ev.type === 'rock' && ev.car === session.me.id) { flashText = 'kaya çarptı!'; flashTimer = 1.1; view.shake(0.65); }
    if (ev.type === 'lava') view.lavaBurst(ev.car);
    if (ev.type === 'lava' && ev.car === session.me.id) { flashText = 'lav fışkırdı!'; flashTimer = 1.1; view.shake(0.6); }
    if (ev.type === 'belt' && ev.car === session.me.id) { flashText = ev.fast ? 'ileri bant!' : 'ters bant!'; flashTimer = 0.7; }
    if (ev.type === 'ice' && ev.car === session.me.id) { flashText = 'buz! kaygan zemin'; flashTimer = 0.8; }
    if (ev.type === 'fall' && ev.car === session.me.id) { flashText = ev.space ? 'uzaya düştün!<small>atlayışın gerisinden devam</small>' : ev.lava ? 'lava düştün!<small>nehrin gerisinden devam</small>' : ev.hole ? 'buz deliği!<small>gölün başından devam</small>' : 'düştün!<small>bölümün başından devam</small>'; flashTimer = 2; }
    if (ev.type === 'caramel' && ev.car === session.me.id) { flashText = 'yapışkan karamel!'; flashTimer = 0.9; }
    if (ev.type === 'draft') { flashText = 'rüzgar koridoru!'; flashTimer = 0.9; }
    if (ev.type === 'startBoost') { flashText = 'süper kalkış!'; flashTimer = 1.0; }
    if (ev.type === 'blowup') view.shake(0.35);
    if (ev.type === 'big') { flashText = ''; flashTimer = 0; }
    if (ev.type === 'wall') view.shake(Math.min(0.6, ev.strength / 20));
    if (ev.type === 'bump') view.shake(Math.min(0.4, ev.strength / 30));
    if (ev.car === session.me.id) handleRaceEvent(ev);
  }
}

/* ===================== HUD ===================== */
let missileBeep = 0, bellTimer = 0, crossingWarned = false, gustTimer = 0;
// yakındaki fırtına; near: bölümün içinde 1, yaklaşırken artar
function nearStorm(kart) {
  const s = track.storm;
  if (!s) return null;
  const ahead = (s.from - kart.trackIdx + track.n) % track.n;
  const near = kart.trackIdx > s.from && kart.trackIdx < s.to ? 1 : clamp(1 - ahead / 90, 0, 1);
  if (!near) return null;
  return { ...stormAt(s, kart.startClock - goTime()), near };
}
// yakındaki kapanan geçit; near: ses yüksekliği, ahead: sürücünün önünde ve yakın
function nearCrossing(kart) {
  for (const c of track.crossings) {
    if (crossingAt(track.rail, c, kart.startClock - goTime()).state === 'clear') continue;
    const dx = kart.x - c.x, dz = kart.z - c.z, distance = Math.hypot(dx, dz);
    if (distance > 90) continue;
    const along = dx * c.tx + dz * c.tz;
    return { near: clamp(1.15 - distance / 90, 0.15, 1), ahead: along < -TRAPS.train.barrier.before && along > -60 };
  }
  return null;
}
const glitch = createGlitch(el('glitch'), el('c'));
const countdownEl = el('countdown');
const spdEl = el('spd'), barEl = el('bar'), barPctEl = el('barPct'), statusEl = el('status');

function updateHud(dt) {
  const kart = session.me.kart, race = session.me.race;
  setText(spdEl, String(Math.round(Math.abs(kart.speed) * 3.6)));
  spdEl.classList.toggle('boost', kart.boostExtra > 0.01);
  barEl.style.setProperty('--fill', kart.bar.toFixed(3));
  setText(barPctEl, Math.floor(kart.bar * 100) + '%');
  barEl.classList.toggle('ready', kart.bar >= F.bigThreshold);
  barEl.classList.toggle('active', kart.bigActive);
  barEl.classList.toggle('filling', kart.filling);

  // geri sayım
  const t = kart.startClock, go = goTime();
  let cd = '', cls = '';
  if (screen === 'game') {
    if (t < 0) { cd = session.arena && !session.world.football ? `TUR ${arenaMatch().round}` : 'HAZIR'; cls = 'small'; }
    else if (t < go) cd = String(3 - Math.floor(t / START.stepSec));
    else if (t < go + 0.8) { cd = 'GO!'; cls = 'go'; }
  }
  if (countdownEl.textContent !== cd) {
    countdownEl.textContent = cd;
    if (cd === 'GO!') audio.go(); else if (cd && cls !== 'small') audio.beep();
  }
  if (countdownEl.className !== cls) countdownEl.className = cls;

  flashTimer = Math.max(0, flashTimer - dt);
  if (pending) { updateHostButtons(); if (!resultsEl.hidden) updateResultButtons(); }   // onay süresi dolunca yazılar eski haline döner
  if (session.world.bomb) { updateBombFeel(dt); updateBombHud(); updateArenaMatch(); return; }
  if (session.world.sumo) { updateSumoFeel(dt); updateSumoHud(); updateArenaMatch(); return; }
  if (session.world.escape) { updateEscapeFeel(dt); updateEscapeHud(); updateArenaMatch(); return; }
  if (session.world.painting) { updatePaintFeel(dt); updatePaintHud(); updateArenaMatch(); return; }
  if (session.world.gold) { updateGoldFeel(dt); updateGoldHud(); updateArenaMatch(); return; }
  if (session.world.football) { updateFootballHud(); return; }
  if (session.arena) { updateArenaFeel(dt); updateArenaHud(); updateArenaMatch(); return; }
  const closing = screen === 'game' ? nearCrossing(kart) : null;
  if (closing) {
    if (!crossingWarned) audio.horn(closing.near);
    bellTimer -= dt;
    if (bellTimer <= 0) { audio.bell(closing.near); bellTimer = 0.38; }
  } else bellTimer = 0;
  crossingWarned = !!closing;
  const storm = screen === 'game' ? nearStorm(kart) : null;
  if (storm?.state === 'blow') {
    gustTimer -= dt;
    if (gustTimer <= 0) { audio.gust(storm.near * storm.strength); gustTimer = 0.28; }
  }
  // peşindeki güdümlü füze: yazı ve yaklaştıkça sıklaşan uyarı sesi
  const incoming = screen === 'game' && !session.spectator && session.world.items?.hazards.find(h => h.type === 'missile' && h.target === session.me.id);
  if (incoming) {
    missileBeep -= dt;
    if (missileBeep <= 0) { audio.warn(); missileBeep = clamp(Math.hypot(incoming.x - kart.x, incoming.z - kart.z) / 260, 0.09, 0.7); }
  } else missileBeep = 0;
  let html = '';
  if (screen !== 'game') html = '';
  else if (session.spectator && !pending) html = `<span style="color:#fff">İZLİYORSUN: ${esc(session.me.name)}</span><small>← → ile başka araca geç</small>`;
  else if (pending && askText(pending.action)) html = `<span style="color:var(--yellow)">${askText(pending.action)}</span>`;
  else if (incoming) html = '<span style="color:#ff3b6b">FÜZE GELİYOR!</span>';
  else if (kart.reverseTimer > 0) html = `<span style="color:#ff6ad5">KONTROLLER TERS!</span><small>${Math.ceil(kart.reverseTimer)}</small>`;
  else if (closing?.ahead && !(flashTimer > 0)) html = '<span style="color:#ffd23f">TREN GELİYOR!<small>bekle ya da rampadan uç</small></span>';
  else if (storm && storm.near > 0.4 && !(flashTimer > 0) && (storm.state === 'warn' || storm.strength > 0.05)) {
    html = `<span style="color:#ffb45a">${storm.state === 'warn' ? 'KUM FIRTINASI GELİYOR!' : 'KUM FIRTINASI!'}<small>rüzgar ${storm.dir > 0 ? 'sağa →' : '← sola'} itiyor</small></span>`;
  }
  else if (kart.bounceTimer > 0) html = `<span style="color:#7aa2ff">${kart.bounceWarn > 0 ? 'PİST ZIPLAYACAK!' : 'ZIPLAYAN PİST!'}</span>`;
  else if (isStalled(kart)) html = '<span style="color:#ff5a3c">MOTOR PATLADI</span>';
  else if (kart.bigActive) html = '<span style="color:var(--accent)">TURBO!</span>';
  else if (flashTimer > 0) html = `<span style="color:var(--blue)">${flashText}</span>`;
  else if (kart.drifting) {
    if (kart.driftHitWall) html = 'DRIFT<small>duvara çarptın — minik turbo yok</small>';
    else if (kart.driftTime >= F.miniMinTime) html = '<span style="color:var(--blue)">DRIFT</span><small>bırak → minik turbo</small>';
    else html = 'DRIFT';
  }
  glitch.update(screen === 'game' && !session.spectator ? kart.glitchTimer : 0, dt);
  if (statusEl.dataset.html !== html) { statusEl.dataset.html = html; statusEl.innerHTML = html; }

  // rüzgar koridoru dolumu
  const draft = kart.draftTimer > 0 ? kart.draftTimer / MECH.draft.duration : kart.draft / MECH.draft.fill;
  el('draftRow').classList.toggle('on', draft > 0.03);
  el('draftRow').classList.toggle('active', kart.draftTimer > 0);
  el('draftFill').style.width = Math.round(clamp(draft, 0, 1) * 100) + '%';

  // eşya yuvası
  const slot = el('itemSlot');
  slot.hidden = !session.world.items || !!session.spectator;
  const active = kart.hammerTimer > 0 ? 'hammer' : kart.item;
  setText(el('itemName'), active ? ITEMS[active].name : 'Eşya yok');
  setText(el('itemHint'), kart.hammerTimer > 0 ? 'rakibe yaklaş' : kart.item ? 'E ile kullan' : 'kutu topla');
  slot.style.setProperty('--item', active ? ITEMS[active].color : 'transparent');
  slot.classList.toggle('full', !!active);

  // yarış kutusu
  const place = session.order().indexOf(session.me) + 1;
  setText(el('posNo'), `${place}.`);
  setText(el('posTotal'), `/${session.world.cars.length}`);
  el('rank').dataset.place = place;
  setText(lapNoEl, `${race.lap}/${RACE.laps}`);
  const total = session.raceTime();
  const lapNow = race.phase === 'finished' ? race.lapTimes[race.lapTimes.length - 1] : total - race.lapStart;
  setText(lapTimeEl, fmtTime(lapNow));
  setText(totalTimeEl, fmtTime(total));
  setText(bestTimeEl, record === null ? '–' : fmtTime(record));
  if (!resultsEl.hidden) { updateStandingsTable(); updateCupResults(); }
}

// arenanın nabzı, "kıl payı" ve "son iki" anları
const NEAR_GAP = 3;                 // araç merkezi ize bu kadar yaklaşınca
let beatTimer = 0, beat = 0;
function updateArenaFeel(dt) {
  const { world, mine } = session;
  const left = world.cars.filter(c => !c.out).length;
  const live = screen === 'game' && !world.over && !session.ended && world.time > 0;
  if (live) {
    const tension = clamp(1 - (left - 2) / Math.max(1, world.cars.length - 2), 0, 1);
    beatTimer -= dt;
    if (beatTimer <= 0) { audio.pulse(beat++, tension); beatTimer = 0.34 - tension * 0.12; }
  } else { beatTimer = 0; beat = 0; }
  // daralma başladığı an bir kez sesle duyurulur
  const shrinking = live && world.time >= ARENA.shrinkAfter;
  if (shrinking && session.wasShrinking === false) { audio.shrink(); view.shake(0.4); }
  session.wasShrinking = shrinking;
  session.nearWait = Math.max(0, (session.nearWait || 0) - dt);
  if (live && mine && !mine.out) {
    const near = trailGap(world, mine) < NEAR_GAP;
    if (near && !session.wasNear && session.nearWait === 0) {
      audio.near(); view.shake(0.15);
      flashText = 'kıl payı!'; flashTimer = 0.7; session.nearWait = 1.2;
    }
    session.wasNear = near;
  }
  // üçten az araçla başlayan turda duyurulacak bir "son iki" yoktur
  if (live && left === 2 && world.cars.length > 2 && !session.duelShown?.has(world.cars)) {
    session.duelShown = new Set([world.cars]);
    session.duelTimer = 1.8; audio.lastTwo();
  }
  if (left > 2) session.duelShown = null;
  session.duelTimer = Math.max(0, (session.duelTimer || 0) - dt);
}
// arenada: kalan araç, süre ve elenme / kazanma yazıları
function updateArenaHud() {
  const { world, mine } = session;
  setText(el('leftNo'), String(world.cars.filter(c => !c.out).length));
  setText(el('leftTotal'), `/${world.cars.length} araç`);
  if (world.over) session.endedAt ??= world.time;       // süre, kazanan belli olunca durur
  const time = Math.floor(Math.max(0, session.endedAt ?? world.time));
  setText(el('arenaTime'), `${Math.floor(time / 60)}:${String(time % 60).padStart(2, '0')}`);
  // güç kutusu: eldeki güç ve etkin süreler
  const slot = el('itemSlot');
  slot.hidden = !mine;
  if (mine) {
    const power = mine.power ? POWERS[mine.power] : null;
    const active = mine.ghost > 0 ? ['Hayalet', POWERS.ghost.color, mine.ghost] : mine.giant > 0 ? ['Dev İz', POWERS.giant.color, mine.giant] : null;
    const shown = power ? [power.name, power.color] : active || (mine.shield > 0 ? ['Kalkan', POWERS.shield.color] : null);
    setText(el('itemName'), shown ? shown[0] : 'Güç yok');
    const left = Math.ceil(mine.shield), shield = left > 0 ? ` · kalkan ${left} sn` : '';
    setText(el('itemHint'), power ? 'E ile kullan' + shield : active ? `${Math.ceil(active[2])} sn` + shield : left > 0 ? `${left} sn · bir izden korur` : 'kutu topla');
    slot.style.setProperty('--item', shown ? shown[1] : 'transparent');
    slot.classList.toggle('full', !!shown);
  }
  const name = id => esc(world.cars[id].name);
  const cause = !mine?.out ? '' : mine.out.by === 'wall' ? 'duvara çarptın' : mine.out.by === mine.id ? 'kendi izine çarptın' : `${name(mine.out.by)} izine çarptın`;
  let html = '';
  if (screen !== 'game' || !resultsEl.hidden) html = '';
  else if (pending && askText(pending.action)) html = `<span style="color:var(--yellow)">${askText(pending.action)}</span>`;
  else if (!world.over && mine && !mine.out && world.time > ARENA.shrinkAfter - 3 && world.time < ARENA.shrinkAfter + 2.5) {
    html = world.time < ARENA.shrinkAfter ? `<span style="color:#ffd23f">ALAN DARALACAK<small>${Math.ceil(ARENA.shrinkAfter - world.time)}</small></span>`
      : '<span style="color:#ff3b6b">ALAN DARALIYOR!<small>ortaya doğru kaç</small></span>';
  }
  else if (world.over) {
    const title = world.winner === mine?.id ? '<span style="color:#ffd23f">TURU KAZANDIN!</span>'
      : world.winner === null ? 'BERABERE' : `<span style="color:${hex(world.cars[world.winner].color)}">${name(world.winner)} KAZANDI</span>`;
    html = `${title}${cause ? `<small>${cause}</small>` : ''}`;
  } else if (!mine || mine.out) {
    html = session.spectator
      ? `<span style="color:#fff">İZLİYORSUN: ${esc(session.me.name)}</span><small>${cause ? cause + ' · ' : ''}← → başka araç</small>`
      : `<span style="color:#ff5a3c">ELENDİN</span><small>${cause}</small>`;
  } else if (session.duelTimer > 0) html = '<span style="color:#ff6ad5">SON İKİ!</span>';
  else if (flashTimer > 0) html = `<span style="color:#6ff4ff">${flashText.toLocaleUpperCase('tr')}</span>`;
  else if (mine.kart.bigActive) html = '<span style="color:var(--accent)">TURBO!</span>';
  if (statusEl.dataset.html !== html) { statusEl.dataset.html = html; statusEl.innerHTML = html; }
  glitch.update(0, 0);
}

/* ---------- Bomba Parkı: olaylar, tik tak, yazılar ---------- */
// bombaya özgü olayları işler; işlediyse true
function handleBombEvent(ev) {
  const { world } = session, me = session.me, mine = ev.car === me.id;
  const near = ev.x !== undefined && Math.hypot(ev.x - me.kart.x, ev.z - me.kart.z);
  const close = range => ev.x === undefined ? 0 : clamp(1 - near / range, 0, 1);     // yakınlık: 1 dibinde, 0 uzakta
  if (ev.type === 'out') {
    view.outBurst(ev.car, world.cars[ev.car].color);
    audio.boom(mine ? 1 : 0.15 + 0.7 * close(70));
    if (mine) view.shake(1); else if (near < 25) view.shake(0.45);
    return true;
  }
  if (ev.type === 'boom') { view.powerBurst(ev.x, ev.z, '#ff8a1f', 1.15); return true; }
  if (ev.type === 'pass' || ev.type === 'bombNew') {
    view.powerBurst(ev.x, ev.z, '#ff2f55', 0.3);
    if (session.spectator) return true;
    if (mine) {
      if (ev.type === 'pass') audio.pass(true); else audio.bombDrop();
      view.shake(0.3);
      flashText = ev.type === 'pass' ? `${esc(world.cars[ev.from].name)} bombayı verdi!` : 'bomba sana düştü!'; flashTimer = 1.4;
    } else if (ev.from === me.id) { audio.pass(false); flashText = 'bombayı verdin! kaç'; flashTimer = 1.4; }
    return true;
  }
  if (ev.type === 'tunnelIn' || ev.type === 'tunnelOut') {
    view.powerBurst(ev.x, ev.z, ev.type === 'tunnelIn' ? '#b57bff' : '#ff8a1f', 0.25);
    if (mine && ev.type === 'tunnelIn') { audio.tunnelIn(); flashText = 'korku tüneli!'; flashTimer = 1.2; }
    if (mine && ev.type === 'tunnelOut') audio.tunnelOut();
    return true;
  }
  if (ev.type === 'boing') { if (mine || near < 20) audio.boing(mine ? 1 : 0.35); if (mine && ev.strength > 10) view.shake(0.2); return true; }
  if (ev.type === 'ramp') { if (mine) audio.hop(); return true; }
  if (ev.type === 'blasted') { if (mine) { view.shake(0.6); flashText = 'patlamaya yakalandın!'; flashTimer = 1.1; } return true; }
  if (ev.type === 'wallHit') { if (mine && ev.strength > 12) view.shake(0.15); return true; }
  return ev.type === 'land';
}
let tickTimer = 0, tickStep = 0, heartTimer = 0;
function updateBombFeel(dt) {
  const { world, mine } = session;
  const left = world.cars.filter(c => !c.out).length;
  const live = screen === 'game' && !world.over && !session.ended && world.time > 0;
  if (live) {
    const tension = clamp(1 - (left - 2) / Math.max(1, world.cars.length - 2), 0, 1);
    beatTimer -= dt;
    // lunapark müziği: araç azaldıkça biraz hızlanır
    if (beatTimer <= 0) { audio.carnival(beat++, tension); beatTimer = 0.2 - tension * 0.04; }
  } else { beatTimer = 0; beat = 0; }
  // bomba sendeyse tik tak ve fitil cızırtısı: süre azaldıkça sıklaşır, yükselir
  const bomb = live && mine && !session.spectator ? bombOf(world, mine) : null;
  const rest = bomb ? Math.max(0, bomb.explodeAt - world.time) : 0;
  audio.setFuse(bomb ? clamp(1 - rest / 15, 0.1, 1) : 0);
  if (bomb) {
    tickTimer -= dt;
    if (tickTimer <= 0) { audio.tick(rest, tickStep++); tickTimer = rest < 1 ? 0.08 : rest < 3 ? 0.14 : rest < 6 ? 0.25 : 0.45; }
  } else { tickTimer = 0; tickStep = 0; }
  // bombalı biri yaklaşınca kalp atışı: yaklaştıkça hızlanır
  let threat = Infinity;
  if (live && mine && !mine.out && !bomb && !session.spectator) for (const b of world.bombs) {
    const h = world.cars[b.holder];
    if (h.tunnel > 0) continue;
    threat = Math.min(threat, Math.hypot(h.kart.x - mine.kart.x, h.kart.z - mine.kart.z));
  }
  heartTimer -= dt;
  if (threat < 24 && heartTimer <= 0) { const near = 1 - threat / 24; audio.heartbeat(0.4 + 0.6 * near); heartTimer = 0.8 - near * 0.45; }
  if (live && left === 2 && world.cars.length > 2 && !session.duelShown?.has(world.cars)) {
    session.duelShown = new Set([world.cars]);
    session.duelTimer = 1.8; audio.lastTwo();
  }
  if (left > 2) session.duelShown = null;
  session.duelTimer = Math.max(0, (session.duelTimer || 0) - dt);
}
function updateBombHud() {
  const { world, mine } = session;
  setText(el('leftNo'), String(world.cars.filter(c => !c.out).length));
  setText(el('leftTotal'), `/${world.cars.length} araç`);
  if (world.over) session.endedAt ??= world.time;
  const time = Math.floor(Math.max(0, session.endedAt ?? world.time));
  setText(el('arenaTime'), `${Math.floor(time / 60)}:${String(time % 60).padStart(2, '0')}`);
  const bomb = mine && !mine.out ? bombOf(world, mine) : null, rest = bomb ? Math.max(0, bomb.explodeAt - world.time) : 0;
  const slot = el('itemSlot');
  slot.hidden = !bomb;
  if (bomb) {
    setText(el('itemName'), 'BOMBA');
    setText(el('itemHint'), `${Math.ceil(rest)} sn · birine çarp`);
    slot.style.setProperty('--item', '#ff2f55');
    slot.classList.add('full');
  }
  // en yakın bombalı (kendisi değilse)
  let threat = Infinity;
  if (mine && !mine.out && !bomb) for (const b of world.bombs) {
    const h = world.cars[b.holder].kart;
    threat = Math.min(threat, Math.hypot(h.x - mine.kart.x, h.z - mine.kart.z));
  }
  const name = id => esc(world.cars[id].name);
  const cause = mine?.out ? 'bomba sende patladı' : '';
  let html = '';
  if (screen !== 'game' || !resultsEl.hidden) html = '';
  else if (pending && askText(pending.action)) html = `<span style="color:var(--yellow)">${askText(pending.action)}</span>`;
  else if (world.over) {
    const title = world.winner === mine?.id ? '<span style="color:#ffd23f">TURU KAZANDIN!</span>'
      : world.winner === null ? 'BERABERE' : `<span style="color:${hex(world.cars[world.winner].color)}">${name(world.winner)} KAZANDI</span>`;
    html = `${title}${cause ? `<small>${cause}</small>` : ''}`;
  } else if (!mine || mine.out) {
    html = session.spectator
      ? `<span style="color:#fff">İZLİYORSUN: ${esc(session.me.name)}</span><small>${cause ? cause + ' · ' : ''}← → başka araç</small>`
      : `<span style="color:#ff5a3c">ELENDİN</span><small>${cause}</small>`;
  } else if (bomb) html = `<span style="color:#ff3b5c">BOMBA SENDE! ${Math.ceil(rest)}</span><small>${flashTimer > 0 ? flashText : 'birine çarp, bomba ona geçsin'}</small>`;
  else if (session.duelTimer > 0) html = '<span style="color:#ff6ad5">SON İKİ!</span>';
  else if (flashTimer > 0) html = `<span style="color:#6ff4ff">${flashText.toLocaleUpperCase('tr')}</span>`;
  else if (threat < 20) html = '<span style="color:#ffb45a">BOMBA YAKIN!</span><small>kaç</small>';
  else if (mine.kart.bigActive) html = '<span style="color:var(--accent)">TURBO!</span>';
  if (statusEl.dataset.html !== html) { statusEl.dataset.html = html; statusEl.innerHTML = html; }
  glitch.update(0, 0);
}

/* ---------- Sumo: olaylar, kenar uyarısı, yazılar ---------- */
// sumoya özgü olayları işler; işlediyse true
function handleSumoEvent(ev) {
  const { world } = session, me = session.me, mine = ev.car === me.id, mineBy = ev.other === me.id || ev.by === me.id;
  if (ev.type === 'ram') {
    const near = Math.hypot(ev.x - me.kart.x, ev.z - me.kart.z);
    view.powerBurst(ev.x, ev.z, ev.turbo ? '#ff8a1f' : '#ffffff', ev.turbo ? 0.4 : 0.2);
    audio.ram(ev.strength, ev.turbo, mine || mineBy ? 1 : clamp(1 - near / 45, 0, 0.5));
    if (mine) view.shake(clamp(ev.strength / 40, 0.15, 0.8));
    if (session.spectator) return true;
    if (mine && ev.strength > 14) { flashText = `${esc(world.cars[ev.other].name)} seni itti!`; flashTimer = 1.0; }
    else if (mineBy && ev.strength > 14) { flashText = ev.turbo ? 'turbo darbesi!' : 'güzel itiş!'; flashTimer = 0.9; }
    return true;
  }
  if (ev.type === 'drop') {
    if (mine) view.shake(0.5);
    if (mine || Math.hypot(ev.x - me.kart.x, ev.z - me.kart.z) < 60) audio.fallWhistle(mine);
    if (!session.spectator && ev.by === me.id && !mine) { flashText = `${esc(world.cars[ev.car].name)} düştü!`; flashTimer = 1.3; }
    return true;
  }
  if (ev.type === 'out') { audio.poof(mine); return true; }   // araç bulutların arasında kaybolur (patlama sütunu yok)
  return false;
}
function updateSumoFeel(dt) {
  const { world, mine } = session;
  const left = world.cars.filter(sumoStanding).length;
  const live = screen === 'game' && !world.over && !session.ended && world.time > 0;
  if (live) {
    const tension = clamp(1 - (left - 2) / Math.max(1, world.cars.length - 2), 0, 1);
    beatTimer -= dt;
    // davul ritmi: araç azaldıkça hızlanır
    if (beatTimer <= 0) { audio.drums(beat++, tension); beatTimer = 0.19 - tension * 0.035; }
  } else { beatTimer = 0; beat = 0; }
  const shrinking = live && world.time >= SUMO.shrinkAfter;
  if (shrinking && session.wasShrinking === false) { audio.gong(0.8); view.shake(0.3); }
  session.wasShrinking = shrinking;
  // halka kopmadan önce çatırtı, koparken gürleme
  const radius = sumoRadiusAt(world.time), soon = sumoRadiusAt(world.time + 1.6);
  if (live && soon < radius && session.creaked !== soon) { session.creaked = soon; audio.creak(); }
  if (live && session.sumoRadius !== undefined && radius < session.sumoRadius) { audio.crumble(); view.shake(0.25); }
  session.sumoRadius = radius;
  if (live && left === 2 && world.cars.length > 2 && !session.duelShown?.has(world.cars)) {
    session.duelShown = new Set([world.cars]);
    session.duelTimer = 1.8; audio.gong(1);
  }
  if (left > 2) session.duelShown = null;
  session.duelTimer = Math.max(0, (session.duelTimer || 0) - dt);
  // kenarda araç hafifçe sarsılır
  if (live && mine && sumoStanding(mine) && !session.spectator) {
    const room = sumoRadiusAt(world.time + 1.2) - Math.hypot(mine.kart.x, mine.kart.z);
    if (room < SUMO.edgeWarn && Math.abs(mine.kart.speed) > 3) view.shake(0.04 + 0.06 * (1 - room / SUMO.edgeWarn));
    session.edgeTimer = Math.max(0, (session.edgeTimer || 0) - dt);
    if (room < SUMO.edgeWarn && session.edgeTimer === 0) { audio.edge(); session.edgeTimer = 0.45; }
  }
}
function updateSumoHud() {
  const { world, mine } = session;
  setText(el('leftNo'), String(world.cars.filter(sumoStanding).length));
  setText(el('leftTotal'), `/${world.cars.length} araç`);
  if (world.over) session.endedAt ??= world.time;
  const time = Math.floor(Math.max(0, session.endedAt ?? world.time));
  setText(el('arenaTime'), `${Math.floor(time / 60)}:${String(time % 60).padStart(2, '0')}`);
  el('itemSlot').hidden = true;
  const name = id => esc(world.cars[id].name);
  const gone = mine && (mine.out || mine.fall > 0);
  const by = mine?.out?.by ?? mine?.pushedBy;
  const cause = !gone ? '' : typeof by === 'number' ? `${name(by)} seni düşürdü` : 'platformdan düştün';
  const room = mine && !gone ? sumoRadiusAt(world.time + 1.2) - Math.hypot(mine.kart.x, mine.kart.z) : Infinity;   // kopacak halkada da uyarır
  let html = '';
  if (screen !== 'game' || !resultsEl.hidden) html = '';
  else if (pending && askText(pending.action)) html = `<span style="color:var(--yellow)">${askText(pending.action)}</span>`;
  else if (world.over) {
    const title = world.winner === mine?.id ? '<span style="color:#ffd23f">TURU KAZANDIN!</span>'
      : world.winner === null ? 'BERABERE' : `<span style="color:${hex(world.cars[world.winner].color)}">${name(world.winner)} KAZANDI</span>`;
    html = `${title}${cause ? `<small>${cause}</small>` : ''}`;
  } else if (!mine || gone) {
    html = session.spectator
      ? `<span style="color:#fff">İZLİYORSUN: ${esc(session.me.name)}</span><small>${cause ? cause + ' · ' : ''}← → başka araç</small>`
      : `<span style="color:#ff5a3c">${mine?.fall > 0 ? 'DÜŞÜYORSUN!' : 'ELENDİN'}</span><small>${cause}</small>`;
  } else if (world.time > SUMO.shrinkAfter - 3 && world.time < SUMO.shrinkAfter + 2.5) {
    html = world.time < SUMO.shrinkAfter ? `<span style="color:#ffd23f">PLATFORM KÜÇÜLECEK<small>${Math.ceil(SUMO.shrinkAfter - world.time)}</small></span>`
      : '<span style="color:#ff3b6b">PLATFORM KÜÇÜLÜYOR!<small>ortaya yakın dur</small></span>';
  }
  else if (room < SUMO.edgeWarn) html = '<span style="color:#ff5a3c">KENARDASIN!</span><small>ortaya dön</small>';
  else if (session.duelTimer > 0) html = '<span style="color:#ff6ad5">SON İKİ!</span>';
  else if (flashTimer > 0) html = `<span style="color:#6ff4ff">${flashText.toLocaleUpperCase('tr')}</span>`;
  else if (mine.kart.bigActive) html = '<span style="color:var(--accent)">TURBO!</span><small>çarp!</small>';
  if (statusEl.dataset.html !== html) { statusEl.dataset.html = html; statusEl.innerHTML = html; }
  glitch.update(0, 0);
}

/* ---------- Kaçış: olaylar, lav uyarısı, yazılar ---------- */
function handleEscapeEvent(ev) {
  const { world } = session, me = session.me, mine = ev.car === me.id;
  if (ev.type === 'startBoost') return true;                          // bu modda start turbosu yok, yazısı da çıkmaz
  if (ev.type === 'out') {
    view.powerBurst(ev.x, ev.z, '#ff6a1a', 0.7);
    const near = Math.hypot(ev.x - me.kart.x, ev.z - me.kart.z);
    audio.sizzle(mine ? 1 : clamp(1 - near / 60, 0, 0.5));
    if (mine) view.shake(0.9);
    return true;
  }
  if (ev.type === 'smash') {
    view.powerBurst(ev.x, ev.z, ev.kind === 'ball' ? '#b9b0c8' : '#ffb45a', 0.3);
    const near = Math.hypot(ev.x - me.kart.x, ev.z - me.kart.z);
    audio.smash(ev.kind, mine ? 1 : clamp(1 - near / 40, 0, 0.4));
    if (mine && !session.spectator) { view.shake(0.6); flashText = ev.kind === 'ball' ? 'sarkaç çarptı!' : 'varil çarptı!'; flashTimer = 1.1; }
    return true;
  }
  if (ev.type === 'wallHit') {
    if (mine) { audio.onEvent({ type: 'wall', strength: ev.strength }, true); if (ev.strength > 10) view.shake(Math.min(0.5, ev.strength / 30)); }
    return true;
  }
  return false;
}
function escapeGap(car) { return car.kart.z - session.world.lava; }
function updateEscapeFeel(dt) {
  const { world, mine } = session;
  const left = world.cars.filter(c => !c.out).length;
  const live = screen === 'game' && !world.over && !session.ended && world.time > 0;
  // lav yaklaştıkça hızlanan nabız
  const gap = mine && !mine.out ? escapeGap(mine) : 60;
  if (live) {
    const tension = clamp(1 - (gap - 6) / 40, 0, 1);
    beatTimer -= dt;
    if (beatTimer <= 0) { audio.chase(beat++, tension); beatTimer = 0.15 - tension * 0.04; }
  } else { beatTimer = 0; beat = 0; }
  // arkadaki lavın gürlemesi: izlenen araca uzaklığa göre
  const heard = live && session.me && !session.me.out ? clamp(1 - (escapeGap(session.me) - 3) / 45, 0, 1) : 0;
  audio.setLava(heard);
  if (live && mine && !mine.out && !session.spectator && gap < 10) view.shake(0.05 + 0.08 * (1 - gap / 10));
  const glow = screen === 'game' && !world.over && session.me && !session.me.out ? clamp(1 - (escapeGap(session.me) - 4) / 20, 0, 1) : 0;
  lavaGlow.style.opacity = (glow * (0.85 + 0.15 * Math.sin(performance.now() / 120))).toFixed(3);
  if (live && left === 2 && world.cars.length > 2 && !session.duelShown?.has(world.cars)) {
    session.duelShown = new Set([world.cars]);
    session.duelTimer = 1.8; audio.lastTwo();
  }
  if (left > 2) session.duelShown = null;
  session.duelTimer = Math.max(0, (session.duelTimer || 0) - dt);
}
function updateEscapeHud() {
  const { world, mine } = session;
  setText(el('leftNo'), String(world.cars.filter(c => !c.out).length));
  setText(el('leftTotal'), `/${world.cars.length} araç`);
  if (world.over) session.endedAt ??= world.time;
  const time = Math.floor(Math.max(0, session.endedAt ?? world.time));
  setText(el('arenaTime'), `${Math.floor(time / 60)}:${String(time % 60).padStart(2, '0')}`);
  // eşya kutusunda: gidilen yol ve lavın uzaklığı
  const watched = session.me, gap = escapeGap(watched);
  const slot = el('itemSlot');
  slot.hidden = screen !== 'game';
  setText(el('itemName'), `${Math.max(0, Math.round(watched.best))} m`);
  setText(el('itemHint'), watched.out ? 'lav yakaladı' : `lav ${Math.max(0, Math.round(gap))} m geride`);
  slot.style.setProperty('--item', watched.out || gap < ESCAPE.warn ? '#ff3b1f' : gap < 30 ? '#ffb02e' : '#3fd07a');
  slot.classList.add('full');
  let html = '';
  if (screen !== 'game' || !resultsEl.hidden) html = '';
  else if (pending && askText(pending.action)) html = `<span style="color:var(--yellow)">${askText(pending.action)}</span>`;
  else if (world.over) {
    const name = id => esc(world.cars[id].name);
    html = world.winner === mine?.id ? '<span style="color:#ffd23f">TURU KAZANDIN!</span>'
      : world.winner === null ? 'BERABERE' : `<span style="color:${hex(world.cars[world.winner].color)}">${name(world.winner)} KAZANDI</span>`;
  } else if (!mine || mine.out) {
    html = session.spectator
      ? `<span style="color:#fff">İZLİYORSUN: ${esc(session.me.name)}</span><small>lav yakaladı · ← → başka araç</small>`
      : '<span style="color:#ff5a3c">LAV YAKALADI!</span><small>elendin</small>';
  } else if (world.time < 3) html = '<span style="color:#ff8a3d">KAÇ!</span><small>arkandan lav geliyor</small>';
  else if (gap < ESCAPE.warn) html = '<span style="color:#ff3b1f">LAV YAKLAŞIYOR!</span><small>gaz!</small>';
  else if (session.duelTimer > 0) html = '<span style="color:#ff6ad5">SON İKİ!</span>';
  else if (flashTimer > 0) html = `<span style="color:#6ff4ff">${flashText.toLocaleUpperCase('tr')}</span>`;
  if (statusEl.dataset.html !== html) { statusEl.dataset.html = html; statusEl.innerHTML = html; }
  glitch.update(0, 0);
}

/* ---------- Boya Meydanı: olaylar, süre, yazılar ---------- */
function handlePaintEvent(ev) {
  const me = session.me, mine = ev.car === me.id;
  if (ev.type === 'startBoost') return true;                          // bu modda start turbosu yok
  if (ev.type === 'box' || ev.type === 'power') {
    const power = PAINT_POWERS[ev.power], color = ev.type === 'power' ? hex(session.world.cars[ev.car].color) : power.color;
    view.powerBurst(ev.x, ev.z, color, ev.type === 'power' && ev.power !== 'wide' ? 0.9 : 0.35);
    if (ev.type === 'box') audio.onEvent(ev, mine);
    else audio.paintPower(ev.power, mine ? 1 : clamp(1 - Math.hypot(ev.x - me.kart.x, ev.z - me.kart.z) / 50, 0, 0.6));
    if (ev.type === 'power' && ev.power !== 'wide' && mine) view.shake(0.3);
    if (ev.car === session.mine?.id) { flashText = power.name; flashTimer = 1.2; }
    return true;
  }
  if (ev.type === 'wallHit') {
    if (mine) { audio.onEvent({ type: 'wall', strength: ev.strength }, true); if (ev.strength > 10) view.shake(Math.min(0.5, ev.strength / 30)); }
    return true;
  }
  return false;
}
let plopTimer = 0, plopStep = 0, lostTimer = 0;
function updatePaintFeel(dt) {
  const { world } = session, me = session.me;
  const live = screen === 'game' && !world.over && !session.ended && world.time > 0;
  // atölye müziği: son saniyelerde biraz hızlanır
  const tension = clamp(1 - (PAINT.time - world.time) / 15, 0, 1);
  if (live) {
    beatTimer -= dt;
    if (beatTimer <= 0) { audio.atelier(beat++, tension); beatTimer = 0.17 - tension * 0.035; }
  } else { beatTimer = 0; beat = 0; }
  // kendi karolarındaki değişim: boyayınca plop, karon alınınca fışş (yeni turda sayaç sıfırlanır)
  const empty = world.counts.reduce((a, b) => a - b, world.paint.length);
  const mine = world.counts[me.id];
  if (session.paintOf !== world.paint) { session.paintOf = world.paint; session.paintMine = mine; session.paintEmpty = empty; }
  const gain = mine - session.paintMine, fresh = session.paintEmpty - empty;
  plopTimer = Math.max(0, plopTimer - dt); lostTimer = Math.max(0, lostTimer - dt);
  if (live && gain > 0 && plopTimer === 0) { audio.plop(fresh < gain, plopStep++); plopTimer = 0.11; }
  if (live && gain < 0 && lostTimer === 0) { audio.lost(); lostTimer = 0.4; }
  session.paintMine = mine; session.paintEmpty = empty;
  // son 10 saniye: her saniye tık; süre bitince düdük
  const rest = Math.ceil(PAINT.time - world.time);
  if (live && rest <= PAINT.warn && rest !== session.paintTick) { session.paintTick = rest; audio.countTick(rest); if (rest <= 3) view.shake(0.12); }
  if (world.over && !session.whistled && screen === 'game') { session.whistled = world.paint; audio.whistle(); }
  if (!world.over) session.whistled = null;
}
const paintBar = el('paintBar');
// sıralama: çok boyayan önde
const paintOrder = world => [...world.cars].sort((a, b) => world.counts[b.id] - world.counts[a.id] || a.id - b.id);
function updatePaintHud() {
  const { world, mine } = session, watched = session.me;
  const rank = paintOrder(world).indexOf(watched) + 1;
  setText(el('leftNo'), String(rank));
  setText(el('leftTotal'), `/${world.cars.length} sıra`);
  const rest = Math.ceil(Math.max(0, PAINT.time - Math.max(0, world.time)));
  setText(el('arenaTime'), `${Math.floor(rest / 60)}:${String(rest % 60).padStart(2, '0')}`);
  // üstte herkesin payı: renk renk dizili çubuk (çok boyayan solda), boş kalan krem
  const cells = world.paint.length;
  const bar = paintOrder(world).filter(c => world.counts[c.id] > 0).map(c =>
    `<i class="${c === watched ? 'me' : ''}" style="width:${(world.counts[c.id] / cells * 100).toFixed(2)}%;background:${hex(c.color)}"></i>`).join('');
  const hurry = !world.over && world.time > PAINT.time - PAINT.warn;
  if (paintBar.dataset.html !== bar) { paintBar.dataset.html = bar; paintBar.innerHTML = bar; }
  paintBar.classList.toggle('hurry', hurry);
  const slot = el('itemSlot');
  slot.hidden = screen !== 'game';
  const power = watched.power ? PAINT_POWERS[watched.power] : null;
  setText(el('itemName'), power ? power.name : watched.wide > 0 ? 'Geniş Fırça' : `%${Math.round(shareOf(world, watched.id) * 100)}`);
  setText(el('itemHint'), power ? 'E ile kullan' : watched.wide > 0 ? `${Math.ceil(watched.wide)} sn` : 'boyadığın yer · kutu topla');
  slot.style.setProperty('--item', power ? power.color : watched.wide > 0 ? PAINT_POWERS.wide.color : hex(watched.color));
  slot.classList.add('full');
  let html = '';
  if (screen !== 'game' || !resultsEl.hidden) html = '';
  else if (pending && askText(pending.action)) html = `<span style="color:var(--yellow)">${askText(pending.action)}</span>`;
  else if (world.over) {
    const name = id => esc(world.cars[id].name);
    html = world.winner === mine?.id ? '<span style="color:#ffd23f">TURU KAZANDIN!</span>'
      : world.winner === null ? 'BERABERE' : `<span style="color:${hex(world.cars[world.winner].color)}">${name(world.winner)} KAZANDI</span>`;
  } else if (session.spectator) html = `<span style="color:#fff">İZLİYORSUN: ${esc(watched.name)}</span><small>← → başka araç</small>`;
  else if (world.time > 0 && world.time < 2.5) html = '<span style="color:#ffd23f">BOYA!</span><small>karelerin üstünden geç</small>';
  else if (world.time > PAINT.time - PAINT.warn && world.time < PAINT.time) html = `<span style="color:#ff5ac8">SON ${rest} SANİYE!</span>`;
  else if (flashTimer > 0) html = `<span style="color:#6ff4ff">${flashText.toLocaleUpperCase('tr')}</span>`;
  if (statusEl.dataset.html !== html) { statusEl.dataset.html = html; statusEl.innerHTML = html; }
  glitch.update(0, 0);
}
// küçük harita: boyalı karolar ve kutular
const paintMini = document.createElement('canvas');
paintMini.width = paintMini.height = PAINT.cells;
function drawPaintMap() {
  const world = session.world, g = paintMini.getContext('2d'), image = g.createImageData(PAINT.cells, PAINT.cells);
  for (let i = 0; i < world.paint.length; i++) {
    const owner = world.paint[i], c = owner < 0 ? 0xefe6d4 : world.cars[owner].color;
    image.data[i * 4] = c >> 16; image.data[i * 4 + 1] = (c >> 8) & 255; image.data[i * 4 + 2] = c & 255; image.data[i * 4 + 3] = 255;
  }
  g.putImageData(image, 0, 0);
  const size = 2 * PAINT_HALF * mapView.k;
  mapCtx.save();
  mapCtx.imageSmoothingEnabled = false;
  mapCtx.drawImage(paintMini, mapView.ox - size / 2, mapView.oz - size / 2, size, size);
  mapCtx.strokeStyle = '#ffffff'; mapCtx.lineWidth = 3; mapCtx.strokeRect(mapView.ox - size / 2, mapView.oz - size / 2, size, size);
  for (const box of world.boxes) {
    const x = mapView.ox + box.x * mapView.k, y = mapView.oz + box.z * mapView.k;
    mapCtx.fillStyle = '#ffd23f'; mapCtx.strokeStyle = '#1b1f3a'; mapCtx.lineWidth = 2.5;
    mapCtx.fillRect(x - 6, y - 6, 12, 12); mapCtx.strokeRect(x - 6, y - 6, 12, 12);
  }
  const me = session.me;
  mapCtx.beginPath(); mapCtx.arc(mapView.ox + me.kart.x * mapView.k, mapView.oz + me.kart.z * mapView.k, 17 + 2 * Math.sin(performance.now() / 160), 0, Math.PI * 2);
  mapCtx.strokeStyle = '#ffffff'; mapCtx.lineWidth = 3; mapCtx.stroke();
  mapCtx.restore();
}

/* ---------- Altın Avı: olaylar, süre, yazılar ---------- */
function handleGoldEvent(ev) {
  const { world } = session, me = session.me, mine = ev.car === me.id;
  const near = ev.x === undefined ? Infinity : Math.hypot(ev.x - me.kart.x, ev.z - me.kart.z);
  if (ev.type === 'coin') {
    if (!mine) return true;
    const now = performance.now() / 1000;
    session.coinCombo = now - (session.coinAt || 0) < 0.8 ? (session.coinCombo || 0) + 1 : 0;
    session.coinAt = now;
    audio.coin(session.coinCombo, ev.v > 1);
    return true;
  }
  if (ev.type === 'rob') {
    view.powerBurst(ev.x, ev.z, '#ffc928', 0.5 + Math.min(0.6, ev.amount / 30));
    audio.spill(ev.amount, mine || ev.other === me.id ? 1 : clamp(1 - near / 50, 0, 0.5));
    if (ev.other === me.id) audio.snatch();
    if (session.spectator) return true;
    if (mine) { view.shake(0.6); flashText = `soyuldun! -${ev.amount}<small>${esc(world.cars[ev.other].name)} çarptı</small>`; flashTimer = 1.6; }
    else if (ev.other === me.id) { view.shake(0.25); flashText = `soydun! ${ev.amount} altın saçıldı<small>kap onları</small>`; flashTimer = 1.4; }
    return true;
  }
  if (ev.type === 'bank') {
    view.powerBurst(ev.x, ev.z, hex(world.cars[ev.car].color), 0.4);
    if (mine) { audio.bank(ev.amount); flashText = `+${ev.amount} kasada`; flashTimer = 1.3; }
    return true;
  }
  if (ev.type === 'rain') { audio.goldRain(); flashText = 'altın yağmuru!<small>ortaya koş</small>'; flashTimer = 2; view.shake(0.2); return true; }
  if (ev.type === 'wallHit') {
    if (mine) { audio.onEvent({ type: 'wall', strength: ev.strength }, true); if (ev.strength > 10) view.shake(Math.min(0.5, ev.strength / 30)); }
    return true;
  }
  return false;
}
function updateGoldFeel(dt) {
  const { world } = session;
  const live = screen === 'game' && !world.over && !session.ended && world.time > 0;
  const tension = clamp(1 - (GOLD.time - world.time) / GOLD.warn, 0, 1);
  if (live) {
    beatTimer -= dt;
    if (beatTimer <= 0) { audio.mine(beat++, tension); beatTimer = 0.17 - tension * 0.035; }
  } else { beatTimer = 0; beat = 0; }
  // yüklüyken giderken şıngırtı
  const me = session.me, load = clamp(me.carried / 25, 0, 1);
  session.jingleTimer = Math.max(0, (session.jingleTimer || 0) - dt);
  if (live && me.carried > 0 && Math.abs(me.kart.speed) > 6 && session.jingleTimer === 0) { audio.jingle(load); session.jingleTimer = 0.38 - load * 0.18; }
  // yüklüyken üstüne hızla gelen rakip: kalp atışı ve uyarı
  session.goldThreat = null;
  if (live && session.mine && me === session.mine && me.carried >= 5 && me.guard <= world.time) {
    let best = 22;
    for (const o of world.cars) {
      if (o === me) continue;
      const dx = me.kart.x - o.kart.x, dz = me.kart.z - o.kart.z, d = Math.hypot(dx, dz);
      const toward = (Math.sin(o.kart.moveDir) * dx + Math.cos(o.kart.moveDir) * dz) / (d || 1) * o.kart.speed;
      if (d < best && toward > 10) { best = d; session.goldThreat = o; }
    }
    heartTimer -= dt;
    if (session.goldThreat && heartTimer <= 0) { const near = 1 - best / 22; audio.heartbeat(0.4 + 0.6 * near); heartTimer = 0.7 - near * 0.4; }
  }
  const rest = Math.ceil(GOLD.time - world.time);
  if (live && rest <= 10 && rest !== session.goldTick) { session.goldTick = rest; audio.countTick(rest); }
  if (world.over && !session.whistled && screen === 'game') { session.whistled = world.coins; audio.whistle(); }
  if (!world.over) session.whistled = null;
}
const goldOrder = world => [...world.cars].sort((a, b) => b.banked - a.banked || a.id - b.id);
function updateGoldHud() {
  const { world, mine } = session, watched = session.me;
  setText(el('leftNo'), String(goldOrder(world).indexOf(watched) + 1));
  setText(el('leftTotal'), `/${world.cars.length} sıra`);
  const rest = Math.ceil(Math.max(0, GOLD.time - Math.max(0, world.time)));
  setText(el('arenaTime'), `${Math.floor(rest / 60)}:${String(rest % 60).padStart(2, '0')}`);
  // üstte kasaların payı (kasaya konmuş bütün altına göre); boşken düz krem
  const total = world.cars.reduce((a, c) => a + c.banked, 0);
  const bar = total ? goldOrder(world).filter(c => c.banked > 0).map(c =>
    `<i class="${c === watched ? 'me' : ''}" style="width:${(c.banked / total * 100).toFixed(2)}%;background:${hex(c.color)}"></i>`).join('') : '';
  if (paintBar.dataset.html !== bar) { paintBar.dataset.html = bar; paintBar.innerHTML = bar; }
  paintBar.classList.toggle('hurry', !world.over && world.time > GOLD.time - 10);
  const slot = el('itemSlot');
  slot.hidden = screen !== 'game';
  setText(el('itemName'), `${watched.carried} elde`);
  setText(el('itemHint'), `kasada ${watched.banked}${watched.carried ? ' · kasaya götür' : ' · altın topla'}`);
  slot.style.setProperty('--item', watched.carried >= 12 ? '#ff8a1f' : '#ffc928');
  slot.classList.add('full');
  let html = '';
  if (screen !== 'game' || !resultsEl.hidden) html = '';
  else if (pending && askText(pending.action)) html = `<span style="color:var(--yellow)">${askText(pending.action)}</span>`;
  else if (world.over) {
    const name = id => esc(world.cars[id].name);
    html = world.winner === mine?.id ? '<span style="color:#ffd23f">TURU KAZANDIN!</span>'
      : world.winner === null ? 'BERABERE' : `<span style="color:${hex(world.cars[world.winner].color)}">${name(world.winner)} KAZANDI</span>`;
  } else if (session.spectator) html = `<span style="color:#fff">İZLİYORSUN: ${esc(watched.name)}</span><small>← → başka araç</small>`;
  else if (flashTimer > 0) html = `<span style="color:#ffd23f">${flashText.toLocaleUpperCase('tr')}</span>`;
  else if (world.time > 0 && world.time < 2.5) html = '<span style="color:#ffc928">ALTINLARI TOPLA!</span><small>kendi kasana götür</small>';
  else if (world.time > GOLD.time - 10 && watched.carried > 0) html = `<span style="color:#ff5a3c">SON ${rest} SANİYE!</span><small>elindekini kasaya yetiştir</small>`;
  else if (world.time > GOLD.time - 10) html = `<span style="color:#ff5a3c">SON ${rest} SANİYE!</span>`;
  else if (session.goldThreat) html = `<span style="color:#ff5a3c">DİKKAT!</span><small>${esc(session.goldThreat.name)} üstüne geliyor</small>`;
  else if (watched.carried >= 12) html = '<span style="color:#ff8a1f">KASAYA GÖTÜR!</span><small>ağırlaştın, soyulabilirsin</small>';
  else if (mine?.kart.bigActive) html = '<span style="color:var(--accent)">TURBO!</span>';
  if (statusEl.dataset.html !== html) { statusEl.dataset.html = html; statusEl.innerHTML = html; }
  glitch.update(0, 0);
}
// küçük harita: saha, kasalar, altınlar
function drawGoldMap() {
  const world = session.world, k = mapView.k, X = x => mapView.ox + x * k, Y = z => mapView.oz + z * k, size = 2 * GOLD.half * k;
  mapCtx.save();
  mapCtx.fillStyle = '#5a4434'; mapCtx.fillRect(X(-GOLD.half), Y(-GOLD.half), size, size);
  mapCtx.strokeStyle = '#ffffff'; mapCtx.lineWidth = 3; mapCtx.strokeRect(X(-GOLD.half), Y(-GOLD.half), size, size);
  world.cars.forEach(car => {
    const v = vaultOf(world, car);
    mapCtx.beginPath(); mapCtx.arc(X(v.x), Y(v.z), GOLD.vault * k, 0, Math.PI * 2);
    mapCtx.fillStyle = hex(car.color); mapCtx.globalAlpha = 0.55; mapCtx.fill(); mapCtx.globalAlpha = 1;
    mapCtx.strokeStyle = car === session.me ? '#ffffff' : '#1b1f3a'; mapCtx.lineWidth = car === session.me ? 3 : 1.5; mapCtx.stroke();
  });
  mapCtx.fillStyle = '#ffd23f';
  for (const c of world.coins) { mapCtx.beginPath(); mapCtx.arc(X(c.x), Y(c.z), c.v > 1 ? 4.5 : 2.5, 0, Math.PI * 2); mapCtx.fill(); }
  // altın taşıyanların çevresinde yük kadar halka
  for (const car of world.cars) if (car.carried > 0) {
    mapCtx.beginPath(); mapCtx.arc(X(car.kart.x), Y(car.kart.z), 10 + Math.min(12, car.carried * 0.6), 0, Math.PI * 2);
    mapCtx.strokeStyle = '#ffc928'; mapCtx.lineWidth = 2.5; mapCtx.stroke();
  }
  const me = session.me;
  mapCtx.beginPath(); mapCtx.arc(X(me.kart.x), Y(me.kart.z), 17 + 2 * Math.sin(performance.now() / 160), 0, Math.PI * 2);
  mapCtx.strokeStyle = '#ffffff'; mapCtx.lineWidth = 3; mapCtx.stroke();
  mapCtx.restore();
}

/* ===================== Araba Futbolu ===================== */
const FOOTBALL_HELP = 'Topu karşı kaleye sok · W gaz · S fren · A D / ← → dönüş · Space drift · E zıpla · Shift turbo · Q geriye bak · F topa kilitlen · R baştan · M ses · H panel · Esc menü';
function handleFootballEvent(ev) {
  const mine = ev.car === session.me.id, k = session.me.kart;
  // uzaktaki sesler kısık
  const near = ev.x === undefined ? 1 : clamp(1 - Math.hypot(ev.x - k.x, ev.z - k.z) / 90, 0, 1);
  if (ev.type === 'kick') {
    audio.kickBall(ev.strength, mine ? 1 : near);
    if (mine && ev.strength > 12) view.shake(Math.min(0.45, ev.strength / 60));
    if (ev.turbo) view.powerBurst(ev.x, ev.z, '#ffe14a', 0.3);
    return true;
  }
  if (ev.type === 'bounce') { const b = session.world.ball; audio.ballBounce(ev.strength, clamp(1 - Math.hypot(b.x - k.x, b.z - k.z) / 90, 0, 1)); return true; }
  if (ev.type === 'wallHit') { if (mine) audio.onEvent({ type: 'wall', strength: ev.strength }, true); return true; }
  if (ev.type === 'jump') { if (mine) audio.carJump(); return true; }
  if (ev.type === 'golden') { audio.whistle(); flashText = ''; return true; }
  if (ev.type === 'fullTime') { audio.whistle(); audio.roundEnd(ev.winner === session.me.team); return true; }
  if (ev.type === 'goal') {
    audio.goalHorn(ev.team === session.me.team);
    view.powerBurst(ev.x, ev.z, hex(TEAMS[ev.team].color), 1.1);
    view.shake(0.6);
    return true;
  }
  return false;
}
function createFootballSession(seed) {
  const world = createFootball([{ name: 'Sen', vehicle: myVehicle }], 6, seed);
  const mine = world.cars[0];
  let acc = 0;
  return {
    online: false, arena: true, world, mine, cfg: soloCfg, offset: null, endedAt: null, overFor: 0,
    get running() { return this.overFor < RESULT_DELAY; },
    get me() { return mine; },
    spectator: false,
    get alpha() { return acc / STEP; },
    order: () => world.cars,
    raceTime: () => FOOTBALL.time - world.clock,
    watchNext() {},
    restart() { resetFootball(world, ++seed); acc = 0; this.overFor = 0; },
    update(dt, input, beforeStep) {
      const events = [];
      acc += dt;
      while (acc >= STEP) {
        beforeStep(world.cars);
        events.push(...stepFootball(world, { [mine.id]: input }, STEP, soloCfg));
        acc -= STEP;
      }
      if (world.over) this.overFor += dt;
      return events;
    },
  };
}
// maç sonu: kazanan takım ve iki takımın oyuncuları
function showFootballResults() {
  const { world, mine } = session;
  const side = mine?.team ?? 0, first = world.winner ?? 0;
  setText(el('resTitle'), world.winner === null ? 'BERABERE' : world.winner === mine?.team ? 'MAÇI KAZANDINIZ!' : `${TEAMS[world.winner].name.toLocaleUpperCase('tr')} TAKIM KAZANDI`);
  el('podium').hidden = true; el('standTable').hidden = true; el('resTable').hidden = true;
  el('cupTable').innerHTML = '<tr><th>Takım</th><th>Oyuncular</th><th>Gol</th></tr>' + [first, 1 - first].map(team =>
    `<tr class="${team === side && mine ? 'me' : ''}"><td><i style="background:${hex(TEAMS[team].color)}"></i>${TEAMS[team].name}</td><td>${world.cars.filter(c => c.team === team).map(c => esc(c.name)).join(', ') || '–'}</td><td>${world.score[team]}</td></tr>`).join('');
  el('cupTable').hidden = false;
  const note = el('recordNote');
  note.className = 'cup';
  setText(note, world.golden ? 'Altın golle bitti' : '');
  if (session.online) updateResultButtons();
  else setText(el('again'), 'Yeni maç (Enter)');
  resultsEl.classList.add('enter');
  setTimeout(() => resultsEl.classList.remove('enter'), 1200);
  resultsEl.hidden = false;
}
function updateFootballHud() {
  const { world } = session;
  const rows = TEAMS.map((t, i) => `<li class="${i === session.me.team ? 'me' : ''}" style="--car:${hex(t.color)}"><i></i><span class="who">${t.name}</span><b class="pct">${world.score[i]}</b></li>`).join('');
  const left = Math.ceil(world.clock), time = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  const board = `<b>${world.golden ? 'ALTIN GOL' : time}<small>${world.golden ? 'ilk golü atan kazanır' : 'kalan süre'}</small></b><ol>${rows}</ol>`;
  // son 10 saniyede tik
  const tick = !world.golden && !world.over && world.celebrate <= 0 && world.time > 0 && left <= 10 && left > 0;
  if (tick && left !== session.lastTick) { session.lastTick = left; audio.countTick(left); }
  if ((world.over || session.ended) && screen === 'game' && resultsEl.hidden && session.overFor >= RESULT_DELAY) showFootballResults();
  if (board !== scoreHtml) { scoreHtml = board; el('arenaScore').innerHTML = board; }
  el('itemSlot').hidden = true;
  let html = '';
  if (screen !== 'game') html = '';
  else if (pending && askText(pending.action)) html = `<span style="color:var(--yellow)">${askText(pending.action)}</span>`;
  else if (world.over) html = resultsEl.hidden ? '<span style="color:#ffd23f">MAÇ BİTTİ!</span>' : '';
  else if (world.golden && world.time < 2.5 && world.time > 0) html = '<span style="color:#ffd23f">ALTIN GOL!</span><small>ilk golü atan kazanır</small>';
  else if (world.celebrate > 0) html = `<span style="color:${hex(TEAMS[world.lastGoal].color)}">GOL!</span><small>${TEAMS[world.lastGoal].name} takım</small>`;
  else if (world.time > 0 && world.time < 2.5 && world.clock > FOOTBALL.time - 3) html = '<span style="color:#ffc928">TOPU KALEYE SOK!</span><small>karşı kale senin hedefin · E zıpla</small>';
  else if (session.spectator) html = `<span style="color:#fff">İZLİYORSUN: ${esc(session.me.name)}</span><small>← → başka araç</small>`;
  else if (flashTimer > 0) html = `<span style="color:#ffd23f">${flashText.toLocaleUpperCase('tr')}</span>`;
  else if (session.me.kart.bigActive) html = '<span style="color:var(--accent)">TURBO!</span>';
  if (statusEl.dataset.html !== html) { statusEl.dataset.html = html; statusEl.innerHTML = html; }
  glitch.update(0, 0);
}
function drawFootballMap() {
  const world = session.world, flip = session.me.team === 1, k = flip ? -mapView.k : mapView.k, s = Math.abs(k), X = x => mapView.ox + x * k, Y = z => mapView.oz + z * k;
  const { corner, goalHalf, goalDepth } = FOOTBALL, { halfW: w, halfL: l } = world.field;
  mapCtx.clearRect(0, 0, mapCanvas.width, mapCanvas.height);
  mapCtx.save();
  mapCtx.beginPath(); mapCtx.roundRect(mapView.ox - w * s, mapView.oz - l * s, 2 * w * s, 2 * l * s, corner * s);
  mapCtx.fillStyle = '#3f9b46'; mapCtx.fill(); mapCtx.strokeStyle = '#ffffff'; mapCtx.lineWidth = 3; mapCtx.stroke();
  mapCtx.beginPath(); mapCtx.moveTo(X(-w), Y(0)); mapCtx.lineTo(X(w), Y(0)); mapCtx.stroke();
  for (const side of [-1, 1]) {
    mapCtx.fillStyle = hex(TEAMS[side < 0 ? 0 : 1].color);
    mapCtx.fillRect(mapView.ox - goalHalf * s, Math.min(Y(side * l), Y(side * (l + goalDepth))), 2 * goalHalf * s, goalDepth * s);
  }
  for (const car of world.cars) {
    const p = car.kart;
    mapCtx.save();
    mapCtx.translate(X(p.x), Y(p.z));
    mapCtx.rotate(Math.atan2(-Math.cos(p.heading), -Math.sin(p.heading)) + (flip ? Math.PI : 0));
    mapCtx.beginPath(); mapCtx.moveTo(14, 0); mapCtx.lineTo(-9, 9); mapCtx.lineTo(-4, 0); mapCtx.lineTo(-9, -9); mapCtx.closePath();
    mapCtx.fillStyle = hex(car.color); mapCtx.strokeStyle = '#10141e'; mapCtx.lineWidth = 3; mapCtx.stroke(); mapCtx.fill();
    mapCtx.restore();
  }
  mapCtx.beginPath(); mapCtx.arc(X(world.ball.x), Y(world.ball.z), 8, 0, Math.PI * 2);
  mapCtx.fillStyle = '#ffffff'; mapCtx.strokeStyle = '#10141e'; mapCtx.lineWidth = 3; mapCtx.fill(); mapCtx.stroke();
  mapCtx.restore();
}

// galibiyetler dolu / boş noktalarla
const pips = (wins, target) => `<span class="pips">${'<u class="on"></u>'.repeat(wins)}${'<u></u>'.repeat(target - wins)}</span>`;
let scoreHtml = '';
// yarış sırasındaki skor listesi ve tur / maç sonu ekranı
function updateArenaMatch() {
  const { world, mine } = session, match = arenaMatch();
  const table = matchTable(match, world);
  // listede sıra yalnızca galibiyetle değişir (tur ortasında satırlar zıplamasın)
  // Boya Meydanı'nda liste tur içinde de boyanan yere göre sıralanır, yanında yüzde
  // Boya Meydanı'nda ve Altın Avı'nda liste tur içinde de puana (boyanan yer / kasa) göre sıralanır
  const score = id => world.painting ? world.counts[id] : world.gold ? world.cars[id].banked : 0;
  const paintRank = (world.painting || world.gold) && !world.over;
  const live = [...table].sort((a, b) => (paintRank ? 0 : b.wins - a.wins) || score(b.id) - score(a.id) || a.id - b.id).map(row => {
    const car = world.cars[row.id];
    if (world.gold) return `<li class="${car === mine ? 'me' : ''}" style="--car:${hex(car.color)}"><i></i><span class="who">${esc(car.name)}</span><b class="pct">${car.banked}</b>${pips(row.wins, match.target)}</li>`;
    if (world.painting) {
      const pct = Math.round(shareOf(world, car.id) * 100);
      return `<li class="${car === mine ? 'me' : ''}" style="--car:${hex(car.color)}"><i></i><span class="who">${esc(car.name)}</span><b class="pct">%${pct}</b>${pips(row.wins, match.target)}</li>`;
    }
    const cls = [car === mine ? 'me' : '', car.out ? 'gone' : '', session.spectator && car === session.me ? 'watched' : ''].join(' ');
    return `<li class="${cls}" style="--car:${hex(car.color)}"><i></i><span class="who">${esc(car.name)}</span>${pips(row.wins, match.target)}</li>`;
  }).join('');
  const html = `<b>TUR ${match.round}<small>${match.target} tur kazanan alır</small></b><ol>${live}</ol>`;
  if (html !== scoreHtml) { scoreHtml = html; el('arenaScore').innerHTML = html; }

  if (screen !== 'game' || !match.scored || session.overFor < RESULT_DELAY) return;
  if (resultsEl.hidden) showArenaResults(table, match);
  if (match.champion !== null) return;
  const draw = world.winner === null ? 'Berabere: galibiyet yazılmadı · ' : '';
  if (session.online) {                            // sıradaki turu sunucu başlatır
    const wait = cupDeadline === null ? null : Math.max(0, Math.ceil((cupDeadline - performance.now()) / 1000));
    setText(el('recordNote'), draw + (wait === null ? 'Sıradaki tur birazdan' : `Sıradaki tur ${wait} sn sonra`));
    return;
  }
  const left = Math.ceil(RESULT_DELAY + NEXT_ROUND_AFTER - session.overFor);
  if (left <= 0) { restartSolo(); return; }
  setText(el('recordNote'), `${draw}Sıradaki tur ${left} sn sonra`);
}

function showArenaResults(table, match) {
  const { world, mine } = session;
  const final = match.champion !== null;
  const name = id => world.cars[id].name;
  const title = final ? (match.champion === mine?.id ? 'MAÇI KAZANDIN!' : `ŞAMPİYON: ${name(match.champion)}`)
    : `TUR ${match.round} — ${world.winner === mine?.id ? 'KAZANDIN' : world.winner === null ? 'berabere' : `${name(world.winner)} kazandı`}`;
  setText(el('resTitle'), title);
  // maç sonunda ilk üç kürsüye çıkar, kalanlar tabloda; tur arasında herkes tabloda
  const top = final ? table.slice(0, 3) : [];
  el('podium').innerHTML = podiumRows(top.map(row => {
    const car = world.cars[row.id];
    return { color: car.color, type: car.kart.vehicle, name: car.name, me: car === mine, detail: `${row.wins} galibiyet` };
  }));
  el('podium').hidden = !final;
  el('standTable').hidden = true; el('resTable').hidden = true;
  el('cupTable').innerHTML = (final ? '' : '<tr><th>Maç durumu</th><th></th><th>Galibiyet</th></tr>') + table.slice(top.length).map((row, k) => {
    const car = world.cars[row.id];
    return `<tr class="${car === mine ? 'me' : ''}"><td>${top.length + k + 1}. <i style="background:${hex(car.color)}"></i>${esc(car.name)} <small class="veh">${VEHICLES[car.kart.vehicle].name}${world.given ? ` · bombayı ${world.given[car.id]} kez verdi` : ''}${world.pushed ? ` · ${world.pushed[car.id]} kişi düşürdü` : ''}${world.escape ? ` · ${Math.round(car.best)} m` : ''}${world.painting ? ` · %${Math.round(shareOf(world, car.id) * 100)} boyadı` : ''}${world.gold ? ` · kasada ${car.banked} altın` : ''}</small></td>`
      + `<td class="gain">${!final && world.winner === row.id ? '+1' : ''}</td><td>${pips(row.wins, match.target)}</td></tr>`;
  }).join('');
  el('cupTable').hidden = false;
  el('card').classList.toggle('champion', final);
  const note = el('recordNote');
  note.className = 'cup';
  setText(note, final ? `${match.round} turda bitti` : '');
  if (session.online) updateResultButtons();
  else setText(el('again'), final ? 'Yeni maç (Enter)' : 'Sonraki tur (Enter)');
  resultsEl.classList.add('enter');
  setTimeout(() => resultsEl.classList.remove('enter'), 1200);
  resultsEl.hidden = false;
  if (final) audio.fanfare();
}

/* ===================== küçük harita (sabit yönlü) ===================== */

const mapCanvas = el('map'), mapCtx = mapCanvas.getContext('2d');
const mapBase = document.createElement('canvas');
mapBase.width = mapCanvas.width; mapBase.height = mapCanvas.height;
let mapView;
function drawMapBase() {
  if (track.bomb) { drawBombBase(); return; }
  if (track.sumo) { drawSumoBase(); return; }
  if (track.escape) { mapBase.getContext('2d').clearRect(0, 0, mapBase.width, mapBase.height); mapView = { k: 1, ox: 0, oz: 0 }; return; }
  if (track.gold) { const { width: w, height: h } = mapBase; mapBase.getContext('2d').clearRect(0, 0, w, h); mapView = { k: (Math.min(w, h) / 2 - 8) / GOLD.half, ox: w / 2, oz: h / 2 }; return; }
  // saha: hücum yönü (+z) yukarıda görünsün diye ölçek eksi
  if (track.football) { const { width: w, height: h } = mapBase; mapBase.getContext('2d').clearRect(0, 0, w, h); mapView = { k: -(h / 2 - 6) / (track.field.halfL + FOOTBALL.goalDepth), ox: w / 2, oz: h / 2 }; return; }
  if (track.paint) { const { width: w, height: h } = mapBase; mapBase.getContext('2d').clearRect(0, 0, w, h); mapView = { k: (Math.min(w, h) / 2 - 8) / PAINT_HALF, ox: w / 2, oz: h / 2 }; return; }
  if (track.arena) { drawArenaBase(); return; }
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < track.n; i++) {
    minX = Math.min(minX, track.px[i]); maxX = Math.max(maxX, track.px[i]);
    minZ = Math.min(minZ, track.pz[i]); maxZ = Math.max(maxZ, track.pz[i]);
  }
  const pad = track.roadHalf + 8;
  const k = Math.min(mapBase.width / (maxX - minX + pad * 2), mapBase.height / (maxZ - minZ + pad * 2));
  mapView = { k, ox: mapBase.width / 2 - (minX + maxX) / 2 * k, oz: mapBase.height / 2 - (minZ + maxZ) / 2 * k };
  const g = mapBase.getContext('2d');
  g.clearRect(0, 0, mapBase.width, mapBase.height);
  g.beginPath();
  for (let i = 0; i < track.n; i++) g[i ? 'lineTo' : 'moveTo'](mapView.ox + track.px[i] * k, mapView.oz + track.pz[i] * k);
  g.closePath(); g.lineJoin = 'round';
  g.strokeStyle = '#e9edf5'; g.lineWidth = track.roadHalf * 2 * k + 4; g.stroke();
  g.strokeStyle = '#4b4f58'; g.lineWidth = track.roadHalf * 2 * k; g.stroke();
  const x0 = mapView.ox + track.px[0] * k, z0 = mapView.oz + track.pz[0] * k, h = track.roadHalf * k + 3;
  g.strokeStyle = '#ffb21f'; g.lineWidth = 5; g.beginPath();
  g.moveTo(x0 - track.nx[0] * h, z0 - track.nz[0] * h); g.lineTo(x0 + track.nx[0] * h, z0 + track.nz[0] * h); g.stroke();
  const spot = (x, z) => [mapView.ox + x * k, mapView.oz + z * k];
  if (track.lake) { // donmuş göl ve delikleri
    const l = track.lake, at = (i, d) => [mapView.ox + (track.px[i] + track.nx[i] * l.side * d) * k, mapView.oz + (track.pz[i] + track.nz[i] * l.side * d) * k];
    g.beginPath();
    for (let i = l.from; i < l.to; i++) g[i > l.from ? 'lineTo' : 'moveTo'](...at(i, track.roadHalf));
    for (let i = l.to - 1; i >= l.from; i--) g.lineTo(...at(i, track.wallDist + l.extra[i]));
    g.fillStyle = '#7cc9ee'; g.fill();
    g.fillStyle = '#0c2f55';
    for (const h of l.holes) { g.beginPath(); g.arc(mapView.ox + h.x * k, mapView.oz + h.z * k, Math.max(2.5, h.radius * k), 0, Math.PI * 2); g.fill(); }
  }
  for (const z of track.ice) { // buzlu parçalar
    g.beginPath();
    for (let i = z.from; i < z.to; i++) g[i > z.from ? 'lineTo' : 'moveTo'](...spot(track.px[i], track.pz[i]));
    g.strokeStyle = '#a6ecff'; g.lineWidth = track.roadHalf * 2 * k; g.stroke();
  }
  for (const b of track.belts) for (const half of [1, -1]) { // yürüyen bantlar: yeşil ileri, kırmızı geri
    const d = half * b.side * track.roadHalf / 2;
    g.beginPath();
    for (let i = b.from; i < b.to; i++) g[i > b.from ? 'lineTo' : 'moveTo'](...spot(track.px[i] + track.nx[i] * d, track.pz[i] + track.nz[i] * d));
    g.strokeStyle = half > 0 ? '#3fe07a' : '#ff4d5e'; g.lineWidth = track.roadHalf * k; g.stroke();
  }
  g.strokeStyle = '#ff3b6b'; g.lineWidth = 4; g.setLineDash([4, 3]); // lazer kapıları
  for (const o of track.lasers) {
    g.beginPath(); g.moveTo(...spot(o.x - o.nx * track.roadHalf, o.z - o.nz * track.roadHalf));
    g.lineTo(...spot(o.x + o.nx * track.roadHalf, o.z + o.nz * track.roadHalf)); g.stroke();
  }
  g.setLineDash([]);
  g.fillStyle = '#d98a1f'; // karamel
  for (const p of track.caramel) { g.beginPath(); g.arc(...spot(p.x, p.z), 6, 0, Math.PI * 2); g.fill(); }
  g.strokeStyle = '#ff4d6d'; g.lineWidth = 5; // devrilmiş şeker
  for (const o of track.canes) { g.beginPath(); g.moveTo(...spot(o.ax, o.az)); g.lineTo(...spot(o.bx, o.bz)); g.stroke(); }
  for (const s of track.sections) { // parkur ve köprü
    const line = (color, width) => {
      g.beginPath();
      for (let i = s.from; i < s.to; i++) g[i > s.from ? 'lineTo' : 'moveTo'](...spot(track.px[i], track.pz[i]));
      g.strokeStyle = color; g.lineWidth = width; g.stroke();
    };
    line(s.type === 'river' && !s.space ? '#ff6a1f' : '#10141e', track.roadHalf * 2 * k + 5);
    if (s.type === 'river') for (const [part, color] of [[s.ramp, s.space ? '#6ff4ff' : '#ffd23f'], [s.bridge, s.space ? '#b9c4e8' : '#9a8a92']]) {
      g.beginPath();
      for (let i = s.from - 3; i < s.to + 3; i++) g[i > s.from - 3 ? 'lineTo' : 'moveTo'](...spot(track.px[i] + track.nx[i] * part.lane, track.pz[i] + track.nz[i] * part.lane));
      g.strokeStyle = color; g.lineWidth = part.half * 2 * k; g.stroke();
    }
    else if (s.type === 'bridge') line('#a0623a', s.halfWidth * 2 * k);
    else for (const p of s.platforms) { g.fillStyle = '#ff8fc0'; g.beginPath(); g.arc(...spot(p.x, p.z), Math.max(4, p.radius * k), 0, Math.PI * 2); g.fill(); }
  }
  g.strokeStyle = '#b57bff'; g.lineWidth = 4; g.setLineDash([5, 4]); // sakız topu geçitleri
  for (const b of track.gumballs) {
    g.beginPath(); g.moveTo(...spot(b.x - b.nx * track.roadHalf, b.z - b.nz * track.roadHalf));
    g.lineTo(...spot(b.x + b.nx * track.roadHalf, b.z + b.nz * track.roadHalf)); g.stroke();
  }
  g.strokeStyle = '#ffffff'; g.lineWidth = 3; g.setLineDash([2, 5]); // kartopu yolları
  for (const b of track.snowballs) {
    g.beginPath();
    for (let i = b.from; i < b.to; i++) g[i > b.from ? 'lineTo' : 'moveTo'](...spot(track.px[i] + track.nx[i] * b.lane, track.pz[i] + track.nz[i] * b.lane));
    g.stroke();
  }
  g.setLineDash([]);
  for (const v of track.geysers) { // lav ağızları
    g.fillStyle = '#ff7a1f'; g.beginPath(); g.arc(...spot(v.x, v.z), Math.max(3.5, v.radius * k), 0, Math.PI * 2); g.fill();
  }
  g.strokeStyle = '#e8d6da'; g.lineWidth = 2.5; // kaya düşen yerler
  for (const spot_ of track.rocks) {
    const [x, y] = spot(track.px[spot_.i], track.pz[spot_.i]);
    g.beginPath(); g.moveTo(x - 4.5, y - 4.5); g.lineTo(x + 4.5, y + 4.5); g.moveTo(x + 4.5, y - 4.5); g.lineTo(x - 4.5, y + 4.5); g.stroke();
  }
  for (const table of track.tables) { // slalom masaları ve ayakları
    g.beginPath();
    for (let i = table.from; i < table.to; i++) g[i > table.from ? 'lineTo' : 'moveTo'](...spot(track.px[i], track.pz[i]));
    g.strokeStyle = '#c8925a'; g.lineWidth = track.roadHalf * 2 * k; g.stroke();
    g.fillStyle = '#ffd23f';
    for (const leg of table.legs) { g.beginPath(); g.arc(...spot(leg.x, leg.z), Math.max(2.5, leg.radius * k), 0, Math.PI * 2); g.fill(); }
  }
  for (const wall of track.barriers) { // küp duvarlar ve yaylar
    g.strokeStyle = '#ff4d5e'; g.lineWidth = 5; g.beginPath(); g.moveTo(...spot(wall.ax, wall.az)); g.lineTo(...spot(wall.bx, wall.bz)); g.stroke();
    g.fillStyle = '#3fcf6e';
    for (const p of wall.springs) { g.beginPath(); g.arc(...spot(p.x, p.z), Math.max(3, p.radius * k), 0, Math.PI * 2); g.fill(); }
  }
  g.strokeStyle = '#ffffff'; g.lineWidth = 4; // dominolar
  for (const o of track.dominoes) { g.beginPath(); g.moveTo(...spot(o.ax, o.az)); g.lineTo(...spot(o.bx, o.bz)); g.stroke(); }
  if (track.storm) { // kum fırtınası bölümü
    g.beginPath();
    for (let i = track.storm.from; i < track.storm.to; i++) g[i > track.storm.from ? 'lineTo' : 'moveTo'](...spot(track.px[i], track.pz[i]));
    g.strokeStyle = '#e39a4a'; g.lineWidth = track.roadHalf * 2 * k; g.setLineDash([6, 4]); g.stroke(); g.setLineDash([]);
  }
  g.strokeStyle = '#ffe2b0'; g.lineWidth = 4; g.setLineDash([2, 4]); // hortum geçitleri
  for (const o of track.tornadoes) {
    g.beginPath(); g.moveTo(...spot(o.x - o.nx * track.roadHalf, o.z - o.nz * track.roadHalf));
    g.lineTo(...spot(o.x + o.nx * track.roadHalf, o.z + o.nz * track.roadHalf)); g.stroke();
  }
  g.setLineDash([]);
  if (track.rail) { // tren yolu ve rampalar
    const x = mapView.ox + track.rail.x * k, zs = track.crossings.map(c => c.z);
    const from = mapView.oz + (Math.min(...zs) - 18) * k, to = mapView.oz + (Math.max(...zs) + 18) * k;
    g.strokeStyle = '#2b1c14'; g.lineWidth = 7; g.beginPath(); g.moveTo(x, from); g.lineTo(x, to); g.stroke();
    g.strokeStyle = '#ffd9a0'; g.lineWidth = 3; g.setLineDash([3, 4]); g.beginPath(); g.moveTo(x, from); g.lineTo(x, to); g.stroke(); g.setLineDash([]);
    const R = TRAPS.train.ramp;
    g.fillStyle = '#ffd23f';
    for (const c of track.crossings) { g.beginPath(); g.arc(...spot(c.x - c.tx * R.before + c.nx * R.lane, c.z - c.tz * R.before + c.nz * R.lane), 4, 0, Math.PI * 2); g.fill(); }
  }
  g.fillStyle = '#4ff2ff'; // hız pedleri
  for (const p of track.pads || []) { g.beginPath(); g.arc(mapView.ox + p.x * k, mapView.oz + p.z * k, 4.5, 0, Math.PI * 2); g.fill(); }
}
function drawArenaBase() {
  const { width: w, height: h } = mapBase, k = (Math.min(w, h) / 2 - 8) / ARENA.radius;
  mapView = { k, ox: w / 2, oz: h / 2 };
  const g = mapBase.getContext('2d');
  g.clearRect(0, 0, w, h);
  g.beginPath(); g.arc(w / 2, h / 2, ARENA.radius * k, 0, Math.PI * 2);
  g.fillStyle = '#20264d'; g.fill(); g.strokeStyle = '#ffd23f'; g.lineWidth = 5; g.stroke();
}
function drawBombBase() {
  const { width: w, height: h } = mapBase, k = (Math.min(w, h) / 2 - 8) / PARK.radius;
  mapView = { k, ox: w / 2, oz: h / 2 };
  const g = mapBase.getContext('2d'), at = p => [w / 2 + p.x * k, h / 2 + p.z * k];
  g.clearRect(0, 0, w, h);
  g.beginPath(); g.arc(w / 2, h / 2, PARK.radius * k, 0, Math.PI * 2);
  g.fillStyle = '#4f6fa8'; g.fill(); g.strokeStyle = '#ff3d4f'; g.lineWidth = 5; g.stroke();
  for (const o of PARK.obstacles) {
    g.fillStyle = o.bounce ? '#59e8ff' : o.tall ? '#e8ecff' : '#ffd23f';
    if (o.type === 'circle') { g.beginPath(); g.arc(...at(o), o.r * k, 0, Math.PI * 2); g.fill(); continue; }
    g.save(); g.translate(...at(o)); g.rotate(Math.atan2(o.uz, o.ux));
    g.fillRect(-o.hw * k, -Math.max(o.hd * k, 1.5), o.hw * 2 * k, Math.max(o.hd * 2 * k, 3)); g.restore();
  }
  g.fillStyle = '#ff8a1f';
  for (const r of PARK.ramps) { g.beginPath(); g.arc(...at(r), 3.5, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = '#4ff2ff';
  for (const p of PARK.pads) { g.beginPath(); g.arc(...at(p), 3.5, 0, Math.PI * 2); g.fill(); }
  ['#b57bff', '#ff8a1f'].forEach((color, i) => {                    // korku tüneli kapıları
    g.beginPath(); g.arc(...at(PARK.tunnels[i]), PARK.tunnel.radius * k + 2, 0, Math.PI * 2);
    g.fillStyle = color; g.fill();
  });
  const S = PARK.spinner;                                            // şans çarkı
  g.beginPath(); g.arc(...at(S), S.r * k, 0, Math.PI * 2);
  g.fillStyle = 'rgba(255, 210, 63, .45)'; g.fill(); g.strokeStyle = '#ffd23f'; g.lineWidth = 2; g.stroke();
}
function drawSumoBase() {
  const { width: w, height: h } = mapBase, k = (Math.min(w, h) / 2 - 8) / SUMO.radius;
  mapView = { k, ox: w / 2, oz: h / 2 };
  const g = mapBase.getContext('2d');
  g.clearRect(0, 0, w, h);
  g.beginPath(); g.arc(w / 2, h / 2, SUMO.radius * k, 0, Math.PI * 2);
  g.fillStyle = '#c9b28a'; g.fill(); g.strokeStyle = '#ffffff'; g.lineWidth = 4; g.stroke();
  g.beginPath(); g.arc(w / 2, h / 2, SUMO.radius * SUMO.start * k, 0, Math.PI * 2);
  g.strokeStyle = 'rgba(122, 64, 40, .55)'; g.lineWidth = 3; g.stroke();
}
function drawMapTrails() {
  const at = p => [mapView.ox + p.x * mapView.k, mapView.oz + p.z * mapView.k];
  mapCtx.save();
  mapCtx.lineCap = mapCtx.lineJoin = 'round';
  const full = session.world.sumo ? SUMO.radius : ARENA.radius;
  const radius = session.world.bomb ? full : session.world.sumo ? sumoRadiusAt(session.world.time) : radiusAt(session.world.time);
  if (radius < full) {                       // kapanan alan kırmızı, yeni duvar sarı
    const cx = mapView.ox, cy = mapView.oz;
    mapCtx.beginPath(); mapCtx.arc(cx, cy, full * mapView.k, 0, Math.PI * 2); mapCtx.arc(cx, cy, radius * mapView.k, 0, Math.PI * 2);
    mapCtx.fillStyle = 'rgba(255, 47, 85, .45)'; mapCtx.fill('evenodd');
    mapCtx.beginPath(); mapCtx.arc(cx, cy, radius * mapView.k, 0, Math.PI * 2);
    mapCtx.strokeStyle = '#ffd23f'; mapCtx.lineWidth = 4; mapCtx.stroke();
  }
  for (const car of session.world.cars) {
    mapCtx.strokeStyle = hex(car.color);
    if (car.trail.length > 1) {
      mapCtx.beginPath();
      car.trail.forEach((p, i) => mapCtx[i && !p.cut ? 'lineTo' : 'moveTo'](...at(p)));
      mapCtx.globalAlpha = 0.3; mapCtx.lineWidth = 11; mapCtx.stroke();     // hale
      mapCtx.globalAlpha = 1; mapCtx.lineWidth = 4; mapCtx.stroke();
    }
    if (!car.out) continue;
    const [x, y] = at(car.kart);                                            // elendiği yer
    mapCtx.beginPath(); mapCtx.moveTo(x - 6, y - 6); mapCtx.lineTo(x + 6, y + 6); mapCtx.moveTo(x + 6, y - 6); mapCtx.lineTo(x - 6, y + 6);
    mapCtx.globalAlpha = 0.85; mapCtx.lineWidth = 3.5; mapCtx.stroke(); mapCtx.globalAlpha = 1;
  }
  for (const box of session.world.boxes) {                   // güç kutuları
    const [x, y] = at(box);
    mapCtx.fillStyle = '#ffd23f'; mapCtx.strokeStyle = '#ffffff'; mapCtx.lineWidth = 2.5;
    mapCtx.fillRect(x - 6, y - 6, 12, 12); mapCtx.strokeRect(x - 6, y - 6, 12, 12);
  }
  if (session.world.bomb) {                                   // atlıkarıncanın dönen kolları
    mapCtx.strokeStyle = '#e8ecff'; mapCtx.lineWidth = 3;
    for (const arm of armsAt(Math.max(0, session.world.time))) {
      mapCtx.beginPath(); mapCtx.moveTo(...at({ x: arm.x - arm.ux * arm.hw, z: arm.z - arm.uz * arm.hw })); mapCtx.lineTo(...at({ x: arm.x + arm.ux * arm.hw, z: arm.z + arm.uz * arm.hw })); mapCtx.stroke();
    }
  }
  for (const bomb of session.world.bombs || []) {            // bombalı araçlar kırmızı halkayla
    if (session.world.cars[bomb.holder].tunnel > 0) continue;
    const [x, y] = at(session.world.cars[bomb.holder].kart);
    mapCtx.beginPath(); mapCtx.arc(x, y, 12 + 3 * Math.sin(performance.now() / 90), 0, Math.PI * 2);
    mapCtx.fillStyle = 'rgba(255, 47, 85, .45)'; mapCtx.fill();
    mapCtx.strokeStyle = '#ff2f55'; mapCtx.lineWidth = 3; mapCtx.stroke();
  }
  // takip edilen araç halkayla işaretlenir
  const me = session.me;
  if (!me.out) {
    mapCtx.beginPath(); mapCtx.arc(...at(me.kart), 19 + 2 * Math.sin(performance.now() / 160), 0, Math.PI * 2);
    mapCtx.strokeStyle = '#ffffff'; mapCtx.lineWidth = 3; mapCtx.stroke();
  }
  mapCtx.restore();
}
drawMapBase();
// Kaçış: yukarı doğru akan yol şeridi; altta lav, üstte engeller, araçlar ok
function drawEscapeMap() {
  const { width: w, height: h } = mapCanvas, world = session.world, me = session.me;
  const k = (w - 20) / (2 * ESCAPE.half), base = me.out ? Math.max(world.lava + 10, me.best) : me.kart.z;
  const X = x => w / 2 + x * k, Y = z => h * 0.75 - (z - base) * k * 0.2;   // ileriye ~110 birim görünür
  mapCtx.clearRect(0, 0, w, h);
  mapCtx.fillStyle = '#4a4049'; mapCtx.fillRect(X(-ESCAPE.half), 0, 2 * ESCAPE.half * k, h);
  mapCtx.fillStyle = '#e8dccf'; mapCtx.fillRect(X(-ESCAPE.half) - 3, 0, 3, h); mapCtx.fillRect(X(ESCAPE.half), 0, 3, h);
  for (const o of world.obstacles) {
    if (Y(o.z) < -40 || Y(o.z) > h + 40) continue;
    mapCtx.fillStyle = '#ffb02e';
    for (const s of escapeSolids(o, world.time)) mapCtx.fillRect(X(s.x - s.hw), Y(s.z + s.hd), Math.max(3, s.hw * 2 * k), Math.max(3, s.hd * 2 * k * 0.2));
    mapCtx.fillStyle = '#e8e2f0';
    for (const t of escapeHitters(o, world.time)) { mapCtx.beginPath(); mapCtx.arc(X(t.x), Y(t.z), Math.max(3, t.r * k), 0, Math.PI * 2); mapCtx.fill(); }
  }
  const lavaY = Y(world.lava);                                     // lav ve gerisi
  if (lavaY < h) {
    const grad = mapCtx.createLinearGradient(0, lavaY, 0, lavaY + 20);
    grad.addColorStop(0, '#ffd23f'); grad.addColorStop(0.3, '#ff6a1a'); grad.addColorStop(1, '#b8261a');
    mapCtx.fillStyle = grad; mapCtx.fillRect(0, Math.max(0, lavaY), w, h - Math.max(0, lavaY));
  }
  const cars = [...world.cars].sort((a, b) => (a === me) - (b === me));
  for (const car of cars) {
    if (car.out) continue;
    const p = car.kart, size = car === me ? 1 : 0.7;
    mapCtx.save();
    mapCtx.translate(X(p.x), Y(p.z));
    mapCtx.rotate(Math.atan2(-Math.cos(p.heading), Math.sin(p.heading)));
    mapCtx.scale(size, size);
    mapCtx.beginPath(); mapCtx.moveTo(14, 0); mapCtx.lineTo(-9, 9); mapCtx.lineTo(-4, 0); mapCtx.lineTo(-9, -9); mapCtx.closePath();
    mapCtx.fillStyle = hex(car.color); mapCtx.strokeStyle = '#10141e'; mapCtx.lineWidth = 3;
    mapCtx.stroke(); mapCtx.fill();
    mapCtx.restore();
  }
}
function drawMinimap() {
  if (session.world.escape) { drawEscapeMap(); return; }
  if (session.world.football) { drawFootballMap(); return; }
  mapCtx.clearRect(0, 0, mapCanvas.width, mapCanvas.height);
  mapCtx.drawImage(mapBase, 0, 0);
  if (session.world.painting) drawPaintMap();
  else if (session.world.gold) drawGoldMap();
  else if (session.arena) drawMapTrails();
  // oyuncu en son çizilir (üstte kalsın)
  const cars = [...session.world.cars].sort((a, b) => (a === session.me) - (b === session.me));
  for (const car of cars) {
    if (car.out || car.tunnel > 0 || car.fall > 0) continue;   // tüneldeki ve düşen görünmez
    const p = car.kart, size = car === session.me ? 1 : 0.7;
    mapCtx.save();
    mapCtx.translate(mapView.ox + p.x * mapView.k, mapView.oz + p.z * mapView.k);
    mapCtx.rotate(Math.atan2(Math.cos(p.heading), Math.sin(p.heading)));
    mapCtx.scale(size, size);
    mapCtx.beginPath(); mapCtx.moveTo(14, 0); mapCtx.lineTo(-9, 9); mapCtx.lineTo(-4, 0); mapCtx.lineTo(-9, -9); mapCtx.closePath();
    mapCtx.fillStyle = hex(car.color); mapCtx.strokeStyle = '#10141e'; mapCtx.lineWidth = 3;
    mapCtx.stroke(); mapCtx.fill();
    mapCtx.restore();
  }
  for (const h of session.world.items?.hazards || []) { // uçan füzeler ve bombalar
    if (h.type !== 'missile' && h.type !== 'bomb') continue;
    mapCtx.beginPath(); mapCtx.arc(mapView.ox + h.x * mapView.k, mapView.oz + h.z * mapView.k, 7, 0, Math.PI * 2);
    mapCtx.fillStyle = h.type === 'bomb' ? '#1b1f3a' : '#ff3b6b'; mapCtx.strokeStyle = '#ffffff'; mapCtx.lineWidth = 3; mapCtx.fill(); mapCtx.stroke();
  }
}

/* ===================== donma kaydı ===================== */
// Ekran 0,25 sn'den uzun donarsa o karenin dökümü saklanır (konsol ve localStorage 'kartProto.hitches'):
// sim / draw / hud oyunun harcadığı süre (ms); gap büyük ama bunlar küçükse donma oyun kodunun dışındadır
let work = { sim: 0, draw: 0, hud: 0, events: '' }, programs = 0, wasHidden = false;
document.addEventListener('visibilitychange', () => { wasHidden = true; });
function noteHitch(gap) {
  const count = view.renderer.info.programs?.length ?? 0, added = count - programs;
  programs = count;
  if (screen !== 'game' || wasHidden || document.hidden) { wasHidden = false; return; }
  if (gap < 250 || session.raceTime() <= 0) return;
  const hit = { at: new Date().toLocaleTimeString('tr'), gap: Math.round(gap), ...work, shaders: added, tier: quality.tier,
    mode: track.id, online: !!session.online };
  console.warn('donma', JSON.stringify(hit));
  let list = [];
  try { list = JSON.parse(store.get('kartProto.hitches')) || []; } catch (e) { /* boş liste */ }
  store.set('kartProto.hitches', JSON.stringify([...list, hit].slice(-20)));
}

/* ===================== oyun döngüsü ===================== */
let last = performance.now();
function frame(now) {
  noteHitch(now - last);                              // bir önceki karenin süresi
  if (screen === 'game') quality.frame((now - last) / 1000);
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  const input = readInput();
  const frozen = !!reconnecting && session.online;   // bağlantı yokken yarış ekranı donar
  const t0 = performance.now(), events = frozen ? [] : session.update(dt, input, view.snapshot);
  handleEvents(events);
  const t1 = performance.now();
  view.render({
    cars: session.world.cars, me: session.me, alpha: session.alpha, dt,
    items: session.world.items,
    arena: session.arena ? session.world : null,
    steer: input.steer, maxSpeed: vehicleCfg(session.cfg, session.me.kart.vehicle).maxSpeed, offset: session.offset,
    lookBack: screen === 'game' && keys.has('KeyQ'),     // yalnızca kamera: sunucuya gitmez
    focus: screen === 'game' && ballCam && session.world.football ? session.world.ball : null,
  });
  const t2 = performance.now();
  updateHud(dt);
  audio.update(session.arena ? session.world.cars.filter(c => !c.out) : session.world.cars, session.me, input, screen === 'game' && session.running && !frozen);
  drawMinimap();
  updatePerf(now);
  work = { sim: Math.round(t1 - t0), draw: Math.round(t2 - t1), hud: Math.round(performance.now() - t2), events: [...new Set(events.map(e => e.type))].join() };
  requestAnimationFrame(frame);
}

goMenu();
readInvite();
resumeAfterReload();
// yenilemeden sonra ses ilk tuş ya da tıklamayla açılır
for (const type of ['keydown', 'pointerdown']) addEventListener(type, () => audio.unlock(), { once: true });
requestAnimationFrame(frame);

// hata ayıklama / test için
window.__kart = { get track() { return track; }, audio, keys, view, soloCfg, RACE, get session() { return session; }, get room() { return room; }, get socket() { return socket; } };
