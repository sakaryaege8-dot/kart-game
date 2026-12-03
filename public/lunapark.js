// Lunapark süsleri: ampuller ve ışık zincirleri, dönme dolap, hız treni, giriş kemeri, çadırlar, uçan balonlar,
// tabelalar. Hepsi sahanın dışında ya da başının üstünde; oyunu etkilemez. Yalnızca görünüm.
import * as THREE from 'three';
import { toon, addOutline } from './toon.js';

const TAU = Math.PI * 2;
export const BULBS = [0xffe066, 0xff6ad5, 0x59e8ff, 0xffffff, 0xff8a1f, 0x8dff7a];
export const PAINT = [0xff4d5e, 0x2f8cff, 0xffd23f, 0x35d6b5, 0xb57bff, 0xff8a1f];

export function seeded(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }
export function canvasTexture(width, height, paint) {
  const cv = document.createElement('canvas'); cv.width = width; cv.height = height;
  paint(cv.getContext('2d'), width, height);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return tex;
}
export const mesh = (geometry, material, outline = true) => {
  const m = new THREE.Mesh(geometry, material);
  m.castShadow = true; m.receiveShadow = true;
  if (outline) addOutline(m, 0.06);
  return m;
};

/* ---------- ampuller: tek çizimde yüzlercesi, sırayla yanıp sönerek "koşar" ---------- */
// parent: ampullerin bağlanacağı grup (dönen bir parçaysa onunla döner)
export function createBulbs(parent, size = 0.22) {
  const list = [];
  let core = null, halo = null, colors = null, last = -1;
  const tint = new THREE.Color();
  return {
    add(x, y, z, color, phase = list.length) { list.push({ x, y, z, color: new THREE.Color(color), phase }); },
    finish() {
      if (!list.length) return;
      const o = new THREE.Object3D();
      core = new THREE.InstancedMesh(new THREE.SphereGeometry(size, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), list.length);
      halo = new THREE.InstancedMesh(new THREE.SphereGeometry(size * 1.9, 8, 6),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }), list.length);
      list.forEach((b, i) => {
        o.position.set(b.x, b.y, b.z); o.updateMatrix();
        core.setMatrixAt(i, o.matrix); halo.setMatrixAt(i, o.matrix);
        core.setColorAt(i, b.color); halo.setColorAt(i, b.color);
      });
      core.frustumCulled = halo.frustumCulled = false;
      parent.add(core, halo);
      colors = list.map(b => b.color);
    },
    // her üç ampulden biri sırayla kısılır (lunapark "koşan ışık" etkisi)
    update(time) {
      const step = Math.floor(time * 7);
      if (!core || step === last) return;
      last = step;
      list.forEach((b, i) => {
        const dim = (b.phase + step) % 3 === 0;
        core.setColorAt(i, tint.copy(colors[i]).multiplyScalar(dim ? 0.35 : 1));
        halo.setColorAt(i, tint.copy(colors[i]).multiplyScalar(dim ? 0.1 : 1));
      });
      core.instanceColor.needsUpdate = halo.instanceColor.needsUpdate = true;
    },
  };
}
// a'dan b'ye sarkan ışık zinciri: ince kablo ve üstünde ampuller
export function stringLights(parent, bulbs, a, b, sag = 1.2, spacing = 1.6, palette = BULBS, offset = 0) {
  const length = a.distanceTo(b), count = Math.max(2, Math.round(length / spacing));
  const points = [];
  for (let i = 0; i <= count; i++) {
    const t = i / count, p = new THREE.Vector3().lerpVectors(a, b, t);
    p.y -= Math.sin(Math.PI * t) * sag;
    points.push(p);
    if (i > 0 && i < count) bulbs.add(p.x, p.y - 0.15, p.z, palette[(i + offset) % palette.length], i + offset);
  }
  const cable = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: 0x1b1f3a }));
  parent.add(cable);
}
// ışık direği (tepesinde küçük top)
export function lightPole(parent, x, z, height, color = 0xfff1d6) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  g.add(mesh(new THREE.CylinderGeometry(0.18, 0.26, height, 8).translate(0, height / 2, 0), toon(color), false));
  const cap = mesh(new THREE.SphereGeometry(0.4, 10, 8), toon(0xffd23f), false); cap.position.y = height + 0.2; g.add(cap);
  parent.add(g);
  return new THREE.Vector3(x, height, z);
}

// tabela: kalın çerçeveli, iki yüzü yazılı pano
export function signBoard(text, { width = 8, height = 2, bg = '#ff4d5e', fg = '#ffffff', border = '#ffd23f' } = {}) {
  const tex = canvasTexture(512, Math.round(512 * height / width), (g, w, h) => {
    g.fillStyle = border; g.fillRect(0, 0, w, h);
    g.fillStyle = bg; g.fillRect(h * 0.08, h * 0.08, w - h * 0.16, h - h * 0.16);
    let size = h * 0.56;
    g.font = `900 ${size}px system-ui, sans-serif`;
    while (g.measureText(text).width > w * 0.86 && size > 10) { size -= 2; g.font = `900 ${size}px system-ui, sans-serif`; }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = size * 0.16; g.strokeStyle = '#1b1f3a'; g.strokeText(text, w / 2, h / 2 + size * 0.05);
    g.fillStyle = fg; g.fillText(text, w / 2, h / 2 + size * 0.05);
  });
  const face = toon(0xffffff, { map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.35 });
  const edge = toon(new THREE.Color(border));
  const board = mesh(new THREE.BoxGeometry(width, height, 0.3), [edge, edge, edge, edge, face, face]);
  return board;
}

/* ---------- dönme dolap ---------- */
export function ferrisWheel(level, x, z, radius = 26) {
  const root = new THREE.Group(); root.position.set(x, 0, z);
  root.rotation.y = Math.atan2(-x, -z) + Math.PI / 2;                       // tekerleğin yüzü sahaya dönük
  const hubY = radius + 5;
  // A biçimli ayaklar
  for (const side of [-2.6, 2.6]) for (const lean of [-1, 1]) {
    const leg = mesh(new THREE.CylinderGeometry(0.45, 0.7, hubY * 1.08, 8), toon(0xe9eeff), false);
    leg.position.set(lean * radius * 0.28, hubY / 2, side); leg.rotation.z = -lean * 0.3;
    root.add(leg);
  }
  const wheel = new THREE.Group(); wheel.position.y = hubY; root.add(wheel);
  const bulbs = createBulbs(wheel, 0.28);
  for (const side of [-1.6, 1.6]) {
    const rim = mesh(new THREE.TorusGeometry(radius, 0.35, 8, 72), toon(0xff4d5e), false); rim.position.z = side; wheel.add(rim);
    const inner = mesh(new THREE.TorusGeometry(radius * 0.55, 0.22, 6, 48), toon(0xffd23f), false); inner.position.z = side; wheel.add(inner);
    for (let i = 0; i < 48; i++) {
      const a = i / 48 * TAU;
      bulbs.add(Math.cos(a) * radius, Math.sin(a) * radius, side * 1.25, BULBS[i % 3 === 0 ? 0 : i % 3 === 1 ? 1 : 2], i);
    }
  }
  const spokes = 16, gondolas = [];
  for (let i = 0; i < spokes; i++) {
    const a = i / spokes * TAU;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.2, radius, 0.2).translate(0, radius / 2, 0), toon(0xe9eeff));
    spoke.rotation.z = a - Math.PI / 2; wheel.add(spoke);
    for (let k = 1; k < 5; k++) bulbs.add(Math.cos(a) * radius * k / 5, Math.sin(a) * radius * k / 5, 0, 0xffffff, i + k);
    if (i % 2) continue;
    const gondola = new THREE.Group();
    gondola.position.set(Math.cos(a) * radius, Math.sin(a) * radius, 0);
    const cab = mesh(new THREE.CylinderGeometry(1.5, 1.2, 2.2, 10).translate(0, -2.4, 0), toon(PAINT[(i / 2) % PAINT.length]));
    const roof = mesh(new THREE.ConeGeometry(1.8, 1.1, 10).translate(0, -0.85, 0), toon(0xfff1d6), false);
    gondola.add(cab, roof);
    wheel.add(gondola); gondolas.push(gondola);
  }
  const hub = mesh(new THREE.CylinderGeometry(1.6, 1.6, 4.4, 16).rotateX(Math.PI / 2), toon(0xffd23f)); wheel.add(hub);
  bulbs.finish();
  level.add(root);
  return (time) => {
    wheel.rotation.z = time * 0.08;
    for (const g of gondolas) g.rotation.z = -wheel.rotation.z;               // kabinler dik durur
    bulbs.update(time);
  };
}

/* ---------- hız treni: inişli çıkışlı kapalı ray, üstünde koşan vagonlar ---------- */
export function rollerCoaster(level, cx, cz, size = 34) {
  const pts = [];
  for (let i = 0; i < 14; i++) {
    const a = i / 14 * TAU, r = size * (0.75 + 0.25 * Math.sin(a * 2));
    const h = 7 + 9 * (0.5 + 0.5 * Math.sin(a * 3 + 0.6)) + (i === 3 ? 8 : 0);
    pts.push(new THREE.Vector3(cx + Math.sin(a) * r * 1.3, h, cz + Math.cos(a) * r * 0.75));
  }
  const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.4);
  const rail = mesh(new THREE.TubeGeometry(curve, 300, 0.5, 8, true), toon(0x59e8ff), false);
  level.add(rail);
  const tie = toon(0xfff1d6);
  for (let i = 0; i < 60; i++) {                                              // ayaklar
    const p = curve.getPointAt(i / 60);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, p.y, 6).translate(0, p.y / 2, 0), tie);
    leg.position.set(p.x, 0, p.z); level.add(leg);
  }
  const cars = [], colors = [0xff4d5e, 0xffd23f, 0x2f8cff, 0x35d6b5];
  for (let i = 0; i < 4; i++) {
    const car = mesh(new THREE.BoxGeometry(2, 1.3, 2.8).translate(0, 1, 0), toon(colors[i]));
    level.add(car); cars.push(car);
  }
  const up = new THREE.Vector3(0, 1, 0), at = new THREE.Vector3();
  return time => {
    const head = (time * 0.035) % 1;
    cars.forEach((car, i) => {
      const t = (head - i * 0.012 + 1) % 1;
      car.position.copy(curve.getPointAt(t));
      at.copy(curve.getPointAt((t + 0.004) % 1));
      car.up.copy(up); car.lookAt(at);
    });
  };
}

/* ---------- giriş kemeri ---------- */
export function entranceArch(level, bulbs, x, z, text = 'LUNAPARK') {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = Math.atan2(-x, -z);
  for (const side of [-8, 8]) {
    g.add(mesh(new THREE.CylinderGeometry(1.1, 1.3, 12, 12).translate(side, 6, 0), toon(0xff4d5e)));
    const ball = mesh(new THREE.SphereGeometry(1.5, 14, 10), toon(0xffd23f)); ball.position.set(side, 13, 0); g.add(ball);
  }
  const arch = mesh(new THREE.TorusGeometry(8, 0.7, 10, 40, Math.PI), toon(0x2f8cff)); arch.position.y = 11; g.add(arch);
  const sign = signBoard(text, { width: 13, height: 2.6, bg: '#2f8cff', border: '#ffd23f' }); sign.position.y = 11; g.add(sign);
  level.add(g);
  g.updateMatrixWorld(true);
  const p = new THREE.Vector3();
  for (let i = 0; i <= 30; i++) {
    const a = i / 30 * Math.PI;
    p.set(Math.cos(a) * 8, 11 + Math.sin(a) * 8 + 0.8, 0).applyMatrix4(g.matrixWorld);
    bulbs.add(p.x, p.y, p.z, BULBS[i % 2 ? 0 : 1], i);
  }
}

/* ---------- çizgili çadır ---------- */
export function tent(level, bulbs, x, z, size, colors) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const body = new THREE.CylinderGeometry(size, size, size * 0.9, 16, 1, true).translate(0, size * 0.45, 0);
  const roof = new THREE.ConeGeometry(size * 1.12, size * 1.1, 16, 1).translate(0, size * 0.9 + size * 0.55, 0);
  for (const [geo, y] of [[body, 0], [roof, 0]]) {
    const pos = geo.attributes.position, col = new Float32Array(pos.count * 3), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      c.set(colors[Math.floor((Math.atan2(pos.getX(i), pos.getZ(i)) + Math.PI) / TAU * 16 + 0.001) % 2]);
      col.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.add(mesh(geo, toon(0xffffff, { vertexColors: true, side: THREE.DoubleSide }), y === 0 && geo === roof));
  }
  const flag = mesh(new THREE.ConeGeometry(0.5, 1.4, 4).rotateZ(-Math.PI / 2).translate(0.7, size * 2.05 + 0.6, 0), toon(0xffd23f), false);
  g.add(flag, new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.6, 6).translate(0, size * 2.05 + 0.6, 0), toon(0xfff1d6)));
  level.add(g);
  for (let i = 0; i < 16; i++) {                                              // saçağın ampulleri
    const a = i / 16 * TAU;
    bulbs.add(x + Math.sin(a) * size * 1.12, size * 0.9 + 0.1, z + Math.cos(a) * size * 1.12, BULBS[i % 2 ? 0 : 3], i);
  }
}

/* ---------- uçan balonlar ---------- */
export function floatingBalloons(level, rnd, count, minR, maxR) {
  const group = new THREE.Group(), items = [];
  for (let i = 0; i < count; i++) {
    const a = rnd() * TAU, r = minR + rnd() * (maxR - minR);
    const b = mesh(new THREE.SphereGeometry(1, 14, 10), toon(PAINT[i % PAINT.length]), false);
    b.scale.set(1, 1.2, 1);
    b.position.set(Math.sin(a) * r, 18 + rnd() * 30, Math.cos(a) * r);
    group.add(b); items.push({ b, y: b.position.y, phase: rnd() * TAU, rise: 0.3 + rnd() * 0.5 });
  }
  level.add(group);
  return time => { for (const it of items) it.b.position.y = it.y + Math.sin(time * it.rise + it.phase) * 1.5; };
}
