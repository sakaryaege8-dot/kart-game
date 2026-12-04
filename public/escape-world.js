// Kaçış sahası: volkanik bir vadide bitmeyen düz bazalt yol, arkadan gelen lav dalgası ve engeller.
// Yol, duvarlar, yandaki kayalar ve uzaktaki yanardağ kamerayla birlikte kayar (dokular dünyaya oturur);
// engeller tohumdan, dünyadan okunur. Lav dalgası: akan lav dokusu, kabaran köpükler, saçılan kıvılcımlar ve turuncu ışık.
import * as THREE from 'three';
import { ESCAPE, BARREL, solidsOf, hittersOf, barrelsOf } from '/shared/escape.js';
import { toon, addOutline } from './toon.js';

const W = ESCAPE.half, TILE = 20, LEN = 640, TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function seeded(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }
function canvasTexture(w, h, draw, repeat = [1, 1]) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.repeat.set(...repeat);
  tex.anisotropy = 4;
  return tex;
}
// parlayan çatlaklar: rastgele kırık çizgiler
function cracks(g, w, h, rnd, count, color, width) {
  g.strokeStyle = color; g.lineWidth = width; g.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    let x = rnd() * w, y = rnd() * h;
    g.beginPath(); g.moveTo(x, y);
    for (let s = 0; s < 5; s++) { x += (rnd() - 0.5) * 50; y += (rnd() - 0.5) * 50; g.lineTo(x, y); }
    g.stroke();
  }
}

/* ---------- dokular ---------- */
// bazalt yol: koyu taş, ince kızıl çatlaklar, soluk şerit çizgileri, kenarlarda sarı-siyah ikaz şeridi
const roadTexture = () => canvasTexture(256, 256, (g, w, h) => {
  const rnd = seeded(3);
  g.fillStyle = '#3a3038'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 700; i++) { g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,.18)' : 'rgba(255,220,200,.05)'; g.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 4, 2 + rnd() * 4); }
  cracks(g, w, h, rnd, 5, 'rgba(255,110,40,.35)', 2.2);
  cracks(g, w, h, rnd, 5, 'rgba(255,190,90,.25)', 1);
  g.fillStyle = 'rgba(240,220,200,.45)';
  for (const x of [64, 128, 192]) g.fillRect(x - 2, 30, 4, 70);
  for (let y = 0; y < h; y += 32) { g.fillStyle = (y / 32) % 2 ? '#ffb02e' : '#1e181c'; g.fillRect(0, y, 10, 32); g.fillRect(w - 10, y, 10, 32); }
}, [1, LEN / TILE]);
// akan lav: kızıl zemin, parlak sarı damarlar, koyu kabuk adaları
const lavaTexture = () => canvasTexture(256, 256, (g, w, h) => {
  const rnd = seeded(11);
  g.fillStyle = '#e0401a'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 60; i++) {
    const x = rnd() * w, y = rnd() * h, r = 10 + rnd() * 30, grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, rnd() < 0.5 ? 'rgba(255,230,120,.95)' : 'rgba(255,150,40,.9)'); grad.addColorStop(1, 'rgba(255,120,30,0)');
    g.fillStyle = grad; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  for (let i = 0; i < 22; i++) {                         // kabuk
    g.fillStyle = `rgba(60,16,10,${0.35 + rnd() * 0.35})`;
    g.beginPath(); const x = rnd() * w, y = rnd() * h;
    for (let k = 0; k < 7; k++) { const a = k / 7 * TAU, r = 6 + rnd() * 14; g[k ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r, y + Math.sin(a) * r); }
    g.fill();
  }
  cracks(g, w, h, rnd, 8, 'rgba(255,240,170,.8)', 2);
});
// volkanik toprak: koyu kül, yer yer parlayan lav damarları
const groundTexture = () => canvasTexture(256, 256, (g, w, h) => {
  const rnd = seeded(5);
  g.fillStyle = '#2e2226'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i++) { g.fillStyle = rnd() < 0.6 ? 'rgba(0,0,0,.2)' : 'rgba(255,200,170,.05)'; g.fillRect(rnd() * w, rnd() * h, 3, 3); }
  cracks(g, w, h, rnd, 6, 'rgba(255,90,30,.75)', 3);
  cracks(g, w, h, rnd, 6, 'rgba(255,200,100,.5)', 1.2);
}, [900 / 60, LEN / 60]);
// bazalt kaya: koyu, köşeli lekeler ve kızıl çatlak
const rockTexture = () => canvasTexture(128, 128, (g, w, h) => {
  const rnd = seeded(8);
  g.fillStyle = '#4a3a3c'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 200; i++) { g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,.2)' : 'rgba(255,230,210,.07)'; g.fillRect(rnd() * w, rnd() * h, 4 + rnd() * 8, 3 + rnd() * 6); }
  cracks(g, w, h, rnd, 3, 'rgba(255,110,40,.7)', 2);
});

/* ---------- kayan zemin: yol, duvarlar, iki yan ---------- */
function buildRoad(level) {
  const group = new THREE.Group();
  const road = new THREE.Mesh(new THREE.PlaneGeometry(2 * W, LEN), toon(0xffffff, { map: roadTexture() }));
  road.rotation.x = -Math.PI / 2; road.position.y = 0.01; road.receiveShadow = true;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, LEN), new THREE.MeshBasicMaterial({ map: groundTexture() }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.4;
  group.add(road, ground);
  // duvarlar: koyu kaya, üstünde ince parlayan lav şeridi
  const rock = rockTexture(); rock.repeat.set(LEN / 6, 1);
  const glow = new THREE.MeshBasicMaterial({ color: 0xff7a2a });
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.4, LEN), toon(0xffffff, { map: rock }));
    wall.position.set(side * (W + 0.7), 1.2, 0);
    const seam = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.12, LEN), glow);
    seam.position.set(side * (W + 0.7), 2.45, 0);
    group.add(wall, seam);
  }
  level.add(group);
  return z => { group.position.z = Math.floor(z / TILE) * TILE + LEN * 0.3; };
}
// iki yanda sivri bazalt kayalar ve tüten çatlaklar: kameranın önünde ve arkasında döngüyle yer değiştirir
function buildValley(level) {
  const rnd = seeded(21), SPAN = 42, COUNT = 22, list = [];
  const rockMat = toon(0xffffff, { map: rockTexture() }), ember = new THREE.MeshBasicMaterial({ color: 0xff8a3a });
  for (let i = 0; i < COUNT; i++) {
    const g = new THREE.Group();
    for (let k = 0; k < 2 + Math.floor(rnd() * 3); k++) {
      const h = 6 + rnd() * 22, geo = new THREE.ConeGeometry(2 + rnd() * 4, h, 5 + Math.floor(rnd() * 3)).toNonIndexed();
      geo.computeVertexNormals();
      const spire = new THREE.Mesh(geo, rockMat);
      spire.position.set((rnd() - 0.5) * 10, h / 2 - 1, (rnd() - 0.5) * 12);
      spire.rotation.set((rnd() - 0.5) * 0.25, rnd() * TAU, (rnd() - 0.5) * 0.25);
      g.add(spire);                                        // dış çizgisiz: çizim sayısı az kalsın
    }
    const vent = new THREE.Mesh(new THREE.CircleGeometry(1.6 + rnd() * 1.4, 10), ember);
    vent.rotation.x = -Math.PI / 2; vent.position.set((rnd() - 0.5) * 8, -0.3, 6);
    g.add(vent);
    level.add(g);
    list.push({ g, side: i % 2 ? 1 : -1, x: W + 10 + rnd() * 40, z: i * SPAN / 2 });
  }
  const loop = SPAN / 2 * COUNT;
  return camZ => {
    for (const r of list) {
      const z = r.z + Math.floor((camZ - 80 - r.z) / loop + 1) * loop;   // kameranın 80 gerisinden itibaren döner
      r.g.position.set(r.side * r.x, 0, z);
    }
  };
}
// uzakta, yolun bittiği yerde patlayan yanardağ: tepesinde parlayan krater, yanlarından akan lav, dumandan sütun
function buildVolcano(level) {
  const g = new THREE.Group(), noFog = { fog: false };
  const body = new THREE.Mesh(new THREE.ConeGeometry(260, 300, 9, 1, true), new THREE.MeshBasicMaterial({ color: 0x3a2228, ...noFog }));
  body.position.y = 110;
  const crater = new THREE.Mesh(new THREE.CylinderGeometry(46, 52, 14, 12), new THREE.MeshBasicMaterial({ color: 0xffa040, ...noFog }));
  crater.position.y = 245;
  g.add(body, crater);
  for (let i = 0; i < 5; i++) {                       // yamaçtan akan lav dilleri
    const a = (i / 5 - 0.5) * 1.6, stream = new THREE.Mesh(new THREE.PlaneGeometry(10 + i * 2, 230), new THREE.MeshBasicMaterial({ color: i % 2 ? 0xff7a2a : 0xffb048, ...noFog }));
    stream.position.set(Math.sin(a) * 120, 130, -Math.cos(a) * 20 - 60);
    stream.rotation.set(-0.52, a * 0.9, 0);
    g.add(stream);
  }
  const smoke = [], smokeMat = new THREE.MeshBasicMaterial({ color: 0x4a3640, transparent: true, opacity: 0.85, ...noFog });
  for (let i = 0; i < 9; i++) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), smokeMat);
    g.add(puff); smoke.push({ puff, phase: i / 9 });
  }
  g.position.set(0, -60, 900);
  level.add(g);
  return (camZ, t) => {
    g.position.z = camZ + 820;
    for (const s of smoke) {
      const u = (t * 0.05 + s.phase) % 1;
      s.puff.position.set(Math.sin(u * 5 + s.phase * 9) * 20 * u, 250 + u * 260, -u * 40);
      s.puff.scale.setScalar(30 + u * 70);
    }
    crater.material.color.setHSL(0.07, 1, 0.55 + 0.08 * Math.sin(t * 3));
  };
}
// havada süzülen kül ve kıvılcımlar (kameranın çevresinde döner)
function buildAsh(level) {
  const COUNT = 160, rnd = seeded(31);
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.22, 0.22), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), COUNT);
  const colors = [0x8a7a80, 0x6a5a60, 0xffa050, 0xff7a30].map(c => new THREE.Color(c));
  const list = Array.from({ length: COUNT }, (_, i) => {
    mesh.setColorAt(i, colors[i % 7 === 0 ? 2 + (i % 2) : i % 2]);
    return { x: (rnd() - 0.5) * 80, y: rnd() * 30, z: rnd() * 120, fall: 0.6 + rnd() * 1.2, phase: rnd() * TAU };
  });
  mesh.frustumCulled = false;
  level.add(mesh);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  return (camZ, t) => {
    list.forEach((l, i) => {
      p.set(l.x + Math.sin(t * 0.6 + l.phase) * 2, ((l.y - t * l.fall) % 30 + 30) % 30, camZ - 20 + ((l.z - camZ) % 120 + 120) % 120);
      q.setFromEuler(e.set(t + l.phase, t * 0.7, l.phase));
      mesh.setMatrixAt(i, m4.compose(p, q, one));
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
}

/* ---------- engeller ---------- */
const MAT = {
  rock: toon(0xffffff, { map: rockTexture() }),
  ball: toon(0x2e2830), spike: toon(0x9a8f9e), chain: toon(0x6a6070), beam: toon(0x3a2f35), heat: new THREE.MeshBasicMaterial({ color: 0xff7a2a }),
  barrel: toon(0xc9762f), band: toon(0x3a2f2a), hazard: toon(0xffb02e),
  hopper: toon(0x5a3a30), hopperTrim: toon(0xffb02e), chute: toon(0x241c20), grate: new THREE.MeshBasicMaterial({ color: 0xff5a1a }), grateBar: toon(0x2a2228),
};
MAT.rock.map.repeat.set(1, 1);
const unitBox = new THREE.BoxGeometry(1, 1, 1);
// köşeli kaya bloğu: kutudan hafifçe çarpıtılmış (her blok başka)
function rockGeometry(seed) {
  const rnd = seeded(seed * 97 + 13), geo = new THREE.BoxGeometry(1, 1, 1, 2, 2, 2).toNonIndexed(), v = geo.attributes.position;
  const shift = new Map();
  for (let i = 0; i < v.count; i++) {
    const key = `${v.getX(i).toFixed(2)},${v.getY(i).toFixed(2)},${v.getZ(i).toFixed(2)}`;
    if (!shift.has(key)) shift.set(key, [(rnd() - 0.5) * 0.18, v.getY(i) > 0.4 ? (rnd() - 0.3) * 0.25 : 0, (rnd() - 0.5) * 0.18]);
    const [dx, dy, dz] = shift.get(key);
    v.setXYZ(i, v.getX(i) + dx, v.getY(i) + dy, v.getZ(i) + dz);
  }
  geo.computeVertexNormals();
  return geo;
}
function buildObstacle(o) {
  const g = new THREE.Group(), parts = [], balls = [], barrels = [];
  const height = 2.9;
  solidsOf(o, 0).forEach((s, k) => {
    const m = new THREE.Mesh(rockGeometry(o.id * 8 + k), MAT.rock);
    m.castShadow = true; m.receiveShadow = true;
    g.add(addOutline(m, 0.04)); parts.push(m);
  });
  if (o.type === 'pendulum') {
    for (const h of hittersOf(o, 0)) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(2 * W + 3, 0.5, 0.5), MAT.beam);   // kamera altından geçsin diye yüksek ve ince
      beam.position.set(0, 14, h.z);
      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.8, 14.5, 0.8), MAT.beam);
        post.position.set(side * (W + 1.6), 7, h.z);
        g.add(post);
      }
      // dikenli, ısınmış demir top
      const ball = new THREE.Group();
      const core = new THREE.Mesh(new THREE.SphereGeometry(h.r * 0.85, 16, 12), MAT.ball);
      ball.add(addOutline(core, 0.05));
      core.castShadow = true;
      const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [0.7, 0.7, 0], [-0.7, 0.7, 0], [0.7, -0.7, 0], [-0.7, -0.7, 0]];
      for (const [x, y, z] of dirs) {
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.1, 6), MAT.spike);
        spike.position.set(x * h.r * 0.95, y * h.r * 0.95, z * h.r * 0.95);
        spike.lookAt(x * 10, y * 10, z * 10); spike.rotateX(Math.PI / 2);
        ball.add(spike);
      }
      const band = new THREE.Mesh(new THREE.TorusGeometry(h.r * 0.86, 0.12, 6, 24), MAT.heat);
      ball.add(band);
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 1, 6), MAT.chain);
      g.add(beam, ball, chain);
      balls.push({ ball, chain, band });
    }
  }
  if (o.type === 'barrels') {
    // hazne: yolun üstünde, kameranın geçeceği yükseklikte (alt yüzü 10'da); her şeridin üstünde bir oluk
    const zf = o.z + BARREL.from;
    const body = new THREE.Mesh(new THREE.BoxGeometry(2 * W + 3, 3, 4.5), MAT.hopper);
    body.position.set(0, 11.5, zf);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(2 * W + 3.4, 0.5, 4.9), MAT.hopperTrim);
    trim.position.set(0, 13.1, zf);
    g.add(addOutline(body, 0.1), trim);
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(1.2, 13, 1.2), MAT.hopper);
      leg.position.set(side * (W + 1.4), 6.5, zf);
      g.add(leg);
    }
    for (const x of o.lanes) {
      const chute = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.9, 1.6, 14, 1, true), MAT.chute);
      chute.position.set(x, 9.4, zf);
      g.add(chute);
    }
    // ızgara: yolun öbür ucunda enine; altından lav parlar, variller içine gömülür, araçlar üstünden geçer
    const zg = o.z + BARREL.to;
    const pit = new THREE.Mesh(new THREE.PlaneGeometry(2 * W, 4), MAT.grate);
    pit.rotation.x = -Math.PI / 2; pit.position.set(0, 0.03, zg - 0.6);
    g.add(pit);
    for (let i = -5; i <= 5; i++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(2 * W, 0.12, 0.2), MAT.grateBar);
      bar.position.set(0, 0.08, zg - 0.6 + i * 0.36);
      g.add(bar);
    }
    for (const h of barrelsOf(o, 0)) {
      const barrel = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(h.r, h.r, 2.4, 14), MAT.barrel);
      body.rotation.z = Math.PI / 2;
      for (const x of [-0.75, 0, 0.75]) {
        const band = new THREE.Mesh(new THREE.CylinderGeometry(h.r + 0.05, h.r + 0.05, x ? 0.22 : 0.4, 14), x ? MAT.band : MAT.hazard);
        band.rotation.z = Math.PI / 2; band.position.x = x;
        barrel.add(band);
      }
      barrel.add(addOutline(body, 0.05));
      body.castShadow = true;
      g.add(barrel);
      barrels.push(barrel);
    }
  }
  return {
    group: g,
    place(time) {
      solidsOf(o, time).forEach((s, k) => {
        const m = parts[k];
        if (!m) return;
        m.position.set(s.x, height / 2, s.z);
        m.scale.set(s.hw * 2, height, s.hd * 2);
      });
      hittersOf(o, time).forEach((h, k) => {
        if (h.kind !== 'ball') return;
        const { ball, chain, band } = balls[k], top = 14, y = h.r + 0.4;
        ball.position.set(h.x, y, h.z);
        ball.rotation.z = -h.x * 0.15;
        band.material.color.setHSL(0.06, 1, 0.5 + 0.1 * Math.sin(time * 6 + k));
        // zincir kirişin ortasından topa uzanır
        chain.position.set(h.x / 2, (top + y) / 2, h.z);
        chain.scale.y = Math.hypot(h.x, top - y);
        chain.rotation.z = Math.atan2(h.x, top - y);
      });
      if (o.type === 'barrels') barrelsOf(o, time).forEach((h, k) => {
        const b = barrels[k];
        b.visible = h.sink < 1;
        b.position.set(h.x, h.y, h.z);
        b.rotation.x = -h.roll * (BARREL.from - BARREL.to) / h.r;   // yuvarlandıkça döner
      });
    },
  };
}
function buildObstacles(level) {
  const shown = new Map();
  // yalnızca kameranın çevresindekiler kurulur (lav çok gerideyken dünyada çok engel birikir)
  return (world, time, camZ) => {
    const keep = new Set();
    for (const o of world.obstacles) {
      if (o.z < camZ - 40 || o.z > camZ + 260) continue;
      keep.add(o.id);
      let v = shown.get(o.id);
      if (!v) { v = buildObstacle(o); shown.set(o.id, v); level.add(v.group); }
      v.place(time);
    }
    for (const [id, v] of shown) if (!keep.has(id)) {
      level.remove(v.group);
      v.group.traverse(n => { if (n.geometry && n.geometry !== unitBox) n.geometry.dispose(); });
      shown.delete(id);
    }
  };
}

/* ---------- lav dalgası ---------- */
// akan lav gölü, önde kabaran dalga (köpükler), saçılan kıvılcımlar ve yolu aydınlatan turuncu ışık.
// Yüksek parçalar kamera dalgaya yaklaşınca saydamlaşır (ekranı kaplamasın).
function buildLava(level) {
  const group = new THREE.Group();
  const flow = lavaTexture(); flow.repeat.set(2, 30);
  const front = lavaTexture(); front.repeat.set(4, 1);
  const lakeMat = new THREE.MeshBasicMaterial({ map: flow });
  const tall = new THREE.MeshBasicMaterial({ map: front, transparent: true });
  const blobMat = new THREE.MeshBasicMaterial({ map: front, transparent: true });
  const lake = new THREE.Mesh(new THREE.PlaneGeometry(2 * W + 6, 400), lakeMat);
  lake.rotation.x = -Math.PI / 2; lake.position.set(0, 0.6, -200);
  // dalganın yüzü: öne doğru eğilen, kıvrılan bir duvar
  const face = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 2 * W + 6, 24, 1, true, Math.PI * 0.5, Math.PI * 0.75), tall);
  face.rotation.z = Math.PI / 2; face.position.set(0, 1.2, -5);
  const back = new THREE.Mesh(new THREE.BoxGeometry(2 * W + 6, 6.5, 14), tall);
  back.position.set(0, 3.2, -14);
  group.add(lake, face, back);
  const blobs = [];
  const rnd = seeded(41);
  for (let i = 0; i < 22; i++) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(1.3 + rnd() * 1.8, 12, 9), blobMat);
    group.add(b); blobs.push({ b, x: -W - 2 + rnd() * (2 * W + 4), phase: rnd() * TAU, speed: 2 + rnd() * 3, base: 5 + rnd() * 3 });
  }
  // kıvılcımlar: dalganın önünden ileri ve yukarı fırlar
  const SPARKS = 70;
  const sparks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.16, 0.16), new THREE.MeshBasicMaterial({ color: 0xffc04a, transparent: true }), SPARKS);
  sparks.frustumCulled = false;
  const sp = Array.from({ length: SPARKS }, () => ({ x: (rnd() - 0.5) * 2 * W, vx: (rnd() - 0.5) * 4, vy: 6 + rnd() * 7, vz: 1 + rnd() * 3, life: rnd() * 1.2, max: 0.9 + rnd() * 0.5 }));
  group.add(sparks);
  const light = new THREE.PointLight(0xff6a20, 2.4, 70, 1.4);
  light.position.set(0, 8, 2);
  group.add(light);
  level.add(group);
  const m4 = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  return (lava, camZ, t, dt) => {
    group.position.z = lava;
    const see = clamp((camZ - lava - 2) / 4, 0.08, 1);            // 1: kamera dalganın epey önünde; 0.08: dalgaya girdi ya da geride kaldı
    for (const m of [tall, blobMat]) { m.opacity = see; m.depthWrite = see > 0.99; }
    sparks.material.opacity = clamp((camZ - lava - 4) / 6, 0, 1);   // kamera yaklaşınca kıvılcımlar ekrana yapışmasın
    flow.offset.y = (flow.offset.y - dt * 0.35) % 1;
    front.offset.x = (front.offset.x + dt * 0.05) % 1; front.offset.y = (front.offset.y - dt * 0.6) % 1;
    for (const bl of blobs) bl.b.position.set(bl.x, bl.base + Math.sin(t * bl.speed + bl.phase) * 1.4, -4 + Math.sin(t * 1.7 + bl.phase) * 2);
    light.intensity = 2.2 + 0.5 * Math.sin(t * 7) + 0.3 * Math.sin(t * 13);
    sp.forEach((k, i) => {
      k.life += dt;
      if (k.life > k.max) Object.assign(k, { life: 0, x: (Math.random() - 0.5) * 2 * W, vx: (Math.random() - 0.5) * 4, vy: 6 + Math.random() * 7, vz: 1 + Math.random() * 3 });
      const a = k.life;
      p.set(k.x + k.vx * a, 4 + k.vy * a - 9 * a * a, k.vz * a - 2);
      s.setScalar(clamp(1 - a / k.max, 0, 1) + 0.2);
      sparks.setMatrixAt(i, m4.compose(p, q, s));
    });
    sparks.instanceMatrix.needsUpdate = true;
  };
}

export function buildEscapeRoad(level) {
  const road = buildRoad(level), valley = buildValley(level), volcano = buildVolcano(level), ash = buildAsh(level);
  const obstacles = buildObstacles(level), lava = buildLava(level);
  let camZ = 0, last = performance.now();
  return {
    update(dt, camera) {
      camZ = camera.position.z;
      const t = performance.now() / 1000;
      road(camZ); valley(camZ); volcano(camZ, t); ash(camZ, t);
    },
    shrink() {},
    live(world) {
      const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      obstacles(world, world.time, camZ);
      lava(world.lava, camZ, now / 1000, dt);
    },
  };
}
