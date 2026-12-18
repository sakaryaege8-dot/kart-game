// Altın Avı'nın dünyası: maden ocağı zemini, duvarlar, sekiz renkli kasa, yerdeki altınlar ve araçların taşıdığı altın yığını.
// Yalnızca görünüm.
import * as THREE from 'three';
import { GOLD, VAULTS } from '/shared/gold.js';
import { toon, addOutline } from './toon.js';
import { buildMine } from './mine.js';

const H = GOLD.half, TAU = Math.PI * 2;
const GOLD_COLOR = 0xffc928, MAX_COINS = 160;

// toprak zemin: koyu kahve, taş parçaları
function buildFloor(level) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const g = cv.getContext('2d');
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  g.fillStyle = '#7a5a3e'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) { g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,.12)' : 'rgba(255,230,190,.07)'; g.fillRect(rnd() * 256, rnd() * 256, 3 + rnd() * 5, 3 + rnd() * 4); }
  for (let i = 0; i < 40; i++) { g.fillStyle = 'rgba(60,45,35,.5)'; g.beginPath(); g.ellipse(rnd() * 256, rnd() * 256, 4 + rnd() * 8, 3 + rnd() * 5, rnd() * 3, 0, TAU); g.fill(); }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(6, 6); tex.anisotropy = 8;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(2 * H, 2 * H).rotateX(-Math.PI / 2), toon(0xffffff, { map: tex }));
  floor.position.y = 0.02; floor.receiveShadow = true;
  level.add(floor);
}
// kenarlarda kalın ahşap kirişli kaya duvar
function buildWalls(level) {
  const rock = toon(0x6b5a50), beam = toon(0x9a6638);
  for (const [x, z, w, d] of [[0, -H - 1, 2 * H + 4, 2], [0, H + 1, 2 * H + 4, 2], [-H - 1, 0, 2, 2 * H], [H + 1, 0, 2, 2 * H]]) {
    const wall = addOutline(new THREE.Mesh(new THREE.BoxGeometry(w, 2.4, d), rock));
    wall.position.set(x, 1.2, z); level.add(wall);
    const top = addOutline(new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 0.5, d + 0.4), beam));
    top.position.set(x, 2.6, z); level.add(top);
  }
}
// kasa: sahibinin renginde yerde halka ve arkasında sandık; sahibi turda belli olunca renklenir
function buildVaults(level) {
  return VAULTS.map(v => {
    const group = new THREE.Group();
    group.position.set(v.x, 0, v.z);
    group.rotation.y = Math.atan2(-v.x, -v.z);                   // ortaya dönük
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(GOLD.vault - 0.7, GOLD.vault, 48).rotateX(-Math.PI / 2), ringMat);
    ring.position.y = 0.08;
    const fillMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, depthWrite: false });
    const fill = new THREE.Mesh(new THREE.CircleGeometry(GOLD.vault - 0.7, 48).rotateX(-Math.PI / 2), fillMat);
    fill.position.y = 0.06;
    const chestMat = toon(0xffffff);
    const chest = addOutline(new THREE.Mesh(new THREE.BoxGeometry(4, 2.2, 2.6), chestMat));
    chest.position.set(0, 1.1, -GOLD.vault - 1.2);
    const lid = addOutline(new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 4, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2), chestMat));
    lid.position.set(0, 2.2, -GOLD.vault - 1.2);
    const band = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.4, 2.7), toon(0x3a2a20)); band.position.set(0, 1.6, -GOLD.vault - 1.2);
    const lock = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.8, 0.3), toon(GOLD_COLOR)); lock.position.set(0, 1.7, -GOLD.vault + 0.1);
    group.add(ring, fill, chest, lid, band, lock);
    level.add(group);
    return { group, ringMat, fillMat, chestMat, owner: -2 };
  });
}
// yerdeki altınlar (para ve külçe): tek çizimlik kopyalar; dönerek parlar
function buildCoins(level) {
  const gold = toon(GOLD_COLOR, { emissive: 0x5a3a00 });
  const coins = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.75, 0.75, 0.22, 16).rotateX(Math.PI / 2), gold, MAX_COINS);
  const nuggets = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1.15, 0).scale(1.3, 0.8, 1), gold, 40);
  for (const m of [coins, nuggets]) { m.count = 0; m.frustumCulled = false; level.add(m); }
  const o = new THREE.Object3D();
  return function show(world) {
    const t = performance.now() / 1000;
    let nc = 0, nn = 0;
    for (const c of world.coins) {
      if (c.hide > world.time) continue;                         // online: değdiğin altın sunucunun cevabını beklerken görünmez
      const fresh = c.wait > world.time;                         // yeni saçılan: havadan düşüyor gibi
      o.position.set(c.x, (c.v > 1 ? 0.9 : 1.0) + Math.sin(t * 3 + c.id) * 0.15 + (fresh ? (c.wait - world.time) * 4 : 0), c.z);
      o.rotation.set(0, t * 2 + c.id, 0);
      o.scale.setScalar(1);
      o.updateMatrix();
      if (c.v > 1) { if (nn < 40) nuggets.setMatrixAt(nn++, o.matrix); }
      else if (nc < MAX_COINS) coins.setMatrixAt(nc++, o.matrix);
    }
    coins.count = nc; nuggets.count = nn;
    coins.instanceMatrix.needsUpdate = nuggets.instanceMatrix.needsUpdate = true;
  };
}
// aracın üstünde taşıdığı altın yığını: yük arttıkça büyür
// aracın üstünde küçük ahşap sepet; topladığın her altın içinde bir para (beşte bir külçe) olarak görünür, tepe yük arttıkça yükselir.
// Yeni gelen parça "pop" diye yerine oturur, yığın gidişle sallanır, ağır yükte üstünde parıltılar çıkar.
const SLOTS = 30, CARS = 8;
// yığındaki yerler: önce sepetin tabanı, sonra katman katman daralan tepe (sabit tohumla her zaman aynı)
const PILE = (() => {
  let seed = 19; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const slots = [], layers = [[0, 0.62, 9], [0.32, 0.5, 8], [0.62, 0.36, 6], [0.9, 0.22, 4], [1.15, 0.08, 3]];
  for (const [y, r, n] of layers) for (let k = 0; k < n; k++) {
    const a = k / n * TAU + rnd() * 0.5 + y * 2, d = n === 1 ? 0 : r * (0.55 + rnd() * 0.45);
    slots.push({ x: Math.sin(a) * d, y, z: Math.cos(a) * d * 1.15, rx: (rnd() - 0.5) * 0.9, ry: rnd() * TAU, rz: (rnd() - 0.5) * 0.9 });
  }
  return slots.slice(0, SLOTS).map((s, i) => ({ ...s, ingot: i % 5 === 4 }));
})();
const piecesFor = carried => Math.min(SLOTS, carried <= 20 ? carried : 20 + Math.floor((carried - 20) / 3));
function basketGeometry() {
  const parts = [], wood = 0x8a5530, rim = 0x5a3820;
  const b = (w, h, d, x, y, z, c) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toon(c)); m.position.set(x, y, z); return m; };
  parts.push(b(1.7, 0.16, 2.0, 0, 0, 0, wood));
  for (const s of [-1, 1]) { parts.push(b(0.14, 0.42, 2.0, s * 0.85, 0.2, 0, wood)); parts.push(b(1.7, 0.42, 0.14, 0, 0.2, s * 1.0, wood)); }
  for (const s of [-1, 1]) for (const t of [-1, 1]) parts.push(b(0.18, 0.5, 0.18, s * 0.85, 0.22, t * 1.0, rim));
  return parts;
}
function buildLoads(level) {
  const goldMat = toon(GOLD_COLOR, { emissive: 0x6a4500 });
  const coinGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.1, 14);
  const ingotGeo = new THREE.CylinderGeometry(0.22, 0.32, 0.24, 4, 1).rotateY(Math.PI / 4).scale(1.9, 1, 1);   // kesik piramit külçe
  const coins = new THREE.InstancedMesh(coinGeo, goldMat, SLOTS * CARS), ingots = new THREE.InstancedMesh(ingotGeo, goldMat, SLOTS * CARS);
  const sparkMat = new THREE.MeshBasicMaterial({ color: 0xfff3b0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const sparks = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.16, 0).scale(1, 2.2, 1), sparkMat, 3 * CARS);
  for (const m of [coins, ingots, sparks]) { m.count = 0; m.frustumCulled = false; m.castShadow = false; level.add(m); }
  const basketParts = basketGeometry();
  const baskets = new Map(), state = new Map();
  const o = new THREE.Object3D(), root = new THREE.Object3D(), m4 = new THREE.Matrix4();
  return function show(world, tails) {
    const t = performance.now() / 1000;
    let nc = 0, ni = 0, ns = 0;
    for (const car of world.cars) {
      let basket = baskets.get(car.id);
      if (!basket) {
        basket = new THREE.Group();
        for (const p of basketParts) basket.add(p.clone());     // parçalar geometri ve malzemeyi paylaşır
        level.add(basket); baskets.set(car.id, basket);
      }
      const at = tails.get(car.id), n = at ? piecesFor(car.carried) : 0;
      let s = state.get(car.id);
      if (!s) state.set(car.id, s = { shown: 0, born: new Float32Array(SLOTS), sway: 0 });
      for (let k = s.shown; k < n; k++) s.born[k] = t;           // yeni gelenler pop
      s.shown = n;
      basket.visible = n > 0;
      if (!n) continue;
      // sepet aracın tavanında, aracın yönüne dönük; hızla hafifçe öne-arkaya sallanır
      const speed = Math.min(1, Math.abs(car.kart.speed) / 28);
      s.sway += (Math.sin(t * 11 + car.id) * 0.06 * speed - s.sway) * 0.2;
      const lift = 1.95 + (car.kart.y || 0) + Math.abs(Math.sin(t * 13 + car.id)) * 0.05 * speed;
      root.position.set(at.cx, lift, at.cz);
      root.rotation.set(s.sway, car.kart.heading, s.sway * 0.5, 'YXZ');
      root.scale.setScalar(1);
      root.updateMatrix();
      basket.position.copy(root.position); basket.rotation.copy(root.rotation);
      for (let k = 0; k < n; k++) {
        const slot = PILE[k], age = t - s.born[k];
        const pop = age < 0.28 ? 1 + 0.7 * Math.sin(age / 0.28 * Math.PI) : 1;
        o.position.set(slot.x, 0.18 + slot.y + (age < 0.28 ? (0.28 - age) * 2.2 : 0), slot.z);
        o.rotation.set(slot.rx, slot.ry, slot.rz);
        o.scale.setScalar(pop);
        o.updateMatrix();
        m4.multiplyMatrices(root.matrix, o.matrix);
        if (slot.ingot) ingots.setMatrixAt(ni++, m4); else coins.setMatrixAt(nc++, m4);
      }
      // ağır yükte tepede yanıp sönen parıltılar
      if (car.carried >= 8) for (let k = 0; k < 3; k++) {
        const ph = (t * 1.3 + k / 3 + car.id * 0.37) % 1, top = PILE[Math.min(n - 1, SLOTS - 1 - k * 3)];
        o.position.set(top.x + Math.sin(k * 2.1) * 0.5, 0.5 + top.y + ph * 0.9, top.z + Math.cos(k * 2.1) * 0.5);
        o.rotation.set(0, t * 3 + k, 0);
        o.scale.setScalar(Math.sin(ph * Math.PI) * (car.carried >= 15 ? 1.4 : 1));
        o.updateMatrix();
        m4.multiplyMatrices(root.matrix, o.matrix);
        sparks.setMatrixAt(ns++, m4);
      }
    }
    coins.count = nc; ingots.count = ni; sparks.count = ns;
    for (const m of [coins, ingots, sparks]) m.instanceMatrix.needsUpdate = true;
  };
}

export function buildGoldMine(level) {
  buildFloor(level);
  buildWalls(level);
  const vaults = buildVaults(level);
  const coins = buildCoins(level);
  const loads = buildLoads(level);
  const mine = buildMine(level);
  return {
    update(dt) { mine(Math.min(dt, 0.1)); },
    shrink() {},
    bombs(world, tails) { loads(world, tails); },
    live(world) {
      coins(world);
      // kasaları sahiplerinin rengine boyar (kasası olmayan sönük kalır)
      vaults.forEach((v, i) => {
        const owner = world.vaults.indexOf(i);
        if (owner === v.owner) return;
        v.owner = owner;
        const color = owner >= 0 ? world.cars[owner].color : 0x8a7a70;
        v.ringMat.color.set(color); v.fillMat.color.set(color); v.chestMat.color.set(color);
        v.fillMat.opacity = owner >= 0 ? 0.22 : 0.06;
      });
    },
  };
}
