// Kum fırtınası görünümü: görüşü kapatan kum sisi, rüzgarla uçuşan kum çizgileri ve yol kenarında
// fırtınada da seçilen fenerler. Yalnızca görünüm; zamanlama shared/sim.js'ten gelir.
import * as THREE from 'three';
import { stormAt, goTime, clamp } from '/shared/sim.js';
import { toon } from './toon.js';

const SAND = new THREE.Color(0xd9925c);
const CLEAR = { near: 200, far: 680 }, THICK = { near: 4, far: 46 };
const APPROACH = 60;                 // bölüme bu kadar nokta kala kum sisi görünmeye başlar
const COUNT = 320, BOX = { x: 56, y: 12, z: 56 };

export function buildStorm(level, track, fog, skyColor) {
  const storm = track.storm;
  if (!storm) return () => {};
  const clearColor = new THREE.Color(skyColor);

  /* ---- fenerler: iki yanda direk ve sisten etkilenmeyen ışık ---- */
  const spots = [];
  for (let i = storm.from; i <= storm.to; i += 11) for (const side of [1, -1]) {
    const d = side * (track.wallDist + 0.1);
    spots.push([track.px[i] + track.nx[i] * d, track.pz[i] + track.nz[i] * d]);
  }
  const many = (geometry, material, y) => {
    const mesh = new THREE.InstancedMesh(geometry, material, spots.length), m = new THREE.Matrix4();
    spots.forEach(([x, z], i) => mesh.setMatrixAt(i, m.makeTranslation(x, y, z)));
    level.add(mesh);
  };
  many(new THREE.CylinderGeometry(0.14, 0.18, 3.2, 8), toon(0x3a2338), 1.6);
  many(new THREE.SphereGeometry(0.36, 12, 9), new THREE.MeshBasicMaterial({ color: 0xfff0a0, fog: false }), 3.45);
  many(new THREE.SphereGeometry(0.75, 12, 9), new THREE.MeshBasicMaterial({ color: 0xffd35a, fog: false, transparent: true, opacity: 0.28, depthWrite: false }), 3.45);

  /* ---- gökyüzünü örten kum perdesi: kameranın çevresinde durur, fenerlerden uzaktadır ---- */
  const veil = new THREE.Mesh(new THREE.SphereGeometry(130, 24, 16), new THREE.MeshBasicMaterial({ color: SAND, side: THREE.BackSide, transparent: true, opacity: 0, depthWrite: false, fog: false }));
  veil.frustumCulled = false; level.add(veil);

  /* ---- uçuşan kum ---- */
  const grainMaterial = new THREE.MeshBasicMaterial({ color: 0xffdcaa, transparent: true, opacity: 0, depthWrite: false });
  const grains = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.06, 0.06), grainMaterial, COUNT);
  grains.frustumCulled = false; level.add(grains);
  const seeds = Array.from({ length: COUNT }, () => ({ x: Math.random() * BOX.x, y: Math.random() * BOX.y, z: Math.random() * BOX.z, length: 0.5 + Math.random() * 2.2, speed: 0.7 + Math.random() * 0.7 }));
  const dummy = new THREE.Object3D(), wrap = (v, m) => ((v % m) + m) % m;
  let travel = 0, seen = 0;

  return (kart, alpha, dt, camera) => {
    const i = kart.trackIdx, wind = stormAt(storm, kart.startClock - (1 - alpha) / 60 - goTime());
    // yaklaşırken ve çıkarken sis yumuşakça açılıp kapanır
    const ahead = (storm.from - i + track.n) % track.n, behind = (i - storm.to + track.n) % track.n;
    const zone = i >= storm.from && i <= storm.to ? 1 : Math.max(0, 1 - ahead / APPROACH, 1 - behind / 25);
    seen += (wind.strength * zone - seen) * (1 - Math.exp(-6 * dt));
    fog.near = THREE.MathUtils.lerp(CLEAR.near, THICK.near, seen);
    fog.far = THREE.MathUtils.lerp(CLEAR.far, THICK.far, Math.sqrt(seen));
    fog.color.copy(clearColor).lerp(SAND, clamp(seen * 1.6, 0, 1));
    veil.visible = grains.visible = seen > 0.02;
    if (!veil.visible) return;
    veil.material.opacity = 0.93 * seen;
    veil.position.copy(camera.position);
    grainMaterial.opacity = 0.75 * seen;
    // kum, rüzgarın ittiği yöne (kameranın bulunduğu yerdeki pist normali) akar
    const j = clamp(i, storm.from, storm.to), wx = track.nx[j] * wind.dir, wz = track.nz[j] * wind.dir;
    travel += dt * 34;
    dummy.rotation.set(0, Math.atan2(-wz, wx), 0);
    seeds.forEach((p, k) => {
      const x = wrap(p.x + wx * travel * p.speed - camera.position.x, BOX.x) - BOX.x / 2;
      const z = wrap(p.z + wz * travel * p.speed - camera.position.z, BOX.z) - BOX.z / 2;
      dummy.position.set(camera.position.x + x, camera.position.y - 4 + p.y + Math.sin(travel * 0.2 + k) * 0.3, camera.position.z + z);
      dummy.scale.set(p.length, 1, 1);
      dummy.updateMatrix(); grains.setMatrixAt(k, dummy.matrix);
    });
    grains.instanceMatrix.needsUpdate = true;
  };
}

