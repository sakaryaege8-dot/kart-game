// Çevre: ağaçlar, çalılar, tepeler, start kapısı, tribünler ve pist kenarı süsleri. Yalnızca görünüm;
// her şey duvarların dışında (ya da yolun yukarısında) durur.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { edgeAt } from '/shared/sim.js';
import { toon, bake, outlineMaterial } from './toon.js';
import { plantCandy } from './candy.js';
import { plantIce } from './ice.js';
import { plantVolcano, createCrater } from './volcano.js';
import { plantToys, buildRoom } from './toys.js';
import { plantSpace } from './space.js';
import { buildDesertTown, plantDesert, buildMesas } from './desert.js';

const TAU = Math.PI * 2;
const DARK = 0x2b3050, WHITE = 0xffffff, RED = 0xff4d5e, YELLOW = 0xffd23f, BLUE = 0x2f8cff, WOOD = 0xa8693a;
const FESTIVE = [RED, YELLOW, BLUE, 0x3fe0a0, 0xb57bff, 0xff8a1f];

export function createScenery(scene, track, theme) {
  const candy = track.theme === 'candy';
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = list => list[Math.floor(rnd() * list.length)];
  const WD = track.wallDist, n = track.n;

  // geometri + renk (+ konum) → birleştirilecek parça
  const part = (geometry, color, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geometry, toon(color)); m.position.set(x, y, z); return m;
  };
  const box = (w, h, d, x, y, z, color, radius = 0.15) =>
    part(new RoundedBoxGeometry(w, h, d, 1, Math.min(radius, w / 2, h / 2, d / 2) * 0.98), color, x, y, z);
  const cylinder = (top, bottom, height, x, y, z, color, sides = 10) =>
    part(new THREE.CylinderGeometry(top, bottom, height, sides), color, x, y, z);

  // aynı modelin çok kopyası: gövde ve dış çizgi birer çizim çağrısı
  function scatter(parts, places, { thickness = 0.1, shadow = true, tints } = {}) {
    const model = bake(parts, thickness);
    const body = new THREE.InstancedMesh(model.geometry, model.material, places.length);
    const shell = new THREE.InstancedMesh(model.children[0].geometry, outlineMaterial, places.length);
    const o = new THREE.Object3D(), color = new THREE.Color();
    places.forEach((p, i) => {
      o.position.set(p.x, p.y || 0, p.z); o.rotation.y = p.turn || 0;
      o.scale.set(p.s, p.s * (p.tall || 1), p.s); o.updateMatrix();
      body.setMatrixAt(i, o.matrix); shell.setMatrixAt(i, o.matrix);
      if (tints) body.setColorAt(i, color.set(tints[i % tints.length]));
    });
    body.castShadow = shadow;
    scene.add(body, shell);
  }
  scatter.add = mesh => scene.add(mesh);

  // duvara uzaklık (eksi: pistin içinde); göl tarafında duvar daha geridedir
  const clearance = (x, z) => {
    const q = track.query(x, z);
    return Math.abs(q.d) - Math.max(WD, edgeAt(track, q.idx, q.d));
  };
  const taken = [];                                              // süslerin kapladığı daireler
  const free = (x, z, radius) => taken.every(t => Math.hypot(t.x - x, t.z - z) > t.r + radius);
  // pist noktasına göre konum: offset yana, along ileri
  const beside = (i, offset, along = 0) => ({
    x: track.px[i] + track.nx[i] * offset + track.tx[i] * along,
    z: track.pz[i] + track.nz[i] * offset + track.tz[i] * along,
  });
  const headingAt = i => Math.atan2(track.tx[i], track.tz[i]);
  const spacing = Math.hypot(track.px[1] - track.px[0], track.pz[1] - track.pz[0]);
  const steps = metres => Math.max(1, Math.round(metres / spacing));

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, track.px[i]); maxX = Math.max(maxX, track.px[i]);
    minZ = Math.min(minZ, track.pz[i]); maxZ = Math.max(maxZ, track.pz[i]);
  }
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2, reach = Math.hypot(maxX - minX, maxZ - minZ) / 2 + WD;

  /* ---- start kapısı ---- */
  const flags = [];
  {
    const gate = new THREE.Group(), half = WD + 1.6;
    const solid = [];
    for (const s of [1, -1]) {
      solid.push(cylinder(0.65, 0.8, 8.6, s * half, 4.3, 0, WHITE, 14), cylinder(1.15, 1.3, 0.7, s * half, 0.35, 0, DARK, 14));
      for (let y = 1.8; y < 7; y += 2) solid.push(cylinder(0.76, 0.78, 0.8, s * half, y, 0, RED, 14));
      solid.push(part(new THREE.SphereGeometry(0.95, 14, 10), YELLOW, s * half, 9.2, 0));
    }
    solid.push(box(half * 2, 2.4, 0.7, 0, 7.6, 0, theme.gate, 0.3));
    for (let i = 0; i < 11; i++) solid.push(part(new THREE.SphereGeometry(0.32, 10, 8), i % 2 ? WHITE : YELLOW, (i - 5) * 2.4, 6.2, 0));
    gate.add(bake(solid, 0.09));
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 80;
    const g = cv.getContext('2d');
    for (const x0 of [0, 864]) for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) {
      g.fillStyle = (i + j) % 2 ? '#1b1f3a' : '#ffffff'; g.fillRect(x0 + i * 20, j * 20, 20, 20);
    }
    g.font = '900 60px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.lineWidth = 12; g.strokeStyle = '#1b1f3a'; g.strokeText(theme.banner, 512, 43);
    g.fillStyle = '#ffd23f'; g.fillText(theme.banner, 512, 43);
    const texture = new THREE.CanvasTexture(cv); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
    const sign = new THREE.MeshBasicMaterial({ map: texture, transparent: true });
    for (const side of [1, -1]) { // iki yüzden de okunur
      const face = new THREE.Mesh(new THREE.PlaneGeometry(25, 1.95), sign);
      face.position.set(0, 7.6, side * 0.37); face.rotation.y = side > 0 ? 0 : Math.PI; gate.add(face);
    }
    // start çizgisinin biraz ilerisinde: griddeyken önde görünür
    const i = steps(9);
    gate.position.set(track.px[i], 0, track.pz[i]); gate.rotation.y = headingAt(i);
    scene.add(gate);
    for (const s of [1, -1]) taken.push({ ...beside(i, s * half), r: 3 });
  }

  // göl tabelasının önü boş kalsın
  if (track.lake) {
    for (const back of [6, 14, 22]) taken.push({ ...beside((track.lake.from - back + n) % n, -track.lake.side * (WD + 1.4)), r: 5 });
  }

  for (const s of track.sections) {
    if (s.type === 'river') for (const back of [18, 26, 34]) taken.push({ ...beside(s.from - back, -(WD + 2)), r: 5 });
  }

  /* ---- tribünler (start düzlüğünde, sığan yerlere) ---- */
  const crowd = [];
  {
    const LENGTH = 18, ROWS = 4;
    const spots = [];
    // çöl kasabasında tribün yerine dükkânlar var (insanlar verandalarda)
    if (!theme.desert) for (const along of [-30, -8, 28, 50]) for (const side of [1, -1]) spots.push({ along, side });
    for (const { along, side } of spots) {
      const i = ((steps(Math.abs(along)) * Math.sign(along)) % n + n) % n;
      const heading = headingAt(i), front = WD + 3;
      // köşeleri pistin dışında mı?
      const fits = [-LENGTH / 2, 0, LENGTH / 2].every(a => [front - 1, front + ROWS * 1.6 + 1].every(o => {
        const p = beside(i, side * o, a); return clearance(p.x, p.z) > 1.2;
      }));
      const middle = beside(i, side * (front + ROWS * 0.8));
      if (!fits || !free(middle.x, middle.z, 8)) continue;
      const stand = new THREE.Group();
      stand.position.set(middle.x, 0, middle.z);
      // yerel +z piste bakar
      const toTrack = { x: -track.nx[i] * side, z: -track.nz[i] * side };
      stand.rotation.y = Math.atan2(toTrack.x, toTrack.z);
      const parts = [];
      for (let row = 0; row < ROWS; row++) {
        const h = 0.9 + row * 0.9, z = (ROWS / 2 - row - 0.5) * 1.6;
        parts.push(box(LENGTH, h, 1.6, 0, h / 2, z, theme.steps[row % 2], 0.12));
      }
      const roofColor = pick(theme.roofs);
      for (const x of [-LENGTH / 2 - 0.2, LENGTH / 2 + 0.2]) {
        parts.push(box(0.5, 6.2, 0.5, x, 3.1, -ROWS * 0.8 - 0.2, DARK), box(0.35, 4.2, 6.6, x, 2.1, -0.1, roofColor));
      }
      for (let k = 0; k < 9; k++) parts.push(box(LENGTH / 9 + 0.04, 0.35, 4.6, (k - 4) * LENGTH / 9, 6.3, -ROWS * 0.8 + 1.7, k % 2 ? WHITE : roofColor, 0.1));
      if (theme.space) parts.push(box(LENGTH + 2.4, 1.2, ROWS * 1.6 + 3, 0, -0.75, 0, DARK, 0.3));   // boşlukta duran tribün tabanı
      stand.add(bake(parts, 0.07));
      scene.add(stand);
      stand.updateMatrixWorld();
      const at = new THREE.Vector3();
      for (let row = 0; row < ROWS; row++) for (let x = -LENGTH / 2 + 0.9; x < LENGTH / 2 - 0.6; x += 1.05) {
        if (rnd() < 0.18) continue;
        stand.localToWorld(at.set(x + (rnd() - 0.5) * 0.35, 0.9 + row * 0.9, (ROWS / 2 - row - 0.5) * 1.6));
        crowd.push({ x: at.x, y: at.y, z: at.z, color: pick(FESTIVE), phase: rnd() * TAU });
      }
      taken.push({ x: middle.x, z: middle.z, r: LENGTH / 2 + 2 });
    }
  }
  if (theme.desert) buildDesertTown({ scene, track, part, box, cylinder, bake, rnd, pick, beside, clearance, free, taken, steps, crowd, scatter });

  // seyirciler: renkli gövde ve baş; hafifçe zıplar
  const people = (geometry, lift) => {
    const mesh = new THREE.InstancedMesh(geometry, toon(0xffffff), Math.max(1, crowd.length));
    mesh.count = crowd.length; mesh.userData.lift = lift; mesh.frustumCulled = false;
    scene.add(mesh); return mesh;
  };
  const torsos = people(new THREE.CapsuleGeometry(0.3, 0.3, 1, 6), 0.45);
  const heads = people(new THREE.SphereGeometry(0.27, 7, 5), 1.14);
  {
    const color = new THREE.Color();
    crowd.forEach((c, i) => { torsos.setColorAt(i, color.set(c.color)); heads.setColorAt(i, color.set(pick([0xffd9b3, 0xe8ab7c, 0xb97a50, 0x8a5636]))); });
  }
  const dummy = new THREE.Object3D();
  function moveCrowd(time) {
    for (const mesh of [torsos, heads]) {
      crowd.forEach((c, i) => {
        dummy.position.set(c.x, c.y + mesh.userData.lift + Math.max(0, Math.sin(time * 5 + c.phase)) * 0.22, c.z);
        dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
  moveCrowd(0);

  /* ---- viraj tabelaları ve lastik yığınları ---- */
  {
    const arrowTexture = right => {
      const cv = document.createElement('canvas'); cv.width = 192; cv.height = 96;
      const g = cv.getContext('2d');
      g.fillStyle = '#ffd23f'; g.fillRect(0, 0, 192, 96);
      if (!right) { g.translate(192, 0); g.scale(-1, 1); }
      g.fillStyle = '#e5243b';
      for (const x of [22, 78, 134]) { g.beginPath(); [[0, 14], [20, 14], [46, 48], [20, 82], [0, 82], [26, 48]].forEach(([u, v]) => g.lineTo(x + u, v)); g.fill(); }
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; return tex;
    };
    const faces = [new THREE.MeshBasicMaterial({ map: arrowTexture(false) }), new THREE.MeshBasicMaterial({ map: arrowTexture(true) })];
    const faceGeometry = new THREE.PlaneGeometry(4.2, 2.1);
    const spread = steps(14), turns = [];
    for (let i = 0; i < n; i += 2) {
      const a = (i - spread + n) % n, b = (i + spread) % n;
      const bend = Math.abs(Math.atan2(track.tx[a] * track.tz[b] - track.tz[a] * track.tx[b], track.tx[a] * track.tx[b] + track.tz[a] * track.tz[b]));
      if (bend > 0.7) turns.push({ i, bend, a, b });
    }
    turns.sort((p, q) => q.bend - p.bend);
    const corners = [];
    for (const t of turns) if (corners.every(c => Math.min(Math.abs(c.i - t.i), n - Math.abs(c.i - t.i)) > steps(40))) corners.push(t);
    const frames = [], tires = [];
    for (const { i, a, b } of corners) {
      const dx = track.tx[b] - track.tx[a], dz = track.tz[b] - track.tz[a]; // virajın içini gösterir
      const outer = track.nx[i] * dx + track.nz[i] * dz > 0 ? -1 : 1;
      for (const along of [-9, 0, 9]) {
        const j = (i + Math.sign(along) * steps(Math.abs(along)) + n) % n, p = beside(j, outer * (WD + 2.6));
        if (clearance(p.x, p.z) < 1.8 || !free(p.x, p.z, 2)) continue;
        const heading = headingAt(j), right = -Math.cos(heading) * dx + Math.sin(heading) * dz > 0;
        const face = new THREE.Mesh(faceGeometry, faces[right ? 1 : 0]);
        face.position.set(p.x - Math.sin(heading) * 0.2, 2.9, p.z - Math.cos(heading) * 0.2); face.rotation.y = heading + Math.PI;
        scene.add(face);
        frames.push({ x: p.x, z: p.z, s: 1, turn: heading });
        taken.push({ x: p.x, z: p.z, r: 2.2 });
      }
      for (let k = -7; k <= 7; k++) {
        const j = (i + Math.sign(k) * steps(Math.abs(k) * 2.2) + n) % n, p = beside(j, outer * (WD + 1.5));
        if (clearance(p.x, p.z) > 1) tires.push({ x: p.x, z: p.z, s: 1 });
      }
    }
    if (frames.length) scatter([box(4.55, 2.45, 0.25, 0, 2.9, 0, DARK), box(0.25, 1.8, 0.25, 1.5, 0.9, 0, DARK), box(0.25, 1.8, 0.25, -1.5, 0.9, 0, DARK)], frames, { thickness: 0.06 });
    if (tires.length) scatter([0, 1, 2, 3].map(k => {
      const m = part(new THREE.TorusGeometry(0.55, 0.26, 5, 10).rotateX(Math.PI / 2), k % 2 ? RED : DARK, 0, 0.28 + k * 0.48, 0);
      return m;
    }), tires, { thickness: 0.05, shadow: false });
  }

  /* ---- bayrak direkleri ---- */
  {
    const poles = [], cloth = new THREE.PlaneGeometry(2.2, 1.2, 8, 1).translate(1.1, 0, 0);
    const materials = FESTIVE.map(c => new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
    for (let i = steps(20); i < n - steps(10); i += steps(34)) {
      const side = rnd() > 0.5 ? 1 : -1, p = beside(i, side * (WD + 1.6));
      if (clearance(p.x, p.z) < 1 || !free(p.x, p.z, 1.5)) continue;
      poles.push({ x: p.x, z: p.z, s: 1 });
      const flag = new THREE.Mesh(cloth.clone(), materials[poles.length % materials.length]);
      flag.position.set(p.x, 5.2, p.z); flag.rotation.y = headingAt(i) + Math.PI / 2;
      scene.add(flag); flags.push(flag);
      taken.push({ x: p.x, z: p.z, r: 1.5 });
    }
    if (poles.length) scatter([cylinder(0.12, 0.16, 6, 0, 3, 0, WHITE, 8), part(new THREE.SphereGeometry(0.24, 10, 8), YELLOW, 0, 6.1, 0)], poles, { thickness: 0.05 });
  }
  function waveFlags(time) {
    flags.forEach((flag, k) => {
      const pos = flag.geometry.attributes.position;
      for (let v = 0; v < pos.count; v++) { const x = pos.getX(v); pos.setZ(v, Math.sin(time * 7 - x * 3 + k) * 0.16 * x); }
      pos.needsUpdate = true;
    });
  }

  /* ---- bitkiler ve kayalar ---- */
  let floating = null;                                           // uzayda süzülenleri oynatan fonksiyon
  {
    // duvar dışında, süslerle çakışmayan rastgele yerler; near/far: duvara uzaklık aralığı
    const places = (count, near, far, size, extra = () => ({})) => {
      const list = [];
      for (let tries = 0; tries < count * 40 && list.length < count; tries++) {
        const x = cx + (rnd() - 0.5) * (maxX - minX + 240), z = cz + (rnd() - 0.5) * (maxZ - minZ + 240);
        const d = clearance(x, z);
        if (d < near || d > far || !free(x, z, 2)) continue;
        list.push({ x, z, s: size[0] + rnd() * (size[1] - size[0]), turn: rnd() * TAU, ...extra() });
      }
      return list;
    };
    const tall = () => ({ tall: 0.85 + rnd() * 0.4 });
    if (theme.space) {
      floating = plantSpace({ scene, part, box, cylinder, scatter, places, bake, rnd });
    } else if (candy) {
      plantCandy({ part, cylinder, scatter, places, tall });
    } else if (track.theme === 'ice') {
      plantIce({ part, cylinder, scatter, places, tall });
    } else if (track.theme === 'volcano') {
      plantVolcano({ part, cylinder, scatter, places, tall });
    } else if (track.theme === 'toy') {
      plantToys({ part, cylinder, scatter, places, tall });
    } else if (theme.desert) {
      plantDesert({ part, cylinder, scatter, places, tall });
    } else {
    for (const leaf of [0x2fae55, 0x7fd038]) {
      scatter([cylinder(0.4, 0.55, 2.8, 0, 1.4, 0, WOOD, 8),
        part(new THREE.IcosahedronGeometry(2.3, 1), leaf, 0, 4.2, 0), part(new THREE.IcosahedronGeometry(1.5, 1), leaf, 1.2, 5.5, 0.4)],
        places(55, 5, 400, [0.7, 1.35], tall));
    }
    const cone = (radius, height, y, color) => part(new THREE.ConeGeometry(radius, height, 9), color, 0, y, 0);
    scatter([cylinder(0.35, 0.45, 1.8, 0, 0.9, 0, WOOD, 8), cone(2.5, 3, 2.8, 0x1f8f6a), cone(2, 2.7, 4.4, 0x27a374), cone(1.4, 2.4, 5.9, 0x35b884)],
      places(55, 6, 400, [0.75, 1.4], tall));
    scatter([[0, 0.55, 0, 0.9], [0.85, 0.4, 0.2, 0.65], [-0.75, 0.38, -0.2, 0.6]].map(([x, y, z, r]) => part(new THREE.IcosahedronGeometry(r, 1), 0x43b84a, x, y, z)),
      places(90, 2.5, 45, [0.6, 1.2]), { thickness: 0.07, shadow: false });
    scatter([part(new THREE.DodecahedronGeometry(1, 0).scale(1.2, 0.75, 1), 0xa9b2cc, 0, 0.5, 0), part(new THREE.DodecahedronGeometry(0.55, 0), 0x8f99b8, 1.2, 0.3, 0.3)],
      places(35, 3, 60, [0.5, 1.6]), { thickness: 0.06 });
    }
    // çiçek öbekleri (şeker diyarında renkli şeker serpintisi)
    const flower = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.22), new THREE.MeshBasicMaterial({ color: 0xffffff }), 600);
    const color = new THREE.Color();
    let k = 0;
    for (const patch of places(theme.flowers.length ? 60 : 0, 1.8, 25, [1, 1])) {
      const tint = pick(theme.flowers);
      for (let f = 0; f < 10; f++) {
        const x = patch.x + (rnd() - 0.5) * 3.5, z = patch.z + (rnd() - 0.5) * 3.5;
        if (clearance(x, z) < 0.8) continue;
        dummy.position.set(x, 0.18, z); dummy.updateMatrix();
        flower.setMatrixAt(k, dummy.matrix); flower.setColorAt(k++, color.set(tint));
      }
    }
    flower.count = k; scene.add(flower);
  }

  /* ---- ufuktaki tepeler ve karlı dağlar (oda içindeki haritada yerine duvarlar) ---- */
  if (theme.indoors) buildRoom(scene, cx, cz, reach);
  else if (theme.desert) buildMesas({ scene, toon, rnd, cx, cz, reach });
  else if (!theme.space) {
    const hill = new THREE.SphereGeometry(1, 24, 12, 0, TAU, 0, Math.PI / 2);
    const greens = theme.hills.map(color => toon(color));
    const rock = toon(theme.peak), snow = toon(theme.cap);
    const cherry = new THREE.SphereGeometry(0.09, 14, 10).translate(0, 1.04, 0), cherryColor = toon(0xe5243b);
    const peak = new THREE.ConeGeometry(1, 1, 9).translate(0, 0.5, 0), cap = new THREE.ConeGeometry(0.34, 0.34, 9).translate(0, 0.835, 0);
    const HILLS = 22;
    for (let i = 0; i < HILLS; i++) {
      const a = (i + rnd() * 0.7) / HILLS * TAU, r = 35 + rnd() * 45, d = reach + 75 + r * 0.5 + rnd() * 50;
      const m = new THREE.Mesh(hill, greens[i % greens.length]);
      m.position.set(cx + Math.sin(a) * d, -1, cz + Math.cos(a) * d);
      m.scale.set(r, 14 + rnd() * 24, r);
      scene.add(m);
    }
    const PEAKS = 12;
    for (let i = 0; i < PEAKS; i++) {
      const a = (i + rnd() * 0.5) / PEAKS * TAU, d = reach + 210 + rnd() * 60, r = 55 + rnd() * 45, h = 55 + rnd() * 55;
      const mountain = new THREE.Group();
      mountain.add(new THREE.Mesh(peak, rock), new THREE.Mesh(cap, snow));
      if (candy) mountain.add(new THREE.Mesh(cherry, cherryColor)); // dondurma dağı
      mountain.position.set(cx + Math.sin(a) * d, -2, cz + Math.cos(a) * d);
      mountain.scale.set(r, h, r);
      scene.add(mountain);
    }
  }

  /* ---- sıcak hava balonları ---- */
  const balloons = [];
  {
    for (let i = 0; i < (theme.space ? 0 : 5); i++) {
      const color = FESTIVE[i % FESTIVE.length], parts = [part(new THREE.SphereGeometry(5, 20, 16).scale(1, 1.15, 1), color)];
      parts.push(part(new THREE.TorusGeometry(4.95, 0.45, 8, 28).rotateX(Math.PI / 2), WHITE, 0, 0.4, 0));
      parts.push(cylinder(2.2, 0.9, 2.4, 0, -5.9, 0, color), box(1.8, 1.4, 1.8, 0, -8.8, 0, WOOD));
      for (const s of [1, -1]) parts.push(cylinder(0.08, 0.08, 1.8, s * 0.75, -7.5, 0, DARK, 6));
      const balloon = bake(parts, 0.18); balloon.castShadow = false;
      const a = i / 5 * TAU + 0.6, d = reach * (0.75 + rnd() * 0.6), y = 30 + rnd() * 22;
      balloon.position.set(cx + Math.sin(a) * d, y, cz + Math.cos(a) * d);
      scene.add(balloon); balloons.push({ mesh: balloon, y, phase: rnd() * TAU });
    }
  }

  // Yanardağ haritasında ufukta dumanı tüten büyük dağ (start düzlüğünden görünsün)
  const smoke = track.theme === 'volcano' ? createCrater(scene, { toon, bake }, cx + (reach + 190), cz - 60) : null;

  let time = 0;
  return {
    update(dt) {
      time += dt;
      smoke?.(dt);
      floating?.(dt);
      moveCrowd(time); waveFlags(time);
      for (const b of balloons) { b.mesh.position.y = b.y + Math.sin(time * 0.5 + b.phase) * 2.5; b.mesh.rotation.y += dt * 0.08; }
    },
  };
}
