// Tren yolu: raylar, tünel ağızları, hemzemin geçitler (ışık, bariyer, rampa) ve tren. Yalnızca görünüm;
// yerler ve zamanlama shared/sim.js'ten gelir.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { TRAPS, trainAt, crossingAt, goTime } from '/shared/sim.js';
import { toon, bake, addOutline } from './toon.js';

const DARK = 0x2b2038, RED = 0xd6452f, WHITE = 0xfff4e0, YELLOW = 0xffc23f, STEEL = 0xc9c3d6, WOOD = 0x6e432a;

// duvarın ray geçişinde kesildiği yer
export function atCrossing(track, x, z) {
  return (track.crossings || []).some(c => Math.abs(x - c.x) < 3.6 && Math.abs(z - c.z) < track.wallDist + 2);
}

export function buildRailway(level, track, ground) {
  const rail = track.rail;
  if (!rail) return () => {};
  const T = TRAPS.train, END = rail.tunnel;
  const box = (w, h, d, x, y, z, color, radius = 0.15) => {
    const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 1, Math.min(radius, w / 2, h / 2, d / 2) * 0.98), toon(color));
    m.position.set(x, y, z); return m;
  };
  const cylinder = (r, h, x, y, z, color, sides = 12) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, sides), toon(color));
    m.position.set(x, y, z); return m;
  };

  /* ---- raylar ve traversler (yokuşa kopya kopya oturur) ---- */
  const strip = (geometry, color, places) => {
    const mesh = new THREE.InstancedMesh(geometry, toon(color), places.length), m = new THREE.Matrix4();
    places.forEach(([x, y, z], i) => mesh.setMatrixAt(i, m.makeTranslation(x, y, z)));
    mesh.receiveShadow = true; level.add(mesh);
  };
  const sleepers = [], rails = [];
  for (let z = -END; z <= END; z += 1.6) sleepers.push([rail.x, 0.05, z]);
  for (let z = -END; z <= END; z += 3) for (const s of [1, -1]) rails.push([rail.x + s * 1.4, 0.16, z]);
  strip(new THREE.BoxGeometry(4.6, 0.1, 0.6), WOOD, sleepers);
  strip(new THREE.BoxGeometry(0.28, 0.16, 3.05), STEEL, rails);

  /* ---- tünel ağızları: trenin girip çıktığı kızıl kaya ---- */
  for (const s of [1, -1]) {
    const parts = [
      box(7, 14, 12, -7.2, 7, 0, 0xc4553a, 1.5), box(7, 14, 12, 7.2, 7, 0, 0xc4553a, 1.5), box(22, 6, 12, 0, 10.5, 0, 0xde7242, 1.5),
      box(15, 5, 9, 2, 15.5, 0, 0xa8432f, 1.8), box(8, 4, 7, -3, 19, 0, 0xe8915a, 1.5), box(8.2, 7.4, 0.4, 0, 3.7, s * 5, DARK),
      box(0.7, 7.8, 0.8, -4.2, 3.9, -s * 6, WOOD), box(0.7, 7.8, 0.8, 4.2, 3.9, -s * 6, WOOD), box(9.6, 0.8, 0.8, 0, 7.8, -s * 6, WOOD),
    ];
    const mouth = bake(parts, 0.12);
    mouth.position.set(rail.x, 0, s * (END + 5));
    level.add(mouth);
  }

  /* ---- geçitler ---- */
  const crossingSign = () => {
    const parts = [cylinder(0.2, 5, 0, 2.5, 0, WHITE, 8), box(1.5, 1.1, 0.5, 0, 3.9, 0, DARK)];
    for (const a of [0.7, -0.7]) { const bar = box(3, 0.45, 0.2, 0, 5.3, 0, WHITE); bar.rotation.z = a; parts.push(bar); }
    return bake(parts, 0.07);
  };
  const chevrons = (() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const g = cv.getContext('2d');
    g.fillStyle = '#ffc23f'; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = '#2b2038'; g.lineWidth = 18;
    for (const y of [20, 62, 104]) { g.beginPath(); g.moveTo(14, y + 18); g.lineTo(64, y - 12); g.lineTo(114, y + 18); g.stroke(); }
    const texture = new THREE.CanvasTexture(cv); texture.colorSpace = THREE.SRGBColorSpace;
    texture.center.set(0.5, 0.5); texture.rotation = Math.PI;      // oklar sürüş yönünü gösterir
    return texture;
  })();
  const lit = new THREE.MeshBasicMaterial({ color: 0xff3326 }), unlit = new THREE.MeshBasicMaterial({ color: 0x5a1f24 });
  const gates = track.crossings.map(c => {
    // yerel +z sürüş yönü, yerel -x sürücünün sağı (pist normali)
    const group = new THREE.Group();
    group.position.set(c.x, 0, c.z); group.rotation.y = Math.atan2(c.tx, c.tz);
    const B = T.barrier, R = T.ramp, edge = track.wallDist;
    const lamps = [];
    for (const side of [1, -1]) {
      const post = crossingSign(); post.position.set(side * (edge + 1.3), 0, -B.before - 0.8); group.add(post);
      for (const dx of [-0.4, 0.4]) {
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 8), unlit);
        lamp.position.set(side * (edge + 1.3) + dx, 3.9, -B.before - 1.15); group.add(lamp); lamps.push({ lamp, odd: dx > 0 });
      }
    }
    // bariyer kolu: sağ duvardan yolun ortasına iner
    const length = edge - B.from, arm = new THREE.Group();
    arm.position.set(-edge, 1.5, -B.before);
    const stripes = [];
    for (let k = 0; k < 10; k++) stripes.push(box(length / 10 + 0.02, 0.42, 0.42, (k + 0.5) * length / 10, 0, 0, k % 2 ? WHITE : RED, 0.06));
    arm.add(bake(stripes, 0.07));
    group.add(arm);
    group.add(bake([cylinder(0.6, 1.8, -edge - 0.5, 0.9, -B.before, DARK)], 0.08));
    // rampa: sol şeritte, arkaya eğik
    const rise = 0.9, slope = Math.atan2(rise, R.length);
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(R.half * 2, 0.22, Math.hypot(R.length, rise)),
      [toon(DARK), toon(DARK), new THREE.MeshBasicMaterial({ map: chevrons }), toon(DARK), toon(DARK), toon(DARK)]);
    ramp.position.set(-R.lane, rise / 2, -R.before); ramp.rotation.x = -slope;
    addOutline(ramp, 0.08);
    group.add(ramp);
    level.add(group);
    return { crossing: c, arm, lamps };
  });

  /* ---- tren: lokomotif ve üç vagon ---- */
  const wheels = (parts, length) => { for (const z of [-length / 2 + 1.2, length / 2 - 1.2]) for (const x of [-1.9, 1.9]) { const w = cylinder(0.75, 0.5, x, 0.8, z, DARK, 14); w.rotation.z = Math.PI / 2; parts.push(w); } };
  const locomotive = () => {
    const parts = [box(4.4, 0.8, 11, 0, 1.3, 0, DARK), box(4.2, 3.6, 3.6, 0, 3.5, -3.5, RED, 0.4), box(4.8, 0.5, 4.2, 0, 5.5, -3.5, DARK, 0.2),
      box(4.3, 1.2, 1.8, 0, 4.2, -3.5, 0xfff0a0, 0.1)];
    const boiler = cylinder(1.6, 6.6, 0, 3.1, 1.5, 0x3f3a5c, 18); boiler.rotation.x = Math.PI / 2; parts.push(boiler);
    for (const z of [-0.2, 2.2, 4.2]) { const ring = cylinder(1.68, 0.35, 0, 3.1, z, YELLOW, 18); ring.rotation.x = Math.PI / 2; parts.push(ring); }
    parts.push(cylinder(0.55, 1.8, 0, 5.2, 3.4, DARK), cylinder(0.85, 0.5, 0, 6.2, 3.4, RED), cylinder(0.6, 0.8, 0, 4.8, 1, YELLOW));
    const lamp = cylinder(0.6, 0.4, 0, 3.4, 4.95, 0xfff6c0); lamp.rotation.x = Math.PI / 2; parts.push(lamp);
    const guard = box(4.4, 1.2, 1.4, 0, 0.9, 5.6, YELLOW, 0.2); guard.rotation.x = 0.35; parts.push(guard);
    wheels(parts, 11);
    return bake(parts, 0.1);
  };
  const wagon = color => {
    const parts = [box(4.4, 0.7, 8.4, 0, 1.3, 0, DARK), box(4.2, 3, 8, 0, 3.15, 0, color, 0.35), box(4.5, 0.45, 8.4, 0, 4.85, 0, WHITE, 0.2)];
    for (const z of [-2.5, 0, 2.5]) parts.push(box(4.3, 1.2, 1.5, 0, 3.5, z, 0xfff0a0, 0.1));
    wheels(parts, 8.4);
    return bake(parts, 0.1);
  };
  // offset: trenin ön ucundan parçanın ortasına uzaklık
  const cars = [{ mesh: locomotive(), offset: 6 }, ...[0x2f9c95, 0x8a5cb8, 0x3f7fd0].map((color, k) => ({ mesh: wagon(color), offset: 16.4 + k * 9.6 }))];
  for (const car of cars) { car.mesh.position.x = rail.x; level.add(car.mesh); }
  const smokeGeometry = new THREE.IcosahedronGeometry(1, 2), smokeMaterial = toon(0xf4e4e8, { emissive: 0x3a2a38 });
  const smoke = Array.from({ length: 10 }, () => { const m = new THREE.Mesh(smokeGeometry, smokeMaterial); m.visible = false; level.add(m); return { mesh: m, life: 0 }; });
  let puffTimer = 0, next = 0;

  return (clock, dt) => {
    const time = clock - goTime(), train = trainAt(rail, time);
    for (const car of cars) {
      const z = train.head - car.offset;
      car.mesh.visible = Math.abs(z) < END + 2;
      car.mesh.position.set(rail.x, ground(rail.x, z) + Math.abs(Math.sin(z * 0.9)) * 0.08, z);
    }
    puffTimer -= dt;
    const chimney = train.head - 2.6;
    if (puffTimer <= 0 && Math.abs(chimney) < END - 4) {
      puffTimer = 0.14;
      const p = smoke[next]; next = (next + 1) % smoke.length;
      p.life = 1.4; p.mesh.position.set(rail.x, ground(rail.x, chimney) + 6.8, chimney);
    }
    for (const p of smoke) {
      p.life -= dt; p.mesh.visible = p.life > 0;
      if (!p.mesh.visible) continue;
      p.mesh.position.y += dt * 3;
      p.mesh.scale.setScalar((0.5 + (1.4 - p.life) * 1.4) * Math.min(1, p.life * 1.6));
    }
    const blink = Math.floor(time * 5) % 2 === 0;
    for (const { crossing, arm, lamps } of gates) {
      const state = crossingAt(rail, crossing, time);
      arm.rotation.z = (1 - state.arm) * 1.45;          // 0: yatay (kapalı), dik: açık
      for (const { lamp, odd } of lamps) lamp.material = state.state !== 'clear' && blink !== odd ? lit : unlit;
    }
  };
}
