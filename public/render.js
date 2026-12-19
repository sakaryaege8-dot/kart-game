import * as THREE from 'three';
import { F, TAU, MECH, JUMP, TRAPS, heightAt, sectionAt, edgeAt, inLake, clamp, lerp, angDiff, airFlight } from '/shared/sim.js';
import { isStalled } from './audio.js';
import { createItemsView } from './items-view.js';
import { toon, createSky } from './toon.js';
import { THEMES } from './themes.js';
import { buildTraps, buildSections, buildGumballs, buildIce, buildLake, buildSnowballs, buildGeysers, buildRocks, buildBelts, buildLasers } from './traps.js';
import { createEmbers } from './volcano.js';
import { buildStation, createStars, buildJump } from './space.js';
import { buildTables, buildBarriers, buildDominoes } from './toys.js';
import { createSnowfall } from './ice.js';
import { createScenery } from './scenery.js';
import { buildKart } from './vehicles.js';
import { createEffects } from './effects.js';
import { createGhosts } from './glitch.js';
import { createNameTag } from './nametags.js';
import { createGroundGeometry, drapeLevel, tiltAt } from './hills.js';
import { buildRailway, atCrossing } from './train.js';
import { buildStorm } from './storm.js';
import { buildTornadoes } from './tornado.js';
import { createTrails, createArenaFx } from './arena-view.js';
import { buildArena } from './arena-world.js';
import { buildBombPark } from './bomb-world.js';
import { buildSumoRing } from './sumo-world.js';
import { buildEscapeRoad } from './escape-world.js';
import { buildPaintSquare } from './paint-world.js';
import { buildGoldMine } from './gold-world.js';
import { buildFootballPitch } from './football-world.js';
import { TRAIL } from '/shared/arena.js';

export function createRenderer(canvas, initialTrack) {
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });   // iki kartlı dizüstünde güçlü kart istenir (Windows yine de dahiliyi verebilir)
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xffffff, 200, 680);
const sky = createSky();
scene.add(sky);

const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 1000);

const skyLight = new THREE.HemisphereLight(0xeaf6ff, 0x7fb85c, 1.5);
scene.add(skyLight);
const sun = new THREE.DirectionalLight(0xfff1d6, 2.0);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.normalBias = 0.03;
Object.assign(sun.shadow.camera, { left: -25, right: 25, top: 25, bottom: -25, near: 1, far: 150 });
scene.add(sun, sun.target);

// zemin: iki tonlu kareler (rengi temadan)
const groundCanvas = document.createElement('canvas'); groundCanvas.width = groundCanvas.height = 64;
const grassTexture = (() => {
  const tex = new THREE.CanvasTexture(groundCanvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(50, 50);
  tex.anisotropy = 4;
  return tex;
})();
const ground = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), toon(0xffffff, { map: grassTexture }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
function paintTheme(theme) {
  const g = groundCanvas.getContext('2d');
  g.fillStyle = theme.ground[0]; g.fillRect(0, 0, 64, 64);
  g.fillStyle = theme.ground[1]; g.fillRect(0, 0, 32, 32); g.fillRect(32, 32, 32, 32);
  grassTexture.needsUpdate = true;
  sky.userData.paint(theme.sky);
  scene.fog.color.set(theme.sky.low);
  scene.fog.near = 200; scene.fog.far = 680;           // fırtınalı haritadan dönünce eski haline
  skyLight.groundColor.set(theme.bounce || 0x7fb85c);  // yerden yansıyan ışık
  ground.visible = !theme.space;                       // uzayda zemin yok, pistin altında istasyon güvertesi var
  sun.color.set(theme.sun || 0xfff1d6);                // gün batımı gibi temalar ışığın rengini de değiştirir
  skyLight.color.set(theme.ambient || 0xeaf6ff);
}

// haritaya bağlı her şey (pist, duvarlar, çevre) bu grupta; harita değişince yeniden kurulur
let track, RH, level, scenery, roadSurface, padTexture, rollGumballs, rollSnowballs, runGeysers, dropRocks, bobSprings, tipDominoes, snowfall, dustColor, runBelts, runLasers, runJump, runTrain, runStorm, runTornadoes;

const hillAt = (x, z) => heightAt(track, x, z);     // yokuşlu haritada zeminin yüksekliği
const flatGround = ground.geometry;

// pist bantları (merkez çizgisinden ofsetli şeritler)
function bandMesh(o1, o2, y, colorAt) {
  const n = track.n, { px, pz, nx, nz } = track;
  // yokuşta geniş bantlar enine de bölünür ki zemine otursun
  const strips = track.hills.length ? Math.ceil(Math.abs(o2 - o1) / 2.5) : 1;
  const pos = new Float32Array(n * 18 * strips), col = new Float32Array(n * 18 * strips);
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const at = (k, o) => {
      const w = Math.sign(o) * Math.min(Math.abs(o), track.edge[k]);
      return [px[k] + nx[k] * w, pz[k] + nz[k] * w];
    };
    colorAt(i, c);
    for (let s = 0; s < strips; s++) {
      const from = lerp(o1, o2, s / strips), to = lerp(o1, o2, (s + 1) / strips);
      const a = at(i, from), b = at(i, to), cc = at(j, from), d = at(j, to);
      const verts = sectionAt(track, i) ? [a, a, a, a, a, a] : [a, b, cc, b, d, cc];
      for (let v = 0; v < 6; v++) {
        const o = ((i * strips + s) * 6 + v) * 3;
        pos[o] = verts[v][0]; pos[o + 1] = y; pos[o + 2] = verts[v][1];
        col[o] = c.r; col[o + 1] = c.g; col[o + 2] = c.b;
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, toon(0xffffff, { vertexColors: true, side: THREE.DoubleSide }));
  m.receiveShadow = true;
  m.userData.drape = true;                          // köşeleri zemine oturtulur
  level.add(m);
  return m;
}

// İz Arenası'nda pist yoktur: yarışa özgü hareketli süslerin hepsi boş kalır
function buildArenaLevel() {
  RH = track.roadHalf;
  paintTheme(THEMES[track.theme]);
  // önceki harita yokuşluysa zemin tepeli kalmasın (araçlar tepeciklerin içinde kayboluyordu)
  if (ground.geometry !== flatGround) { ground.geometry.dispose(); ground.geometry = flatGround; }
  const decor = track.bomb ? buildBombPark(level) : track.sumo ? buildSumoRing(level) : track.escape ? buildEscapeRoad(level) : track.paint ? buildPaintSquare(level) : track.gold ? buildGoldMine(level) : track.football ? buildFootballPitch(level, track.field) : buildArena(level);
  const none = () => {};
  rollGumballs = rollSnowballs = runGeysers = dropRocks = bobSprings = tipDominoes = runBelts = runLasers = runJump = runTrain = runStorm = runTornadoes = none;
  roadSurface = { emissive: new THREE.Color() };
  scenery = { update: (dt, target) => decor.update(dt, camera, target), shrink: decor.shrink, bombs: decor.bombs || none, live: decor.live || none };
  padTexture = { offset: { y: 0 } };
  snowfall = null; dustColor = undefined;
}

function buildLevel() {
if (track.arena) { buildArenaLevel(); return; }
const WD = track.wallDist;
RH = track.roadHalf;
const theme = THEMES[track.theme];
paintTheme(theme);
const offroadCol = (i, c) => c.set(theme.offroad[Math.floor(i / 6) % 2]); // yol kenarı şeridi
bandMesh(RH, WD, 0.02, offroadCol);
bandMesh(-WD, -RH, 0.02, offroadCol);
roadSurface = bandMesh(-RH, RH, 0.04, (i, c) => c.set(theme.road)).material;
// kenar çizgileri ve kesik orta çizgi
bandMesh(RH - 1.35, RH - 1.1, 0.05, (i, c) => c.set(0xffffff));
bandMesh(-RH + 1.1, -RH + 1.35, 0.05, (i, c) => c.set(0xffffff));
bandMesh(-0.14, 0.14, 0.05, (i, c) => c.set((i % 6) < 3 ? theme.centerLine : theme.road));
const curbCol = (i, c) => c.set(theme.curb[Math.floor(i / 3) % 2]);
bandMesh(RH - 0.9, RH, 0.06, curbCol);
bandMesh(-RH, -RH + 0.9, 0.06, curbCol);
// başlangıç çizgisi (dama)
{
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 16;
  const x = cv.getContext('2d');
  for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) {
    x.fillStyle = (i + j) % 2 ? '#111' : '#fff'; x.fillRect(i * 8, j * 8, 8, 8);
  }
  const tex = new THREE.CanvasTexture(cv); tex.magFilter = THREE.NearestFilter;
  const line = new THREE.Mesh(new THREE.PlaneGeometry(RH * 2, 2.2), toon(0xffffff, { map: tex }));
  line.rotation.x = -Math.PI / 2;
  line.rotation.z = Math.atan2(track.tx[0], track.tz[0]);
  line.position.set(track.px[0], 0.07, track.pz[0]);
  line.receiveShadow = true;
  level.add(line);
}

// hız pedleri: yerde akan oklu şeritler
padTexture = (() => {
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 64;
  const g = cv.getContext('2d');
  g.fillStyle = '#0b4f63'; g.fillRect(0, 0, 64, 64);
  g.strokeStyle = '#4ff2ff'; g.lineWidth = 10; g.lineJoin = 'miter';
  g.beginPath(); g.moveTo(8, 44); g.lineTo(32, 18); g.lineTo(56, 44); g.stroke();
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(1, 2);
  return tex;
})();
for (const p of track.pads || []) {
  const pad = new THREE.Group();
  pad.position.set(p.x, 0.09, p.z);
  pad.rotation.y = Math.atan2(p.tx, p.tz);
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(MECH.pad.halfWidth * 2, MECH.pad.halfLength * 2), new THREE.MeshBasicMaterial({ map: padTexture }));
  plane.rotation.set(-Math.PI / 2, 0, Math.PI); // oklar sürüş yönünü gösterir
  pad.add(plane); level.add(pad);
}

// duvarlar (instanced kutular)
function wallMesh(side) {
  const n = track.n, { px, pz, nx, nz } = track;
  const H = 1.3, T = 0.6;
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), toon(0xffffff), n);
  const rail = new THREE.InstancedMesh(mesh.geometry, toon(0xffffff), n); // üstteki açık renk korkuluk
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const oi = side * (edgeAt(track, i, side) + 0.3), oj = side * (edgeAt(track, j, side) + 0.3);
    const ax = px[i] + nx[i] * oi, az = pz[i] + nz[i] * oi;
    const bx = px[j] + nx[j] * oj, bz = pz[j] + nz[j] * oj;
    const gone = sectionAt(track, i) || atCrossing(track, (ax + bx) / 2, (az + bz) / 2) ? 0 : 1;   // bölümlerde ve ray geçişinde duvar yok
    const len = Math.hypot(bx - ax, bz - az);
    q.setFromAxisAngle(up, Math.atan2(bx - ax, bz - az));
    m4.compose(p.set((ax + bx) / 2, H / 2, (az + bz) / 2), q, sc.set(T, H, len + 0.08).multiplyScalar(gone));
    mesh.setMatrixAt(i, m4);
    mesh.setColorAt(i, c.set(theme.wall[Math.floor(i / 5) % 2]));
    m4.compose(p.set((ax + bx) / 2, H + 0.09, (az + bz) / 2), q, sc.set(T + 0.18, 0.18, len + 0.1).multiplyScalar(gone));
    rail.setMatrixAt(i, m4);
  }
  mesh.castShadow = true; mesh.receiveShadow = true;
  level.add(mesh, rail);
}
wallMesh(1);
wallMesh(-1);

if (theme.space) buildStation(level, track);

// ağaçlar, tribünler, start kapısı, tepeler ve süsler
scenery = createScenery(level, track, theme);
buildTraps(level, track);
buildIce(level, track);
runBelts = buildBelts(level, track);
runLasers = buildLasers(level, track);
buildLake(level, track);
rollSnowballs = buildSnowballs(level, track);
runGeysers = buildGeysers(level, track);
dropRocks = buildRocks(level, track);
buildTables(level, track);
bobSprings = buildBarriers(level, track);
tipDominoes = buildDominoes(level, track);
dustColor = theme.dust;
// havada uçuşanlar (uzayda: kameranın çevresindeki yıldızlar ve gezegen)
snowfall = theme.snowfall ? createSnowfall(level) : theme.embers ? createEmbers(level) : theme.space ? createStars(level) : null;
buildSections(level, track);
runJump = buildJump(level, track);
rollGumballs = buildGumballs(level, track);
runTrain = buildRailway(level, track, hillAt);
runStorm = buildStorm(level, track, scene.fog, THEMES[track.theme].sky.low);
runTornadoes = buildTornadoes(level, track, hillAt);

// yokuşlu haritada zemin ve üstündeki her şey tepelere oturtulur
if (ground.geometry !== flatGround) ground.geometry.dispose();
ground.geometry = track.hills.length ? createGroundGeometry(hillAt) : flatGround;
if (track.hills.length) drapeLevel(level, hillAt);
}

// eski haritanın geometri, malzeme ve dokularını bırakır (paylaşılan dış çizgi malzemesi hariç)
function disposeLevel() {
  scene.remove(level);
  level.traverse(o => {
    o.geometry?.dispose();
    for (const m of [o.material].flat()) if (m && !m.userData.shared) { m.map?.dispose(); m.dispose(); }
    if (o.isInstancedMesh) o.dispose();
  });
}
// grafik kademesi (quality.js): 3 yüksek, 2 orta (manzara gölgesiz), 1 düşük (biraz bulanık), 0 en düşük (bulanık, hiç gölge yok).
let quality = 3;
function applyCasters() {
  level.traverse(o => {
    if (o.userData.casts === undefined) o.userData.casts = o.castShadow;
    o.castShadow = o.userData.casts && quality >= 3;
  });
}
function setQuality(tier) {
  quality = tier;
  const one = Math.min(devicePixelRatio, 1);
  renderer.setPixelRatio([one * 0.6, one * 0.75, one, Math.min(devicePixelRatio, 2)][tier]);
  sun.castShadow = tier > 0;
  const size = tier >= 3 ? 2048 : 1024;
  if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); sun.shadow.map?.dispose(); sun.shadow.map = null; }
  applyCasters();
}
function setTrack(next) {
  if (next === track) return;
  if (level) disposeLevel();
  track = next;
  level = new THREE.Group(); scene.add(level);
  buildLevel();
  applyCasters();
}
setTrack(initialTrack);

/* ===================== efektler ===================== */
const effects = createEffects(scene, camera, hillAt);
const enginePos = new THREE.Vector3();
function spawnSmoke(view, count, burst) {
  view.root.updateMatrixWorld();
  view.root.localToWorld(enginePos.set(0, view.spec.engine[0], view.spec.engine[1]));
  effects.engineSmoke(enginePos, count, burst);
}

/* ===================== kamera ===================== */
const cam = { yaw: 0, shake: 0, inited: false, air: 0 };
const tmpV = new THREE.Vector3(), lookV = new THREE.Vector3();

// ---- arabalar ----
let views = new Map(); // arabaId → görünüm
const itemsView = createItemsView(scene, hillAt);
const ghosts = createGhosts(scene, hillAt);
const trails = createTrails(scene);
const arenaFx = createArenaFx(scene);
const tails = new Map();

function disposeView(v) {
  scene.remove(v.root);
  if (v.tag) { scene.remove(v.tag.sprite); v.tag.dispose(); }
  v.root.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material && !o.material.userData.shared) o.material.dispose(); });
}
function snapshotCar(v, k) { const p = v.prev; p.x = k.x; p.y = k.y; p.z = k.z; p.heading = k.heading; p.moveDir = k.moveDir; }

// yeni yarış: araba modellerini listeye göre yeniden kurar, duman ve kamerayı sıfırlar
function setCars(cars, meId) {
  for (const v of views.values()) disposeView(v);
  views = new Map(cars.map(car => {
    const v = buildKart(car.color, car.id === meId ? 0xff5a3c : 0xf4f4f4, car.kart.vehicle);
    v.root.rotation.order = 'YXZ';                  // önce yön, sonra yokuş eğimi
    v.steerVis = 0; v.smokeAcc = 0; v.spin = 0; v.scale = 1; v.teleportSeq = car.kart.teleportSeq;
    v.prev = {}; snapshotCar(v, car.kart);
    v.accel = 0; v.lastSpeed = car.kart.speed; v.pitch = 0; v.pitchVel = 0; v.wasBoost = false;
    v.trail = []; v.tireAcc = 0; v.sparkAcc = 0; v.emberAcc = 0;
    // rüzgar koridoru çizgileri
    v.wind = new THREE.Group();
    const windMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false });
    for (const [x, y] of [[1.7, 0.7], [-1.7, 0.7], [1.2, 1.9], [-1.2, 1.9], [0, 2.4]]) {
      const line = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 2.2), windMaterial);
      line.position.set(x, y, 0); v.wind.add(line);
    }
    v.wind.visible = false; v.root.add(v.wind);
    // düşük yerçekiminde tekerlerden çıkan mavi itki alevi
    v.thrust = new THREE.Group(); v.thrust.visible = false;
    const thrustMaterial = new THREE.MeshBasicMaterial({ color: 0x6ff4ff, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending });
    for (const [x, z] of v.spec.tracks.flatMap(([x, z]) => [[x, z], [x, -z]])) {
      const jet = new THREE.Mesh(new THREE.ConeGeometry(0.34, 1.7, 10).rotateX(Math.PI).translate(0, -0.85, 0), thrustMaterial);
      jet.position.set(x, 0.25, z); v.thrust.add(jet);
    }
    v.root.add(v.thrust); v.floatAcc = 0;
    scene.add(v.root);
    return [car.id, v];
  }));
  effects.reset();
  ghosts.reset();
  trails.clear();
  arenaFx.clear();
  cam.inited = false; cam.shake = 0;
  itemsView.reset();
}
// her simülasyon adımından önce: ara değerleme için önceki konumlar
function snapshot(cars) { for (const car of cars) { const v = views.get(car.id); if (v) snapshotCar(v, car.kart); } }

// offset: ağ düzeltmesini yumuşatmak için görsel kayma { x, z, heading }
function renderKart(v, kart, steer, alpha, dt, offset) {
  const prev = v.prev;
  const x = lerp(prev.x, kart.x, alpha) + (offset ? offset.x : 0), z = lerp(prev.z, kart.z, alpha) + (offset ? offset.z : 0);
  const heading = prev.heading + angDiff(kart.heading, prev.heading) * alpha + (offset ? offset.heading : 0);

  const y = lerp(prev.y, kart.y, alpha);
  const base = hillAt(x, z);
  v.root.position.set(x, base + y, z);
  v.root.rotation.x = tiltAt(hillAt, x, z, heading);
  // zıplayan pist: yere değerken ezilip havada uzar
  const hopping = kart.bounceTimer > 0 && kart.bounceWarn <= 0 && kart.jumpTime <= 0;
  v.body.scale.y = hopping ? 0.75 + Math.min(1, y / 1.4) * 0.4 : 1;
  v.root.rotation.y = heading;
  // küçültme ve kontrol kaybı (kendi etrafında dönme) yalnızca görseldir
  v.scale = lerp(v.scale, kart.shrinkTimer > 0 ? 0.55 : 1, 1 - Math.exp(-10 * dt));
  v.root.scale.setScalar(v.scale);
  if (kart.stunTimer > 0) v.spin += dt * 13;
  else v.spin = Math.abs(v.spin) < 0.02 ? 0 : lerp(v.spin % TAU, v.spin % TAU > Math.PI ? TAU : 0, 1 - Math.exp(-12 * dt));
  v.root.rotation.y += v.spin;
  const spec = v.spec;
  // araba/kamyon kayarken dışa, motosiklet virajın içine yatar
  const tilt = spec.lean ? -v.steerVis * spec.lean * clamp(Math.abs(kart.speed) / 20, 0, 1)
    : clamp(-kart.slip * spec.roll, -0.18, 0.18);
  v.body.rotation.z = lerp(v.body.rotation.z, tilt, 1 - Math.exp(-10 * dt));
  // patlamış motor titrer ve tüter
  const sputter = isStalled(kart);
  // süspansiyon: hızlanınca arkaya çöker, frende öne dalar; hızlıyken hafif titrer
  const accel = dt > 0 ? clamp((kart.speed - v.lastSpeed) / dt, -60, 60) : 0;
  v.lastSpeed = kart.speed;
  v.accel = lerp(v.accel, accel, 1 - Math.exp(-8 * dt));
  const boosting = kart.boostExtra > 0.005;
  if (boosting && !v.wasBoost) v.pitchVel -= 0.9; // turbo başlayınca burun kalkar
  v.wasBoost = boosting;
  const step = Math.min(dt, 1 / 30);
  v.pitchVel += ((clamp(-v.accel * 0.0025, -0.07, 0.07) - v.pitch) * 140 - v.pitchVel * 13) * step;
  v.pitch += v.pitchVel * step;
  // havada burun önce kalkar, inerken öne eğilir; düşerken devrilir
  const air = kart.jumpTime > 0 ? -0.22 * Math.cos(Math.PI * kart.jumpTime / airFlight(kart).time)
    : kart.fallTimer > 0 ? (JUMP.fallTime - kart.fallTimer) * 1.1 : 0;
  v.body.rotation.x = v.pitch * (spec.lean ? 0.5 : 1) + air;
  const rumble = Math.sin(performance.now() / 38 + v.root.id) * 0.012 * clamp(Math.abs(kart.speed) / 25, 0, 1);
  v.body.position.set(sputter ? (Math.random() - 0.5) * 0.06 : 0, rumble + (sputter ? Math.random() * 0.04 : 0), 0);
  if (sputter) {
    v.smokeAcc += dt * 10;
    while (v.smokeAcc >= 1) { spawnSmoke(v, 1, false); v.smokeAcc -= 1; }
  }
  for (const w of v.wheels) w.rotation.x += kart.speed * dt / spec.wheelRadius;
  v.steerVis = lerp(v.steerVis, (kart.drifting ? kart.driftDir * 0.5 : steer * 0.4), 1 - Math.exp(-12 * dt));
  for (const p of v.steerPivots) p.rotation.y = v.steerVis;

  v.wind.visible = kart.draftTimer > 0;
  if (v.wind.visible) v.wind.children.forEach((line, i) => { line.position.z = 3 - ((performance.now() / 70 + i * 1.7) % 7); });
  const boostVis = clamp(kart.boostExtra / 0.45, 0, 1.5);
  for (const f of v.flames) {
    f.visible = kart.boostExtra > 0.005;
    const flick = 0.8 + Math.random() * 0.4;
    f.scale.set(1 + boostVis * 0.6, 0.4 + boostVis * 1.6 * flick, 1 + boostVis * 0.6);
    f.position.z = spec.flameZ - f.scale.y * 0.5;
  }
  v.flameMat.color.set(kart.bigActive ? 0xff7a1a : 0x3fb4ff);

  const showSparks = kart.drifting && Math.abs(kart.slip) > F.slipThreshold;
  for (const s of v.sparks) {
    s.visible = showSparks;
    s.scale.setScalar(0.6 + Math.random() * 0.8);
  }
  if (kart.driftHitWall) v.sparkMat.color.set(0x999999);
  else if (kart.driftTime >= F.miniMinTime) v.sparkMat.color.set(0x4fb6ff);
  else v.sparkMat.color.set(0xffe08a);
  emitDriving(v, kart, x, z, dt, showSparks, boosting);
  const floating = !!kart.floaty && kart.jumpTime > 0;
  v.thrust.visible = floating;
  if (floating) {
    for (const jet of v.thrust.children) jet.scale.set(1, 0.7 + Math.random() * 0.6, 1);
    v.floatAcc += dt * 60;                                       // arkada ışık izi (halkayı yakaladıysa altın rengi)
    for (; v.floatAcc >= 1; v.floatAcc -= 1) for (const side of [1, -1]) {
      v.root.updateMatrixWorld();
      v.root.localToWorld(emberPos.set(side * 0.9, 0.4, -1.4));
      effects.ember(emberPos, 0, 0, trailColor.set(kart.ringCaught ? 0xffd23f : 0x6ff4ff));
    }
  }
  return { x, y, z, heading, base };
}

// lastik izi, duman, toz, kıvılcım ve turbo korları
const emberPos = new THREE.Vector3(), trailColor = new THREE.Color();
function emitDriving(v, kart, x, z, dt, drifting, boosting) {
  const spec = v.spec, yaw = v.root.rotation.y, sin = Math.sin(yaw), cos = Math.cos(yaw), s = v.scale;
  if (kart.jumpTime > 0 || kart.fallTimer > 0) { v.trail = []; if (!boosting) return; }
  const speed = Math.abs(kart.speed);
  const sliding = kart.icy && Math.abs(kart.slip) > 0.16 && speed > 8;   // buzda kar püskürtür, iz bırakmaz
  const skidding = drifting || sliding || (kart.stunTimer > 0 && speed > 4);
  const offroad = speed > 6 && !kart.icy && Math.abs(track.query(x, z).d) > RH;
  const tires = spec.tracks.map(([lx, lz]) => ({ x: x + (cos * lx + sin * lz) * s, z: z + (cos * lz - sin * lx) * s }));

  tires.forEach((tire, i) => {
    const last = v.trail[i];
    const far = last ? Math.hypot(tire.x - last.x, tire.z - last.z) : 0;
    const marking = skidding && !offroad && !kart.icy;
    if (!marking || far > 4) v.trail[i] = marking ? tire : null;
    else if (!last) v.trail[i] = tire;
    else if (far > 0.35) { effects.mark(last.x, last.z, tire.x, tire.z, spec.tireWidth * s); v.trail[i] = tire; }
  });

  v.tireAcc = skidding || offroad ? v.tireAcc + dt * 34 : 0;
  while (v.tireAcc >= 1) {
    v.tireAcc -= 1;
    for (const tire of tires) (offroad ? effects.dust : effects.tireSmoke)(tire.x, tire.z, s, sin * kart.speed * 0.35, cos * kart.speed * 0.35, dustColor);
  }
  v.sparkAcc = drifting ? v.sparkAcc + dt * 40 : 0;
  while (v.sparkAcc >= 1) {
    v.sparkAcc -= 1;
    for (const tire of tires) effects.spark(tire.x, tire.z, -sin * 4, -cos * 4, v.sparkMat.color);
  }
  v.emberAcc = boosting ? v.emberAcc + dt * 28 : 0;
  if (v.emberAcc >= 1) {
    v.root.updateMatrixWorld();
    while (v.emberAcc >= 1) {
      v.emberAcc -= 1;
      for (const fx of spec.flameX) {
        v.body.localToWorld(emberPos.set(fx, spec.flameY, spec.flameZ - 0.8));
        effects.ember(emberPos, sin * kart.speed * 0.5, cos * kart.speed * 0.5, v.flameMat.color);
      }
    }
  }
}


// me: takip edilen araba; offset yalnızca o araba için
function render({ cars, me, alpha, dt, steer, maxSpeed, offset, items, arena = null, lookBack = false, focus = null }) {
  let mine = null;
  tails.clear();
  for (const car of cars) {
    const v = views.get(car.id);
    if (!v) continue;
    const isMe = car === me;
    if (v.teleportSeq !== car.kart.teleportSeq) { // portal: eski konumdan kaydırma
      v.teleportSeq = car.kart.teleportSeq;
      snapshotCar(v, car.kart);
      if (isMe) cam.inited = false;
    }
    // online arenada her aracın kendi ağ düzeltmesi vardır
    const pos = renderKart(v, car.kart, isMe ? steer : 0, alpha, dt, car.offset || (isMe ? offset : null));
    // arenada elenen araç ortadan kalkar, hayalet olan yanıp söner
    v.root.visible = !car.out && !(car.tunnel > 0) && !(car.ghost > 0 && Math.floor(performance.now() / 90) % 2);   // tüneldeki görünmez
    if (arena && !(car.tunnel > 0)) tails.set(car.id, { x: pos.x - Math.sin(pos.heading) * TRAIL.tail, z: pos.z - Math.cos(pos.heading) * TRAIL.tail, cx: pos.x, cz: pos.z });
    // isim etiketi yalnızca diğer gerçek oyuncularda (botlarda ve kendi arabanda yok)
    const named = car.human && !isMe && !car.out;
    if (named && !v.tag) { v.tag = createNameTag(car.name, car.color); scene.add(v.tag.sprite); }
    if (v.tag) v.tag.sprite.visible = false;
    if (named) v.tagAt = { x: pos.x, y: pos.base + pos.y, z: pos.z };
    if (isMe) mine = { pos, v };
  }
  trails.update(arena, tails);
  if (arena) { scenery.shrink(arena.time); scenery.bombs(arena, tails); scenery.live?.(arena, alpha, me); }
  arenaFx.update(dt, arena, tails, me);
  sky.position.set(camera.position.x, 0, camera.position.z);
  // zıplayan pist: yol yanıp söner
  const springy = cars.some(c => c.kart.bounceTimer > 0);
  roadSurface.emissive.setRGB(0, 0, 0);
  if (springy) roadSurface.emissive.setRGB(0.28, 0.1, 0.42).multiplyScalar(0.55 + 0.45 * Math.sin(performance.now() / 90));
  ghosts.update(me, dt);
  const followed = me && tails.get(me.id);
  scenery.update(dt, followed ? { x: followed.cx, z: followed.cz } : null);
  bobSprings(dt);
  runBelts(dt);
  runJump(dt, cars);
  // sakızlar çarpışmayla aynı saati kullanır (kendi arabanın tahmin edilen saati, kareler arası yumuşatılmış)
  if (me) {
    const clock = me.kart.startClock - (1 - alpha) / 60;
    rollGumballs(clock); rollSnowballs(clock); runGeysers(clock); dropRocks(clock); tipDominoes(clock); runLasers(clock); runTrain(clock, dt); runTornadoes(clock);
  }
  padTexture.offset.y = (padTexture.offset.y - dt * 2.5) % 1;
  itemsView.update(items, cars, views, dt);
  if (!mine) { snowfall?.(dt, camera); effects.update(dt, 0); renderer.render(scene, camera); return; }

  const kart = me.kart, { x, z, heading } = mine.pos, prev = mine.v.prev;
  const lift = Math.max(0, mine.pos.y);            // kamera zıplamayı yumuşakça izler, düşerken aşağı inmez
  const moveDir = prev.moveDir + angDiff(kart.moveDir, prev.moveDir) * alpha + ((me.offset || offset)?.heading || 0);

  // kamera: hareket yönünü izler, drift'te araba yandan biraz görünsün
  const reversing = kart.speed < -0.5;
  let targetYaw = reversing ? heading : moveDir + angDiff(heading, moveDir) * 0.3;
  // topa kilit (Araba Futbolu): kamera aracın arkasından topa bakar; top dibindeyken yön zıplamasın
  if (focus) targetYaw = Math.hypot(focus.x - x, focus.z - z) > 5 ? Math.atan2(focus.x - x, focus.z - z) : cam.yaw;
  if (!cam.inited) { cam.yaw = targetYaw; }
  cam.yaw += angDiff(targetYaw, cam.yaw) * (1 - Math.exp(-5 * dt));
  const speedN = clamp(Math.abs(kart.speed) / maxSpeed, 0, 1.6);
  // süzülürken kamera geri ve yukarı çekilip manzarayı gösterir, inince yumuşakça döner
  cam.air = lerp(cam.air, kart.floaty && kart.jumpTime > 0 ? 1 : 0, 1 - Math.exp(-3.5 * dt));
  const wide = track.bomb ? 0.45 : track.sumo ? 0.5 : track.escape ? 0.3 : track.paint ? 0.55 : track.gold ? 0.5 : track.football ? 0.45 : track.arena ? 1 : 0;   // arenada geniş alan görünsün diye kamera iyice geride ve yüksekte
  const dist = mine.v.spec.camDist + speedN * 1.2 + cam.air * 4.5 + wide * 10, height = mine.v.spec.camHeight + cam.air * 2.2 + wide * 12;
  // geriye bakış: tuş basılıyken kamera aracın önüne geçip arkayı gösterir; geçiş anında kaymadan atlar
  const viewYaw = cam.yaw + (lookBack ? Math.PI : 0);
  const reach = lookBack ? dist * 1.1 : dist, rise = lookBack ? height * 1.75 : height;   // arkayı aracın üstünden görsün
  tmpV.set(x - Math.sin(viewYaw) * reach, rise + lift * 0.6, z - Math.cos(viewYaw) * reach);
  tmpV.y += hillAt(tmpV.x, tmpV.z);
  // öne alınan kamera gecikmeli izlerse araca yapışır; geriye bakarken doğrudan yerine konur
  if (!cam.inited || lookBack || cam.back !== lookBack) { camera.position.copy(tmpV); cam.inited = true; cam.back = lookBack; }
  camera.position.lerp(tmpV, 1 - Math.exp(-12 * dt));
  cam.shake = Math.max(0, cam.shake - dt * 2);
  if (cam.shake > 0) camera.position.add(tmpV.set((Math.random() - 0.5) * cam.shake, (Math.random() - 0.5) * cam.shake, 0));
  const ahead = lookBack ? 11 : 4 + wide * 9;                 // geriye bakarken kendi aracın ekranın altında kalır
  lookV.set(x + Math.sin(viewYaw) * ahead, mine.v.spec.lookY + lift * 0.7, z + Math.cos(viewYaw) * ahead);
  lookV.y += hillAt(lookV.x, lookV.z);
  if (focus && !lookBack) lookV.y += Math.min(6, focus.y * 0.6);          // havadaki top ekranda kalsın
  camera.lookAt(lookV);
  const fov = 68 + wide * 8 + speedN * 6 + kart.boostExtra * 18;
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = lerp(camera.fov, fov, 1 - Math.exp(-6 * dt)); camera.updateProjectionMatrix(); }

  effects.update(dt, clamp(kart.boostExtra / 0.3, 0, 1));
  snowfall?.(dt, camera);

  // gölge ışığı arabayı takip eder
  sun.position.set(x + 30, 50 + mine.pos.base, z + 20);
  sun.target.position.set(x, mine.pos.base, z);

  runStorm(kart, alpha, dt, camera);
  // kamera yerleştikten sonra: uzaklığa göre solan etiketler
  for (const car of cars) {
    const v = views.get(car.id);
    if (v?.tag && car.human && car !== me && !car.out) v.tag.place(v.tagAt, v.spec.tagY * v.scale, camera);
  }

  renderer.render(scene, camera);
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

return {
  setTrack, setCars, snapshot, render, setQuality,
  renderer, scene,                                 // ölçüm ve hata ayıklama için
  // ağ düzeltmesi: önceki kare konumunu da aynı miktarda kaydır
  shiftPrevious(carId, dx, dz, dh, dm) {
    const v = views.get(carId);
    if (v) { v.prev.x += dx; v.prev.z += dz; v.prev.heading += dh; v.prev.moveDir += dm; }
  },
  itemEvent(ev) { itemsView.onEvent(ev, views); },
  splash(carId) {
    const v = views.get(carId);
    if (!v) return;
    const { x, z } = v.root.position, q = track.query(x, z);
    const type = sectionAt(track, q.idx)?.type;
    effects.splash(x, z, inLake(track, q.idx, q.d) ? 0x8fdcff : type === 'river' ? (sectionAt(track, q.idx).space ? 0x6ff4ff : 0xff7a1f) : type === 'bridge' ? 0xff6f9f : 0x7a431f);
  },
  rockBurst(carId) {
    const v = views.get(carId);
    if (v) effects.splash(v.root.position.x, v.root.position.z, 0x8a7078);
  },
  landBurst(carId) {
    const v = views.get(carId);
    if (v) effects.splash(v.root.position.x, v.root.position.z, 0x6ff4ff);
  },
  laserBurst(carId) {
    const v = views.get(carId);
    if (v) effects.splash(v.root.position.x, v.root.position.z, 0xff3b6b);
  },
  trainBurst(carId) {
    const v = views.get(carId);
    if (v) effects.splash(v.root.position.x, v.root.position.z, 0xffc23f);
  },
  lavaBurst(carId) {
    const v = views.get(carId);
    if (v) effects.splash(v.root.position.x, v.root.position.z, 0xff7a1f);
  },
  snowBurst(carId) {
    const v = views.get(carId);
    if (v) effects.splash(v.root.position.x, v.root.position.z, 0xf4f9ff);
  },
  outBurst(carId, color) {                         // arenada elenen araç kendi renginde patlar
    const v = views.get(carId);
    if (!v) return;
    const { x, z } = v.root.position;
    arenaFx.burst(x, z, color);
    effects.splash(x, z, color);
    spawnSmoke(v, 14, true);
  },
  // arenada kutu alma ve güç kullanma halkası
  powerBurst(x, z, color, size) { arenaFx.burst(x, z, color, size, 18, false); },
  smokeBurst(carId, count) { const v = views.get(carId); if (v) spawnSmoke(v, count, true); },
  shake(amount) { cam.shake = Math.max(cam.shake, amount); },
  cut() { cam.inited = false; },                   // kamera kaymadan yeni araca atlar
};
}
