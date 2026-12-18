// Sumo sahası: bulutların üstünde süzülen taş halka. Dış halkalar taş dilimlerinden yapılır; daralma başlayınca
// her halka önce kızarır, sonra dilimleri kopup aşağı düşer. Ortadaki disk ve altındaki ince kaya sütun kalır.
// Çevre: gün batımında gök tapınağı — yüzen fenerler, meşaleli sütunlar, şelaleli adalar, asma köprüler, köşkler, dağlar, kuşlar, uçuşan yapraklar.
import * as THREE from 'three';
import { SUMO, RINGS, dropAt } from '/shared/sumo.js';
import { toon, addOutline, mergeStatic } from './toon.js';

const R = SUMO.radius, W = SUMO.ring, CORE = SUMO.minRadius, TAU = Math.PI * 2;
const THICK = 2.6;                                    // taş dilimlerin kalınlığı
const WARN = 1.6;                                     // halka düşmeden bu kadar önce kızarır
const pieceCount = ro => Math.max(10, Math.round(TAU * ro / 10));
const offsetOf = j => j * 0.37;                       // halkaların dilim çizgileri üst üste gelmesin

function seeded(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }

/* ---------- üst yüz dokusu (dünya koordinatıyla; dilim çizgileri dilimlerle aynı yerde) ---------- */
const TEX = 2048;
function topTexture() {
  const c = document.createElement('canvas'); c.width = c.height = TEX;
  const g = c.getContext('2d'), m = TEX / 2, k = m / R;
  const rnd = seeded(7);
  const disc = (r, color) => { g.beginPath(); g.arc(m, m, r * k, 0, TAU); g.fillStyle = color; g.fill(); };
  // dış halkalar: dışa doğru koyulaşan taş; ortası killi kum
  for (let j = 0; j < RINGS; j++) disc(R - j * W, j % 2 ? '#b89a78' : '#c4a684');
  disc(CORE, '#dcc49a');
  disc(CORE - 1.2, '#e3cda4');
  for (let i = 0; i < 9000; i++) {                    // taş ve kum lekeleri
    const a = rnd() * TAU, r = Math.sqrt(rnd()) * R;
    g.fillStyle = rnd() < 0.5 ? 'rgba(110, 82, 52, .14)' : 'rgba(255, 246, 225, .18)';
    const s = 2 + rnd() * 5;
    g.fillRect(m + Math.sin(a) * r * k, m + Math.cos(a) * r * k, s, s);
  }
  // halka ve dilim aralıkları
  g.strokeStyle = 'rgba(70, 48, 30, .55)'; g.lineWidth = 3;
  for (let j = 0; j <= RINGS; j++) { g.beginPath(); g.arc(m, m, (R - j * W) * k, 0, TAU); g.stroke(); }
  for (let j = 0; j < RINGS; j++) {
    const ro = R - j * W, ri = ro - W, n = pieceCount(ro);
    for (let i = 0; i < n; i++) {
      const a = offsetOf(j) + i / n * TAU;
      g.beginPath(); g.moveTo(m + Math.sin(a) * ri * k, m + Math.cos(a) * ri * k); g.lineTo(m + Math.sin(a) * ro * k, m + Math.cos(a) * ro * k); g.stroke();
    }
  }
  // dış kenarda altın şerit, ortada iki çizgi ve iç halka (başlangıç halkası da)
  g.strokeStyle = '#f2c14e'; g.lineWidth = 7;
  g.beginPath(); g.arc(m, m, (R - 0.45) * k, 0, TAU); g.stroke();
  const ring = (r, w, color) => { g.beginPath(); g.arc(m, m, r * k, 0, TAU); g.lineWidth = w; g.strokeStyle = color; g.stroke(); };
  ring(CORE - 0.6, 10, '#7a4a2c');
  ring(R * SUMO.start, 6, 'rgba(122, 64, 40, .4)');
  ring(3.2, 7, 'rgba(122, 64, 40, .55)');
  g.fillStyle = '#ffffff';
  g.fillRect(m - 5.5 * k, m - 2.4 * k, 11 * k, 0.6 * k); g.fillRect(m - 5.5 * k, m + 1.8 * k, 11 * k, 0.6 * k);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/* ---------- taş dilim: üst yüz (0. grup) + yanlar ve alt (1. grup); merkezine göre ---------- */
function pieceGeometry(ri, ro, a0, a1, thick) {
  const steps = Math.max(2, Math.ceil((a1 - a0) * ro / 2.5));
  const cx = Math.sin((a0 + a1) / 2) * (ri + ro) / 2, cz = Math.cos((a0 + a1) / 2) * (ri + ro) / 2;
  const top = [], side = [], topUv = [];
  const p = (a, r, y) => [Math.sin(a) * r - cx, y, Math.cos(a) * r - cz];
  // üçgen beklenen yöne baksın diye gerekirse ters çevrilir
  function tri(list, a, b, c, n) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * n[0] + ny * n[1] + nz * n[2] < 0) [b, c] = [c, b];
    list.push(a, b, c);
  }
  const quad = (list, a, b, c, d, n) => { tri(list, a, b, c, n); tri(list, a, c, d, n); };
  for (let s = 0; s < steps; s++) {
    const t0 = a0 + (a1 - a0) * s / steps, t1 = a0 + (a1 - a0) * (s + 1) / steps;
    quad(top, p(t0, ri, 0), p(t0, ro, 0), p(t1, ro, 0), p(t1, ri, 0), [0, 1, 0]);
    quad(side, p(t0, ri, -thick), p(t0, ro, -thick), p(t1, ro, -thick), p(t1, ri, -thick), [0, -1, 0]);
    const mid = (t0 + t1) / 2;
    quad(side, p(t0, ro, 0), p(t1, ro, 0), p(t1, ro, -thick), p(t0, ro, -thick), [Math.sin(mid), 0, Math.cos(mid)]);
    quad(side, p(t0, ri, 0), p(t1, ri, 0), p(t1, ri, -thick), p(t0, ri, -thick), [-Math.sin(mid), 0, -Math.cos(mid)]);
  }
  for (const [a, sign] of [[a0, -1], [a1, 1]]) {
    quad(side, p(a, ri, 0), p(a, ro, 0), p(a, ro, -thick), p(a, ri, -thick), [Math.cos(a) * sign, 0, -Math.sin(a) * sign]);
  }
  for (const v of top) topUv.push((v[0] + cx) / (2 * R) + 0.5, 0.5 - (v[2] + cz) / (2 * R));
  const pos = top.concat(side).flat();
  const uv = topUv.concat(side.flatMap(() => [0, 0]));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.addGroup(0, top.length, 0); geo.addGroup(top.length, side.length, 1);
  geo.computeVertexNormals();
  return { geo, cx, cz };
}

/* ---------- halkalar ---------- */
function buildRings(level, topTex) {
  const stone = toon(0x8a6a4c), rnd = seeded(31);
  const rings = [];
  for (let j = 0; j < RINGS; j++) {
    const ro = R - j * W, ri = ro - W, n = pieceCount(ro);
    const mat = toon(0xffffff, { map: topTex, emissive: 0x000000 });
    const pieces = [];
    for (let i = 0; i < n; i++) {
      const a0 = offsetOf(j) + i / n * TAU, a1 = offsetOf(j) + (i + 1) / n * TAU;
      const { geo, cx, cz } = pieceGeometry(ri, ro, a0, a1, THICK);
      const mesh = new THREE.Mesh(geo, [mat, stone]);
      mesh.position.set(cx, 0, cz);
      mesh.receiveShadow = true;
      level.add(mesh);
      const mid = (a0 + a1) / 2;
      pieces.push({
        mesh, x: cx, z: cz, out: { x: Math.sin(mid), z: Math.cos(mid) }, axis: new THREE.Vector3(Math.cos(mid), 0, -Math.sin(mid)),
        delay: rnd() * 0.18, spin: 0.8 + rnd() * 1.4, drift: 2 + rnd() * 4, falling: false,
      });
    }
    // halka bütünken tek parça çizilir; dilimler yalnızca titrerken ve düşerken görünür (yüzlerce çizim yerine birkaç)
    const whole = mergeStatic(pieces.map(p => p.mesh));
    whole.receiveShadow = true;
    level.add(whole);
    for (const p of pieces) p.mesh.visible = false;
    rings.push({ at: dropAt(j), mat, pieces, whole, gone: false });
  }
  return rings;
}
// ortadaki kalıcı disk ve altındaki sivri kaya sütun
function buildCore(level, topTex) {
  const { geo, cx, cz } = pieceGeometry(0.001, CORE, 0, TAU, THICK);
  const disc = new THREE.Mesh(geo, [toon(0xffffff, { map: topTex }), toon(0x8a6a4c)]);
  disc.position.set(cx, 0, cz);                       // geometri kendi merkezine göre kuruldu
  disc.receiveShadow = true;
  level.add(disc);
  const rnd = seeded(5);
  const rock = new THREE.CylinderGeometry(CORE - 1.2, 0.6, 34, 14, 6);
  const v = rock.attributes.position;
  for (let i = 0; i < v.count; i++) {                // pürüzlü kaya
    if (v.getY(i) > 16.9) continue;
    const s = 1 + (rnd() - 0.5) * 0.22;
    v.setXYZ(i, v.getX(i) * s, v.getY(i) + (rnd() - 0.5) * 1.2, v.getZ(i) * s);
  }
  const faceted = rock.toNonIndexed();                // köşeli kaya görünümü
  faceted.computeVertexNormals();
  const pillar = new THREE.Mesh(faceted, toon(0x7a5c44));
  pillar.position.y = -THICK - 17;
  level.add(addOutline(pillar, 0.25));
  // sütundan sarkan küçük kaya parçaları
  for (let i = 0; i < 7; i++) {
    const a = rnd() * TAU, r = 6 + rnd() * 7;
    const crumb = new THREE.Mesh(new THREE.DodecahedronGeometry(0.8 + rnd() * 1.4, 0), toon(0x6d5240));
    crumb.position.set(Math.sin(a) * r, -THICK - 6 - rnd() * 20, Math.cos(a) * r);
    level.add(crumb);
  }
}

/* ---------- süsler ---------- */
// meşaleli yüzen taş sütunlar
function buildBraziers(level) {
  const flames = [];
  const stone = toon(0x9c8166), gold = toon(0xf2c14e), dark = toon(0x4a3a30);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6 + 1 / 12) * TAU, r = R + 15;
    const g = new THREE.Group();
    g.position.set(Math.sin(a) * r, 0, Math.cos(a) * r);
    const column = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.6, 15, 8), stone);
    column.position.y = 2.5;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.45, 0.8, 8), gold);
    band.position.y = 7;
    const base = new THREE.Mesh(new THREE.ConeGeometry(1.7, 6, 7), stone);
    base.rotation.x = Math.PI; base.position.y = -8;
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 1.2, 1.6, 10), dark);
    bowl.position.y = 10.8;
    const flame = new THREE.Mesh(new THREE.ConeGeometry(1.5, 3.6, 8), new THREE.MeshBasicMaterial({ color: 0xffa31f }));
    flame.position.y = 13.2;
    const core = new THREE.Mesh(new THREE.ConeGeometry(0.8, 2.2, 8), new THREE.MeshBasicMaterial({ color: 0xfff0a0 }));
    core.position.y = 12.7;
    for (const m of [column, band, base, bowl]) addOutline(m, 0.12);
    g.add(column, band, base, bowl, flame, core);
    level.add(g);
    flames.push({ g, flame, core, phase: i * 1.7 });
  }
  return t => {
    for (const f of flames) {
      const s = 1 + 0.18 * Math.sin(t * 11 + f.phase) + 0.1 * Math.sin(t * 23 + f.phase * 2);
      f.flame.scale.set(1, s, 1); f.core.scale.set(1, 2 - s, 1);
      f.g.position.y = Math.sin(t * 0.7 + f.phase) * 0.6;
    }
  };
}
// yüzen kağıt fenerler (kendi ışıklarıyla parlar)
function buildLanterns(level) {
  const rnd = seeded(12), list = [];
  const colors = [0xff6b4a, 0xffb347, 0xff4f7a, 0xffd36b];
  const cap = toon(0x3a2a24);
  for (let i = 0; i < 22; i++) {
    const a = rnd() * TAU, r = R + 6 + rnd() * 26;
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({ color: colors[i % colors.length] }));
    body.scale.set(0.9, 1.25, 0.9);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 0.35, 8), cap);
    top.position.y = 1.25;
    const bottom = top.clone(); bottom.position.y = -1.25;
    g.add(body, top, bottom);
    const size = 0.9 + rnd() * 0.8;
    g.scale.setScalar(size);
    level.add(g);
    list.push({ g, x: Math.sin(a) * r, z: Math.cos(a) * r, y: 2 + rnd() * 16, phase: rnd() * TAU, speed: 0.4 + rnd() * 0.5 });
  }
  return t => {
    for (const l of list) {
      l.g.position.set(l.x + Math.sin(t * 0.2 + l.phase) * 1.5, l.y + Math.sin(t * l.speed + l.phase) * 1.4, l.z + Math.cos(t * 0.17 + l.phase) * 1.5);
      l.g.rotation.y = t * 0.3 + l.phase;
    }
  };
}
/* ---------- çevre: gün batımında gök tapınağı ---------- */
// ufka yakın, sisin içinden parlayan güneş ve halesi
function buildSun(level) {
  const a = 2.35, r = 720, g = new THREE.Group();
  g.position.set(Math.sin(a) * r, 46, Math.cos(a) * r);
  g.lookAt(0, 46, 0);
  const layer = (radius, color, opacity) => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(radius, 48), new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, fog: false, depthWrite: false }));
    g.add(m);
    return m;
  };
  layer(150, 0xffb27a, 0.18); layer(95, 0xffc98f, 0.3).position.z = 0.5;
  layer(58, 0xfff1c4, 1).position.z = 1;
  level.add(g);
}
// uzakta morumsu, karlı dağ zirveleri (sis onları gün batımı rengine boğar)
function buildPeaks(level) {
  const rnd = seeded(9), rock = toon(0x6e4f8a), snow = toon(0xffe1e6);
  for (const [deg, r, h, w] of [[120, 460, 330, 150], [150, 520, 260, 130], [95, 540, 220, 120], [200, 500, 240, 140], [320, 470, 280, 150], [20, 530, 210, 120], [270, 560, 200, 130]]) {
    const a = deg * Math.PI / 180, g = new THREE.Group();
    const geo = new THREE.ConeGeometry(w, h, 7, 3).toNonIndexed();
    const v = geo.attributes.position;
    for (let i = 0; i < v.count; i++) if (v.getY(i) < h / 2 - 1) { const s = 1 + (rnd() - 0.5) * 0.25; v.setX(i, v.getX(i) * s); v.setZ(i, v.getZ(i) * s); }
    geo.computeVertexNormals();
    const body = new THREE.Mesh(geo, rock);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(w * 0.3, h * 0.3, 7), snow);
    cap.position.y = h * 0.35 + 0.5;
    g.add(body, cap);
    g.position.set(Math.sin(a) * r, h / 2 - 150, Math.cos(a) * r);
    g.rotation.y = rnd() * TAU;
    level.add(g);
  }
}
// şelale dokusu: aşağı akan açık çizgiler, alta doğru saydamlaşır
function waterTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 256;
  const g = c.getContext('2d'), rnd = seeded(17);
  g.fillStyle = '#8fd8ff'; g.fillRect(0, 0, 64, 256);
  for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(255, 255, 255, ${0.35 + rnd() * 0.5})`; g.fillRect(rnd() * 64, rnd() * 256, 2 + rnd() * 5, 18 + rnd() * 40); }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
function fadeTexture() {
  const c = document.createElement('canvas'); c.width = 4; c.height = 128;
  const g = c.getContext('2d'), grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, '#ffffff'); grad.addColorStop(0.65, '#ffffff'); grad.addColorStop(1, '#000000');
  g.fillStyle = grad; g.fillRect(0, 0, 4, 128);
  return new THREE.CanvasTexture(c);
}
// küçük köşk: basamak, kırmızı direkler, iki katlı çatı, altın tepelik
function pavilion(size) {
  const g = new THREE.Group(), red = toon(0xd8423a), roof = toon(0x2f6f78), gold = toon(0xf2c14e), stone = toon(0xd9c7a8);
  const base = new THREE.Mesh(new THREE.BoxGeometry(size * 2.4, 0.8, size * 2.4), stone);
  base.position.y = 0.4;
  g.add(addOutline(base, 0.08));
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.22 * size, 0.22 * size, size * 1.9, 8), red);
    pillar.position.set(x * size * 0.9, 0.8 + size * 0.95, z * size * 0.9);
    g.add(pillar);
  }
  for (const [y, w, h] of [[size * 2.7, size * 1.85, size * 0.9], [size * 3.5, size * 1.2, size * 0.8]]) {
    const r = new THREE.Mesh(new THREE.ConeGeometry(w, h, 4), roof);
    r.rotation.y = Math.PI / 4; r.position.y = 0.8 + y;
    const rim = new THREE.Mesh(new THREE.BoxGeometry(w * 1.42, 0.18 * size, w * 1.42), red);
    rim.position.y = 0.8 + y - h / 2;
    g.add(addOutline(r, 0.1), rim);
  }
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.3 * size, 10, 8), gold);
  tip.position.y = 0.8 + size * 4;
  g.add(tip);
  return g;
}
// şelaleli, ağaçlı, bazısında köşk olan yüzen adalar; aralarında asma köprüler
function buildSkyIslands(level) {
  const rnd = seeded(44), islands = [];
  const grass = toon(0x7cc75a), rock = toon(0x8a6656), dirt = toon(0x6b4a3e), trunk = toon(0x6e4630);
  const leaves = [toon(0xffa8c8), toon(0xff8fb4), toon(0x6fbf4a), toon(0xffc0d6)];
  const water = waterTexture(), fade = fadeTexture(), falls = [];
  const spots = [[15, 120, 4, 15], [62, 150, 16, 19], [108, 112, -6, 12], [155, 140, 10, 16], [205, 118, 0, 13], [250, 160, 20, 20], [300, 124, -2, 14], [338, 155, 12, 17]];
  for (const [deg, r, y, size] of spots) {
    const a = deg * Math.PI / 180, g = new THREE.Group();
    g.position.set(Math.sin(a) * r, y, Math.cos(a) * r);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(size, size * 0.95, 2.2, 14), grass);
    const soil = new THREE.Mesh(new THREE.CylinderGeometry(size * 0.95, size * 0.85, 3, 14), dirt);
    soil.position.y = -2.6;
    const cone = new THREE.ConeGeometry(size * 0.85, size * 2.2, 10, 4).toNonIndexed();
    const v = cone.attributes.position;
    for (let i = 0; i < v.count; i++) if (v.getY(i) < size * 1.09) { const k = 1 + (rnd() - 0.5) * 0.3; v.setX(i, v.getX(i) * k); v.setZ(i, v.getZ(i) * k); }
    cone.computeVertexNormals();
    const under = new THREE.Mesh(cone, rock);
    under.rotation.x = Math.PI; under.position.y = -4.1 - size * 1.1;
    g.add(addOutline(top, 0.2), soil, under);
    // ağaçlar (çoğu çiçekli)
    const trees = 2 + Math.floor(rnd() * 3);
    for (let t = 0; t < trees; t++) {
      const ta = rnd() * TAU, tr = size * (0.35 + rnd() * 0.45), h = 3 + rnd() * 3;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.65, h, 6), trunk);
      stem.position.set(Math.sin(ta) * tr, 1.1 + h / 2, Math.cos(ta) * tr);
      const crown = new THREE.Mesh(new THREE.SphereGeometry(2.2 + rnd() * 1.8, 10, 8), leaves[Math.floor(rnd() * leaves.length)]);
      crown.position.set(stem.position.x, 1.1 + h + 1.2, stem.position.z);
      crown.scale.y = 0.85;
      g.add(stem, addOutline(crown, 0.15));
    }
    // köşk: her ikinci adada, ortada
    if (islands.length % 2 === 0) { const p = pavilion(size * 0.16); p.position.y = 1.1; p.rotation.y = rnd() * TAU; g.add(p); }
    // şelale: adanın platforma bakan kenarından bulutlara iner
    const toward = Math.atan2(-g.position.x, -g.position.z) + (rnd() - 0.5) * 1.2;
    const wide = 2.5 + rnd() * 2.5, drop = 70 + y;
    const fall = new THREE.Mesh(new THREE.PlaneGeometry(wide, drop), new THREE.MeshBasicMaterial({ map: water.clone(), alphaMap: fade, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    fall.material.map.repeat.set(1, drop / 30);
    fall.position.set(Math.sin(toward) * (size * 0.97), 1 - drop / 2, Math.cos(toward) * (size * 0.97));
    fall.rotation.y = toward;
    const lip = new THREE.Mesh(new THREE.BoxGeometry(wide, 0.5, 2.4), new THREE.MeshBasicMaterial({ color: 0x8fd8ff }));
    lip.position.set(Math.sin(toward) * (size - 1.1), 1.2, Math.cos(toward) * (size - 1.1));
    lip.rotation.y = toward;
    g.add(fall, lip);
    falls.push(fall.material.map);
    level.add(g);
    islands.push({ g, y, size, phase: rnd() * TAU });
  }
  // asma köprüler: komşu adalar arasında sarkan tahtalar ve iki halat
  const planks = [], ropes = [];
  const ropeMat = toon(0x5a3a28);
  for (let i = 0; i < islands.length; i += 2) {
    const A = islands[i].g.position, B = islands[(i + 1) % islands.length].g.position;
    const dx = B.x - A.x, dz = B.z - A.z, d = Math.hypot(dx, dz), ux = dx / d, uz = dz / d;
    const from = new THREE.Vector3(A.x + ux * islands[i].size * 0.9, A.y + 1.1, A.z + uz * islands[i].size * 0.9);
    const to = new THREE.Vector3(B.x - ux * islands[(i + 1) % islands.length].size * 0.9, B.y + 1.1, B.z - uz * islands[(i + 1) % islands.length].size * 0.9);
    const span = from.distanceTo(to), n = Math.floor(span / 1.4), sag = span * 0.12;
    const at = t => new THREE.Vector3().lerpVectors(from, to, t).add(new THREE.Vector3(0, -Math.sin(Math.PI * t) * sag, 0));
    const yaw = Math.atan2(ux, uz);
    for (let k = 1; k < n; k++) planks.push({ p: at(k / n), yaw });
    for (const side of [-1, 1]) {
      const off = new THREE.Vector3(uz * side * 1.4, 1.6, -ux * side * 1.4);
      const pts = Array.from({ length: 12 }, (_, k) => at(k / 11).add(off));
      ropes.push(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.12, 5), ropeMat));
    }
  }
  const plank = new THREE.InstancedMesh(new THREE.BoxGeometry(3, 0.25, 1.05), toon(0xa0714a), planks.length);
  const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  planks.forEach((p, k) => plank.setMatrixAt(k, m4.compose(p.p, qq.setFromAxisAngle(up, p.yaw), one)));
  level.add(plank, ...ropes);
  return t => { for (const map of falls) map.offset.y = (t * 1.4) % 1; };
}
// uzakta daire çizen kuş sürüleri
function buildBirds(level) {
  const mat = new THREE.MeshBasicMaterial({ color: 0x3a2850, side: THREE.DoubleSide }), flocks = [];
  const wing = new THREE.PlaneGeometry(1.6, 0.5);
  wing.translate(0.8, 0, 0);
  for (let f = 0; f < 3; f++) {
    const flock = new THREE.Group(), birds = [];
    for (let b = 0; b < 5; b++) {
      const bird = new THREE.Group();
      const l = new THREE.Mesh(wing, mat), r = new THREE.Mesh(wing, mat);
      r.scale.x = -1;
      bird.add(l, r);
      bird.position.set((b % 2 ? 1 : -1) * Math.ceil(b / 2) * 2.4, 0, -Math.ceil(b / 2) * 2.2);
      flock.add(bird); birds.push({ l, r, phase: b * 0.7 });
    }
    level.add(flock);
    flocks.push({ flock, birds, radius: 90 + f * 45, y: 22 + f * 9, speed: 0.07 + f * 0.02, phase: f * 2.1 });
  }
  return t => {
    for (const f of flocks) {
      const a = t * f.speed + f.phase;
      f.flock.position.set(Math.sin(a) * f.radius, f.y + Math.sin(t * 0.5 + f.phase) * 3, Math.cos(a) * f.radius);
      f.flock.rotation.y = a + Math.PI / 2;
      for (const b of f.birds) { const flap = Math.sin(t * 7 + b.phase) * 0.6; b.l.rotation.z = flap; b.r.rotation.z = -flap; }
    }
  };
}
// platformun üstünde rüzgarla uçuşan çiçek yaprakları
function buildPetals(level) {
  const COUNT = 170, rnd = seeded(77);
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.42, 0.28), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), COUNT);
  const colors = [0xffb3cf, 0xff8fb4, 0xffd0a0, 0xffffff].map(c => new THREE.Color(c));
  const list = Array.from({ length: COUNT }, (_, i) => {
    mesh.setColorAt(i, colors[i % colors.length]);
    return { x: (rnd() - 0.5) * 170, z: (rnd() - 0.5) * 170, y: rnd() * 26, fall: 0.6 + rnd() * 0.9, spin: rnd() * 4, phase: rnd() * TAU };
  });
  mesh.frustumCulled = false;
  level.add(mesh);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const wrap = v => ((v + 85) % 170 + 170) % 170 - 85;
  return t => {
    list.forEach((l, i) => {
      p.set(wrap(l.x + t * 3.2 + Math.sin(t * 0.7 + l.phase) * 2), ((l.y - t * l.fall) % 26 + 26) % 26 - 2, wrap(l.z + t * 1.3));
      q.setFromEuler(e.set(t * l.spin + l.phase, t * l.spin * 0.7, l.phase));
      mesh.setMatrixAt(i, m4.compose(p, q, one));
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
}
// aşağıda gün batımı renginde bulut denizi
function buildClouds(level) {
  const rnd = seeded(3), mats = [toon(0xffd6c4), toon(0xf2c0d8), toon(0xffe6cf)];
  const groups = mats.map(() => []);
  for (let i = 0; i < 110; i++) {
    const a = rnd() * TAU, r = 10 + rnd() * 460;
    const puff = new THREE.Mesh(new THREE.SphereGeometry(10 + rnd() * 22, 10, 8), mats[i % mats.length]);
    puff.position.set(Math.sin(a) * r, -62 - rnd() * 30, Math.cos(a) * r);
    puff.scale.y = 0.42;
    groups[i % mats.length].push(puff);
  }
  for (const g of groups) level.add(mergeStatic(g));      // kıpırdamazlar: 110 yerine 3 çizim
}

export function buildSumoRing(level) {
  const topTex = topTexture();
  const rings = buildRings(level, topTex);
  buildCore(level, topTex);
  buildClouds(level);
  buildSun(level);
  buildPeaks(level);
  const animate = [buildBraziers(level), buildLanterns(level), buildSkyIslands(level), buildBirds(level), buildPetals(level)];
  const q = new THREE.Quaternion();
  return {
    update() { const t = performance.now() / 1000; for (const run of animate) run(t); },
    // tur saatiyle: düşecek halka kızarır, sonra dilimleri kopup düşer (yeni turda yerlerine döner)
    shrink(time) {
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 85);
      for (const ring of rings) {
        const warn = time >= ring.at - WARN && time < ring.at;
        ring.mat.emissive.setRGB(warn ? 0.55 * pulse : 0, 0, 0);
        const intact = time < ring.at - WARN, over = time > ring.at + 3;
        if (ring.whole.visible !== intact || ring.gone !== over) {
          ring.whole.visible = intact; ring.gone = over;
          for (const p of ring.pieces) {
            p.mesh.visible = !intact && !over; p.falling = false;
            p.mesh.position.set(p.x, 0, p.z); p.mesh.quaternion.identity();
          }
        }
        if (intact || over) continue;
        for (const p of ring.pieces) {
          const d = time - ring.at - p.delay;
          if (d < 0) {
            if (p.falling) { p.falling = false; p.mesh.visible = true; p.mesh.position.set(p.x, 0, p.z); p.mesh.quaternion.identity(); }
            // düşmeden hemen önce titrer
            if (warn) p.mesh.position.y = (Math.sin(performance.now() / 30 + p.spin * 9) * 0.06) * (1 - (ring.at - time) / WARN);
            else if (p.mesh.position.y !== 0) p.mesh.position.y = 0;
            continue;
          }
          p.falling = true;
          p.mesh.visible = d < 2.6;
          if (!p.mesh.visible) continue;
          const out = p.drift * d;
          p.mesh.position.set(p.x + p.out.x * out, -0.5 * 34 * d * d - 1.5 * d, p.z + p.out.z * out);
          p.mesh.quaternion.copy(q.setFromAxisAngle(p.axis, p.spin * d));
        }
      }
    },
  };
}
