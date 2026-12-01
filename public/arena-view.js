// İz Arenası'nın görünümü: zemin, ışıklı duvar, tribünler, aura izleri, araç halesi ve patlamalar. Yalnızca görünüm.
import * as THREE from 'three';
import { ARENA, TRAIL, trailLife, radiusAt } from '/shared/arena.js';
import { toon, addOutline } from './toon.js';

const TAU = Math.PI * 2;

export function buildArena(level) {
  const R = ARENA.radius;
  // zemin: koyu disk üstünde ince ızgara ve halkalar
  const cv = document.createElement('canvas'); cv.width = cv.height = 1024;
  const g = cv.getContext('2d');
  g.fillStyle = '#20264d'; g.fillRect(0, 0, 1024, 1024);
  g.strokeStyle = '#272e5a'; g.lineWidth = 2;
  for (let i = 0; i <= 1024; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 1024); g.moveTo(0, i); g.lineTo(1024, i); g.stroke(); }
  g.strokeStyle = '#2a3160'; g.lineWidth = 3;   // soluk: izle karışmasın
  for (const r of [120, 300, 496]) { g.beginPath(); g.arc(512, 512, r, 0, TAU); g.stroke(); }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const floor = new THREE.Mesh(new THREE.CircleGeometry(R + 0.5, 96), toon(0xffffff, { map: tex }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = 0.006; floor.receiveShadow = true;
  level.add(floor);

  // duvar: sarı-pembe bloklar ve üstünde parlayan halka
  const count = 160, width = TAU * (R + 0.6) / count;
  const blocks = new THREE.InstancedMesh(new THREE.BoxGeometry(width + 0.05, 1.6, 1.1), toon(0xffffff), count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const a = (i + 0.5) / count * TAU;
    q.setFromAxisAngle(up, a);
    blocks.setMatrixAt(i, m.compose(new THREE.Vector3(Math.sin(a) * (R + 0.55), 0.8, Math.cos(a) * (R + 0.55)), q, one));
    blocks.setColorAt(i, c.set(i % 2 ? 0xff4f8b : 0xffd23f));
  }
  // duvar ve üstündeki halka birlikte daralır
  const wall = new THREE.Group();
  wall.add(blocks); level.add(wall);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(R + 0.55, 0.22, 8, 240), new THREE.MeshBasicMaterial({ color: 0x6ff4ff }));
  ring.rotation.x = Math.PI / 2; ring.position.y = 1.85;
  wall.add(ring);
  // daralınca duvarın dışında kalan zemin kızarır
  const SEGMENTS = 128;
  const danger = new THREE.Mesh(new THREE.RingGeometry(1, 2, SEGMENTS),
    new THREE.MeshBasicMaterial({ color: 0xff2f55, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }));
  danger.rotation.x = -Math.PI / 2; danger.position.y = 0.03; danger.visible = false; danger.frustumCulled = false;
  level.add(danger);
  let radius = R;
  function setRadius(next) {
    if (next === radius) return;
    radius = next;
    wall.scale.set((next + 0.55) / (R + 0.55), 1, (next + 0.55) / (R + 0.55));
    danger.visible = next < R;
    const at = danger.geometry.attributes.position;
    for (let i = 0; i <= SEGMENTS; i++) {
      const a = i / SEGMENTS * TAU;
      at.setXY(i, Math.cos(a) * next, Math.sin(a) * next);
      at.setXY(SEGMENTS + 1 + i, Math.cos(a) * (R + 0.5), Math.sin(a) * (R + 0.5));
    }
    at.needsUpdate = true;
  }
  // dışarıda ışık direkleri: dönerken yön duygusu verir
  for (let i = 0; i < 18; i++) {
    const a = i / 18 * TAU, x = Math.sin(a) * (R + 7), z = Math.cos(a) * (R + 7);
    const pole = addOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.7, 9, 10), toon(0x8d97bd)), 0.08);
    pole.position.set(x, 4.5, z);
    const lamp = addOutline(new THREE.Mesh(new THREE.SphereGeometry(1.4, 16, 12), new THREE.MeshBasicMaterial({ color: [0x6ff4ff, 0xffd23f, 0xff6ad5][i % 3] })), 0.1);
    lamp.position.set(x, 9.8, z);
    level.add(pole, lamp);
  }
  const animate = [buildStands(level, R), buildArches(level, R), buildBeams(level, R), buildCrystals(level, R)];
  buildStars(level);
  return { update(dt) { for (const run of animate) run(dt); }, shrink(time) { setRadius(radiusAt(time)); } };
}

// sabit tohumlu rastgelelik: arena her açılışta aynı görünür
function seeded(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }

// duvarın dışında üç basamaklı tribün; seyirciler dalga dalga zıplar
function buildStands(level, R) {
  const rnd = seeded(41), tiers = 3, seats = 230;
  const colors = [0xff4d5e, 0xffd23f, 0x6ff4ff, 0xff6ad5, 0x5be37a, 0xb57bff, 0xffffff];
  for (let t = 0; t < tiers; t++) {
    const inner = R + 13 + t * 6, height = 1.5 + t * 2.4;
    const step = new THREE.Mesh(new THREE.CylinderGeometry(inner, inner, height, 128, 1, true), toon(t % 2 ? 0x353c78 : 0x414a8e, { side: THREE.DoubleSide }));
    step.position.y = height / 2;
    const top = new THREE.Mesh(new THREE.RingGeometry(inner, inner + 6, 128), toon(0x2c3266, { side: THREE.DoubleSide }));
    top.rotation.x = -Math.PI / 2; top.position.y = height;
    level.add(step, top);
  }
  const crowd = new THREE.InstancedMesh(new THREE.SphereGeometry(0.85, 8, 6), toon(0xffffff, { emissive: 0x1a1c3a }), tiers * seats);
  crowd.frustumCulled = false;
  const people = [], o = new THREE.Object3D(), c = new THREE.Color();
  for (let t = 0; t < tiers; t++) for (let i = 0; i < seats; i++) {
    const a = (i + rnd() * 0.7) / seats * TAU, r = R + 15 + t * 6 + rnd() * 2;
    people.push({ x: Math.sin(a) * r, y: 2.2 + t * 2.4, z: Math.cos(a) * r, a });
    crowd.setColorAt(people.length - 1, c.set(colors[Math.floor(rnd() * colors.length)]));
  }
  level.add(crowd);
  let time = 0;
  const run = dt => {
    time += dt;
    people.forEach((p, i) => {
      o.position.set(p.x, p.y + Math.max(0, Math.sin(time * 4 - p.a * 9)) * 0.9, p.z);
      o.updateMatrix(); crowd.setMatrixAt(i, o.matrix);
    });
    crowd.instanceMatrix.needsUpdate = true;
  };
  run(0);
  return run;
}

// dört yönde neon tabelalı kapılar
function buildArches(level, R) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96;
  const g = cv.getContext('2d');
  g.fillStyle = '#1b1f3a'; g.fillRect(0, 0, 512, 96);
  g.strokeStyle = '#6ff4ff'; g.lineWidth = 8; g.strokeRect(4, 4, 504, 88);
  g.fillStyle = '#ffd23f'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '700 58px Fredoka, "Segoe UI", sans-serif';
  g.fillText('İZ ARENASI', 256, 52);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const rings = [];
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2, arch = new THREE.Group();
    arch.position.set(Math.sin(a) * (R + 10), 0, Math.cos(a) * (R + 10));
    arch.rotation.y = a + Math.PI;                       // yüzü arenanın içine bakar
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(40, 7.5), new THREE.MeshBasicMaterial({ map: tex }));
    sign.position.y = 17;
    for (const side of [1, -1]) {
      const post = addOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.2, 21, 12), toon(0xff4f8b)), 0.1);
      post.position.set(side * 21.5, 10.5, 0);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.35, 10, 32), new THREE.MeshBasicMaterial({ color: 0x6ff4ff }));
      ring.position.set(side * 21.5, 23.5, 0);
      rings.push(ring);
      arch.add(post, ring);
    }
    arch.add(sign);
    level.add(arch);
  }
  return dt => { for (const ring of rings) ring.rotation.y += dt * 1.6; };
}

// gökyüzünü tarayan ışıldaklar
function buildBeams(level, R) {
  const beams = [];
  for (let i = 0; i < 6; i++) {
    const a = (i + 0.5) / 6 * TAU, pivot = new THREE.Group();
    pivot.position.set(Math.sin(a) * (R + 34), 8, Math.cos(a) * (R + 34));
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(7, 0.6, 110, 18, 1, true).translate(0, 55, 0),
      new THREE.MeshBasicMaterial({ color: [0x6ff4ff, 0xff6ad5, 0xffd23f][i % 3], transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }));
    pivot.add(cone);
    level.add(pivot);
    beams.push({ pivot, phase: i * 1.7 });
  }
  let time = 0;
  const run = dt => {
    time += dt;
    for (const b of beams) b.pivot.rotation.set(Math.sin(time * 0.5 + b.phase) * 0.55, 0, Math.cos(time * 0.37 + b.phase) * 0.55);
  };
  run(0);
  return run;
}

// tribünlerin arkasında süzülen kristaller
function buildCrystals(level, R) {
  const rnd = seeded(77), list = [];
  for (let i = 0; i < 16; i++) {
    const a = (i + rnd() * 0.5) / 16 * TAU, r = R + 50 + rnd() * 40, size = 2.5 + rnd() * 3.5;
    const gem = addOutline(new THREE.Mesh(new THREE.OctahedronGeometry(size), toon([0x6ff4ff, 0xff6ad5, 0xffd23f, 0xb57bff][i % 4], { emissive: 0x23264a })), 0.18);
    gem.position.set(Math.sin(a) * r, 18 + rnd() * 22, Math.cos(a) * r);
    gem.scale.y = 1.7;
    level.add(gem);
    list.push({ gem, y: gem.position.y, phase: rnd() * TAU });
  }
  let time = 0;
  return dt => {
    time += dt;
    for (const x of list) { x.gem.rotation.y += dt * 0.6; x.gem.position.y = x.y + Math.sin(time + x.phase) * 2; }
  };
}

function buildStars(level) {
  const rnd = seeded(5), count = 700, position = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const a = rnd() * TAU, h = 0.08 + rnd() * 0.9, r = Math.sqrt(1 - h * h) * 640;
    position.set([Math.sin(a) * r, h * 640, Math.cos(a) * r], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  level.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0.85, fog: false })));
}

// araçların halesi, izlerden yükselen kıvılcımlar ve elenme patlaması
export function createArenaFx(scene) {
  const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false };
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d'), fill = g.createRadialGradient(64, 64, 6, 64, 64, 64);
  fill.addColorStop(0, 'rgba(255,255,255,0.15)'); fill.addColorStop(0.55, 'rgba(255,255,255,0.35)');
  fill.addColorStop(0.72, 'rgba(255,255,255,0.9)'); fill.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = fill; g.fillRect(0, 0, 128, 128);
  const haloTexture = new THREE.CanvasTexture(cv);
  const haloGeometry = new THREE.PlaneGeometry(6, 6).rotateX(-Math.PI / 2);
  const halos = new Map();

  // tek çizimlik kıvılcım havuzu
  const COUNT = 700;
  const sparks = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.5), new THREE.MeshBasicMaterial({ ...additive }), COUNT);
  sparks.frustumCulled = false;
  scene.add(sparks);
  const pool = Array.from({ length: COUNT }, () => ({ life: 0 }));
  const o = new THREE.Object3D(), color = new THREE.Color();
  let cursor = 0, trailAcc = 0;
  function spawn(x, y, z, vx, vy, vz, life, size, tint, gravity) {
    Object.assign(pool[cursor], { x, y, z, vx, vy, vz, life, max: life, size, gravity });
    sparks.setColorAt(cursor, color.set(tint));
    sparks.instanceColor.needsUpdate = true;
    cursor = (cursor + 1) % COUNT;
  }

  // patlama: yerde açılan iki halka ve göğe yükselen ışık sütunu
  const bursts = Array.from({ length: 8 }, () => {
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 56).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ ...additive, side: THREE.DoubleSide }));
    const inner = ring.clone(); inner.material = ring.material.clone();
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 40, 20, 1, true).translate(0, 20, 0), new THREE.MeshBasicMaterial({ ...additive, side: THREE.DoubleSide }));
    for (const m of [ring, inner, pillar]) { m.visible = false; scene.add(m); }
    return { ring, inner, pillar, age: Infinity };
  });
  let next = 0;

  const hideSpark = i => { o.scale.setScalar(0); o.updateMatrix(); sparks.setMatrixAt(i, o.matrix); };
  function clear() {
    pool.forEach((p, i) => { p.life = 0; hideSpark(i); sparks.setColorAt(i, color.set(0xffffff)); });
    sparks.instanceMatrix.needsUpdate = true;
    for (const b of bursts) { b.age = Infinity; b.ring.visible = b.inner.visible = b.pillar.visible = false; }
    for (const h of halos.values()) h.visible = false;
  }
  clear();

  return {
    clear,
    burst(x, z, tint) {
      const b = bursts[next]; next = (next + 1) % bursts.length;
      b.age = 0;
      for (const m of [b.ring, b.inner, b.pillar]) { m.visible = true; m.position.set(x, 0.2, z); }
      b.ring.material.color.set(tint); b.pillar.material.color.set(tint); b.inner.material.color.set(0xffffff);
      for (let k = 0; k < 90; k++) {
        const a = Math.random() * TAU, speed = 6 + Math.random() * 24;
        spawn(x, 1, z, Math.sin(a) * speed, 4 + Math.random() * 20, Math.cos(a) * speed, 0.7 + Math.random() * 0.8, 0.4 + Math.random() * 0.8, k % 4 ? tint : 0xffffff, 22);
      }
    },
    // world: arena (değilse null); tails: arabaId → { x, z (kuyruk), cx, cz (araç) }; mine: takip edilen araç
    update(dt, world, tails, mine) {
      const now = performance.now() / 1000;
      if (world) {
        for (const car of world.cars) {
          let halo = halos.get(car.id);
          if (!halo) {
            halo = new THREE.Mesh(haloGeometry, new THREE.MeshBasicMaterial({ ...additive, map: haloTexture }));
            scene.add(halo); halos.set(car.id, halo);
          }
          const at = tails.get(car.id);
          halo.visible = !car.out && !!at;
          if (!halo.visible) continue;
          halo.material.color.set(car.color);
          halo.material.opacity = car === mine ? 1 : 0.7;
          halo.position.set(at.cx, 0.14, at.cz);
          halo.scale.setScalar((car === mine ? 1.2 : 1) * (1 + 0.08 * Math.sin(now * 8 + car.id)));
        }
        // izlerin rastgele yerlerinden yukarı süzülen aura tanecikleri
        const lit = world.cars.filter(c => c.trail.length > 1);
        trailAcc = lit.length ? Math.min(trailAcc + dt * 110, 12) : 0;
        for (; trailAcc >= 1; trailAcc -= 1) {
          const car = lit[Math.floor(Math.random() * lit.length)];
          const p = car.trail[Math.floor(Math.random() * car.trail.length)];
          spawn(p.x + Math.random() - 0.5, 0.4 + Math.random(), p.z + Math.random() - 0.5, 0, 1.5 + Math.random() * 2.5, 0, 0.5 + Math.random() * 0.6, 0.22 + Math.random() * 0.25, car.color, 0);
        }
      } else for (const h of halos.values()) h.visible = false;

      pool.forEach((p, i) => {
        if (p.life <= 0) return;
        p.life -= dt;
        if (p.life <= 0) { hideSpark(i); return; }
        const drag = Math.exp(-1.4 * dt);
        p.vx *= drag; p.vz *= drag; p.vy -= p.gravity * dt;
        p.x += p.vx * dt; p.y = Math.max(0.1, p.y + p.vy * dt); p.z += p.vz * dt;
        o.position.set(p.x, p.y, p.z);
        o.rotation.set(p.life * 7, p.life * 5, 0);
        o.scale.setScalar(p.size * Math.min(1, p.life / p.max * 2));
        o.updateMatrix(); sparks.setMatrixAt(i, o.matrix);
      });
      sparks.instanceMatrix.needsUpdate = true;

      for (const b of bursts) {
        if (b.age === Infinity) continue;
        b.age += dt;
        const u = b.age / 0.9;
        if (u >= 1) { b.age = Infinity; b.ring.visible = b.inner.visible = b.pillar.visible = false; continue; }
        const ease = 1 - (1 - u) ** 3;
        b.ring.scale.setScalar(2 + ease * 20); b.ring.material.opacity = 1 - u;
        b.inner.scale.setScalar(1 + ease * 11); b.inner.material.opacity = (1 - u) ** 2;
        b.pillar.scale.set(2.6 * (1 - u) + 0.1, 1, 2.6 * (1 - u) + 0.1); b.pillar.material.opacity = 0.75 * (1 - u);
      }
    },
  };
}

const MAX_POINTS = 700;       // en uzun iz bile bu kadar noktayı geçmez

// iki kenarlı şerit: kenarların yeri, rengi ve saydamlığı her karede yazılır
function createRibbon(material) {
  const g = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(new Float32Array(MAX_POINTS * 6), 3).setUsage(THREE.DynamicDrawUsage);
  const color = new THREE.BufferAttribute(new Float32Array(MAX_POINTS * 8), 4).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', position); g.setAttribute('color', color);
  const index = [];
  for (let i = 0; i < MAX_POINTS - 1; i++) { const a = i * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  g.setIndex(index); g.setDrawRange(0, 0);
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  return { mesh, position, color };
}

export function createTrails(scene) {
  const base = { vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false };
  const glowMaterial = new THREE.MeshBasicMaterial({ ...base, blending: THREE.AdditiveBlending });
  const coreMaterial = new THREE.MeshBasicMaterial(base);
  const trails = new Map();
  const tint = new THREE.Color(), hot = new THREE.Color(), white = new THREE.Color(0xffffff);
  const get = id => {
    let t = trails.get(id);
    if (!t) {
      t = { core: createRibbon(coreMaterial), edge: createRibbon(coreMaterial), glow: createRibbon(glowMaterial) };
      scene.add(t.core.mesh, t.edge.mesh, t.glow.mesh);
      trails.set(id, t);
    }
    return t;
  };
  const clear = () => { for (const t of trails.values()) for (const r of Object.values(t)) r.mesh.geometry.setDrawRange(0, 0); };

  return {
    clear,
    // tails: arabaId → o karede çizilen aracın kuyruğu (iz araca kopmadan bağlansın)
    update(world, tails) {
      if (!world) { clear(); return; }
      const life = trailLife(world.time), wave = performance.now() / 160;
      for (const car of world.cars) {
        const t = get(car.id), tail = !car.out && tails.get(car.id);
        let points = car.trail;
        if (tail && points.length) points = [...points, { x: tail.x, z: tail.z, t: world.time }];
        if (points.length > MAX_POINTS) points = points.slice(-MAX_POINTS);
        tint.set(car.color); hot.copy(tint).lerp(white, 0.55);
        for (let i = 0; i < points.length; i++) {
          const p = points[i], a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
          const L = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = -(b.z - a.z) / L, nz = (b.x - a.x) / L;
          const fade = Math.max(0, Math.min(1, (life - (world.time - p.t)) / 0.8));
          const flicker = 1 + 0.22 * Math.sin(wave + i * 0.7 + car.id);
          const w = TRAIL.half;
          // yerdeki renkli şerit: çarpılan genişliğin kendisi
          // iz boyunca araca doğru akan enerji dalgası
          const pulse = Math.max(0, Math.sin((p.s ?? car.dist) * 0.45 - wave * 1.4)) ** 4;
          t.core.position.setXYZ(i * 2, p.x + nx * w, 0.09, p.z + nz * w);
          t.core.position.setXYZ(i * 2 + 1, p.x - nx * w, 0.09, p.z - nz * w);
          t.core.color.setXYZW(i * 2, tint.r, tint.g, tint.b, fade);
          t.core.color.setXYZW(i * 2 + 1, tint.r, tint.g, tint.b, fade);
          // ortadan yükselen parlak sırt
          t.edge.position.setXYZ(i * 2, p.x, 0.1, p.z);
          t.edge.position.setXYZ(i * 2 + 1, p.x, 0.75, p.z);
          t.edge.color.setXYZW(i * 2, hot.r + (1 - hot.r) * pulse, hot.g + (1 - hot.g) * pulse, hot.b + (1 - hot.b) * pulse, fade);
          t.edge.color.setXYZW(i * 2 + 1, tint.r, tint.g, tint.b, fade * 0.7);
          // üstünde dalgalanan aura
          t.glow.position.setXYZ(i * 2, p.x, 0.1, p.z);
          t.glow.position.setXYZ(i * 2 + 1, p.x, 2.1 * flicker + pulse * 0.9, p.z);
          t.glow.color.setXYZW(i * 2, tint.r, tint.g, tint.b, fade * (0.6 + pulse * 0.4));
          t.glow.color.setXYZW(i * 2 + 1, tint.r, tint.g, tint.b, 0);
        }
        for (const r of Object.values(t)) {
          r.mesh.geometry.setDrawRange(0, Math.max(0, points.length - 1) * 6);
          r.position.needsUpdate = true; r.color.needsUpdate = true;
        }
      }
    },
  };
}
