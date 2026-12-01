// İz Arenası'nda araçlara bağlı görünüm: aura izleri, araç halesi ve patlamalar (dünya: arena-world.js). Yalnızca görünüm.
import * as THREE from 'three';
import { TRAIL, BOX, trailLife, pointLife } from '/shared/arena.js';

const TAU = Math.PI * 2;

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

  // güç kutuları: dönen küp, çevresinde hale ve uzaktan görünen ışık sütunu
  const mark = document.createElement('canvas'); mark.width = mark.height = 128;
  {
    const m = mark.getContext('2d');
    m.fillStyle = '#ffb21f'; m.fillRect(0, 0, 128, 128);
    m.strokeStyle = '#fff3b0'; m.lineWidth = 12; m.strokeRect(6, 6, 116, 116);
    m.fillStyle = '#ffffff'; m.font = '700 92px Fredoka, "Segoe UI", sans-serif'; m.textAlign = 'center'; m.textBaseline = 'middle'; m.fillText('?', 64, 70);
  }
  const markTexture = new THREE.CanvasTexture(mark); markTexture.colorSpace = THREE.SRGBColorSpace;
  const boxes = Array.from({ length: BOX.max }, () => {
    const group = new THREE.Group();
    const cube = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.4, 2.4), new THREE.MeshBasicMaterial({ map: markTexture }));
    const shell = new THREE.Mesh(new THREE.BoxGeometry(3.3, 3.3, 3.3), new THREE.MeshBasicMaterial({ ...additive, color: 0xffd23f, opacity: 0.28 }));
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.6, 30, 16, 1, true).translate(0, 15, 0), new THREE.MeshBasicMaterial({ ...additive, color: 0xffd23f, opacity: 0.22, side: THREE.DoubleSide }));
    const base = new THREE.Mesh(new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ ...additive, map: haloTexture, color: 0xffd23f }));
    base.position.y = 0.12;
    group.add(cube, shell, beam, base); group.visible = false; scene.add(group);
    return { group, cube, shell };
  });
  // kalkan balonları
  const bubbles = new Map();
  const bubbleGeometry = new THREE.IcosahedronGeometry(3, 2);

  const hideSpark = i => { o.scale.setScalar(0); o.updateMatrix(); sparks.setMatrixAt(i, o.matrix); };
  function clear() {
    pool.forEach((p, i) => { p.life = 0; hideSpark(i); sparks.setColorAt(i, color.set(0xffffff)); });
    sparks.instanceMatrix.needsUpdate = true;
    for (const b of bursts) { b.age = Infinity; b.ring.visible = b.inner.visible = b.pillar.visible = false; }
    for (const h of halos.values()) h.visible = false;
    for (const b of bubbles.values()) b.visible = false;
    for (const b of boxes) b.group.visible = false;
  }
  clear();

  return {
    clear,
    // size: halkaların büyüklüğü (iz silicide silinen alan kadar); count: parça sayısı; tall: ışık sütunu (önü kapatır)
    burst(x, z, tint, size = 1, count = 90, tall = true) {
      const b = bursts[next]; next = (next + 1) % bursts.length;
      b.age = 0; b.size = size; b.tall = tall;
      for (const m of [b.ring, b.inner, b.pillar]) { m.visible = m !== b.pillar || tall; m.position.set(x, 0.2, z); }
      b.ring.material.color.set(tint); b.pillar.material.color.set(tint); b.inner.material.color.set(0xffffff);
      for (let k = 0; k < count; k++) {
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
          halo.material.color.set(car.ghost > 0 ? 0xffffff : car.giant > 0 ? 0xff8a1f : car.color);
          halo.material.opacity = car === mine ? 1 : 0.7;
          halo.position.set(at.cx, 0.14, at.cz);
          halo.scale.setScalar((car === mine ? 1.2 : 1) * (car.giant > 0 ? 1.5 : 1) * (1 + 0.08 * Math.sin(now * 8 + car.id)));
        }
        for (const car of world.cars) {
          let bubble = bubbles.get(car.id);
          // son 2 saniyede yanıp sönerek biteceğini belli eder
          const at = tails.get(car.id), on = !car.out && car.shield > 0 && !!at && (car.shield > 2 || Math.floor(now * 6) % 2 === 0);
          if (!bubble && on) {
            bubble = new THREE.Mesh(bubbleGeometry, new THREE.MeshBasicMaterial({ ...additive, color: 0x59e8ff, opacity: 0.3, wireframe: true }));
            scene.add(bubble); bubbles.set(car.id, bubble);
          }
          if (!bubble) continue;
          bubble.visible = on;
          if (on) { bubble.position.set(at.cx, 1.2 + car.kart.y, at.cz); bubble.rotation.y = now * 1.5; }
        }
        boxes.forEach((view, i) => {
          const box = world.boxes[i];
          view.group.visible = !!box;
          if (!box) return;
          view.group.position.set(box.x, 0, box.z);
          view.cube.position.y = view.shell.position.y = 2.6 + Math.sin(now * 3 + box.id) * 0.5;
          view.cube.rotation.set(now * 0.7, now * 1.3 + box.id, 0);
          view.shell.rotation.set(-now * 0.5, -now * 0.9, now * 0.4);
        });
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
        b.ring.scale.setScalar((2 + ease * 20) * b.size); b.ring.material.opacity = (1 - u) * (b.tall ? 1 : 0.7);
        b.inner.scale.setScalar((1 + ease * 11) * b.size); b.inner.material.opacity = (1 - u) ** 2;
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
        // kopuk yerlerde (silinen ya da üstünden atlanan) şerit görünmez bir parçayla geçer
        const points = [];
        let until = -Infinity;
        for (const p of car.trail) {
          // öndeki daha uzun ömürlü nokta silinmeden arkadakiler de silinmez
          until = Math.max(until, p.t + pointLife(p, life));
          if (p.cut && points.length) points.push({ ...points[points.length - 1], hide: true }, { ...p, until, hide: true });
          points.push({ ...p, until });
        }
        if (tail && points.length && !car.broken && car.jump <= 0) points.push({ x: tail.x, z: tail.z, until: Infinity, w: car.giant > 0 });
        if (points.length > MAX_POINTS) points.splice(0, points.length - MAX_POINTS);
        tint.set(car.color); hot.copy(tint).lerp(white, 0.55);
        for (let i = 0; i < points.length; i++) {
          const p = points[i], a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
          const L = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = -(b.z - a.z) / L, nz = (b.x - a.x) / L;
          const fade = p.hide ? 0 : Math.max(0, Math.min(1, (p.until - world.time) / 0.8));
          const flicker = 1 + 0.22 * Math.sin(wave + i * 0.7 + car.id);
          const w = TRAIL.half * (p.w ? BOX.giantWidth : 1), tall = p.w ? 1.9 : 1;
          // yerdeki renkli şerit: çarpılan genişliğin kendisi
          // iz boyunca araca doğru akan enerji dalgası
          const pulse = Math.max(0, Math.sin((p.s ?? car.dist) * 0.45 - wave * 1.4)) ** 4;
          t.core.position.setXYZ(i * 2, p.x + nx * w, 0.09, p.z + nz * w);
          t.core.position.setXYZ(i * 2 + 1, p.x - nx * w, 0.09, p.z - nz * w);
          t.core.color.setXYZW(i * 2, tint.r, tint.g, tint.b, fade);
          t.core.color.setXYZW(i * 2 + 1, tint.r, tint.g, tint.b, fade);
          // ortadan yükselen parlak sırt
          t.edge.position.setXYZ(i * 2, p.x, 0.1, p.z);
          t.edge.position.setXYZ(i * 2 + 1, p.x, 0.75 * tall, p.z);
          t.edge.color.setXYZW(i * 2, hot.r + (1 - hot.r) * pulse, hot.g + (1 - hot.g) * pulse, hot.b + (1 - hot.b) * pulse, fade);
          t.edge.color.setXYZW(i * 2 + 1, tint.r, tint.g, tint.b, fade * 0.7);
          // üstünde dalgalanan aura
          t.glow.position.setXYZ(i * 2, p.x, 0.1, p.z);
          t.glow.position.setXYZ(i * 2 + 1, p.x, (2.1 * flicker + pulse * 0.9) * tall, p.z);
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
