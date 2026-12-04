// Boya Meydanı'nın dünyası: kare karolu zemin (her karo sahibinin renginde), çevresinde alçak tahta duvar.
// Zemin tek bir tuval dokusudur; yalnızca rengi değişen karolar yeniden çizilir. Yalnızca görünüm.
import * as THREE from 'three';
import { PAINT, PAINT_HALF } from '/shared/paint.js';
import { toon, addOutline, bake } from './toon.js';

const N = PAINT.cells, PX = 16, H = PAINT_HALF;       // PX: bir karonun dokudaki boyu
const EMPTY = '#efe6d4', GROUT = '#cbbfa8';
const hex = c => '#' + c.toString(16).padStart(6, '0');

function buildFloor(level) {
  const cv = document.createElement('canvas'); cv.width = cv.height = N * PX;
  const g = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  tex.magFilter = THREE.LinearFilter;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(2 * H, 2 * H).rotateX(-Math.PI / 2), toon(0xffffff, { map: tex }));
  floor.position.y = 0.03;
  floor.receiveShadow = true;
  level.add(floor);
  // karo: derz çizgisi, içte renk, köşede hafif parlama (boyanmış karolar ıslak boya gibi parlasın)
  function tile(i, color) {
    const x = (i % N) * PX, y = Math.floor(i / N) * PX;
    g.fillStyle = GROUT; g.fillRect(x, y, PX, PX);
    g.fillStyle = color; g.fillRect(x + 1, y + 1, PX - 2, PX - 2);
    if (color !== EMPTY) { g.fillStyle = 'rgba(255,255,255,.22)'; g.fillRect(x + 3, y + 3, 5, 2); }
  }
  const shown = new Int8Array(N * N).fill(-2);
  return {
    // world.paint ile ekrandaki karoları eşitler
    sync(world) {
      let dirty = false;
      for (let i = 0; i < N * N; i++) {
        const owner = world.paint[i];
        if (owner === shown[i]) continue;
        shown[i] = owner;
        tile(i, owner < 0 ? EMPTY : hex(world.cars[owner].color));
        dirty = true;
      }
      if (dirty) tex.needsUpdate = true;
    },
  };
}

// alçak tahta duvar: dört kenar, köşelerde kalın direk
function buildWalls(level) {
  const wood = toon(0xd9a066), trim = toon(0xfff3dc);
  for (const [x, z, w, d] of [[0, -H - 0.6, 2 * H + 2.4, 1.2], [0, H + 0.6, 2 * H + 2.4, 1.2], [-H - 0.6, 0, 1.2, 2 * H], [H + 0.6, 0, 1.2, 2 * H]]) {
    const wall = addOutline(new THREE.Mesh(new THREE.BoxGeometry(w, 1.6, d), wood));
    wall.position.set(x, 0.8, z);
    const cap = addOutline(new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.3, d + 0.3), trim));
    cap.position.set(x, 1.75, z);
    level.add(wall, cap);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const post = addOutline(new THREE.Mesh(new THREE.BoxGeometry(2, 3, 2), trim));
    post.position.set(sx * (H + 0.6), 1.5, sz * (H + 0.6));
    level.add(post);
  }
}

/* ---------- ressam atölyesi: meydan dev bir atölyenin zemininde, çevrede dev boya eşyaları ---------- */
const TAU = Math.PI * 2;
const RED = 0xff4d5e, BLUE = 0x2f8cff, YELLOW = 0xffd23f, GREEN = 0x3fcf6e, PURPLE = 0x9a6bff, ORANGE = 0xff8a1f, PINK = 0xf05fa6, TEAL = 0x1fc8c0;
const METAL = 0xc9d2e0, WOOD = 0xd9a066, WOOD_DARK = 0xa86a3a, BRISTLE = 0x8a5a36, WHITE = 0xfff8ee;
function seeded(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }
const piece = (geometry, color, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geometry, toon(color)); m.position.set(x, y, z); return m; };
const cyl = (rt, rb, h, color, x, y, z, seg = 20) => piece(new THREE.CylinderGeometry(rt, rb, h, seg), color, x, y, z);
const ball = (r, color, x, y, z, sx = 1, sy = 1, sz = 1) => piece(new THREE.SphereGeometry(r, 16, 10).scale(sx, sy, sz), color, x, y, z);
function place(level, mesh, x, z, turn = 0, y = 0) { mesh.position.set(x, y, z); mesh.rotation.y = turn; level.add(mesh); return mesh; }

// açık boya kovası: metal gövde, ağzına kadar boya, kenardan akan damlalar, sap
function bucket(paint, r = 8, h = 11) {
  const parts = [cyl(r, r * 0.92, h, METAL, 0, h / 2, 0, 28), cyl(r * 1.02, r * 1.02, h * 0.38, WHITE, 0, h * 0.45, 0, 28),
    cyl(r * 1.03, r * 1.03, h * 0.08, paint, 0, h * 0.45, 0, 28), cyl(r * 0.94, r * 0.94, 0.4, paint, 0, h - 0.5, 0, 28),
    piece(new THREE.TorusGeometry(r, 0.45, 8, 32).rotateX(Math.PI / 2), METAL, 0, h, 0),
    piece(new THREE.TorusGeometry(r * 0.98, 0.3, 6, 24, Math.PI).rotateX(-0.5), 0x8a93a6, 0, h, 0)];
  for (const [a, len] of [[0.3, 4], [1.4, 6.5], [2.3, 3], [3.6, 5], [4.9, 2.5], [5.6, 4.5]]) {
    const x = Math.sin(a) * r * 1.01, z = Math.cos(a) * r * 1.01;
    parts.push(piece(new THREE.CapsuleGeometry(0.55, len, 4, 8), paint, x, h - len / 2 - 0.2, z));
    parts.push(ball(0.75, paint, x, h - len - 0.4, z));
  }
  parts.push(piece(new THREE.TorusGeometry(r * 1.0, 0.55, 6, 32).rotateX(Math.PI / 2), paint, 0, h + 0.1, 0));   // ağız kenarındaki boya
  return bake(parts, 0.25);
}
// dev fırça: x yönünde yatar; uç +x
function brush(paint, lacquer, length = 38) {
  const parts = [piece(new THREE.CylinderGeometry(1.1, 0.8, length, 14).rotateZ(Math.PI / 2), lacquer, -length / 2, 1.1, 0),
    piece(new THREE.CylinderGeometry(1.5, 1.2, 6, 14).rotateZ(Math.PI / 2), METAL, 3, 1.5, 0),
    piece(new THREE.CylinderGeometry(1.5, 1.6, 6, 14).rotateZ(Math.PI / 2).scale(1, 0.7, 1.3), BRISTLE, 9, 1.4, 0),
    piece(new THREE.ConeGeometry(1.6, 5, 14).rotateZ(-Math.PI / 2).scale(1, 0.7, 1.3), paint, 14.4, 1.4, 0),
    ball(0.9, METAL, -length, 1, 0)];
  return bake(parts, 0.2);
}
// sıkılmış boya tüpü ve ucundan çıkan boya
function tube(paint) {
  const parts = [piece(new THREE.CylinderGeometry(2.2, 2.2, 11, 16).rotateZ(Math.PI / 2).scale(1, 0.75, 1), METAL, 0, 1.7, 0),
    piece(new THREE.CylinderGeometry(2.25, 2.25, 6, 16).rotateZ(Math.PI / 2).scale(1, 0.75, 1), paint, 0.5, 1.7, 0),
    piece(new THREE.BoxGeometry(1.2, 0.8, 4.6), METAL, -6, 1.3, 0),
    piece(new THREE.ConeGeometry(2.2, 2.4, 16).rotateZ(-Math.PI / 2).scale(1, 0.75, 1), METAL, 6.6, 1.7, 0),
    cyl(0.8, 0.8, 1.2, WHITE, 8.2, 1.7, 0).rotateZ(Math.PI / 2),
    ball(2.4, paint, 10.5, 0.7, 0, 1.2, 0.45, 1), ball(1.3, paint, 12.4, 0.5, 1.2, 1, 0.45, 1)];
  return bake(parts, 0.18);
}
// palet: başparmak delikli tahta, üstünde renk renk boya
function palette() {
  const shape = new THREE.Shape();
  shape.absellipse(0, 0, 22, 15, 0, TAU);
  const hole = new THREE.Path(); hole.absellipse(-12, 4, 3, 2.4, 0, TAU); shape.holes.push(hole);
  const notch = new THREE.Path(); notch.absellipse(-19, -6, 4, 3, 0, TAU);
  const board = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, curveSegments: 32 }).rotateX(-Math.PI / 2);
  const parts = [piece(board, WOOD)];
  const colors = [RED, YELLOW, BLUE, GREEN, PURPLE, ORANGE, WHITE, PINK];
  colors.forEach((c, k) => { const a = -1.2 + k * 0.42; parts.push(ball(2.2, c, Math.cos(a) * 15 + 2, 1.2, -Math.sin(a) * 9, 1, 0.5, 1)); });
  parts.push(ball(4, PURPLE, 4, 1.1, 3, 1.3, 0.35, 1), ball(3, TEAL, 8, 1.2, 1, 1, 0.35, 1.2));
  return bake(parts, 0.2);
}
// şövale ve üstünde renkli tuval
function easel(level, x, z, turn) {
  const group = new THREE.Group();
  const legs = [];
  for (const s of [-1, 1]) {
    const leg = piece(new THREE.BoxGeometry(1.6, 60, 1.6), WOOD_DARK, s * 14, 28, 0); leg.rotation.z = s * 0.16; legs.push(leg);
  }
  const back = piece(new THREE.BoxGeometry(1.6, 56, 1.6), WOOD_DARK, 0, 26, -12); back.rotation.x = -0.32; legs.push(back);
  legs.push(piece(new THREE.BoxGeometry(34, 2, 4), WOOD_DARK, 0, 14, 1.5), piece(new THREE.BoxGeometry(46, 34, 1.4), WHITE, 0, 32, 0.3));
  group.add(bake(legs, 0.3));
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 190;
  const g = cv.getContext('2d'), rnd = seeded(21);
  g.fillStyle = '#fff3dc'; g.fillRect(0, 0, 256, 190);
  // soyut tablo: güneş, tepeler, fırça darbeleri
  g.fillStyle = '#8fd0ff'; g.fillRect(0, 0, 256, 110);
  g.fillStyle = '#ffd23f'; g.beginPath(); g.arc(190, 50, 26, 0, TAU); g.fill();
  for (const [c, y] of [['#3fcf6e', 110], ['#2fa85a', 140]]) { g.fillStyle = c; g.beginPath(); g.moveTo(0, 190); for (let x = 0; x <= 256; x += 16) g.lineTo(x, y + Math.sin(x / 30 + y) * 18); g.lineTo(256, 190); g.fill(); }
  for (let i = 0; i < 14; i++) { g.strokeStyle = ['#ff4d5e', '#9a6bff', '#ff8a1f', '#f05fa6'][i % 4]; g.lineWidth = 6 + rnd() * 6; g.lineCap = 'round'; g.beginPath(); const sx = rnd() * 256, sy = 120 + rnd() * 60; g.moveTo(sx, sy); g.quadraticCurveTo(sx + 20, sy - 20, sx + 30 + rnd() * 30, sy - 5); g.stroke(); }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const art = new THREE.Mesh(new THREE.PlaneGeometry(43, 31.5), new THREE.MeshBasicMaterial({ map: tex }));
  art.position.set(0, 32, 1.05);
  group.add(art);
  return place(level, group, x, z, turn);
}
// içinde fırçalar duran cam kavanoz
function jar() {
  const parts = [cyl(6, 5.6, 14, 0xbfe6ff, 0, 7, 0, 24), cyl(5.7, 5.4, 6, 0x9ab8ff, 0, 4, 0, 24), cyl(6.3, 6.3, 1.2, 0xe6f6ff, 0, 14, 0, 24)];
  for (const [a, tilt, c] of [[0.4, 0.25, RED], [2.2, 0.3, BLUE], [4, 0.2, YELLOW], [5.3, 0.35, GREEN]]) {
    const handle = piece(new THREE.CylinderGeometry(0.7, 0.55, 30, 10), c, 0, 0, 0);
    const tip = piece(new THREE.ConeGeometry(1, 3.5, 10), BRISTLE, 0, 16.5, 0);
    for (const m of [handle, tip]) {
      m.position.y += 18; m.position.applyAxisAngle(new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)), tilt);
      m.rotation.set(0, 0, 0); m.rotateOnWorldAxis(new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)), tilt);
      parts.push(m);
    }
  }
  return bake(parts, 0.2);
}
// yere sıçramış boya lekesi (çizgisiz düz)
const splatTexture = (() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d'), rnd = seeded(5);
  g.fillStyle = '#fff';
  g.beginPath(); g.arc(64, 64, 34, 0, TAU); g.fill();
  for (let i = 0; i < 14; i++) { const a = rnd() * TAU, d = 30 + rnd() * 26, r = 4 + rnd() * 9; g.beginPath(); g.arc(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, r, 0, TAU); g.fill(); }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
})();
function splat(level, x, z, size, color, y = 0.06) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: splatTexture, color, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.position.set(x, y, z); m.rotation.y = x * 0.37 + z;
  level.add(m);
}
// atölyenin duvarları: boya lekeli sıva, süpürgelik, büyük pencereler
function buildRoom(level) {
  const half = 150, H = 110;
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256;
  const g = cv.getContext('2d'), rnd = seeded(9);
  g.fillStyle = '#fbf1e2'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 400; i++) { g.fillStyle = 'rgba(160,120,80,.05)'; g.fillRect(rnd() * 256, rnd() * 256, 6, 6); }
  for (const c of ['#ff4d5e', '#2f8cff', '#ffd23f', '#3fcf6e', '#9a6bff']) {
    g.fillStyle = c; g.globalAlpha = 0.55;
    const x = rnd() * 256, y = rnd() * 256;
    for (let k = 0; k < 6; k++) { g.beginPath(); g.arc(x + (rnd() - 0.5) * 22, y + (rnd() - 0.5) * 22, 2 + rnd() * 6, 0, TAU); g.fill(); }
  }
  g.globalAlpha = 1;
  const plaster = new THREE.CanvasTexture(cv); plaster.colorSpace = THREE.SRGBColorSpace; plaster.wrapS = plaster.wrapT = THREE.RepeatWrapping;
  plaster.repeat.set(half * 2 / 50, H / 50);
  const wall = new THREE.MeshBasicMaterial({ map: plaster });
  const flat = (w, h, color) => new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color }));
  for (let side = 0; side < 4; side++) {
    const room = new THREE.Group();
    room.rotation.y = side * Math.PI / 2;
    const surface = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, H), wall);
    surface.position.set(0, H / 2, -half); room.add(surface);
    const skirting = flat(half * 2, 6, 0xc98d55); skirting.position.set(0, 3, -half + 0.5); room.add(skirting);
    // iki büyük pencere: gök ve çerçeve
    for (const x of [-70, 70]) {
      const frame = flat(70, 74, 0xffffff); frame.position.set(x, 58, -half + 0.6); room.add(frame);
      const sky = flat(64, 68, 0x8fd0ff); sky.position.set(x, 58, -half + 0.8); room.add(sky);
      for (const [w, h] of [[3, 68], [64, 3]]) { const bar = flat(w, h, 0xffffff); bar.position.set(x, 58, -half + 1.1); room.add(bar); }
      for (const [dx, dy, r] of [[-16, 18, 7], [-8, 21, 9], [2, 17, 6]]) {
        const cloud = new THREE.Mesh(new THREE.CircleGeometry(r, 16), new THREE.MeshBasicMaterial({ color: 0xffffff }));
        cloud.position.set(x + dx, 58 + dy, -half + 0.9); room.add(cloud);
      }
    }
    level.add(room);
  }
}
function buildAtelier(level) {
  buildRoom(level);
  // dev boya kovaları: köşelerde dik, birinin boyası yere dökülmüş
  [[RED, -64, -62], [BLUE, 66, -60], [YELLOW, 64, 64], [GREEN, -62, 66], [PURPLE, -118, 20], [ORANGE, 115, -95]].forEach(([c, x, z], k) =>
    place(level, bucket(c, k > 3 ? 10 : 8, k > 3 ? 14 : 11), x, z, k));
  const tipped = bucket(PINK, 8, 11);
  tipped.rotation.order = 'YXZ'; tipped.rotation.x = Math.PI / 2;
  place(level, tipped, -84, -6, Math.PI / 2 - 0.3, 8);
  tipped.rotation.x = Math.PI / 2;
  splat(level, -70, -4, 30, PINK); splat(level, -58, 0, 16, PINK);
  // dev fırçalar yerde
  place(level, brush(BLUE, RED, 40), -10, 60, 0.12);
  place(level, brush(YELLOW, BLUE, 34), 62, 14, -1.75);
  place(level, brush(GREEN, PURPLE, 44), -30, -64, Math.PI - 0.2);
  // boya tüpleri, palet, kavanoz, şövale
  [[RED, 58, 32, 0.6], [TEAL, 64, 42, 1.9], [ORANGE, 52, 48, -0.4]].forEach(([c, x, z, t]) => place(level, tube(c), x, z, t));
  place(level, palette(), 78, -28, 0.5);
  place(level, jar(), -82, -64, 0);
  easel(level, 10, -112, 0);
  easel(level, 110, 40, -Math.PI / 2 + 0.3);
  // yerde boya lekeleri
  const rnd = seeded(33), colors = [RED, BLUE, YELLOW, GREEN, PURPLE, ORANGE, PINK, TEAL];
  for (let i = 0; i < 34; i++) {
    const a = rnd() * TAU, d = 52 + rnd() * 80;
    splat(level, Math.sin(a) * d, Math.cos(a) * d, 5 + rnd() * 10, colors[i % colors.length]);
  }
}

export function buildPaintSquare(level) {
  const floor = buildFloor(level);
  buildWalls(level);
  buildAtelier(level);
  return {
    update() {},
    shrink() {},
    live(world) { floor.sync(world); },
  };
}
