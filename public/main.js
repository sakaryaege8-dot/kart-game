// Arayüz, klavye, HUD, harita ve oyun döngüsü
import { createGlitch } from './glitch.js';
import {
  TUNABLES, F, START, goTime, defaultTuning, clamp, MAPS, cleanMap, createMapTrack,
  RACE, BOTS, makeRoster, createWorld, resetWorld, stepWorld, standings, NEUTRAL_INPUT,
  VEHICLES, cleanVehicle, vehicleCfg, ITEMS, MECH, DRIVERS,
} from '/shared/sim.js';
import { createAudio, isStalled } from './audio.js';
import { createRenderer } from './render.js';
import { createOnlineSession } from './net.js';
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

let session = null;
function useSession(next) {
  session = next;
  view.setCars(session.world.cars, session.me.id);
  const type = session.me.kart.vehicle;
  record = loadRecord(type);
  // turbo halkasının boyu deponun büyüklüğünü gösterir
  barEl.style.setProperty('--tank', (VEHICLES[type].tank / MAX_TANK).toFixed(3));
  setText(el('vehicleName'), VEHICLES[type].name.toLocaleUpperCase('tr'));
  newRecordThisRace = false;
  resultsEl.hidden = true;
  standingsHtml = '';
  flashText = ''; flashTimer = 0;
}

/* ===================== klavye ===================== */
const keys = new Set();
const GAME_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Space', 'ShiftLeft', 'ShiftRight', 'KeyQ', 'KeyE', 'KeyR', 'KeyH', 'KeyM', 'Escape']);

addEventListener('keydown', e => {
  if (e.target instanceof HTMLInputElement && e.target.type === 'text') {
    if (e.code === 'Enter') { e.preventDefault(); (e.target.id === 'codeInput' ? el('joinBtn') : el('createBtn')).click(); }
    return;
  }
  if (!GAME_CODES.has(e.code) || screen !== 'game') return;
  e.preventDefault();
  // kaydırıcı/buton odaktaysa oklar ve Space onları değiştirmesin
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  if (e.code === 'KeyR' && !e.repeat && !session.online) restartSolo();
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

function goMenu(message) {
  if (socket && room) socket.emit('leave');
  room = null;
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
}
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
  showVehicle();
}

function startSolo() {
  audio.unlock();
  if (socket && room) socket.emit('leave');
  room = null;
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
  if (useMap(myMap)) useSession(createSoloSession(false));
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
      useMap(start.map);
      useSession(createOnlineSession({
        track, start, rtt,
        send: msg => socket.emit('input', msg),
        onCorrection: (id, dx, dz, dh, dm) => view.shiftPrevious(id, dx, dz, dh, dm),
      }));
      showScreen('game');
    });
    socket.on('snap', snap => { if (session.online) session.onSnapshot(snap); });
    socket.on('raceEnd', ({ raceId }) => {
      if (!session.online || session.raceId !== raceId) return;
      session.end();
      showResults();
    });
    socket.on('disconnect', () => { if (room) { room = null; goMenu('Sunucu bağlantısı koptu.'); } });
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
  });
}

// yarışçı listesi: renk, yarışta alacağı aracın rengidir; boş yerler botla dolacaksa öyle yazar
function showPlayers() {
  const rows = room.players.map((p, k) =>
    `<li class="${p.id === room.youId ? 'me' : ''}" style="--car:${hex(DRIVERS[k].color)}"><i></i><span class="who">${esc(p.name)}${p.id === room.youId ? ' (sen)' : ''}</span>`
    + `<small>${VEHICLES[cleanVehicle(p.vehicle)].name}</small>${p.id === room.hostId ? '<b>Oda sahibi</b>' : ''}${p.racing ? '<b class="racing">Yarışta</b>' : ''}</li>`);
  while (rows.length < DRIVERS.length) rows.push(`<li class="empty"><i></i><span class="who">${room.bots ? 'Bot' : 'Boş yer'}</span></li>`);
  el('playerList').innerHTML = rows.join('');
}

function onRoom(next) {
  const previous = room;
  room = next;
  const host = room.hostId === room.youId;
  el('roomCode').textContent = room.code;
  showPlayers();
  el('botsBox').checked = room.bots;
  el('botsBox').disabled = !host || room.state === 'racing';
  el('itemsBox').checked = room.items;
  el('itemsBox').disabled = !host || room.state === 'racing';
  el('startBtn').hidden = !host;
  el('startBtn').disabled = room.state === 'racing';
  showMap(room.map, !host || room.state === 'racing');
  setText(el('lobbyStatus'), room.state === 'racing' ? 'Yarış sürüyor — bir sonrakinde sen de varsın.'
    : host ? `${room.players.length}/8 oyuncu. Hazır olunca başlat.` : `${room.players.length}/8 oyuncu. Oda sahibi bekleniyor.`);

  const inRace = session.online && screen === 'game';
  if (!inRace) {
    if (useMap(room.map)) useSession(createSoloSession(false)); // lobinin arkasında seçili harita görünür
    if (screen !== 'lobby') showScreen('lobby');
  }
  else if (room.state === 'lobby') { useMap(room.map); useSession(createSoloSession(false)); showScreen('lobby'); }
  else if (previous?.state !== room.state || previous?.hostId !== room.hostId) updateResultButtons();
}

el('createBtn').addEventListener('click', () => enterRoom('create', { name: nameInput.value }));
el('joinBtn').addEventListener('click', () => {
  if (codeInput.value.trim().length !== 5) { setMenuError('Oda kodu 5 karakter olmalı.'); return; }
  enterRoom('join', { name: nameInput.value, code: codeInput.value });
});
el('soloBtn').addEventListener('click', e => { e.currentTarget.blur(); startSolo(); });
el('startBtn').addEventListener('click', e => { e.currentTarget.blur(); audio.unlock(); socket.emit('start'); });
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
el('copyCode').addEventListener('click', async e => {
  const btn = e.currentTarget;
  try { await navigator.clipboard.writeText(room.code); btn.textContent = 'Kopyalandı ✓'; }
  catch (err) { btn.textContent = 'Kopyalanamadı'; }
  setTimeout(() => (btn.textContent = 'Kodu kopyala'), 1400);
});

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
function updateStandingsTable() {
  const order = session.order();
  const time = c => c.race.phase === 'finished' ? fmtTime(c.race.total) : session.ended ? 'bitiremedi' : 'yarışıyor';
  const pictures = kartPictures(order.slice(0, 3).map(c => ({ color: c.color, type: c.kart.vehicle })));
  // kürsü: ikinci solda, birinci ortada, üçüncü sağda (okuma sırası 1-2-3 kalır, yerleşimi CSS yapar)
  const podium = order.slice(0, 3).map((c, i) =>
    `<li class="p${i + 1}${c === session.me ? ' me' : ''}">${pictures[i] ? `<img src="${pictures[i]}" alt="">` : ''}`
    + `<span class="who">${esc(c.name)}</span><small>${time(c)}</small><div class="step">${i + 1}</div></li>`).join('');
  const rest = order.slice(3).map((c, i) =>
    `<tr class="${c === session.me ? 'me' : ''}"><td>${i + 4}. <i style="background:${hex(c.color)}"></i>${esc(c.name)} <small>${VEHICLES[c.kart.vehicle].name}</small></td><td>${time(c)}</td></tr>`).join('');
  const html = podium + rest;
  if (html !== standingsHtml) { standingsHtml = html; el('podium').innerHTML = podium; el('standTable').innerHTML = rest; }
}

function updateResultButtons() {
  const again = el('again'), back = el('toLobbyBtn');
  if (!session.online) { again.hidden = false; again.disabled = false; again.textContent = 'Tekrar'; back.hidden = true; return; }
  const host = room && room.hostId === room.youId, over = room?.state === 'results';
  again.hidden = false;
  again.disabled = !(host && over);
  again.textContent = !over ? 'Diğerleri bekleniyor…' : host ? 'Tekrar' : 'Oda sahibi bekleniyor…';
  back.hidden = !(host && over);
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
  resultsEl.hidden = false;
}

el('again').addEventListener('click', e => {
  e.currentTarget.blur();
  if (session.online) socket.emit('start'); else restartSolo();
});
el('toLobbyBtn').addEventListener('click', () => socket.emit('toLobby'));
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
    if (!mine) continue;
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
let missileBeep = 0;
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
    if (t < 0) { cd = 'HAZIR'; cls = 'small'; }
    else if (t < go) cd = String(3 - Math.floor(t / START.stepSec));
    else if (t < go + 0.8) { cd = 'GO!'; cls = 'go'; }
  }
  if (countdownEl.textContent !== cd) {
    countdownEl.textContent = cd;
    if (cd === 'GO!') audio.go(); else if (cd && cd !== 'HAZIR') audio.beep();
  }
  if (countdownEl.className !== cls) countdownEl.className = cls;

  flashTimer = Math.max(0, flashTimer - dt);
  // peşindeki güdümlü füze: yazı ve yaklaştıkça sıklaşan uyarı sesi
  const incoming = screen === 'game' && session.world.items?.hazards.find(h => h.type === 'missile' && h.target === session.me.id);
  if (incoming) {
    missileBeep -= dt;
    if (missileBeep <= 0) { audio.warn(); missileBeep = clamp(Math.hypot(incoming.x - kart.x, incoming.z - kart.z) / 260, 0.09, 0.7); }
  } else missileBeep = 0;
  let html = '';
  if (screen !== 'game') html = '';
  else if (incoming) html = '<span style="color:#ff3b6b">FÜZE GELİYOR!</span>';
  else if (kart.reverseTimer > 0) html = `<span style="color:#ff6ad5">KONTROLLER TERS!</span><small>${Math.ceil(kart.reverseTimer)}</small>`;
  else if (kart.bounceTimer > 0) html = `<span style="color:#7aa2ff">${kart.bounceWarn > 0 ? 'PİST ZIPLAYACAK!' : 'ZIPLAYAN PİST!'}</span>`;
  else if (isStalled(kart)) html = '<span style="color:#ff5a3c">MOTOR PATLADI</span>';
  else if (kart.bigActive) html = '<span style="color:var(--accent)">TURBO!</span>';
  else if (flashTimer > 0) html = `<span style="color:var(--blue)">${flashText}</span>`;
  else if (kart.drifting) {
    if (kart.driftHitWall) html = 'DRIFT<small>duvara çarptın — minik turbo yok</small>';
    else if (kart.driftTime >= F.miniMinTime) html = '<span style="color:var(--blue)">DRIFT</span><small>bırak → minik turbo</small>';
    else html = 'DRIFT';
  }
  glitch.update(screen === 'game' ? kart.glitchTimer : 0, dt);
  if (statusEl.dataset.html !== html) { statusEl.dataset.html = html; statusEl.innerHTML = html; }

  // rüzgar koridoru dolumu
  const draft = kart.draftTimer > 0 ? kart.draftTimer / MECH.draft.duration : kart.draft / MECH.draft.fill;
  el('draftRow').classList.toggle('on', draft > 0.03);
  el('draftRow').classList.toggle('active', kart.draftTimer > 0);
  el('draftFill').style.width = Math.round(clamp(draft, 0, 1) * 100) + '%';

  // eşya yuvası
  const slot = el('itemSlot');
  slot.hidden = !session.world.items;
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
  if (!resultsEl.hidden) updateStandingsTable();
}

/* ===================== küçük harita (sabit yönlü) ===================== */

const mapCanvas = el('map'), mapCtx = mapCanvas.getContext('2d');
const mapBase = document.createElement('canvas');
mapBase.width = mapCanvas.width; mapBase.height = mapCanvas.height;
let mapView;
function drawMapBase() {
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
  g.fillStyle = '#4ff2ff'; // hız pedleri
  for (const p of track.pads || []) { g.beginPath(); g.arc(mapView.ox + p.x * k, mapView.oz + p.z * k, 4.5, 0, Math.PI * 2); g.fill(); }
}
drawMapBase();
function drawMinimap() {
  mapCtx.clearRect(0, 0, mapCanvas.width, mapCanvas.height);
  mapCtx.drawImage(mapBase, 0, 0);
  // oyuncu en son çizilir (üstte kalsın)
  const cars = [...session.world.cars].sort((a, b) => (a === session.me) - (b === session.me));
  for (const car of cars) {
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

/* ===================== oyun döngüsü ===================== */
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  const input = readInput();
  handleEvents(session.update(dt, input, view.snapshot));
  view.render({
    cars: session.world.cars, me: session.me, alpha: session.alpha, dt,
    items: session.world.items,
    steer: input.steer, maxSpeed: vehicleCfg(session.cfg, session.me.kart.vehicle).maxSpeed, offset: session.offset,
    lookBack: screen === 'game' && keys.has('KeyQ'),     // yalnızca kamera: sunucuya gitmez
  });
  updateHud(dt);
  audio.update(session.world.cars, session.me, input, screen === 'game' && session.running);
  drawMinimap();
  requestAnimationFrame(frame);
}

goMenu();
requestAnimationFrame(frame);

// hata ayıklama / test için
window.__kart = { get track() { return track; }, audio, keys, view, soloCfg, RACE, get session() { return session; }, get room() { return room; }, get socket() { return socket; } };
