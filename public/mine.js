// Altın Avı'nın çevresi: maden ocağı. Kayalık mağara duvarları ve sarkıtlı tavan, kayalarda parlayan altın damarları
// ve kristaller, ahşap destek kirişleri ve titreyen fenerler, sahanın çevresinde ray ve dönen altın yüklü vagonlar,
// varil / sandık / kazma, havada uçuşan toz. Hepsi sahanın dışında; yalnızca görünüm.
import * as THREE from 'three';
import { GOLD } from '/shared/gold.js';
import { toon, bake } from './toon.js';

const H = GOLD.half, TAU = Math.PI * 2;
const RAIL = H + 9;                         // rayın kare döngüsünün yarı boyu
const SUPPORT = H + 17;                     // destek kirişleri bu karede
const WOOD = 0x9a6638, WOOD_DARK = 0x6e4526, IRON = 0x5a5e66, GOLD_COLOR = 0xffc928;
function seeded(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }
const piece = (geometry, color, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geometry, toon(color)); m.position.set(x, y, z); return m; };
const box = (w, h, d, color, x, y, z) => piece(new THREE.BoxGeometry(w, h, d), color, x, y, z);
const cyl = (r, h, color, x, y, z, seg = 14) => piece(new THREE.CylinderGeometry(r, r, h, seg), color, x, y, z);

// kopyalar: her biri kendi yerinde, boyunda ve renginde
function instanced(level, geometry, material, list) {
  const mesh = new THREE.InstancedMesh(geometry, material, list.length);
  const o = new THREE.Object3D(), c = new THREE.Color();
  list.forEach((p, i) => {
    o.position.set(p.x, p.y, p.z); o.rotation.set(p.rx || 0, p.ry || 0, p.rz || 0); o.scale.set(p.sx, p.sy, p.sz); o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
    if (p.color !== undefined) mesh.setColorAt(i, c.set(p.color));
  });
  level.add(mesh);
  return mesh;
}
// kare halkada rastgele bir nokta: merkezden "kare uzaklığı" from..to arasında
function ringPoint(rnd, from, to) {
  const d = from + rnd() * (to - from), t = rnd() * 4, side = Math.floor(t), u = (t - side) * 2 - 1;
  return [[u * d, -d], [d, u * d], [-u * d, d], [-d, -u * d]][side];
}

/* ---------- mağara ---------- */
function buildCave(level) {
  const rnd = seeded(41), rocks = [], rubble = [], veins = [], spikes = [];
  const shades = [0x5c4a40, 0x6b5648, 0x4e3e36, 0x7a6252, 0x584640];
  for (let i = 0; i < 150; i++) {
    const [x, z] = ringPoint(rnd, H + 30, H + 80), sy = 14 + rnd() * 40;
    rocks.push({ x, y: sy * 0.35, z, ry: rnd() * TAU, rx: (rnd() - 0.5) * 0.4, sx: 9 + rnd() * 12, sy, sz: 9 + rnd() * 12, color: shades[i % shades.length] });
  }
  for (let i = 0; i < 90; i++) {
    const [x, z] = ringPoint(rnd, H + 21, H + 30), s = 1.5 + rnd() * 3.5;
    rubble.push({ x, y: s * 0.4, z, ry: rnd() * TAU, sx: s * (1 + rnd()), sy: s, sz: s * (1 + rnd()), color: shades[(i + 2) % shades.length] });
  }
  instanced(level, new THREE.DodecahedronGeometry(1, 0), toon(0xffffff), rocks);
  instanced(level, new THREE.DodecahedronGeometry(1, 0), toon(0xffffff), rubble);
  // kayalarda parlayan altın damarları ve kristaller (ışık vermez, kendisi parlar)
  const glowColors = [GOLD_COLOR, GOLD_COLOR, GOLD_COLOR, 0x59e8ff, 0xb57bff];
  for (let i = 0; i < 80; i++) {
    const [x, z] = ringPoint(rnd, H + 26, H + 34), s = 0.6 + rnd() * 1.4;
    veins.push({ x, y: 1 + rnd() * 18, z, rx: rnd() * 3, ry: rnd() * 3, rz: rnd() * 3, sx: s, sy: s * (1.4 + rnd() * 1.6), sz: s, color: glowColors[i % glowColors.length] });
  }
  instanced(level, new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ color: 0xffffff }), veins);
  // tavan: alçak kubbe ve sarkıtlar
  const R = 175, flat = 0.42;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(R, 28, 12, 0, TAU, 0, Math.PI / 2).scale(1, flat, 1), toon(0x3a2e26, { side: THREE.BackSide }));
  level.add(dome);
  for (let i = 0; i < 110; i++) {
    const a = rnd() * TAU, r = 20 + rnd() * 140, len = 4 + rnd() * 14;
    spikes.push({ x: Math.sin(a) * r, y: Math.sqrt(R * R - r * r) * flat - len * 0.45, z: Math.cos(a) * r, rx: Math.PI, sx: 1.2 + rnd() * 2, sy: len, sz: 1.2 + rnd() * 2, color: shades[i % shades.length] });
  }
  instanced(level, new THREE.ConeGeometry(1, 1, 7), toon(0xffffff), spikes);
}

/* ---------- destek kirişleri ve fenerler ---------- */
function glowTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const g = cv.getContext('2d'), grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,230,160,1)'); grad.addColorStop(0.3, 'rgba(255,170,60,.55)'); grad.addColorStop(1, 'rgba(255,140,40,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}
function buildSupports(level) {
  const parts = [], lamps = [];
  const glow = glowTexture();
  for (let side = 0; side < 4; side++) {
    for (let k = -2; k <= 2; k++) {
      const u = k * 24, [x, z] = [[u, -SUPPORT], [SUPPORT, u], [-u, SUPPORT], [-SUPPORT, -u]][side];
      const along = side % 2 ? [0, 1] : [1, 0];              // kirişin uzandığı yön (duvara paralel)
      const w = 7;
      for (const s of [-1, 1]) parts.push(box(1.3, 15, 1.3, WOOD, x + along[0] * s * w, 7.5, z + along[1] * s * w));
      parts.push(box(along[0] ? 2 * w + 2.4 : 1.6, 1.6, along[1] ? 2 * w + 2.4 : 1.6, WOOD_DARK, x, 15.4, z));
      for (const s of [-1, 1]) {                             // köşe payandaları
        const brace = box(0.6, 4.6, 0.6, WOOD, x + along[0] * s * (w - 1.6), 13.4, z + along[1] * s * (w - 1.6));
        brace.rotation.set(along[1] * s * 0.75, 0, -along[0] * s * 0.75);
        parts.push(brace);
      }
      // kirişin ortasında asılı fener
      parts.push(box(0.12, 2, 0.12, IRON, x, 13.6, z), box(1.1, 1.4, 1.1, IRON, x, 12.2, z));
      const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.9, 0.8), new THREE.MeshBasicMaterial({ color: 0xffd27a }));
      bulb.position.set(x, 12.2, z); level.add(bulb);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      halo.position.set(x, 12.2, z); halo.scale.setScalar(9); level.add(halo);
      lamps.push({ halo, phase: side * 7 + k * 3 });
    }
  }
  const frames = bake(parts, 0.12); frames.castShadow = false;
  level.add(frames);
  return t => { for (const l of lamps) { const f = 0.85 + 0.15 * Math.sin(t * 9 + l.phase) * Math.sin(t * 3.7 + l.phase * 2); l.halo.material.opacity = f; l.halo.scale.setScalar(8 + f * 2); } };
}

/* ---------- ray ve vagonlar ---------- */
// rayın kare döngüsü üstünde s (0 … 1) noktası ve gidiş yönü
function railAt(s) {
  const t = ((s % 1) + 1) % 1 * 4, side = Math.floor(t), u = (t - side) * 2 - 1;
  const p = [[u * RAIL, -RAIL], [RAIL, u * RAIL], [-u * RAIL, RAIL], [-RAIL, -u * RAIL]][side];
  return { x: p[0], z: p[1], heading: [Math.PI / 2, 0, -Math.PI / 2, Math.PI][side] };
}
function buildRails(level) {
  const ties = [], bars = [];
  const L = 2 * RAIL;
  for (let side = 0; side < 4; side++) {
    const vertical = side % 2 === 1;
    for (let k = 0; k <= L / 2.2; k++) {
      const u = -RAIL + k * 2.2, [x, z] = [[u, -RAIL], [RAIL, u], [u, RAIL], [-RAIL, u]][side];
      ties.push({ x, y: 0.12, z, ry: vertical ? 0 : Math.PI / 2, sx: 3.6, sy: 0.24, sz: 0.7, color: WOOD_DARK });
    }
    for (const off of [-0.95, 0.95]) {
      const [x, z] = [[0, -RAIL + off], [RAIL + off, 0], [0, RAIL + off], [-RAIL + off, 0]][side];
      bars.push({ x, y: 0.4, z, sx: vertical ? 0.22 : L + 2, sy: 0.3, sz: vertical ? L + 2 : 0.22, color: 0x8a8f99 });
    }
  }
  instanced(level, new THREE.BoxGeometry(1, 1, 1), toon(0xffffff), ties);
  instanced(level, new THREE.BoxGeometry(1, 1, 1), toon(0xffffff), bars);
  // vagonlar: tahta kasa, demir köşeler, tekerler, üstü altın dolu
  const cart = () => {
    const parts = [box(3.2, 1.8, 4.6, 0x7a4a2a, 0, 1.6, 0), box(3.4, 0.3, 4.8, IRON, 0, 2.55, 0), box(3.4, 0.3, 4.8, IRON, 0, 0.75, 0)];
    for (const [x, z] of [[-1.7, -1.5], [1.7, -1.5], [-1.7, 1.5], [1.7, 1.5]]) parts.push(piece(new THREE.CylinderGeometry(0.65, 0.65, 0.4, 12).rotateZ(Math.PI / 2), 0x30343c, x, 0.65, z));
    const heap = piece(new THREE.SphereGeometry(1.6, 10, 6, 0, TAU, 0, Math.PI / 2).scale(0.95, 0.55, 1.35), GOLD_COLOR, 0, 2.5, 0);
    for (const [x, z] of [[-0.6, -0.8], [0.7, 0.4], [0, 1.2]]) parts.push(piece(new THREE.DodecahedronGeometry(0.5, 0), GOLD_COLOR, x, 3.25, z));
    parts.push(heap);
    return bake(parts, 0.1);
  };
  const carts = [0, 0.09, 0.5].map(s => { const m = cart(); m.castShadow = false; level.add(m); return { m, s }; });
  return dt => {
    for (const c of carts) {
      c.s = (c.s + dt * 7 / (8 * RAIL)) % 1;                // ~7 birim / sn
      const p = railAt(c.s);
      c.m.position.set(p.x, 0, p.z); c.m.rotation.y = p.heading;
    }
  };
}

/* ---------- eşyalar ---------- */
function buildProps(level) {
  const parts = [], rnd = seeded(77);
  const barrel = (x, z) => {
    parts.push(piece(new THREE.CylinderGeometry(1.2, 1.2, 2.8, 14), 0x8a5530, x, 1.4, z));
    for (const y of [0.5, 2.3]) parts.push(piece(new THREE.CylinderGeometry(1.25, 1.25, 0.25, 14), IRON, x, y, z));
  };
  const crate = (x, z, s, turn) => { const c = box(s, s, s, 0xb07840, x, s / 2, z); c.rotation.y = turn; parts.push(c);
    const band = box(s + 0.05, 0.3, s + 0.05, WOOD_DARK, x, s * 0.75, z); band.rotation.y = turn; parts.push(band); };
  const pickaxe = (x, z, turn) => {
    const handle = cyl(0.22, 5.5, 0xb07840, x, 2.4, z, 8); handle.rotation.z = 0.35; handle.rotation.y = turn; parts.push(handle);
    const head = piece(new THREE.BoxGeometry(3.4, 0.45, 0.45), IRON, x + Math.cos(turn) * 0.9, 4.9, z - Math.sin(turn) * 0.9); head.rotation.set(0, turn, 0.35 + 0.15); parts.push(head);
  };
  for (let i = 0; i < 14; i++) { const [x, z] = ringPoint(rnd, H + 13, H + 19); if (rnd() < 0.5) barrel(x, z); else crate(x, z, 2 + rnd() * 1.4, rnd() * TAU); }
  for (let i = 0; i < 6; i++) { const [x, z] = ringPoint(rnd, H + 12, H + 20); pickaxe(x, z, rnd() * TAU); }
  // köşelerde altın yığınları
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const x = sx * (H + 15), z = sz * (H + 15);
    parts.push(piece(new THREE.SphereGeometry(4, 12, 6, 0, TAU, 0, Math.PI / 2).scale(1, 0.6, 1), GOLD_COLOR, x, 0, z));
    for (let k = 0; k < 6; k++) parts.push(piece(new THREE.DodecahedronGeometry(0.7 + rnd() * 0.5, 0), GOLD_COLOR, x + (rnd() - 0.5) * 7, 0.4, z + (rnd() - 0.5) * 7));
  }
  const props = bake(parts, 0.1); props.castShadow = false;
  level.add(props);
}

/* ---------- havada toz ---------- */
function buildDust(level) {
  const COUNT = 260, rnd = seeded(5), pos = new Float32Array(COUNT * 3), seeds = [];
  for (let i = 0; i < COUNT; i++) {
    seeds.push({ x: (rnd() - 0.5) * 2 * (H + 20), y: 1 + rnd() * 22, z: (rnd() - 0.5) * 2 * (H + 20), p: rnd() * TAU, v: 0.2 + rnd() * 0.5 });
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const points = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffd9a0, size: 0.35, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
  points.frustumCulled = false;
  level.add(points);
  return t => {
    seeds.forEach((s, i) => {
      pos[i * 3] = s.x + Math.sin(t * 0.3 + s.p) * 3;
      pos[i * 3 + 1] = (s.y + t * s.v) % 24;
      pos[i * 3 + 2] = s.z + Math.cos(t * 0.25 + s.p) * 3;
    });
    geo.attributes.position.needsUpdate = true;
  };
}

export function buildMine(level) {
  buildCave(level);
  const lamps = buildSupports(level), carts = buildRails(level), dust = buildDust(level);
  buildProps(level);
  return dt => {
    const t = performance.now() / 1000;
    lamps(t); carts(dt); dust(t);
  };
}
