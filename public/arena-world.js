// İz Arenası'nın dünyası: boşlukta, bir gezegenin üstünde duran platform. Petek güverte, enerji kalkanı duvar,
// çevrede kuleler, halkalar, gemiler, istasyonlar, göktaşları ve bulutsu. Yalnızca görünüm.
import * as THREE from 'three';
import { ARENA, radiusAt } from '/shared/arena.js';
import { toon, addOutline } from './toon.js';
import { createStars } from './space.js';

const TAU = Math.PI * 2;
const CYAN = 0x59e8ff, PINK = 0xff5ac8, VIOLET = 0x8a5cff, GOLD = 0xffd23f, WHITE = 0xe9eeff, GREY = 0x8e9ac4, DARK = 0x262c52;
const DANGER = 0xff3b63;
const RIM = 26;              // güvertenin duvardan dışarı taşan payı

// sabit tohumlu rastgelelik: arena her açılışta aynı görünür
function seeded(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }

function canvasTexture(width, height, paint) {
  const cv = document.createElement('canvas'); cv.width = width; cv.height = height;
  paint(cv.getContext('2d'), width, height);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return tex;
}
// ışık veren, saydam, arkasını kapatmayan malzeme
const glow = (color, opacity = 1, extra = {}) => new THREE.MeshBasicMaterial({
  color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, ...extra,
});
const lit = color => new THREE.MeshBasicMaterial({ color });
function flatRing(level, inner, outer, material, y) {
  const mesh = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 160), material);
  mesh.rotation.x = -Math.PI / 2; mesh.position.y = y;
  level.add(mesh);
  return mesh;
}
function hexPath(g, x, y, r) {
  g.beginPath();
  for (let k = 0; k < 6; k++) g[k ? 'lineTo' : 'moveTo'](x + Math.cos(k * TAU / 6) * r, y + Math.sin(k * TAU / 6) * r);
  g.closePath();
}

// güverte yüzeyi: petek plakalar ve ortada arma. İzler üstünde parlasın diye koyu ve soluk kalır.
function deckTexture() {
  return canvasTexture(2048, 2048, (g, w) => {
    const mid = w / 2, rnd = seeded(13);
    const base = g.createRadialGradient(mid, mid, 0, mid, mid, mid);
    base.addColorStop(0, '#2b2f6e'); base.addColorStop(0.55, '#1a2153'); base.addColorStop(1, '#121a42');
    g.fillStyle = base; g.fillRect(0, 0, w, w);
    const r = 46, dx = r * 1.5, dy = r * Math.sqrt(3);
    for (let col = 0; col * dx < w + r; col++) for (let row = 0; row * dy < w + dy; row++) {
      const x = col * dx, y = row * dy + (col % 2) * dy / 2, v = rnd();
      hexPath(g, x, y, r - 3);
      g.fillStyle = v > 0.93 ? 'rgba(120, 110, 255, .16)' : v > 0.6 ? 'rgba(255, 255, 255, .035)' : 'rgba(0, 0, 20, .12)';
      g.fill();
      g.strokeStyle = 'rgba(112, 160, 255, .2)'; g.lineWidth = 2.5; g.stroke();
      if (v < 0.05) { hexPath(g, x, y, r * 0.45); g.strokeStyle = 'rgba(90, 232, 255, .22)'; g.lineWidth = 3; g.stroke(); }
    }
    // orta arma
    g.fillStyle = 'rgba(16, 20, 60, .75)'; g.beginPath(); g.arc(mid, mid, 210, 0, TAU); g.fill();
    for (const [radius, width, color] of [[210, 10, 'rgba(90, 232, 255, .38)'], [178, 3, 'rgba(255, 90, 200, .35)'], [70, 6, 'rgba(255, 210, 63, .32)']]) {
      g.beginPath(); g.arc(mid, mid, radius, 0, TAU); g.strokeStyle = color; g.lineWidth = width; g.stroke();
    }
    g.beginPath();
    for (let k = 0; k < 16; k++) { const a = k / 16 * TAU, s = k % 2 ? 62 : 150; g[k ? 'lineTo' : 'moveTo'](mid + Math.cos(a) * s, mid + Math.sin(a) * s); }
    g.closePath(); g.fillStyle = 'rgba(138, 92, 255, .22)'; g.fill();
    // kenara doğru uyarı bandı
    for (let k = 0; k < 120; k++) {
      g.beginPath(); g.arc(mid, mid, mid - 26, k / 120 * TAU, (k + 0.5) / 120 * TAU);
      g.strokeStyle = 'rgba(255, 210, 63, .3)'; g.lineWidth = 18; g.stroke();
    }
  });
}

function buildDeck(level, R) {
  const floor = new THREE.Mesh(new THREE.CircleGeometry(R + 0.5, 128), toon(0xffffff, { map: deckTexture() }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = 0.006; floor.receiveShadow = true;
  level.add(floor);
  // dış yürüme yolu: dönüşümlü metal dilimler
  const slices = 72;
  for (let i = 0; i < slices; i++) {
    const slice = new THREE.Mesh(new THREE.RingGeometry(R + 0.5, R + RIM, 3, 1, i / slices * TAU, TAU / slices - 0.006),
      toon(i % 2 ? 0x39427a : 0x2f376a));
    slice.rotation.x = -Math.PI / 2; slice.position.y = 0;
    level.add(slice);
  }
  flatRing(level, R + 8, R + 9, glow(VIOLET, 0.8), 0.05);
  flatRing(level, R + RIM - 1.6, R + RIM - 0.5, glow(CYAN, 0.9), 0.05);
  // güvertenin yanı, altı ve parlayan çekirdek
  const side = new THREE.Mesh(new THREE.CylinderGeometry(R + RIM, R + RIM - 6, 9, 128, 1, true), toon(0x2a3162, { side: THREE.DoubleSide }));
  side.position.y = -4.5;
  const keel = new THREE.Mesh(new THREE.CylinderGeometry(R + RIM - 6, 24, 70, 48, 4, true), toon(0x1d2248, { side: THREE.DoubleSide }));
  keel.position.y = -44;
  level.add(side, keel);
  for (const [radius, y, color] of [[R + RIM - 1.5, -6.5, PINK], [R * 0.7, -34, CYAN], [R * 0.38, -60, VIOLET]]) {
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.9, 8, 128), glow(color, 0.85));
    hoop.rotation.x = Math.PI / 2; hoop.position.y = y;
    level.add(hoop);
  }
  const core = new THREE.Mesh(new THREE.SphereGeometry(18, 24, 16), glow(CYAN, 0.8));
  core.position.y = -84;
  level.add(core);
}

// duvar: direkler arasında akan enerji kalkanı. Alan daralınca hepsi birlikte içeri gelir ve kızarır.
function buildShield(level, R) {
  const wall = new THREE.Group();
  level.add(wall);
  const texture = canvasTexture(256, 256, (g, w, h) => {
    const fade = g.createLinearGradient(0, h, 0, 0);
    fade.addColorStop(0, 'rgba(255,255,255,.85)'); fade.addColorStop(0.35, 'rgba(255,255,255,.28)'); fade.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = fade; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 5;
    for (let col = 0; col < 4; col++) for (let row = 0; row < 5; row++) {
      hexPath(g, col * 85.4, row * 64 + (col % 2) * 32, 40); g.globalAlpha = Math.min(1, row / 4 + 0.15); g.stroke();
    }
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.repeat.set(150, 1);
  const shieldMaterial = glow(CYAN, 0.7, { map: texture });
  const shield = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.6, R + 0.6, 6, 192, 1, true), shieldMaterial);
  shield.position.y = 3;
  const base = new THREE.Mesh(new THREE.TorusGeometry(R + 0.6, 0.42, 8, 256), lit(CYAN));
  base.rotation.x = Math.PI / 2; base.position.y = 0.35;
  const top = new THREE.Mesh(new THREE.TorusGeometry(R + 0.6, 0.13, 6, 256), glow(CYAN, 0.8));
  top.rotation.x = Math.PI / 2; top.position.y = 6;
  wall.add(shield, base, top);

  const count = 48, m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.45, 0.85, 6.6, 8), toon(WHITE), count);
  const tips = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.95), lit(WHITE), count);
  for (let i = 0; i < count; i++) {
    const a = i / count * TAU, x = Math.sin(a) * (R + 1.2), z = Math.cos(a) * (R + 1.2);
    q.setFromAxisAngle(up, a);
    posts.setMatrixAt(i, m.compose(new THREE.Vector3(x, 3.3, z), q, one));
    tips.setMatrixAt(i, m.compose(new THREE.Vector3(x, 7.4, z), q, one));
    tips.setColorAt(i, new THREE.Color(i % 2 ? PINK : GOLD));
  }
  wall.add(posts, tips);

  // daralınca duvarın dışında kalan zemin kızarır
  const SEGMENTS = 128;
  const danger = new THREE.Mesh(new THREE.RingGeometry(1, 2, SEGMENTS),
    new THREE.MeshBasicMaterial({ color: DANGER, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }));
  danger.rotation.x = -Math.PI / 2; danger.position.y = 0.03; danger.visible = false; danger.frustumCulled = false;
  level.add(danger);
  let radius = R, time = 0;
  return {
    update(dt) {
      time += dt;
      texture.offset.y = -(time * 0.35) % 1;
      shieldMaterial.opacity = (radius < R ? 0.85 : 0.65) + 0.12 * Math.sin(time * (radius < R ? 9 : 2.5));
    },
    setRadius(next) {
      if (next === radius) return;
      radius = next;
      const k = (next + 0.6) / (R + 0.6);
      wall.scale.set(k, 1, k);
      const color = next < R ? DANGER : CYAN;
      for (const material of [shieldMaterial, base.material, top.material]) material.color.set(color);
      danger.visible = next < R;
      const at = danger.geometry.attributes.position;
      for (let i = 0; i <= SEGMENTS; i++) {
        const a = i / SEGMENTS * TAU;
        at.setXY(i, Math.cos(a) * next, Math.sin(a) * next);
        at.setXY(SEGMENTS + 1 + i, Math.cos(a) * (R + 0.5), Math.sin(a) * (R + 0.5));
      }
      at.needsUpdate = true;
    },
  };
}

// güverte kenarındaki gözetleme kuleleri: gövde, halka, çanak ve yanıp sönen fener
function buildTowers(level, R) {
  const beacons = [], dishes = [];
  for (let i = 0; i < 12; i++) {
    const a = (i + 0.5) / 12 * TAU, tower = new THREE.Group(), tall = i % 3 === 0, height = tall ? 30 : 17;
    const color = [CYAN, PINK, GOLD][i % 3];
    tower.position.set(Math.sin(a) * (R + 18), 0, Math.cos(a) * (R + 18));
    tower.rotation.y = a + Math.PI;
    const piece = (geometry, tint, y) => { const mesh = addOutline(new THREE.Mesh(geometry, toon(tint)), 0.12); mesh.position.y = y; tower.add(mesh); return mesh; };
    piece(new THREE.CylinderGeometry(3.4, 4.2, 2, 8), DARK, 1);
    piece(new THREE.CylinderGeometry(1.1, 2, height, 8), WHITE, 2 + height / 2);
    piece(new THREE.CylinderGeometry(3, 2.2, 2.6, 8), GREY, 2 + height * 0.72);
    for (const y of [2 + height * 0.35, 2 + height * 0.72 + 1.5]) {
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(y > height * 0.6 ? 3.15 : 1.9, 0.22, 8, 32), lit(color));
      hoop.rotation.x = Math.PI / 2; hoop.position.y = y; tower.add(hoop);
    }
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(1.1, 16, 12), lit(color));
    lamp.position.y = height + 4;
    const halo = new THREE.Mesh(new THREE.SphereGeometry(2.6, 16, 12), glow(color, 0.3));
    halo.position.y = height + 4;
    tower.add(lamp, halo);
    beacons.push({ halo, phase: i * 0.9 });
    if (tall) {
      const dish = addOutline(new THREE.Mesh(new THREE.SphereGeometry(4.5, 20, 8, 0, TAU, 0, Math.PI * 0.3).rotateX(Math.PI), toon(WHITE, { side: THREE.DoubleSide })), 0.12);
      dish.position.set(0, height * 0.55 + 4.5, -2.6); dish.rotation.x = -0.9;
      tower.add(dish); dishes.push(dish);
    }
    level.add(tower);
  }
  let time = 0;
  return dt => {
    time += dt;
    for (const b of beacons) b.halo.scale.setScalar(0.8 + Math.max(0, Math.sin(time * 3 + b.phase)) * 0.7);
    for (const d of dishes) d.rotation.y = Math.sin(time * 0.4) * 0.5;
  };
}

// havada duran dört dev hologram tabela
function buildSigns(level, R) {
  const map = canvasTexture(1024, 224, g => {
    g.fillStyle = 'rgba(40, 90, 200, .32)'; g.fillRect(0, 0, 1024, 224);
    g.fillStyle = 'rgba(120, 220, 255, .12)';
    for (let y = 0; y < 224; y += 10) g.fillRect(0, y, 1024, 3);
    g.strokeStyle = '#59e8ff'; g.lineWidth = 8;
    for (const [x, s] of [[14, 1], [1010, -1]]) { g.beginPath(); g.moveTo(x + s * 80, 14); g.lineTo(x, 14); g.lineTo(x, 210); g.lineTo(x + s * 80, 210); g.stroke(); }
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 132px Fredoka, "Segoe UI", sans-serif';
    g.shadowColor = '#ff5ac8'; g.shadowBlur = 28; g.fillStyle = '#ffffff';
    g.fillText('İZ ARENASI', 512, 118);
  });
  const signs = [];
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(64, 14), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    sign.position.set(Math.sin(a) * (R + 30), 30, Math.cos(a) * (R + 30));
    sign.rotation.y = a + Math.PI;
    level.add(sign);
    signs.push(sign);
  }
  let time = 0;
  return dt => { time += dt; signs.forEach((s, i) => { s.position.y = 30 + Math.sin(time * 0.8 + i * 1.6) * 1.6; }); };
}

// platformu saran dev yörünge halkaları ve üstlerinde dolanan ışıklar
function buildOrbits(level, R) {
  const orbits = [[R + 75, 0.22, 0.1, CYAN, 0.05], [R + 118, -0.34, 0.18, PINK, -0.035], [R + 175, 0.12, -0.3, VIOLET, 0.025]].map(([radius, tiltX, tiltZ, color, speed], i) => {
    const frame = new THREE.Group(), spin = new THREE.Group();
    frame.rotation.set(tiltX, 0, tiltZ); frame.position.y = -14 + i * 6;
    const band = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.7, 8, 200), glow(color, 0.28));
    const outer = new THREE.Mesh(new THREE.TorusGeometry(radius + 5, 0.18, 6, 200), glow(color, 0.16));
    band.rotation.x = outer.rotation.x = Math.PI / 2;
    spin.add(band, outer);
    for (let k = 0; k < 14; k++) {
      const a = k / 14 * TAU, node = new THREE.Mesh(new THREE.OctahedronGeometry(2.4), lit(k % 2 ? WHITE : color));
      node.position.set(Math.sin(a) * radius, 0, Math.cos(a) * radius);
      spin.add(node);
    }
    frame.add(spin); level.add(frame);
    return { spin, speed };
  });
  return dt => { for (const o of orbits) o.spin.rotation.y += o.speed * dt; };
}

// çevrede dolaşan küçük gemiler: gövde, kanatlar ve motor alevi
function buildShips(level, R) {
  const rnd = seeded(91), ships = [];
  for (let i = 0; i < 12; i++) {
    const ship = new THREE.Group(), color = [CYAN, PINK, GOLD, VIOLET][i % 4];
    const body = addOutline(new THREE.Mesh(new THREE.ConeGeometry(1.5, 6.5, 8).rotateX(Math.PI / 2), toon(WHITE)), 0.14);
    const wing = addOutline(new THREE.Mesh(new THREE.BoxGeometry(7, 0.35, 1.8), toon(color)), 0.14);
    wing.position.z = -1.2;
    const fin = addOutline(new THREE.Mesh(new THREE.BoxGeometry(0.35, 1.8, 1.4), toon(color)), 0.14);
    fin.position.set(0, 1.3, -2);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.9, 9, 10).rotateX(-Math.PI / 2), glow(color, 0.7));
    flame.position.z = -7.6;
    ship.add(body, wing, fin, flame);
    ship.scale.setScalar(0.8 + rnd() * 0.9);
    level.add(ship);
    ships.push({ ship, flame, radius: R + 45 + rnd() * 95, height: 8 + rnd() * 52, angle: rnd() * TAU, speed: (0.07 + rnd() * 0.12) * (i % 2 ? 1 : -1) });
  }
  let time = 0;
  const run = dt => {
    time += dt;
    for (const s of ships) {
      s.angle += s.speed * dt;
      s.ship.position.set(Math.sin(s.angle) * s.radius, s.height + Math.sin(time + s.radius) * 2, Math.cos(s.angle) * s.radius);
      s.ship.rotation.set(0, s.angle + Math.sign(s.speed) * Math.PI / 2, -Math.sign(s.speed) * 0.25);
      s.flame.scale.z = 0.8 + Math.random() * 0.4;
    }
  };
  run(0);
  return run;
}

// uzaktaki istasyonlar: yatık modül, halka ve güneş panelleri
function buildStations(level, R) {
  const list = [];
  for (let i = 0; i < 5; i++) {
    const a = (i + 0.2) / 5 * TAU, station = new THREE.Group(), band = i % 2 ? PINK : CYAN;
    const piece = (geometry, tint, x = 0, y = 0) => { const mesh = addOutline(new THREE.Mesh(geometry, toon(tint)), 0.3); mesh.position.set(x, y, 0); station.add(mesh); return mesh; };
    piece(new THREE.CylinderGeometry(5, 5, 26, 14).rotateZ(Math.PI / 2), WHITE);
    for (const s of [1, -1]) {
      piece(new THREE.SphereGeometry(4.9, 16, 12), GREY, s * 13);
      piece(new THREE.BoxGeometry(18, 0.6, 11), 0x2f46a8, s * 27);
      for (let k = 0; k < 4; k++) piece(new THREE.BoxGeometry(0.4, 0.9, 11), GREY, s * (20.5 + k * 4.4));
    }
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(10.5, 1, 10, 40).rotateY(Math.PI / 2), toon(GREY));
    const light = new THREE.Mesh(new THREE.TorusGeometry(5.25, 0.45, 8, 32).rotateY(Math.PI / 2), lit(band));
    light.position.x = 6;
    station.add(hoop, light, light.clone().translateX(-12));
    const radius = R + 150 + (i % 3) * 30;
    station.position.set(Math.sin(a) * radius, 18 + (i * 23) % 60 - 20, Math.cos(a) * radius);
    station.rotation.set(0.2, a + 0.5, 0.15 * (i % 2 ? 1 : -1));
    level.add(station);
    list.push({ station, hoop, y: station.position.y, phase: i * 2.1 });
  }
  let time = 0;
  return dt => {
    time += dt;
    for (const s of list) { s.station.position.y = s.y + Math.sin(time * 0.3 + s.phase) * 3; s.hoop.rotation.x += dt * 0.5; }
  };
}

// aşağıda dönen göktaşı kuşağı
function buildRocks(level, R) {
  const rnd = seeded(57), belt = new THREE.Group(), o = new THREE.Object3D();
  for (const color of [0x8d7aa0, 0x5f5686]) {
    const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), toon(color), 110);
    for (let i = 0; i < 110; i++) {
      const a = rnd() * TAU, r = R + 55 + rnd() * 190, size = 1 + rnd() ** 3 * 9;
      o.position.set(Math.sin(a) * r, -70 + rnd() * 55, Math.cos(a) * r);
      o.rotation.set(rnd() * TAU, rnd() * TAU, rnd() * TAU);
      o.scale.set(size, size * (0.6 + rnd() * 0.5), size * (0.8 + rnd() * 0.4));
      o.updateMatrix(); rocks.setMatrixAt(i, o.matrix);
    }
    belt.add(rocks);
  }
  level.add(belt);
  return dt => { belt.rotation.y += dt * 0.012; };
}

// ufuktan yükselen dev gezegen: kuşaklar, fırtınalar ve atmosfer parıltısı
function buildPlanet(level) {
  const map = canvasTexture(1024, 512, (g, w, h) => {
    const bands = ['#2b1d6e', '#4b2f9e', '#7a3fb8', '#c8559e', '#ff8f7a', '#7a3fb8', '#3552b8', '#2b8fd0', '#59c8e8', '#3552b8', '#4b2f9e', '#2b1d6e'];
    const fill = g.createLinearGradient(0, 0, 0, h);
    bands.forEach((c, i) => fill.addColorStop(i / (bands.length - 1), c));
    g.fillStyle = fill; g.fillRect(0, 0, w, h);
    const rnd = seeded(29);
    for (let i = 0; i < 520; i++) {
      const y = rnd() * h, rx = 20 + rnd() * 130, ry = 2 + rnd() * 9;
      g.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,.09)' : 'rgba(20,8,60,.14)';
      g.beginPath(); g.ellipse(rnd() * w, y, rx, ry, 0, 0, TAU); g.fill();
    }
  });
  const planet = new THREE.Group();
  planet.position.set(-440, -50, -340); planet.rotation.set(0.5, 0, 0.35);
  const body = new THREE.Mesh(new THREE.SphereGeometry(190, 64, 40), new THREE.MeshBasicMaterial({ map, fog: false }));
  planet.add(body);
  for (const [size, opacity] of [[194, 0.28], [202, 0.14], [213, 0.07]]) {
    planet.add(new THREE.Mesh(new THREE.SphereGeometry(size, 48, 32), glow(0x7aa8ff, opacity, { side: THREE.BackSide, fog: false })));
  }
  level.add(planet);
  return dt => { body.rotation.y += dt * 0.012; };
}

// kamerayla taşınan renkli bulutsu
function buildNebula(level) {
  const map = canvasTexture(1024, 512, (g, w, h) => {
    g.fillStyle = '#000000'; g.fillRect(0, 0, w, h);
    const rnd = seeded(71);
    // iki eğri kuşak boyunca üst üste binen yumuşak lekeler
    for (const [offset, swing, colors, count] of [[0.36, 0.13, ['#ff3fb0', '#8a3cff', '#ff7a5a'], 230], [0.6, -0.1, ['#1fb8ff', '#3a52ff', '#59e8ff'], 190]]) {
      for (let i = 0; i < count; i++) {
        const u = rnd(), x = u * w, y = (offset + Math.sin(u * TAU * 2) * swing + (rnd() - 0.5) * 0.2) * h, s = 18 + rnd() * 70;
        const color = colors[Math.floor(rnd() * colors.length)], strength = Math.max(0, Math.sin(u * TAU * 3 + offset * 9)) * 0.14 + 0.025;
        for (const px of [x - w, x, x + w]) {                 // dikiş görünmesin
          const blob = g.createRadialGradient(px, y, 0, px, y, s);
          blob.addColorStop(0, color + Math.round(strength * 255).toString(16).padStart(2, '0')); blob.addColorStop(1, color + '00');
          g.fillStyle = blob; g.fillRect(px - s, y - s, s * 2, s * 2);
        }
      }
    }
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(780, 40, 24), glow(0xffffff, 0.9, { map, side: THREE.BackSide, fog: false }));
  dome.frustumCulled = false;
  level.add(dome);
  return (dt, camera) => { dome.position.set(camera.position.x, 0, camera.position.z); dome.rotation.y += dt * 0.003; };
}

export function buildArena(level) {
  const R = ARENA.radius;
  buildDeck(level, R);
  const shield = buildShield(level, R);
  const sky = [createStars(level), buildNebula(level)];
  const animate = [shield.update, buildTowers(level, R), buildSigns(level, R), buildOrbits(level, R), buildShips(level, R),
    buildStations(level, R), buildRocks(level, R), buildPlanet(level)];
  return {
    update(dt, camera) { for (const run of animate) run(dt); for (const run of sky) run(dt, camera); },
    shrink(time) { shield.setRadius(radiusAt(time)); },
  };
}
