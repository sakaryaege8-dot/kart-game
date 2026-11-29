import * as THREE from 'three';
import { F, TAU, MECH, clamp, lerp, angDiff } from '/shared/sim.js';
import { isStalled } from './audio.js';
import { createItemsView } from './items-view.js';
import { toon, createSky, HORIZON } from './toon.js';
import { createScenery } from './scenery.js';
import { buildKart } from './vehicles.js';
import { createEffects } from './effects.js';

export function createRenderer(canvas, track) {
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(HORIZON, 200, 680);
const sky = createSky();
scene.add(sky);

const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 1000);

scene.add(new THREE.HemisphereLight(0xeaf6ff, 0x7fb85c, 1.5));
const sun = new THREE.DirectionalLight(0xfff1d6, 2.0);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.normalBias = 0.03;
Object.assign(sun.shadow.camera, { left: -25, right: 25, top: 25, bottom: -25, near: 1, far: 150 });
scene.add(sun, sun.target);

// zemin: biçilmiş çim şeritleri
const grassTexture = (() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  g.fillStyle = '#6fd04a'; g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#63c442'; g.fillRect(0, 0, 32, 32); g.fillRect(32, 32, 32, 32);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(50, 50);
  tex.anisotropy = 4;
  return tex;
})();
const ground = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), toon(0xffffff, { map: grassTexture }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// pist bantları (merkez çizgisinden ofsetli şeritler)
function bandMesh(o1, o2, y, colorAt) {
  const n = track.n, { px, pz, nx, nz } = track;
  const pos = new Float32Array(n * 18), col = new Float32Array(n * 18);
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a = [px[i] + nx[i] * o1, pz[i] + nz[i] * o1];
    const b = [px[i] + nx[i] * o2, pz[i] + nz[i] * o2];
    const cc = [px[j] + nx[j] * o1, pz[j] + nz[j] * o1];
    const d = [px[j] + nx[j] * o2, pz[j] + nz[j] * o2];
    const verts = [a, b, cc, b, d, cc];
    colorAt(i, c);
    for (let v = 0; v < 6; v++) {
      const o = (i * 6 + v) * 3;
      pos[o] = verts[v][0]; pos[o + 1] = y; pos[o + 2] = verts[v][1];
      col[o] = c.r; col[o + 1] = c.g; col[o + 2] = c.b;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, toon(0xffffff, { vertexColors: true, side: THREE.DoubleSide }));
  m.receiveShadow = true;
  scene.add(m);
  return m;
}
const RH = track.roadHalf, WD = track.wallDist;
const offroadCol = (i, c) => c.set((Math.floor(i / 6) % 2) ? 0xf2c463 : 0xeaba57); // kum şeridi
bandMesh(RH, WD, 0.02, offroadCol);
bandMesh(-WD, -RH, 0.02, offroadCol);
bandMesh(-RH, RH, 0.04, (i, c) => c.set(0x59607a));
// kenar çizgileri ve kesik orta çizgi
bandMesh(RH - 1.35, RH - 1.1, 0.05, (i, c) => c.set(0xffffff));
bandMesh(-RH + 1.1, -RH + 1.35, 0.05, (i, c) => c.set(0xffffff));
bandMesh(-0.14, 0.14, 0.05, (i, c) => c.set((i % 6) < 3 ? 0xdfe4f5 : 0x59607a));
const curbCol = (i, c) => c.set((Math.floor(i / 3) % 2) ? 0xff3d4f : 0xffffff);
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
  scene.add(line);
}

// hız pedleri: yerde akan oklu şeritler
const padTexture = (() => {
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
  pad.add(plane); scene.add(pad);
}

// duvarlar (instanced kutular)
function wallMesh(offset) {
  const n = track.n, { px, pz, nx, nz } = track;
  const H = 1.3, T = 0.6;
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), toon(0xffffff), n);
  const rail = new THREE.InstancedMesh(mesh.geometry, toon(0xffffff), n); // üstteki açık renk korkuluk
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = px[i] + nx[i] * offset, az = pz[i] + nz[i] * offset;
    const bx = px[j] + nx[j] * offset, bz = pz[j] + nz[j] * offset;
    const len = Math.hypot(bx - ax, bz - az);
    q.setFromAxisAngle(up, Math.atan2(bx - ax, bz - az));
    m4.compose(p.set((ax + bx) / 2, H / 2, (az + bz) / 2), q, sc.set(T, H, len + 0.08));
    mesh.setMatrixAt(i, m4);
    mesh.setColorAt(i, c.set((Math.floor(i / 5) % 2) ? 0x2f8cff : 0xffd02e));
    m4.compose(p.set((ax + bx) / 2, H + 0.09, (az + bz) / 2), q, sc.set(T + 0.18, 0.18, len + 0.1));
    rail.setMatrixAt(i, m4);
  }
  mesh.castShadow = true; mesh.receiveShadow = true;
  scene.add(mesh, rail);
}
wallMesh(WD + 0.3);
wallMesh(-WD - 0.3);

// ağaçlar, tribünler, start kapısı, tepeler ve süsler
const scenery = createScenery(scene, track);

/* ===================== efektler ===================== */
const effects = createEffects(scene, camera);
const enginePos = new THREE.Vector3();
function spawnSmoke(view, count, burst) {
  view.root.updateMatrixWorld();
  view.root.localToWorld(enginePos.set(0, view.spec.engine[0], view.spec.engine[1]));
  effects.engineSmoke(enginePos, count, burst);
}

/* ===================== kamera ===================== */
const cam = { yaw: 0, shake: 0, inited: false };
const tmpV = new THREE.Vector3(), lookV = new THREE.Vector3();

// ---- arabalar ----
let views = new Map(); // arabaId → görünüm
const itemsView = createItemsView(scene);

function disposeView(v) {
  scene.remove(v.root);
  v.root.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material && !o.material.userData.shared) o.material.dispose(); });
}
function snapshotCar(v, k) { const p = v.prev; p.x = k.x; p.z = k.z; p.heading = k.heading; p.moveDir = k.moveDir; }

// yeni yarış: araba modellerini listeye göre yeniden kurar, duman ve kamerayı sıfırlar
function setCars(cars, meId) {
  for (const v of views.values()) disposeView(v);
  views = new Map(cars.map(car => {
    const v = buildKart(car.color, car.id === meId ? 0xff5a3c : 0xf4f4f4, car.kart.vehicle);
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
    scene.add(v.root);
    return [car.id, v];
  }));
  effects.reset();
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

  v.root.position.set(x, 0, z);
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
  v.body.rotation.x = v.pitch * (spec.lean ? 0.5 : 1);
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
  return { x, z, heading };
}

// lastik izi, duman, toz, kıvılcım ve turbo korları
const emberPos = new THREE.Vector3();
function emitDriving(v, kart, x, z, dt, drifting, boosting) {
  const spec = v.spec, yaw = v.root.rotation.y, sin = Math.sin(yaw), cos = Math.cos(yaw), s = v.scale;
  const speed = Math.abs(kart.speed);
  const skidding = drifting || (kart.stunTimer > 0 && speed > 4);
  const offroad = speed > 6 && Math.abs(track.query(x, z).d) > RH;
  const tires = spec.tracks.map(([lx, lz]) => ({ x: x + (cos * lx + sin * lz) * s, z: z + (cos * lz - sin * lx) * s }));

  tires.forEach((tire, i) => {
    const last = v.trail[i];
    const far = last ? Math.hypot(tire.x - last.x, tire.z - last.z) : 0;
    if (!skidding || offroad || far > 4) v.trail[i] = skidding && !offroad ? tire : null;
    else if (!last) v.trail[i] = tire;
    else if (far > 0.35) { effects.mark(last.x, last.z, tire.x, tire.z, spec.tireWidth * s); v.trail[i] = tire; }
  });

  v.tireAcc = skidding || offroad ? v.tireAcc + dt * 34 : 0;
  while (v.tireAcc >= 1) {
    v.tireAcc -= 1;
    for (const tire of tires) (offroad ? effects.dust : effects.tireSmoke)(tire.x, tire.z, s, sin * kart.speed * 0.35, cos * kart.speed * 0.35);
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
function render({ cars, me, alpha, dt, steer, maxSpeed, offset, items }) {
  let mine = null;
  for (const car of cars) {
    const v = views.get(car.id);
    if (!v) continue;
    const isMe = car === me;
    if (v.teleportSeq !== car.kart.teleportSeq) { // portal: eski konumdan kaydırma
      v.teleportSeq = car.kart.teleportSeq;
      snapshotCar(v, car.kart);
      if (isMe) cam.inited = false;
    }
    const pos = renderKart(v, car.kart, isMe ? steer : 0, alpha, dt, isMe ? offset : null);
    if (isMe) mine = { pos, v };
  }
  sky.position.set(camera.position.x, 0, camera.position.z);
  scenery.update(dt);
  padTexture.offset.y = (padTexture.offset.y - dt * 2.5) % 1;
  itemsView.update(items, cars, views, dt);
  if (!mine) { effects.update(dt, 0); renderer.render(scene, camera); return; }

  const kart = me.kart, { x, z, heading } = mine.pos, prev = mine.v.prev;
  const moveDir = prev.moveDir + angDiff(kart.moveDir, prev.moveDir) * alpha + (offset ? offset.heading : 0);

  // kamera: hareket yönünü izler, drift'te araba yandan biraz görünsün
  const reversing = kart.speed < -0.5;
  const targetYaw = reversing ? heading : moveDir + angDiff(heading, moveDir) * 0.3;
  if (!cam.inited) { cam.yaw = targetYaw; }
  cam.yaw += angDiff(targetYaw, cam.yaw) * (1 - Math.exp(-5 * dt));
  const speedN = clamp(Math.abs(kart.speed) / maxSpeed, 0, 1.6);
  const dist = mine.v.spec.camDist + speedN * 1.2, height = mine.v.spec.camHeight;
  tmpV.set(x - Math.sin(cam.yaw) * dist, height, z - Math.cos(cam.yaw) * dist);
  if (!cam.inited) { camera.position.copy(tmpV); cam.inited = true; }
  camera.position.lerp(tmpV, 1 - Math.exp(-12 * dt));
  cam.shake = Math.max(0, cam.shake - dt * 2);
  if (cam.shake > 0) camera.position.add(tmpV.set((Math.random() - 0.5) * cam.shake, (Math.random() - 0.5) * cam.shake, 0));
  lookV.set(x + Math.sin(cam.yaw) * 4, mine.v.spec.lookY, z + Math.cos(cam.yaw) * 4);
  camera.lookAt(lookV);
  const fov = 68 + speedN * 6 + kart.boostExtra * 18;
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = lerp(camera.fov, fov, 1 - Math.exp(-6 * dt)); camera.updateProjectionMatrix(); }

  effects.update(dt, clamp(kart.boostExtra / 0.3, 0, 1));

  // gölge ışığı arabayı takip eder
  sun.position.set(x + 30, 50, z + 20);
  sun.target.position.set(x, 0, z);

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
  setCars, snapshot, render,
  // ağ düzeltmesi: önceki kare konumunu da aynı miktarda kaydır
  shiftPrevious(carId, dx, dz, dh, dm) {
    const v = views.get(carId);
    if (v) { v.prev.x += dx; v.prev.z += dz; v.prev.heading += dh; v.prev.moveDir += dm; }
  },
  itemEvent(ev) { itemsView.onEvent(ev, views); },
  smokeBurst(carId, count) { const v = views.get(carId); if (v) spawnSmoke(v, count, true); },
  shake(amount) { cam.shake = Math.max(cam.shake, amount); },
};
}
