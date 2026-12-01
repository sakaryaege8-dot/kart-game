// Hareket efektleri: duman/toz topakları, kıvılcım, lastik izi, hız çizgileri. Yalnızca görünüm.
import * as THREE from 'three';
import { toon } from './toon.js';

const rand = (a, b) => a + Math.random() * (b - a);

// tek çizim çağrılı parçacık havuzu; parçacık önce şişer sonra küçülerek kaybolur
function createParticles(scene, count, geometry, material, ground) {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const list = Array.from({ length: count }, () => ({ life: 0 }));
  const o = new THREE.Object3D(), color = new THREE.Color();
  let cursor = 0;
  const hide = i => { o.scale.setScalar(0); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); };
  const reset = () => {
    list.forEach((p, i) => { p.life = 0; hide(i); mesh.setColorAt(i, color.set(0xffffff)); });
    mesh.instanceMatrix.needsUpdate = true;
  };
  reset();
  return {
    reset,
    spawn({ x, y, z, vx = 0, vy = 0, vz = 0, life, from, to, color: tint, gravity = 0, drag = 2 }) {
      Object.assign(list[cursor], { x, y, z, vx, vy, vz, life, max: life, from, to, gravity, drag, spin: Math.random() * 6 });
      mesh.setColorAt(cursor, color.set(tint));
      mesh.instanceColor.needsUpdate = true;
      cursor = (cursor + 1) % count;
    },
    update(dt) {
      list.forEach((p, i) => {
        if (p.life <= 0) return;
        p.life -= dt;
        if (p.life <= 0) { hide(i); return; }
        const age = 1 - p.life / p.max, keep = Math.exp(-p.drag * dt);
        p.vx *= keep; p.vz *= keep; p.vy -= p.gravity * dt;
        p.x += p.vx * dt; p.y = Math.max(ground(p.x, p.z) + 0.1, p.y + p.vy * dt); p.z += p.vz * dt;
        const shrink = age < 0.6 ? 1 : (1 - age) / 0.4;
        o.position.set(p.x, p.y, p.z);
        o.rotation.set(p.spin, p.spin * 0.7, 0);
        o.scale.setScalar((p.from + (p.to - p.from) * Math.sqrt(age)) * shrink);
        o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

// lastik izleri: halka tampon; dolunca en eski parça silinir
function createTireMarks(scene, count, ground) {
  const positions = new Float32Array(count * 18);
  const attribute = new THREE.BufferAttribute(positions, 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', attribute);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    color: 0x1a1c2e, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2,
  }));
  mesh.frustumCulled = false;
  scene.add(mesh);
  let cursor = 0;
  return {
    reset() { positions.fill(0); attribute.needsUpdate = true; cursor = 0; },
    add(ax, az, bx, bz, width) {
      const len = Math.hypot(bx - ax, bz - az);
      const sx = -(bz - az) / len * width / 2, sz = (bx - ax) / len * width / 2;
      const ay = ground(ax, az) + 0.08, by = ground(bx, bz) + 0.08;
      positions.set([ax + sx, ay, az + sz, ax - sx, ay, az - sz, bx + sx, by, bz + sz,
        ax - sx, ay, az - sz, bx - sx, by, bz - sz, bx + sx, by, bz + sz], cursor * 18);
      cursor = (cursor + 1) % count;
      attribute.needsUpdate = true;
    },
  };
}

// ekran kenarından merkeze uzanan çizgiler (kameraya bağlı)
function createSpeedLines(camera) {
  const COUNT = 36;
  const positions = new Float32Array(COUNT * 9);
  const attribute = new THREE.BufferAttribute(positions, 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', attribute);
  const material = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false; mesh.renderOrder = 10; mesh.position.z = -1;
  camera.add(mesh);
  let strength = 0, timer = 0;
  return {
    reset() { strength = 0; mesh.visible = false; },
    update(dt, target) {
      strength += (target - strength) * (1 - Math.exp(-8 * dt));
      mesh.visible = strength > 0.03;
      if (!mesh.visible) return;
      material.opacity = 0.5 * Math.min(1, strength);
      timer -= dt;
      if (timer > 0) return;
      timer = 0.05; // çizgiler saniyede 20 kez yer değiştirir
      const h = Math.tan(camera.fov * Math.PI / 360), w = h * camera.aspect;
      for (let i = 0; i < COUNT; i++) {
        const a = (i + Math.random()) / COUNT * Math.PI * 2, dx = Math.cos(a) * w, dy = Math.sin(a) * h;
        const inner = rand(0.72, 1.0), half = rand(0.0015, 0.0045), n = Math.hypot(dx, dy);
        const ox = -dy / n * half, oy = dx / n * half;
        positions.set([dx * inner, dy * inner, 0, dx * 1.5 + ox, dy * 1.5 + oy, 0, dx * 1.5 - ox, dy * 1.5 - oy, 0], i * 9);
      }
      attribute.needsUpdate = true;
    },
  };
}

// ground(x, z): zeminin yüksekliği (yokuşlu haritalar)
export function createEffects(scene, camera, ground) {
  scene.add(camera); // kameraya bağlı çizgiler çizilsin
  const puffs = createParticles(scene, 320, new THREE.IcosahedronGeometry(0.5, 1),
    toon(0xffffff, { transparent: true, opacity: 0.7, depthWrite: false, emissive: 0x3a3c48 }), ground);
  const sparks = createParticles(scene, 200, new THREE.OctahedronGeometry(0.5),
    new THREE.MeshBasicMaterial({ color: 0xffffff }), ground);
  const marks = createTireMarks(scene, 900, ground);
  const lines = createSpeedLines(camera);

  return {
    reset() { puffs.reset(); sparks.reset(); marks.reset(); lines.reset(); },
    update(dt, speedStrength) { puffs.update(dt); sparks.update(dt); lines.update(dt, speedStrength); },
    mark: marks.add,
    // patlamış motor dumanı; burst: ilk patlama (alevli)
    engineSmoke(at, count, burst) {
      for (let k = 0; k < count; k++) {
        const fire = burst && k < 5;
        puffs.spawn({
          x: at.x, y: at.y, z: at.z, vx: rand(-0.5, 0.5) * (burst ? 5 : 0.8), vz: rand(-0.5, 0.5) * (burst ? 5 : 0.8),
          vy: burst ? rand(2, 5) : rand(1, 2.2), drag: 2.4, life: burst ? rand(0.8, 1.4) : rand(1, 1.6),
          from: 0.35, to: burst ? 1.6 : 1.1, color: fire ? 0xff8a1f : (burst ? 0x3a3d52 : 0x777c94),
        });
      }
    },
    // sıvıya düşüş: yukarı sıçrayan damlalar
    splash(x, z, color) {
      for (let k = 0; k < 26; k++) {
        puffs.spawn({ x: x + rand(-1, 1), y: ground(x, z) + 0.4, z: z + rand(-1, 1), vx: rand(-5, 5), vy: rand(3, 10), vz: rand(-5, 5),
          gravity: 18, drag: 1.2, life: rand(0.5, 1), from: rand(0.35, 0.8), to: 0.9, color });
      }
    },
    // ivx, ivz: topakların aracın peşinden sürüklenmesi için başlangıç hızı
    tireSmoke(x, z, scale, ivx, ivz) {
      puffs.spawn({ x: x + rand(-0.2, 0.2), y: ground(x, z) + 0.3, z: z + rand(-0.2, 0.2), vx: ivx + rand(-0.9, 0.9), vy: rand(0.5, 1.4), vz: ivz + rand(-0.9, 0.9),
        life: rand(0.25, 0.45), from: 0.22 * scale, to: 0.7 * scale, color: 0xf2f5ff });
    },
    dust(x, z, scale, ivx, ivz, color = 0xf0bd68) {
      puffs.spawn({ x: x + rand(-0.3, 0.3), y: ground(x, z) + 0.25, z: z + rand(-0.3, 0.3), vx: ivx + rand(-1, 1), vy: rand(0.8, 1.8), vz: ivz + rand(-1, 1),
        life: rand(0.4, 0.7), from: 0.2 * scale, to: 0.85 * scale, color });
    },
    // vx, vz: aracın gerisine doğru
    spark(x, z, vx, vz, color) {
      sparks.spawn({ x, y: ground(x, z) + 0.2, z, vx: vx + rand(-3, 3), vy: rand(1.5, 4.5), vz: vz + rand(-3, 3),
        gravity: 16, drag: 1, life: rand(0.18, 0.36), from: rand(0.12, 0.24), to: 0.08, color });
    },
    // turbo alevinin bıraktığı kor
    ember(at, vx, vz, color) {
      sparks.spawn({ x: at.x, y: at.y, z: at.z, vx: vx + rand(-1.2, 1.2), vy: rand(-0.5, 1.2), vz: vz + rand(-1.2, 1.2),
        drag: 3, life: rand(0.15, 0.32), from: rand(0.2, 0.32), to: 0.05, color });
    },
  };
}
