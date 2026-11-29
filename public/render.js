import * as THREE from 'three';
import { F, TAU, MECH, clamp, lerp, angDiff } from '/shared/sim.js';
import { isStalled } from './audio.js';
import { createItemsView } from './items-view.js';

export function createRenderer(canvas, track) {
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const SKY = 0x8ec5ec;
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 140, 450);

const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 1000);

scene.add(new THREE.HemisphereLight(0xdfefff, 0x4a6a3a, 1.1));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -25, right: 25, top: 25, bottom: -25, near: 1, far: 150 });
scene.add(sun, sun.target);

function lambert(color, extra = {}) { return new THREE.MeshLambertMaterial({ color, ...extra }); }

// zemin
const ground = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), lambert(0x7dbb5a));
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
  const m = new THREE.Mesh(g, lambert(0xffffff, { vertexColors: true, side: THREE.DoubleSide }));
  m.receiveShadow = true;
  scene.add(m);
  return m;
}
const RH = track.roadHalf, WD = track.wallDist;
const offroadCol = (i, c) => c.set((Math.floor(i / 6) % 2) ? 0x5f9a45 : 0x659f49);
bandMesh(RH, WD, 0.02, offroadCol);
bandMesh(-WD, -RH, 0.02, offroadCol);
bandMesh(-RH, RH, 0.04, (i, c) => c.set(0x4b4f58));
const curbCol = (i, c) => c.set((Math.floor(i / 3) % 2) ? 0xd8322f : 0xf2f2f2);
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
  const line = new THREE.Mesh(new THREE.PlaneGeometry(RH * 2, 2.2), new THREE.MeshLambertMaterial({ map: tex }));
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
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), lambert(0xffffff), n);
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
    mesh.setColorAt(i, c.set((Math.floor(i / 5) % 2) ? 0xe94b3c : 0xf4f4f4));
  }
  mesh.castShadow = true; mesh.receiveShadow = true;
  scene.add(mesh);
}
wallMesh(WD + 0.3);
wallMesh(-WD - 0.3);

// ağaçlar (pist dışında)
{
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const trunkG = new THREE.BoxGeometry(0.8, 2, 0.8), leafG = new THREE.ConeGeometry(2.6, 6, 6);
  const trunkM = lambert(0x7a5230), leafM = lambert(0x2f7a3a, { flatShading: true });
  let placed = 0;
  for (let tries = 0; tries < 2000 && placed < 110; tries++) {
    const x = (rnd() - 0.5) * 500, z = (rnd() - 0.5) * 450;
    if (Math.abs(track.query(x, z).d) < WD + 6) continue;
    const t = new THREE.Group();
    const trunk = new THREE.Mesh(trunkG, trunkM); trunk.position.y = 1;
    const leaf = new THREE.Mesh(leafG, leafM); leaf.position.y = 5;
    const s = 0.7 + rnd() * 0.8;
    t.add(trunk, leaf); t.scale.setScalar(s); t.position.set(x, 0, z); t.rotation.y = rnd() * TAU;
    leaf.castShadow = true;
    scene.add(t); placed++;
  }
}

// ---- kutulardan araçlar ----
// Model ölçüleri: flame (egzoz alevi), engine (duman), spark (drift kıvılcımı), wheelRadius,
// cam (takip mesafesi/yüksekliği), roll (kayarken dışa yatma), lean (virajda içe yatma)
const MODEL_SPECS = {
  car:   { flameX: [0.25, -0.25], flameY: 0.75, flameZ: -1.7, engine: [1.0, -1.3], sparks: [[0.95, -1.45], [-0.95, -1.45]], wheelRadius: 0.32, camDist: 7, camHeight: 3.1, roll: 0.35, lean: 0 },
  moto:  { flameX: [0.22], flameY: 0.62, flameZ: -1.45, engine: [0.9, -0.8], sparks: [[0, -1.35]], wheelRadius: 0.45, camDist: 6.2, camHeight: 2.8, roll: 0, lean: 0.9 },
  truck: { flameX: [0.75, -0.75], flameY: 0.7, flameZ: -2.75, engine: [2.3, 1.6], sparks: [[1.35, -2.1], [-1.35, -2.1]], wheelRadius: 0.5, camDist: 9, camHeight: 4.4, roll: 0.18, lean: 0 },
};

function buildKart(mainColor, helmetColor, type) {
  const spec = MODEL_SPECS[type] || MODEL_SPECS.car;
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const wheels = [], steerPivots = [];
  const box = (w, h, d, x, y, z, color, parent = body) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lambert(color));
    m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
  };
  // hubSide: jant kapağının baktığı yönler
  const wheel = (parent, x, y, z, width, r, front, hubSides) => {
    const pivot = new THREE.Group(); pivot.position.set(x, y, z); parent.add(pivot);
    const w = box(width, r, r, 0, 0, 0, 0x15161a, pivot);
    for (const side of hubSides) box(0.06, r * 0.45, r * 0.45, side * (width / 2 + 0.015), 0, 0, 0xcfd3da, w);
    wheels.push(w); if (front) steerPivots.push(pivot);
  };
  const MAIN = mainColor, DARK = 0x22252c, GREY = 0x8a8f99, SUIT = 0xf0f0f0, GLASS = 0x9fd6ff;

  if (type === 'moto') {
    box(0.4, 0.3, 1.6, 0, 0.65, 0, MAIN);             // şasi
    box(0.55, 0.4, 0.7, 0, 0.95, 0.2, MAIN);          // depo
    box(0.45, 0.45, 0.35, 0, 1.0, 0.85, MAIN);        // ön kaporta
    box(0.3, 0.18, 0.08, 0, 1.05, 1.06, 0xfff2b0);    // far
    box(0.42, 0.18, 0.8, 0, 0.9, -0.55, DARK);        // sele
    box(0.35, 0.22, 0.45, 0, 0.98, -1.05, MAIN);      // kuyruk
    box(0.5, 0.35, 0.6, 0, 0.5, 0.1, GREY);           // motor
    box(0.16, 0.16, 0.9, 0.22, 0.62, -0.95, GREY);    // egzoz
    box(0.12, 0.7, 0.12, 0, 0.75, 1.05, DARK);        // ön çatal
    box(1.0, 0.09, 0.09, 0, 1.32, 0.7, DARK);         // gidon
    box(0.55, 0.65, 0.4, 0, 1.4, -0.3, SUIT).rotation.x = 0.35;  // sürücü gövde
    box(0.14, 0.14, 0.75, 0.34, 1.45, 0.2, SUIT);     // kollar
    box(0.14, 0.14, 0.75, -0.34, 1.45, 0.2, SUIT);
    box(0.18, 0.55, 0.25, 0.3, 0.85, -0.15, DARK);    // bacaklar
    box(0.18, 0.55, 0.25, -0.3, 0.85, -0.15, DARK);
    box(0.52, 0.5, 0.55, 0, 1.97, -0.05, helmetColor);// kask
    box(0.44, 0.18, 0.06, 0, 1.98, 0.25, DARK);       // vizör
    wheel(body, 0, 0.45, 1.2, 0.28, 0.9, true, [1, -1]);   // tekerlekler gövdeyle birlikte yatar
    wheel(body, 0, 0.45, -1.05, 0.36, 0.9, false, [1, -1]);
  } else if (type === 'truck') {
    box(2.3, 0.35, 5.0, 0, 0.75, 0, DARK);            // şasi
    box(2.5, 1.6, 1.6, 0, 1.75, 1.5, MAIN);           // kabin
    box(2.1, 0.65, 0.08, 0, 2.1, 2.31, GLASS);        // ön cam
    box(0.08, 0.55, 0.8, 1.26, 2.1, 1.6, GLASS);      // yan camlar
    box(0.08, 0.55, 0.8, -1.26, 2.1, 1.6, GLASS);
    box(2.6, 0.4, 0.35, 0, 0.8, 2.5, GREY);           // ön tampon
    box(0.35, 0.22, 0.06, 0.85, 1.2, 2.33, 0xfff2b0); // farlar
    box(0.35, 0.22, 0.06, -0.85, 1.2, 2.33, 0xfff2b0);
    box(0.6, 0.35, 0.6, 0, 2.72, 1.5, helmetColor);   // tepe lambası (kendi aracını ayırt etmek için)
    box(2.5, 1.35, 3.0, 0, 1.65, -0.95, 0xd9dde4);    // kasa
    box(2.54, 0.35, 3.04, 0, 1.65, -0.95, MAIN);      // kasa şeridi
    box(0.22, 1.5, 0.22, 1.05, 2.4, 0.62, GREY);      // egzoz boruları
    box(0.22, 1.5, 0.22, -1.05, 2.4, 0.62, GREY);
    box(0.3, 0.25, 0.1, 0.85, 0.75, -2.52, 0xff3b30); // stop lambaları
    box(0.3, 0.25, 0.1, -0.85, 0.75, -2.52, 0xff3b30);
    for (const [z, front] of [[1.6, true], [-0.7, false], [-1.85, false]]) {
      for (const side of [1, -1]) wheel(root, side * 1.3, 0.5, z, 0.5, 1.0, front, [side]);
    }
  } else {
    box(1.6, 0.35, 2.6, 0, 0.45, 0, MAIN);            // şasi
    box(1.2, 0.3, 0.8, 0, 0.45, 1.6, MAIN);           // burun
    box(1.9, 0.22, 0.3, 0, 0.35, 2.05, DARK);         // ön tampon
    box(0.35, 0.35, 1.4, 0.95, 0.45, -0.1, 0xffd23f); // yan kasalar
    box(0.35, 0.35, 1.4, -0.95, 0.45, -0.1, 0xffd23f);
    box(0.9, 0.6, 0.45, 0, 0.85, -0.75, DARK);        // koltuk
    box(0.7, 0.55, 0.5, 0, 0.95, -0.35, SUIT);        // sürücü gövde
    box(0.6, 0.55, 0.6, 0, 1.5, -0.35, helmetColor);  // kask
    box(0.5, 0.2, 0.06, 0, 1.52, -0.04, DARK);        // vizör
    box(0.55, 0.08, 0.08, 0, 1.0, 0.3, DARK);         // direksiyon
    box(0.8, 0.4, 0.5, 0, 0.75, -1.2, GREY);          // motor
    box(0.12, 0.5, 0.12, 0.6, 0.95, -1.35, DARK);     // kanat ayakları
    box(0.12, 0.5, 0.12, -0.6, 0.95, -1.35, DARK);
    box(1.8, 0.08, 0.45, 0, 1.22, -1.4, MAIN);        // arka kanat
    box(0.16, 0.16, 0.4, 0.25, 0.75, -1.5, GREY);     // egzozlar
    box(0.16, 0.16, 0.4, -0.25, 0.75, -1.5, GREY);
    for (const [x, z, front] of [[0.95, 1.05, true], [-0.95, 1.05, true], [0.95, -0.95, false], [-0.95, -0.95, false]]) {
      wheel(root, x, front ? 0.3 : 0.35, z, front ? 0.35 : 0.45, front ? 0.6 : 0.7, front, [Math.sign(x)]);
    }
  }

  // turbo alevi
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xff8a1f, transparent: true, opacity: 0.9 });
  const flames = spec.flameX.map(x => {
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.16, 1, 6), flameMat);
    f.rotation.x = -Math.PI / 2; // uç geriye
    f.position.set(x, spec.flameY, spec.flameZ);
    body.add(f); return f;
  });
  // drift kıvılcımları
  const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.95 });
  const sparks = spec.sparks.map(([x, z]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), sparkMat);
    m.position.set(x, 0.15, z);
    root.add(m); return m;
  });
  return { root, body, wheels, steerPivots, flames, flameMat, sparks, sparkMat, spec };
}
/* ===================== duman (motor patlaması) ===================== */
const smoke = [];
{
  const g = new THREE.BoxGeometry(0.6, 0.6, 0.6);
  for (let i = 0; i < 140; i++) {
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0x555555, transparent: true, opacity: 0, depthWrite: false }));
    m.visible = false; scene.add(m);
    smoke.push({ mesh: m, life: 0, max: 1, vx: 0, vy: 0, vz: 0, grow: 1 });
  }
}
const enginePos = new THREE.Vector3();
let smokeCursor = 0;
function spawnSmoke(view, count, burst) {
  view.root.updateMatrixWorld();
  view.root.localToWorld(enginePos.set(0, view.spec.engine[0], view.spec.engine[1]));
  for (let k = 0; k < count; k++) {
    const p = smoke[smokeCursor]; smokeCursor = (smokeCursor + 1) % smoke.length;
    const fire = burst && k < 5;
    p.max = p.life = burst ? 0.8 + Math.random() * 0.6 : 1.2 + Math.random() * 0.8;
    p.vx = (Math.random() - 0.5) * (burst ? 4 : 0.8);
    p.vz = (Math.random() - 0.5) * (burst ? 4 : 0.8);
    p.vy = burst ? 2 + Math.random() * 3 : 1 + Math.random() * 1.2;
    p.grow = burst ? 2 : 1.2;
    p.mesh.material.color.set(fire ? 0xff8a1f : (burst ? 0x2e2e2e : 0x6a6a6a));
    p.mesh.position.copy(enginePos);
    p.mesh.rotation.set(Math.random() * 3, Math.random() * 3, 0);
    p.mesh.visible = true;
  }
}
function updateSmoke(dt) {
  for (const p of smoke) {
    if (p.life <= 0) continue;
    p.life -= dt;
    if (p.life <= 0) { p.mesh.visible = false; continue; }
    const age = 1 - p.life / p.max;
    p.mesh.position.x += p.vx * dt; p.mesh.position.y += p.vy * dt; p.mesh.position.z += p.vz * dt;
    p.vx *= 0.96; p.vz *= 0.96;
    p.mesh.scale.setScalar(0.6 + age * p.grow);
    p.mesh.material.opacity = 0.5 * (1 - age);
  }
}

/* ===================== kamera ===================== */
const cam = { yaw: 0, shake: 0, inited: false };
const tmpV = new THREE.Vector3(), lookV = new THREE.Vector3();

// ---- arabalar ----
let views = new Map(); // arabaId → görünüm
const itemsView = createItemsView(scene);

function disposeView(v) {
  scene.remove(v.root);
  v.root.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
}
function snapshotCar(v, k) { const p = v.prev; p.x = k.x; p.z = k.z; p.heading = k.heading; p.moveDir = k.moveDir; }

// yeni yarış: araba modellerini listeye göre yeniden kurar, duman ve kamerayı sıfırlar
function setCars(cars, meId) {
  for (const v of views.values()) disposeView(v);
  views = new Map(cars.map(car => {
    const v = buildKart(car.color, car.id === meId ? 0xff5a3c : 0xf4f4f4, car.kart.vehicle);
    v.steerVis = 0; v.smokeAcc = 0; v.spin = 0; v.scale = 1; v.teleportSeq = car.kart.teleportSeq;
    v.prev = {}; snapshotCar(v, car.kart);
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
  for (const p of smoke) { p.life = 0; p.mesh.visible = false; }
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
  v.body.position.set(sputter ? (Math.random() - 0.5) * 0.06 : 0, sputter ? Math.random() * 0.04 : 0, 0);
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
  v.flameMat.color.set(kart.bigActive ? 0xff7a1a : 0x6cc8ff);

  const showSparks = kart.drifting && Math.abs(kart.slip) > F.slipThreshold;
  for (const s of v.sparks) {
    s.visible = showSparks;
    s.scale.setScalar(0.6 + Math.random() * 0.8);
  }
  if (kart.driftHitWall) v.sparkMat.color.set(0x999999);
  else if (kart.driftTime >= F.miniMinTime) v.sparkMat.color.set(0x4fb6ff);
  else v.sparkMat.color.set(0xffe08a);
  return { x, z, heading };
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
  updateSmoke(dt);
  padTexture.offset.y = (padTexture.offset.y - dt * 2.5) % 1;
  itemsView.update(items, cars, views, dt);
  if (!mine) { renderer.render(scene, camera); return; }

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
  lookV.set(x + Math.sin(cam.yaw) * 4, 1.2, z + Math.cos(cam.yaw) * 4);
  camera.lookAt(lookV);
  const fov = 68 + speedN * 6 + kart.boostExtra * 18;
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = lerp(camera.fov, fov, 1 - Math.exp(-6 * dt)); camera.updateProjectionMatrix(); }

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
