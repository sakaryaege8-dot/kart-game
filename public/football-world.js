// Araba Futbolu'nun dünyası: çizgili çim saha, yuvarlak köşeli duvar, iki kale, top ve topu gösteren işaretler.
// Çevredeki gece stadyumu stadium.js içinde. Yalnızca görünüm.
import * as THREE from 'three';
import { FOOTBALL, TEAMS } from '/shared/football.js';
import { toon, addOutline } from './toon.js';
import { buildStadium } from './stadium.js';

const { corner: C, goalHalf: G, goalHeight: GH, goalDepth: GD, wallHeight: WH, ball: R } = FOOTBALL;
const TAU = Math.PI * 2;

function buildFloor(level, W, L) {
  const px = 10, cv = document.createElement('canvas');
  cv.width = 2 * W * px; cv.height = 2 * L * px;
  const g = cv.getContext('2d');
  for (let i = 0; i < 10; i++) { g.fillStyle = i % 2 ? '#3f9b46' : '#48a94f'; g.fillRect(0, i * cv.height / 10, cv.width, cv.height / 10); }
  g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 5;
  g.beginPath(); g.moveTo(0, cv.height / 2); g.lineTo(cv.width, cv.height / 2); g.stroke();
  g.beginPath(); g.arc(cv.width / 2, cv.height / 2, 14 * px, 0, TAU); g.stroke();
  for (const [y, h] of [[0, 22 * px], [cv.height - 22 * px, 22 * px]]) g.strokeRect(cv.width / 2 - (G + 5) * px, y, (G + 5) * 2 * px, h);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const shape = new THREE.Shape();
  shape.moveTo(-W + C, -L); shape.lineTo(W - C, -L); shape.absarc(W - C, -L + C, C, -Math.PI / 2, 0);
  shape.lineTo(W, L - C); shape.absarc(W - C, L - C, C, 0, Math.PI / 2);
  shape.lineTo(-W + C, L); shape.absarc(-W + C, L - C, C, Math.PI / 2, Math.PI);
  shape.lineTo(-W, -L + C); shape.absarc(-W + C, -L + C, C, Math.PI, Math.PI * 1.5);
  const geo = new THREE.ShapeGeometry(shape, 12);
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + W) / (2 * W), (pos.getY(i) + L) / (2 * L));
  geo.rotateX(-Math.PI / 2);
  const floor = new THREE.Mesh(geo, toon(0xffffff, { map: tex }));
  floor.position.y = 0.03; floor.receiveShadow = true;
  level.add(floor);
}
// duvar: kale ağızları boş kalacak biçimde parça parça; renk o yarının takımı
function buildWalls(level, W, L) {
  const mats = TEAMS.map(t => toon(t.color)), rim = toon(0xf4f6ff);
  const wall = (ax, az, bx, bz) => {
    const len = Math.hypot(bx - ax, bz - az), mid = (az + bz) / 2;
    const add = (h, d, y, mat) => {
      const m = addOutline(new THREE.Mesh(new THREE.BoxGeometry(len + 0.3, h, d), mat));
      m.position.set((ax + bx) / 2, y, mid); m.rotation.y = -Math.atan2(bz - az, bx - ax);
      level.add(m);
    };
    add(WH, 0.8, WH / 2, mats[mid < 0 ? 0 : 1]);
    add(0.4, 1.1, WH + 0.2, rim);
  };
  const out = 0.4;                                   // kalınlığın yarısı: iç yüz tam sınırda
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    wall(sx * (W + out), 0, sx * (W + out), sz * (L - C));
    let prev = null;
    for (let i = 0; i <= 6; i++) {
      const a = i / 6 * Math.PI / 2, p = [sx * (W - C + Math.cos(a) * (C + out)), sz * (L - C + Math.sin(a) * (C + out))];
      if (prev) wall(prev[0], prev[1], p[0], p[1]);
      prev = p;
    }
    wall(sx * (W - C), sz * (L + out), sx * G, sz * (L + out));
  }
}
function buildGoals(level, L) {
  [-1, 1].forEach(sz => {
    const team = TEAMS[sz < 0 ? 0 : 1];               // kendi kalen kendi renginde
    const post = toon(team.color);
    const bar = (w, h, d, x, y, z) => {
      const m = addOutline(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), post));
      m.position.set(x, y, z); level.add(m);
    };
    for (const sx of [-1, 1]) {
      bar(0.8, GH, 0.8, sx * (G + 0.4), GH / 2, sz * L);
      bar(0.5, GH, 0.5, sx * (G + 0.4), GH / 2, sz * (L + GD));
      bar(0.5, 0.5, GD, sx * (G + 0.4), GH, sz * (L + GD / 2));
    }
    bar(2 * G + 1.6, 0.8, 0.8, 0, GH + 0.2, sz * L);
    bar(2 * G + 1.3, 0.5, 0.5, 0, GH, sz * (L + GD));
    const net = new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.35 });
    const plane = (w, h, sw, sh, place) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h, sw, sh), net); place(m); level.add(m); };
    plane(2 * G, GH, 16, 7, m => m.position.set(0, GH / 2, sz * (L + GD)));
    plane(2 * G, GD, 16, 6, m => { m.rotation.x = -Math.PI / 2; m.position.set(0, GH, sz * (L + GD / 2)); });
    for (const sx of [-1, 1]) plane(GD, GH, 6, 7, m => { m.rotation.y = Math.PI / 2; m.position.set(sx * G, GH / 2, sz * (L + GD / 2)); });
  });
}
// top: beyaz, koyu benekli (dönüşü görünsün)
function buildBall(level) {
  const geo = new THREE.IcosahedronGeometry(R, 3);              // zaten indekssiz: her üçgen ayrı renklenir
  const pos = geo.attributes.position, col = new Float32Array(pos.count * 3);
  const spots = new THREE.IcosahedronGeometry(1, 0).attributes.position;
  const centers = [...Array(spots.count)].map((_, i) => new THREE.Vector3().fromBufferAttribute(spots, i).normalize());
  const p = new THREE.Vector3(), light = new THREE.Color(0xf6f7ff), dark = new THREE.Color(0x272b4a);
  for (let i = 0; i < pos.count; i += 3) {
    p.set(0, 0, 0);
    for (let j = 0; j < 3; j++) p.x += pos.getX(i + j) / 3, p.y += pos.getY(i + j) / 3, p.z += pos.getZ(i + j) / 3;
    p.normalize();
    const c = centers.some(v => v.dot(p) > 0.93) ? dark : light;
    for (let j = 0; j < 3; j++) col.set([c.r, c.g, c.b], (i + j) * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const ball = addOutline(new THREE.Mesh(geo, toon(0xffffff, { vertexColors: true })));
  ball.castShadow = true;
  level.add(ball);
  return ball;
}
const flat = (geo, color, opacity) => new THREE.Mesh(geo.rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));

export function buildFootballPitch(level, field) {
  const { halfW, halfL } = field;
  buildFloor(level, halfW, halfL);
  buildWalls(level, halfW, halfL);
  buildGoals(level, halfL);
  const ball = buildBall(level);
  const stadium = buildStadium(level, field);
  // topun altındaki halka: havadayken nereye düşeceğini gösterir
  const shadow = flat(new THREE.CircleGeometry(R * 0.85, 32), 0x0b2a12, 0.4);
  const ring = flat(new THREE.RingGeometry(R * 0.95, R * 1.2, 40), 0xffffff, 0.8);
  // aracın yanındaki ok: top ekran dışındayken yönünü gösterir
  const arrowShape = new THREE.Shape();
  arrowShape.moveTo(0, 1.5); arrowShape.lineTo(0.9, -0.3); arrowShape.lineTo(0, 0.1); arrowShape.lineTo(-0.9, -0.3);
  const arrow = new THREE.Group();
  const tip = flat(new THREE.ShapeGeometry(arrowShape), 0xffe14a, 0.95);
  tip.rotation.y = Math.PI;                          // ok +z'ye baksın
  arrow.add(tip);
  level.add(shadow, ring, arrow);
  const axis = new THREE.Vector3(), turn = new THREE.Quaternion();
  let dt = 0;
  return {
    update(step) { dt = step; },
    shrink() {},
    live(world, alpha = 1, me = null) {
      stadium.update(dt, world);
      const b = world.ball, mix = (p, n) => p + (n - p) * alpha;
      ball.position.set(mix(b.px, b.x), mix(b.py, b.y), mix(b.pz, b.z));
      if (world.ballOffset) ball.position.add(world.ballOffset);
      const speed = Math.hypot(b.vx, b.vz);
      if (speed > 0.2) ball.quaternion.premultiply(turn.setFromAxisAngle(axis.set(b.vz / speed, 0, -b.vx / speed), speed / R * dt));
      shadow.position.set(ball.position.x, 0.09, ball.position.z);
      ring.position.set(ball.position.x, 0.1, ball.position.z);
      ring.visible = ball.position.y > R + 0.6;
      const car = me;
      if (!car) { arrow.visible = false; return; }
      const dx = ball.position.x - car.kart.x, dz = ball.position.z - car.kart.z, d = Math.hypot(dx, dz);
      arrow.visible = d > 14;
      arrow.position.set(car.kart.x + dx / d * 5, 0.2, car.kart.z + dz / d * 5);
      arrow.rotation.y = Math.atan2(dx, dz);
    },
  };
}
