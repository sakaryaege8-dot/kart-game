// Yanardağ: kömürleşmiş ağaçlar, bazalt sütunlar, lav gölcükleri, küçük koniler, uzaktaki yanardağ ve uçuşan kıvılcımlar. Yalnızca görünüm.
import * as THREE from 'three';

const TAU = Math.PI * 2;
const ROCK = 0x4a3640, DARK = 0x2a1c24, CHAR = 0x33242a, LAVA = 0xff6a1f, HOT = 0xffc22e;

// araçlar scenery.js'ten gelir: part/cylinder parça üretir, scatter çok kopya yerleştirir, places boş yer seçer
export function plantVolcano({ part, cylinder, scatter, places, tall }) {
  const rock = (r, x, y, z, color, sy = 1) => part(new THREE.DodecahedronGeometry(r, 0).scale(1, sy, 1), color, x, y, z);
  const glow = color => new THREE.MeshBasicMaterial({ color });
  // kömürleşmiş ağaçlar: yamuk gövde ve çıplak dallar
  const branch = (r, h, x, y, lean, turn) => {
    const m = part(new THREE.CylinderGeometry(r * 0.35, r, h, 6).translate(0, h / 2, 0), CHAR, x, y, 0);
    m.rotation.set(0, turn, lean); return m;
  };
  scatter([branch(0.55, 4.8, 0, 0, 0.06, 0), branch(0.28, 2.4, 0, 2.8, -0.9, 0), branch(0.24, 2, -0.1, 3.6, 0.85, 0.6), branch(0.2, 1.5, -0.2, 4.4, -0.5, 2)],
    places(55, 3.5, 300, [0.7, 1.5], tall), { thickness: 0.07 });
  // bazalt sütunlar
  for (const color of [ROCK, 0x5a4048]) {
    scatter([[0, 0, 4.6, 0.9], [1.35, 0.3, 3.1, 0.75], [-1.2, 0.5, 2.4, 0.7], [0.3, -1.3, 1.7, 0.65]].map(([x, z, h, r]) => cylinder(r, r, h, x, h / 2, z, color, 6)),
      places(26, 4, 220, [0.7, 1.7], tall));
  }
  // kayalar
  scatter([rock(1.3, 0, 0.7, 0, ROCK, 0.8), rock(0.75, 1.3, 0.4, 0.3, DARK), rock(0.55, -1.1, 0.3, -0.3, ROCK)],
    places(90, 2.5, 90, [0.5, 1.5]), { thickness: 0.06 });
  // lav gölcükleri: koyu taş halka içinde parlayan yüzey
  const pool = [];
  pool.push(part(new THREE.TorusGeometry(2.6, 0.55, 6, 16).rotateX(Math.PI / 2), DARK, 0, 0.18, 0));
  for (const [r, y, color] of [[2.6, 0.12, LAVA], [1.5, 0.16, HOT]]) {
    const m = new THREE.Mesh(new THREE.CircleGeometry(r, 18).rotateX(-Math.PI / 2), glow(color)); m.position.y = y; pool.push(m);
  }
  // ışıyan yüzeyler toon gölgesi almasın diye ayrı kopyalanır
  const spots = places(30, 3, 70, [0.8, 1.9]);
  scatter([pool[0]], spots, { thickness: 0.08, shadow: false });
  for (const disc of pool.slice(1)) {
    const many = new THREE.InstancedMesh(disc.geometry, disc.material, spots.length), o = new THREE.Object3D();
    spots.forEach((p, i) => { o.position.set(p.x, disc.position.y, p.z); o.scale.setScalar(p.s); o.updateMatrix(); many.setMatrixAt(i, o.matrix); });
    scatter.add(many);
  }
  // küçük lav konileri
  scatter([part(new THREE.CylinderGeometry(1.1, 4.2, 5, 10), ROCK, 0, 2.5, 0),
    part(new THREE.TorusGeometry(1.1, 0.35, 6, 14).rotateX(Math.PI / 2), LAVA, 0, 5, 0), rock(0.9, 0, 4.9, 0, HOT, 0.5),
    part(new THREE.ConeGeometry(0.35, 2.4, 6).rotateX(Math.PI), LAVA, 0.5, 3.9, 1.45)],
    places(14, 9, 200, [0.9, 1.8]));
}

// ufukta tek büyük yanardağ ve üstünde yükselen duman; dönen fonksiyon her karede çağrılır
export function createCrater(scene, { toon, bake }, x, z) {
  const group = new THREE.Group(); group.position.set(x, -2, z);
  const H = 130;
  group.add(new THREE.Mesh(new THREE.CylinderGeometry(24, 120, H, 18, 1, true).translate(0, H / 2, 0), toon(0x45303a)));
  const lava = new THREE.MeshBasicMaterial({ color: LAVA, fog: false }), hot = new THREE.MeshBasicMaterial({ color: HOT, fog: false });
  group.add(new THREE.Mesh(new THREE.CircleGeometry(23.5, 18).rotateX(-Math.PI / 2).translate(0, H - 1.5, 0), hot));
  group.add(new THREE.Mesh(new THREE.TorusGeometry(24, 2.4, 8, 24).rotateX(Math.PI / 2).translate(0, H, 0), lava));
  // yamaçtan akan lav
  for (let k = 0; k < 7; k++) {
    const a = k / 7 * TAU + (k % 3) * 0.25, length = 0.35 + (k % 4) * 0.15;
    const top = new THREE.Vector3(Math.cos(a) * 25, H, Math.sin(a) * 25);
    const base = new THREE.Vector3(Math.cos(a) * 121, 0, Math.sin(a) * 121);
    const end = top.clone().lerp(base, length);
    const flow = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 0.5, top.distanceTo(end), 6), k % 2 ? lava : hot);
    flow.position.copy(top).add(end).multiplyScalar(0.5);
    flow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), top.clone().sub(end).normalize());
    group.add(flow);
  }
  scene.add(group);
  const smoke = Array.from({ length: 9 }, (_, k) => {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), toon(k % 2 ? 0x6a525c : 0x7d626a, { emissive: 0x241418 }));
    group.add(m); return m;
  });
  let time = 0;
  return dt => {
    time += dt;
    smoke.forEach((m, k) => {
      const u = (time * 0.05 + k / smoke.length) % 1;
      m.position.set(u * 55 + Math.sin(k * 2.2) * 9, H + 6 + u * 90, Math.cos(k * 1.7) * 9);
      m.scale.setScalar((9 + u * 24) * Math.min(1, u * 6, (1 - u) * 4));
    });
  };
}

// kameranın çevresinde yükselen kıvılcımlar; dönen fonksiyon her karede çağrılır
export function createEmbers(level) {
  const COUNT = 320, BOX = 70, HIGH = 22;
  const cv = document.createElement('canvas'); cv.width = cv.height = 32;
  const g = cv.getContext('2d');
  const glow = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  glow.addColorStop(0, '#fff3c0'); glow.addColorStop(0.45, '#ff9a2e'); glow.addColorStop(1, 'rgba(255,80,20,0)');
  g.fillStyle = glow; g.fillRect(0, 0, 32, 32);
  const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace;
  const sparks = new Float32Array(COUNT * 3);
  for (let i = 0; i < COUNT; i++) { sparks[i * 3] = Math.random() * BOX; sparks[i * 3 + 1] = Math.random() * HIGH; sparks[i * 3 + 2] = Math.random() * BOX; }
  const attribute = new THREE.BufferAttribute(sparks, 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', attribute);
  const points = new THREE.Points(geometry, new THREE.PointsMaterial({ map, size: 0.32, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  points.frustumCulled = false;
  level.add(points);
  let time = 0;
  const around = (value, center) => center + ((((value - center) % BOX) + BOX * 1.5) % BOX) - BOX / 2;
  return (dt, camera) => {
    time += dt;
    const { x, z } = camera.position;
    for (let i = 0; i < COUNT; i++) {
      const o = i * 3;
      sparks[o] = around(sparks[o] + (Math.sin(time * 1.3 + i) * 0.8 + 0.5) * dt, x);
      sparks[o + 2] = around(sparks[o + 2] + Math.cos(time + i * 2) * 0.7 * dt, z);
      sparks[o + 1] += (1.1 + (i % 5) * 0.4) * dt;
      if (sparks[o + 1] > HIGH) sparks[o + 1] -= HIGH;
    }
    attribute.needsUpdate = true;
  };
}
