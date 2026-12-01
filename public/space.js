// Uzay İstasyonu: güverte, ışıklı şeritler, istasyon modülleri, güneş panelleri, çanak antenler, süzülen astronotlar,
// göktaşları, yıldızlar ve gezegen. Yalnızca görünüm.
import * as THREE from 'three';
import { sectionAt, TRAPS } from '/shared/sim.js';
import { toon } from './toon.js';

const TAU = Math.PI * 2;
const WHITE = 0xe9eeff, GREY = 0x9aa8d0, DARK = 0x2b3050, NAVY = 0x23307a, CYAN = 0x6ff4ff, VIOLET = 0x8a5cff, ORANGE = 0xff8a1f, GOLD = 0xffd23f;
export const DECK = 4.5;            // güvertenin duvardan dışarı taşan payı
export const THICK = 2.6;           // güvertenin kalınlığı

// pist boyunca şerit: o1–o2 merkezden uzaklık, y1–y2 yükseklik (y1 ≠ y2 ise dikey yüz)
// atlayış boşluğunda güverte yoktur
function ribbon(level, track, o1, o2, y1, y2, material, keep = () => true) {
  const n = track.n, { px, pz, nx, nz } = track, pos = [];
  for (let i = 0; i < n; i++) {
    if (sectionAt(track, i) || !keep(i)) continue;
    const j = (i + 1) % n;
    const at = (k, o, y) => [px[k] + nx[k] * o, y, pz[k] + nz[k] * o];
    const a = at(i, o1, y1), b = at(i, o2, y2), c = at(j, o1, y1), d = at(j, o2, y2);
    pos.push(...a, ...b, ...c, ...b, ...d, ...c);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  level.add(mesh);
  return mesh;
}

// pistin oturduğu güverte: üst yüz, yan yüzler, kenar ışıkları ve metal plaka derzleri
export function buildStation(level, track) {
  const WD = track.wallDist, RH = track.roadHalf, edge = WD + DECK;
  const flat = color => toon(color, { side: THREE.DoubleSide });
  const light = color => new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
  ribbon(level, track, -edge, edge, -0.05, -0.05, flat(0x55609a)).receiveShadow = true;
  const side = flat(0x2c3468), glow = light(CYAN), under = light(VIOLET);
  for (const s of [1, -1]) {
    ribbon(level, track, s * edge, s * edge, -0.05, -THICK, side);
    ribbon(level, track, s * (edge - 0.7), s * (edge - 0.25), -0.02, -0.02, glow);
    ribbon(level, track, s * (edge + 0.03), s * (edge + 0.03), -THICK * 0.55, -THICK * 0.75, under);
    ribbon(level, track, s * (RH + 0.25), s * (RH + 0.6), 0.055, 0.055, glow);          // yol kenarındaki ışık şeridi
  }
  // metal pist: belli aralıklarla enine derz
  const seam = light(0x394068);
  for (const s of [1, -1]) ribbon(level, track, s * 0.5, s * (RH - 1.45), 0.047, 0.047, seam, i => i % 9 === 0);
}

// araçlar scenery.js'ten gelir. Güvertenin dışındaki her şey boşlukta durur; dönen fonksiyon süzülenleri oynatır.
export function plantSpace({ scene, part, box, cylinder, scatter, places, bake, rnd }) {
  const ball = (r, x, y, z, color) => part(new THREE.SphereGeometry(r, 14, 10), color, x, y, z);
  const lying = (r, length, x, y, z, color) => { const m = cylinder(r, r, length, x, y, z, color, 16); m.rotation.z = Math.PI / 2; return m; };
  const drift = (low, high) => () => ({ y: low + rnd() * (high - low) });
  // modüller: yatık silindir gövde, kapaklar, halkalar ve ışıklı pencereler
  for (const band of [VIOLET, ORANGE]) {
    const parts = [lying(2.4, 10, 0, 0, 0, WHITE), ball(2.35, 5, 0, 0, GREY), ball(2.35, -5, 0, 0, GREY)];
    for (const x of [-3.4, 3.4]) parts.push(lying(2.6, 0.8, x, 0, 0, band));
    for (const x of [-1.6, 0, 1.6]) for (const z of [-1, 1]) parts.push(box(0.9, 0.9, 0.3, x, 0.4, z * 2.32, GOLD, 0.12));
    parts.push(cylinder(0.5, 0.5, 6, 0, -4.8, 0, DARK, 10), ball(0.9, 0, -8, 0, GREY));
    scatter(parts, places(14, 13, 130, [0.8, 1.5], drift(-8, 4)), { thickness: 0.09, shadow: false });
  }
  // güneş panelleri: direğin iki yanında hücreli kanatlar
  {
    const parts = [cylinder(0.35, 0.35, 9, 0, -2, 0, GREY, 8), lying(0.2, 15, 0, 2, 0, GREY), ball(0.7, 0, 2, 0, WHITE)];
    for (const s of [1, -1]) {
      parts.push(box(6.2, 3.6, 0.2, s * 4.4, 2, 0, WHITE, 0.08));
      for (let c = 0; c < 4; c++) for (let r = 0; r < 2; r++) parts.push(box(1.25, 1.45, 0.34, s * (2.15 + c * 1.5), 1.2 + r * 1.6, 0, NAVY, 0.05));
    }
    scatter(parts, places(30, 9, 110, [0.7, 1.4], drift(-6, 3)), { thickness: 0.08, shadow: false });
  }
  // çanak antenler
  {
    const dish = part(new THREE.SphereGeometry(3, 20, 8, 0, TAU, 0, Math.PI * 0.32).rotateX(Math.PI), WHITE, 0, 5.6, 0);
    dish.rotation.x = 0.5;
    scatter([cylinder(0.4, 0.7, 6, 0, -0.5, 0, GREY, 10), dish, cylinder(0.1, 0.1, 3, 0, 4, 0.9, DARK, 6), ball(0.4, 0, 5.4, 1.4, ORANGE), cylinder(1.6, 1.6, 0.7, 0, -3.6, 0, DARK, 12)],
      places(12, 8, 90, [0.8, 1.3], drift(-3, 1)), { thickness: 0.08, shadow: false });
  }
  // işaret direkleri: güverte kenarında tepesi ışıklı kısa direkler
  scatter([cylinder(0.14, 0.2, 2.2, 0, 1, 0, GREY, 8), ball(0.38, 0, 2.3, 0, CYAN), cylinder(0.45, 0.55, 0.3, 0, 0.1, 0, DARK, 10)],
    places(70, 2.2, 3.8, [0.8, 1.1]), { thickness: 0.05, shadow: false });
  // göktaşları: aşağıda ve uzakta
  for (const color of [0x8a7890, 0x6c628a]) {
    scatter([part(new THREE.DodecahedronGeometry(1.6, 0).scale(1.2, 0.85, 1), color, 0, 0, 0), part(new THREE.DodecahedronGeometry(0.7, 0), color, 2.2, 0.8, 0.4)],
      places(45, 12, 400, [0.6, 3.2], drift(-45, -9)), { thickness: 0.08, shadow: false });
  }
  // süzülen astronotlar
  const floaters = places(12, 6.5, 22, [1, 1.5], drift(1, 6)).map(spot => {
    const parts = [
      part(new THREE.CapsuleGeometry(0.75, 0.8, 4, 12), WHITE, 0, 0, 0), ball(0.8, 0, 1.4, 0, WHITE), ball(0.55, 0, 1.4, 0.42, DARK),
      box(1, 1.3, 0.6, 0, 0.15, -0.75, GREY, 0.2), box(0.5, 0.35, 0.2, 0, 0.2, 0.74, ORANGE, 0.08),
    ];
    for (const s of [1, -1]) {
      const arm = part(new THREE.CapsuleGeometry(0.28, 0.9, 3, 8), WHITE, s * 1.05, 0.45, 0); arm.rotation.z = s * 1.1;
      const leg = part(new THREE.CapsuleGeometry(0.32, 0.7, 3, 8), WHITE, s * 0.45, -1.3, 0); leg.rotation.z = s * 0.25;
      parts.push(arm, leg);
    }
    const mesh = bake(parts, 0.07); mesh.castShadow = false;
    mesh.position.set(spot.x, spot.y, spot.z); mesh.scale.setScalar(spot.s);
    scene.add(mesh);
    return { mesh, y: spot.y, phase: rnd() * TAU, turn: spot.turn };
  });
  let time = 0;
  return dt => {
    time += dt;
    for (const f of floaters) {
      f.mesh.position.y = f.y + Math.sin(time * 0.6 + f.phase) * 0.9;
      f.mesh.rotation.set(Math.sin(time * 0.35 + f.phase) * 0.35, f.turn + time * 0.12, Math.cos(time * 0.28 + f.phase) * 0.4);
    }
  };
}

// kamerayla taşınan gök cisimleri: her yönde yıldızlar, halkalı gezegen ve küçük bir ay.
// Dönen fonksiyon her karede çağrılır.
export function createStars(level) {
  const space = new THREE.Group();
  level.add(space);
  let seed = 23;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const stars = (count, size, color) => {
    const pos = new Float32Array(count * 3), v = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const y = rnd() * 2 - 1, a = rnd() * TAU, r = Math.sqrt(1 - y * y);
      v.set(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar(760).toArray(pos, i * 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const points = new THREE.Points(geometry, new THREE.PointsMaterial({ color, size, sizeAttenuation: false, fog: false }));
    points.frustumCulled = false;
    space.add(points);
  };
  const ratio = Math.min(devicePixelRatio, 2);
  stars(1400, 1.6 * ratio, 0xcfd8ff);
  stars(260, 3 * ratio, 0xffffff);
  stars(90, 3.4 * ratio, 0xffd9a0);
  // gezegen: kuşaklı küre ve eğik halka
  const cv = document.createElement('canvas'); cv.width = 8; cv.height = 128;
  const g = cv.getContext('2d');
  const bands = ['#7fe8ff', '#4fb6ff', '#8a7cff', '#5a8cff', '#b8f0ff', '#4a6ae0', '#8a5cff', '#6fd0ff'];
  for (let i = 0; i < 16; i++) { g.fillStyle = bands[(i * 3) % bands.length]; g.fillRect(0, i * 8, 8, 8); }
  const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace;
  const planet = new THREE.Group();
  planet.add(new THREE.Mesh(new THREE.SphereGeometry(95, 40, 28), toon(0xffffff, { map, fog: false, emissive: 0x141a4a })));
  const ring = new THREE.Mesh(new THREE.RingGeometry(125, 170, 64), new THREE.MeshBasicMaterial({ color: 0xd9b8ff, side: THREE.DoubleSide, transparent: true, opacity: 0.75, fog: false }));
  ring.rotation.x = -Math.PI / 2;
  planet.add(ring);
  planet.position.set(520, 170, 330); planet.rotation.set(0.28, 0, 0.35);
  const moon = new THREE.Mesh(new THREE.IcosahedronGeometry(34, 2), toon(0xd8d2e8, { fog: false, emissive: 0x1c1838 }));
  moon.position.set(-470, 230, -420);
  space.add(planet, moon);
  return (dt, camera) => {
    space.position.set(camera.position.x, 0, camera.position.z);
    planet.children[0].rotation.y += dt * 0.02;
  };
}

// atlayış bölümünün süsleri: uçuş halkaları, boost halkası, alttaki bulutsu ve göktaşları, rampa ışıkları,
// fırlatma direkleri ve iniş ışıkları. Dönen fonksiyon her karede arabalarla çağrılır.
export function buildJump(level, track) {
  const gap = (track.sections || []).find(s => s.space);
  if (!gap) return () => {};
  const { px, pz, tx, tz, nx, nz } = track, G = TRAPS.gap;
  const at = (i, d, y = 0) => new THREE.Vector3(px[i] + nx[i] * d, y, pz[i] + nz[i] * d);
  const heading = i => Math.atan2(tx[i], tz[i]);
  const glow = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: opacity === 1, blending: opacity === 1 ? THREE.NormalBlending : THREE.AdditiveBlending });
  const add = (mesh, position) => { if (position) mesh.position.copy(position); level.add(mesh); return mesh; };

  // halkalar: yükseklik tipik bir uçuşun yayına göre (yaklaşık FLIGHT nokta)
  const FLIGHT = 56, arc = along => G.height * 4 * (along / FLIGHT) * (1 - along / FLIGHT) + 1.3;
  const ring = (along, lane, radius, color, tube) => {
    const i = gap.from + along, group = new THREE.Group();
    const core = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 12, 48), glow(color));
    const halo = new THREE.Mesh(new THREE.TorusGeometry(radius, tube * 3, 10, 48), glow(color, 0.25));
    group.add(core, halo); group.position.copy(at(i, lane, arc(along))); group.rotation.y = heading(i);
    level.add(group);
    return { i, lane, radius, group, core, halo, color: new THREE.Color(color), flash: 0 };
  };
  const rings = [12, 28, 44].map(along => ring(along, gap.ramp.lane, 4, 0x6ff4ff, 0.22));
  let boost = null, arrows = [];
  if (gap.ring) {
    boost = ring(gap.ring.at, gap.ring.lane, gap.ring.radius, 0xffc22e, 0.38);
    // içinde ileriyi gösteren oklar
    for (let k = 0; k < 3; k++) {
      const chevron = new THREE.Group(), material = glow(0xffe680, 0.8);
      for (const s of [1, -1]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.28, 0.16), material);
        bar.position.set(s * 0.52, 0, 0); bar.rotation.z = -s * 0.7; chevron.add(bar);
      }
      chevron.position.y = (k - 1) * 0.9; boost.group.add(chevron); arrows.push(material);
    }
  }

  // rampada yukarı akan ışıklar ve iki yanda fırlatma direkleri
  const R = TRAPS.river, start = gap.from - R.rampLength;
  const runway = [];
  for (let k = 0; k <= R.rampLength + 12; k += 2) {
    const i = start - 12 + k, up = Math.max(0, (i - start) / R.rampLength) * R.rampHeight;
    for (const s of [1, -1]) {
      const lamp = add(new THREE.Mesh(new THREE.SphereGeometry(0.26, 8, 6), glow(0x39406e)), at(i, gap.ramp.lane + s * (gap.ramp.half + 0.1), up + 0.25));
      runway.push({ lamp, k: k / 2 });
    }
  }
  const metal = toon(0xe9eeff), beacons = [];
  for (const s of [1, -1]) {
    const base = at(gap.from - 1, gap.ramp.lane + s * (gap.ramp.half + 1.5));
    add(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.34, 11, 10), metal), base.clone().setY(5.5));
    for (const y of [3.5, 6.5, 9.5]) {
      const band = add(new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.1, 8, 20).rotateX(Math.PI / 2), glow(0x6ff4ff)), base.clone().setY(y));
      beacons.push({ mesh: band, k: y });
    }
    beacons.push({ mesh: add(new THREE.Mesh(new THREE.SphereGeometry(0.75, 12, 10), glow(0xffc22e)), base.clone().setY(11.4)), k: 12 });
  }

  // karşıda yanıp sönen iniş ışıkları
  const landing = [];
  for (let k = 0; k < 8; k++) {
    const i = gap.to + 2 + k * 3;
    for (const s of [1, -1]) {
      const bar = add(new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 0.7), glow(0x39406e)), at(i, s * (6.2 - k * 0.45), 0.12));
      bar.rotation.y = heading(i) + s * 0.6; landing.push({ lamp: bar, k });
    }
  }

  // boşluğun altı: üst üste dönen renkli bulutsu katmanları ve süzülen göktaşları
  const middle = Math.round((gap.from + gap.to) / 2), cloud = (inner, depth, size, spin) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 256;
    const g = cv.getContext('2d');
    let seed = Math.round(depth) * 97 + 5;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    // sarmal kollar: merkezden dışa dizilen yumuşak lekeler
    for (let k = 0; k < 150; k++) {
      const u = k / 150, a = u * 9 + (k % 3) * TAU / 3, r = 8 + u * 96;
      const x = 128 + Math.cos(a) * r + (rnd() - 0.5) * 22, y = 128 + Math.sin(a) * r + (rnd() - 0.5) * 22, s = 8 + rnd() * 20;
      const blob = g.createRadialGradient(x, y, 0, x, y, s);
      blob.addColorStop(0, inner[k % inner.length] + (u < 0.25 ? '66' : '48')); blob.addColorStop(1, inner[k % inner.length] + '00');
      g.fillStyle = blob; g.fillRect(x - s, y - s, s * 2, s * 2);
    }
    for (let k = 0; k < 90; k++) { g.fillStyle = '#ffffff'; g.fillRect(rnd() * 256, rnd() * 256, 1.5, 1.5); }
    const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace;
    const plane = add(new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })), at(middle, 0, -depth));
    return { plane, spin };
  };
  const clouds = [cloud(['#ff5ac8', '#8a5cff', '#ffd0f0'], 16, 70, 0.16), cloud(['#35c8ff', '#4f6bff', '#6ff4ff'], 30, 120, -0.09), cloud(['#8a5cff', '#ff8a5a'], 48, 190, 0.05)];
  let seed = 41;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const rocks = Array.from({ length: 26 }, (_, k) => {
    const i = gap.from - 6 + Math.floor(rnd() * (gap.to - gap.from + 12)), d = (rnd() - 0.5) * 50;
    const mesh = add(new THREE.Mesh(new THREE.DodecahedronGeometry(0.4 + rnd() * 1.3, 0), toon(k % 2 ? 0x8a7890 : 0x6c628a)), at(i, d, -6 - rnd() * 18));
    return { mesh, y: mesh.position.y, phase: rnd() * TAU, spin: 0.2 + rnd() * 0.6 };
  });

  let time = 0;
  const dim = new THREE.Color(0x39406e), cyan = new THREE.Color(0x6ff4ff), gold = new THREE.Color(0xffc22e), white = new THREE.Color(0xffffff);
  return (dt, cars) => {
    time += dt;
    for (const r of boost ? [...rings, boost] : rings) {
      // içinden bir araç süzülürken parlar
      if (cars.some(c => c.kart.floaty && c.kart.jumpTime > 0 && Math.abs(c.kart.trackIdx - r.i) <= 2
        && Math.abs((c.kart.x - px[r.i]) * nx[r.i] + (c.kart.z - pz[r.i]) * nz[r.i] - r.lane) <= r.radius)) r.flash = 1;
      r.flash = Math.max(0, r.flash - dt * 1.6);
      r.core.material.color.copy(r.color).lerp(white, r.flash);
      r.halo.material.opacity = 0.22 + r.flash * 0.55 + (r === boost ? 0.14 * Math.sin(time * 6) : 0);
      r.group.scale.setScalar(1 + r.flash * 0.18);
    }
    arrows.forEach((m, k) => { m.opacity = 0.25 + 0.7 * Math.max(0, Math.sin(time * 8 - k * 1.5)); });
    for (const { lamp, k } of runway) lamp.material.color.copy((time * 14 - k) % 5 < 1.6 ? cyan : dim);
    for (const { mesh, k } of beacons) mesh.visible = (time * 9 - k) % 6 > 1;
    for (const { lamp, k } of landing) lamp.material.color.copy((time * 10 - k) % 4 < 1.4 ? gold : dim);
    for (const c of clouds) c.plane.rotation.y += c.spin * dt;
    for (const r of rocks) {
      r.mesh.position.y = r.y + Math.sin(time * 0.5 + r.phase) * 1.2;
      r.mesh.rotation.x += r.spin * dt; r.mesh.rotation.z += r.spin * 0.6 * dt;
    }
  };
}
