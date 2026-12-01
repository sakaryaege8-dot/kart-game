// Eşyaların görünümü: kutular, pistteki nesneler ve kısa efektler. Yalnızca durum okur.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ITEMS, ITEM } from '/shared/items.js';
import { toon, addOutline, outlineMaterial } from './toon.js';
import { slopeQuaternion } from './hills.js';

const TAU = Math.PI * 2;

// ground(x, z): zeminin yüksekliği (yokuşlu haritalar)
export function createItemsView(scene, ground) {
  const basic = (color, opacity = 1, extra = {}) =>
    new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1, ...extra });
  // yarı saydam renk (açık gökyüzünde beyaza yanmasın diye normal karıştırma)
  const glow = (color, opacity = 0.5, side = THREE.DoubleSide) => basic(color, opacity, { side });
  const add = (parent, geometry, material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); parent.add(m); return m;
  };
  // paylaşılan geometri/malzeme/doku: nesne silinirken dispose edilmez
  const shared = thing => { thing.userData.shared = true; return thing; };
  const canvasTexture = (size, draw) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = size;
    draw(cv.getContext('2d'), size);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; return tex;
  };

  /* ---- ortak şekiller: kalınlık verilmiş yıldız ve şimşek ---- */
  const extrude = (points, depth) => {
    const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
    return shared(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2));
  };
  const starGeometry = extrude(Array.from({ length: 10 }, (_, i) => {
    const a = i / 10 * TAU + Math.PI / 2, r = i % 2 ? 0.22 : 0.5;
    return [Math.cos(a) * r, Math.sin(a) * r];
  }), 0.14);
  // birim yükseklikte şimşek; alt ucu orijinde
  const boltGeometry = extrude([[0, 0], [0.26, 0.46], [0.08, 0.46], [0.3, 1], [-0.12, 1], [-0.24, 0.38], [-0.04, 0.38]], 0.08);

  /* ---- eşya kutusu: gerçek ve sahte kutu birebir aynı görünür ---- */
  const boxTexture = canvasTexture(128, (g, s) => {
    const fill = g.createLinearGradient(0, 0, s, s);
    fill.addColorStop(0, '#ffe45c'); fill.addColorStop(0.55, '#ffb21f'); fill.addColorStop(1, '#ff7a2f');
    g.fillStyle = fill; g.fillRect(0, 0, s, s);
    g.strokeStyle = '#fff8d8'; g.lineWidth = 10; g.strokeRect(12, 12, s - 24, s - 24);
    g.font = '900 84px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 12; g.lineJoin = 'round'; g.strokeStyle = '#7a3a00'; g.strokeText('?', s / 2, s / 2 + 4);
    g.fillStyle = '#ffffff'; g.fillText('?', s / 2, s / 2 + 4);
  });
  const boxGeometry = shared(new RoundedBoxGeometry(1.5, 1.5, 1.5, 2, 0.24));
  const boxMaterial = shared(new THREE.MeshBasicMaterial({ map: boxTexture }));
  const haloGeometry = shared(new THREE.RingGeometry(0.85, 1.2, 28).rotateX(-Math.PI / 2));
  const haloMaterial = shared(glow(0xffd35a, 0.4));
  function makeBox() {
    const g = new THREE.Group();
    const cube = add(g, boxGeometry, boxMaterial);
    add(cube, boxGeometry, outlineMaterial).scale.setScalar(1.09);
    add(g, haloGeometry, haloMaterial);
    scene.add(g);
    return g;
  }
  function floatBox(g, time) {
    const [cube, halo] = g.children;
    cube.position.y = 1.2 + Math.sin(time * 3 + g.position.x) * 0.18;
    cube.rotation.set(Math.sin(time * 1.7) * 0.18, time * 1.6, 0);
    halo.position.y = 0.1;
    halo.scale.setScalar(1 + Math.sin(time * 5) * 0.08);
  }

  let boxes = [];
  const hazards = new Map();   // id → nesne
  const hammers = new Map();   // arabaId → çekiç
  const effects = [];          // { object, life, max, update }
  const marks = new Map();     // arabaId → araç üstü işaretleri
  let time = 0;

  function dispose(object) {
    object.parent?.remove(object);
    object.traverse(o => {
      if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
      if (o.material && !o.material.userData.shared) o.material.dispose();
    });
  }

  function effect(object, life, update) { scene.add(object); update(0); effects.push({ object, life, max: life, update }); }

  // dört bir yana saçılan yıldızlar; anchor() her karede merkez konumunu verir
  function burst(anchor, colors, count = 10, spread = 4, life = 0.6, size = 0.7) {
    const group = new THREE.Group();
    const materials = colors.map(c => basic(c));
    const parts = Array.from({ length: count }, (_, i) => {
      const m = add(group, starGeometry, materials[i % materials.length]);
      const a = (i + Math.random() * 0.6) / count * TAU, r = spread * (0.6 + Math.random() * 0.6);
      m.userData.velocity = [Math.cos(a) * r, 1.5 + Math.random() * 3, Math.sin(a) * r, Math.random() * 8 - 4];
      return m;
    });
    effect(group, life, k => {
      group.position.copy(anchor());
      for (const m of parts) {
        const [x, y, z, spin] = m.userData.velocity;
        m.position.set(x * k, 1.2 + y * k - 2.5 * k * k, z * k);
        m.rotation.set(0, spin * k, spin * k * 1.5);
        m.scale.setScalar(size * Math.sin(Math.PI * Math.min(1, 0.25 + k * 0.75)));
      }
    });
  }
  // yerde genişleyen halka
  function shockwave(anchor, color, radius, life = 0.45) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.75, 1, 36).rotateX(-Math.PI / 2), glow(color, 0.9));
    effect(m, life, k => {
      m.position.copy(anchor()); m.position.y = ground(m.position.x, m.position.z) + 0.15;
      m.scale.setScalar(0.5 + Math.sqrt(k) * radius);
      m.material.opacity = 0.9 * (1 - k);
    });
  }

  /* ---- dev çekiç: tokmak ---- */
  function makeHammer() {
    const pivot = new THREE.Group();
    const arm = new THREE.Group(); pivot.add(arm);
    const part = (geometry, color, x, y, z = 0) => addOutline(add(arm, geometry, toon(color), x, y, z), 0.06);
    part(new THREE.CylinderGeometry(0.17, 0.2, 2.6, 12), 0xd18a48, 0, 1.3);
    part(new THREE.CylinderGeometry(0.28, 0.28, 0.35, 12), 0x2b3050, 0, 0.15);          // sap ucu
    const across = (radius, length, color, x) => part(new THREE.CylinderGeometry(radius, radius, length, 20).rotateZ(Math.PI / 2), color, x, 2.95);
    across(0.68, 1.9, 0xff4d5e, 0);
    for (const s of [1, -1]) { across(0.8, 0.34, 0xffd23f, s * 1.05); across(0.55, 0.16, 0xfff4c2, s * 1.28); }
    part(starGeometry, 0xffffff, 0, 2.95, 0.72);
    part(starGeometry, 0xffffff, 0, 2.95, -0.72);
    arm.scale.setScalar(0.7);
    pivot.userData.arm = arm;
    return pivot;
  }

  /* ---- pistteki nesneler ---- */
  // dönen sarmal doku (portal ve kara delik)
  const swirlTexture = (inner, stroke, outer) => shared(canvasTexture(256, (g, s) => {
    const c = s / 2;
    const fill = g.createRadialGradient(c, c, 0, c, c, c);
    fill.addColorStop(0, inner); fill.addColorStop(1, outer);
    g.fillStyle = fill; g.beginPath(); g.arc(c, c, c, 0, TAU); g.fill();
    g.strokeStyle = stroke; g.lineCap = 'round';
    for (let a = 0; a < 4; a++) {
      const point = u => [c + Math.cos(a * TAU / 4 + u * 4.2) * u * c * 0.92, c + Math.sin(a * TAU / 4 + u * 4.2) * u * c * 0.92];
      for (let t = 0; t < 0.99; t += 0.04) {
        g.lineWidth = 3 + 16 * t * (1 - t * 0.6);
        g.beginPath(); g.moveTo(...point(t)); g.lineTo(...point(t + 0.045)); g.stroke();
      }
    }
  }));
  const portalTexture = swirlTexture('#ffffff', '#d8fffa', '#17a5b8');
  const holeTexture = swirlTexture('#05010a', '#d9a8ff', 'rgba(110,40,200,0.15)');

  function makePortal(g, heading) {
    g.rotation.y = heading;
    const gate = new THREE.Group(); gate.position.y = 2.5; g.add(gate);
    const disc = add(gate, new THREE.CircleGeometry(2.25, 40), basic(0xffffff, 0.9, { map: portalTexture, side: THREE.DoubleSide }));
    addOutline(add(gate, new THREE.TorusGeometry(2.35, 0.3, 12, 40), toon(0x3fe0d0, { emissive: 0x0d5a55 })), 0.07);
    add(gate, new THREE.TorusGeometry(2.8, 0.09, 8, 40), glow(0x9afff2, 0.7));
    const orbGeometry = new THREE.SphereGeometry(0.2, 10, 8), orbMaterial = basic(0xeafffc);
    const orbs = Array.from({ length: 6 }, () => add(gate, orbGeometry, orbMaterial));
    add(g, new THREE.RingGeometry(1.9, 2.6, 32).rotateX(-Math.PI / 2), glow(0x3fe0d0, 0.45), 0, 0.12, 0);
    return (t, age) => {
      disc.rotation.z = -t * 3.2;
      gate.scale.setScalar(Math.min(1, 0.2 + age * 5) * (1 + Math.sin(t * 6) * 0.025)); // açılırken büyür
      orbs.forEach((o, i) => {
        const a = t * 2.6 + i * TAU / 6, r = 2.8 + Math.sin(t * 5 + i) * 0.25;
        o.position.set(Math.cos(a) * r, Math.sin(a) * r, Math.sin(t * 3 + i * 2) * 0.5);
      });
    };
  }

  function makeHole(g, heading) {
    g.rotation.y = heading;
    const core = add(g, new THREE.SphereGeometry(1.25, 24, 18), basic(0x07020f), 0, 1.8, 0);
    add(core, new THREE.SphereGeometry(1.25, 24, 18), glow(0xb04dff, 0.75, THREE.BackSide)).scale.setScalar(1.16);
    const disc = add(g, new THREE.CircleGeometry(3.6, 48), basic(0xffffff, 0.9, { map: holeTexture, side: THREE.DoubleSide }), 0, 1.8, 0);
    disc.rotation.x = 1.0; // arkadan gelen sürücüye dönük halka
    // çekim alanı
    const field = add(g, new THREE.CircleGeometry(ITEM.holeRadius, 48), basic(0xffffff, 0.3, { map: holeTexture }), 0, 0.11, 0);
    field.rotation.x = -Math.PI / 2;
    add(g, new THREE.RingGeometry(ITEM.holeRadius - 0.5, ITEM.holeRadius, 56).rotateX(-Math.PI / 2), glow(0xc58cff, 0.7), 0, 0.13, 0);
    const pebble = new THREE.OctahedronGeometry(0.3), pebbleMaterial = basic(0xe3c2ff);
    const debris = Array.from({ length: 18 }, () => add(g, pebble, pebbleMaterial));
    return t => {
      core.scale.setScalar(1 + Math.sin(t * 14) * 0.07);
      disc.rotation.z = t * 5;
      field.rotation.z = t * 2.2;
      // taşlar dışarıdan merkeze sarmal çizerek çekilir
      debris.forEach((m, i) => {
        const u = (t * 0.7 + i / debris.length) % 1, r = 1.2 + (1 - u) * 9, a = i * 2.4 + u * 7 + t;
        m.position.set(Math.cos(a) * r, 0.3 + u * 1.6 + Math.sin(i) * 0.3, Math.sin(a) * r);
        m.rotation.set(t * 4 + i, t * 3, 0);
        m.scale.setScalar(Math.sin(Math.PI * u) * 1.2);
      });
    };
  }

  function makeBeam(g, h, views) {
    const from = views.get(h.owner)?.root.position;
    const a = new THREE.Vector3(from ? from.x : h.x, 0, from ? from.z : h.z), b = new THREE.Vector3(h.x2, 0, h.z2);
    for (const end of [a, b]) end.y = ground(end.x, end.z) + 1.1;
    const length = Math.max(0.1, a.distanceTo(b));
    const line = new THREE.Group(); line.position.copy(a); g.add(line);
    line.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    const core = add(line, new THREE.CylinderGeometry(0.12, 0.12, length, 10), basic(0xf4ffe8), 0, length / 2, 0);
    const aura = add(line, new THREE.CylinderGeometry(0.42, 0.42, length, 14, 1, true), glow(0x56ff3a, 0.55), 0, length / 2, 0);
    // ışın boyunca ilerleyen, giderek küçülen halkalar
    const ringGeometry = new THREE.TorusGeometry(1, 0.09, 8, 24).rotateX(Math.PI / 2), ringMaterial = basic(0x9dff7a);
    const rings = Array.from({ length: 6 }, () => add(line, ringGeometry, ringMaterial));
    const muzzle = add(g, new THREE.SphereGeometry(0.55, 14, 10), glow(0xbfffa8, 0.9), a.x, a.y, a.z);
    const tip = add(g, starGeometry, basic(0xd6ffc4), b.x, b.y, b.z);
    return (t, age) => {
      rings.forEach((r, i) => {
        const u = (age * 3 + i / rings.length) % 1;
        r.position.y = u * length; r.scale.setScalar(0.75 - u * 0.4);
      });
      core.scale.x = core.scale.z = 1 + Math.sin(t * 60) * 0.25;
      aura.scale.x = aura.scale.z = 1 + Math.sin(t * 45) * 0.15;
      muzzle.scale.setScalar(1 + Math.sin(t * 40) * 0.2);
      tip.scale.setScalar(2.4 + Math.sin(t * 35) * 0.5); tip.rotation.set(0, t * 9, t * 7);
    };
  }

  /* ---- güdümlü füze: gövde, burun, kanatlar, alev ve duman izi ---- */
  function makeMissile(g, h) {
    const body = new THREE.Group(); body.position.y = 2; g.add(body);
    const part = (geometry, color, z) => addOutline(add(body, geometry, toon(color, { emissive: 0x2a0a14 }), 0, 0, z), 0.07);
    part(new THREE.CylinderGeometry(0.5, 0.5, 2.2, 16).rotateX(Math.PI / 2), 0xfff4fa, 0);
    part(new THREE.ConeGeometry(0.5, 1, 16).rotateX(Math.PI / 2), 0xff3b6b, 1.6);
    part(new THREE.CylinderGeometry(0.54, 0.54, 0.4, 16).rotateX(Math.PI / 2), 0xff3b6b, 0.3);
    for (let k = 0; k < 4; k++) {
      const fin = part(new THREE.BoxGeometry(0.12, 0.7, 0.7).translate(0, 0.65, 0), 0x2b3050, -0.8);
      fin.rotation.z = k * Math.PI / 2;
    }
    const flame = add(body, new THREE.ConeGeometry(0.42, 1.8, 12).rotateX(-Math.PI / 2), glow(0xffb31f, 0.9), 0, 0, -1.9);
    add(flame, new THREE.ConeGeometry(0.22, 1.1, 10).rotateX(-Math.PI / 2), basic(0xfff4c2), 0, 0, 0.2);
    // yerdeki gölge, füzenin yerini gösterir
    add(g, new THREE.CircleGeometry(0.9, 20).rotateX(-Math.PI / 2), basic(0x10101c, 0.35), 0, 0.12, 0);
    const smoke = new THREE.IcosahedronGeometry(0.4, 1);
    let puffAt = 0;
    body.rotation.y = h.heading;
    return (t, age) => {
      // sunucu konumu saniyede birkaç kez yenilenir: görünüm yumuşakça yetişir
      const ease = 0.35;
      g.position.x += (h.x - g.position.x) * ease; g.position.z += (h.z - g.position.z) * ease;
      body.rotation.y += Math.atan2(Math.sin(h.heading - body.rotation.y), Math.cos(h.heading - body.rotation.y)) * 0.4;
      body.position.y = 2 + Math.sin(t * 18) * 0.12; body.rotation.z = t * 6;
      flame.scale.set(1, 1, 0.8 + Math.random() * 0.5);
      if (t - puffAt > 0.035) {
        puffAt = t;
        const puff = new THREE.Mesh(smoke, basic(0xdfe3f2, 0.75));
        const at = new THREE.Vector3(g.position.x - Math.sin(body.rotation.y) * 2.2, g.position.y + body.position.y, g.position.z - Math.cos(body.rotation.y) * 2.2);
        effect(puff, 0.5, k => { puff.position.copy(at); puff.scale.setScalar(0.6 + k * 1.6); puff.material.opacity = 0.75 * (1 - k); });
      }
    };
  }

  /* ---- sekmeli bomba: siyah gülle, kırmızı kuşak, kıvılcımlı fitil ---- */
  function makeBomb(g, h) {
    const body = new THREE.Group(); g.add(body);
    addOutline(add(body, new THREE.SphereGeometry(1.15, 22, 16), toon(0x2b3050, { emissive: 0x0d0f1d })), 0.09);
    add(body, new THREE.TorusGeometry(1.16, 0.18, 8, 30).rotateX(Math.PI / 2), toon(0xff5236, { emissive: 0x551200 }));
    add(body, new THREE.CylinderGeometry(0.34, 0.4, 0.4, 12), toon(0xaab4d4), 0, 1.15, 0);
    add(body, new THREE.CylinderGeometry(0.07, 0.07, 0.6, 8), toon(0xd18a48), 0.12, 1.55, 0).rotation.z = -0.5;
    const spark = add(body, starGeometry, basic(0xffe14a), 0.32, 1.9, 0);
    const shadow = add(g, new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2), basic(0x10101c, 0.35), 0, 0.12, 0);
    return t => {
      g.position.x += (h.x - g.position.x) * 0.4; g.position.z += (h.z - g.position.z) * 0.4;
      body.position.y = 1.2 + h.y; body.rotation.set(t * 7, t * 3, 0);
      spark.scale.setScalar(0.7 + Math.random() * 0.8); spark.rotation.set(0, t * 12, t * 9);
      shadow.scale.setScalar(1.2 - h.y * 0.15);
    };
  }

  function makeHazard(h, cars, views) {
    if (h.type === 'fake') { const box = makeBox(); box.position.set(h.x, ground(h.x, h.z), h.z); return box; }
    const g = new THREE.Group(); g.position.set(h.x, ground(h.x, h.z), h.z);
    if (h.type === 'portal') g.userData.animate = makePortal(g, cars.find(c => c.id === h.owner)?.kart.heading || 0);
    else if (h.type === 'hole') g.userData.animate = makeHole(g, cars.find(c => c.id === h.owner)?.kart.heading || 0);
    else if (h.type === 'beam') { g.position.set(0, 0, 0); g.userData.animate = makeBeam(g, h, views); }
    else if (h.type === 'missile') { g.userData.live = { ...h }; g.userData.animate = makeMissile(g, g.userData.live); }
    else if (h.type === 'bomb') { g.userData.live = { ...h }; g.userData.animate = makeBomb(g, g.userData.live); }
    if (h.type === 'hole') g.quaternion.premultiply(slopeQuaternion(ground, h.x, h.z));   // geniş disk yamaca yatar
    scene.add(g);
    return g;
  }

  /* ---- araç üstü işaretleri: fırtına bulutu (uyarı), çarpılma kıvılcımı, küçülme halkası ---- */
  function makeMark() {
    const mark = new THREE.Group();
    const cloud = new THREE.Group(); mark.add(cloud);
    const puff = new THREE.IcosahedronGeometry(0.5, 2), grey = toon(0x6d7396, { emissive: 0x1a1d33 });
    for (const [x, y, s] of [[-0.55, 0, 0.85], [0, 0.18, 1.15], [0.58, 0, 0.8]]) addOutline(add(cloud, puff, grey, x, y, 0), 0.04).scale.setScalar(s);
    const warn = add(cloud, boltGeometry, basic(0xffe14a), 0, -1, 0.1); warn.scale.set(0.8, 0.75, 1);
    const sparks = new THREE.Group(); mark.add(sparks);
    const yellow = basic(0xffe14a);
    for (let i = 0; i < 3; i++) add(sparks, boltGeometry, yellow, Math.cos(i * TAU / 3) * 1.25, -0.35, Math.sin(i * TAU / 3) * 1.25).scale.set(0.75, 0.75, 1);
    const ring = add(mark, new THREE.TorusGeometry(1.5, 0.08, 8, 32).rotateX(Math.PI / 2), glow(0x7dff6a, 0.8));
    // ters kontrol: başın üstünde zıt yönlere dönen iki ok
    const swap = new THREE.Group(); mark.add(swap);
    for (const [turn, color, y] of [[1, 0xff6ad5, 0], [-1, 0xffe14a, 0.55]]) {
      const arrow = new THREE.Group(); arrow.position.y = y; arrow.userData.turn = turn; swap.add(arrow);
      const paint = basic(color);
      add(arrow, new THREE.TorusGeometry(1.1, 0.13, 8, 28, Math.PI * 1.5).rotateX(Math.PI / 2), paint);
      const tip = add(arrow, new THREE.ConeGeometry(0.32, 0.6, 10).rotateZ(turn > 0 ? 0 : Math.PI).rotateX(Math.PI / 2), paint, turn > 0 ? 0 : 1.1, 0, turn > 0 ? -1.1 : 0);
      if (turn > 0) tip.rotation.y = Math.PI / 2;
    }
    // glitch: aracın çevresinde yanıp sönen renkli kareler
    const noise = new THREE.Group(); mark.add(noise);
    const cube = new THREE.BoxGeometry(0.4, 0.4, 0.4), tints = [basic(0x35f2b0), basic(0xff3bd4), basic(0x3bd4ff)];
    for (let i = 0; i < 12; i++) add(noise, cube, tints[i % 3]);
    mark.userData = { cloud, warn, sparks, ring, swap, noise };
    scene.add(mark);
    return mark;
  }

  function reset() {
    for (const m of boxes) dispose(m);
    boxes = [];
    for (const o of hazards.values()) dispose(o);
    hazards.clear();
    for (const o of hammers.values()) dispose(o);
    hammers.clear();
    for (const e of effects) dispose(e.object);
    effects.length = 0;
    for (const o of marks.values()) dispose(o);
    marks.clear();
  }

  return {
    reset,
    // olaylardan doğan kısa efektler
    onEvent(ev, views) {
      const view = views.get(ev.car);
      const onCar = () => view.root.position;
      if (ev.type === 'itemSwing') {
        if (!view) return;
        const hammer = makeHammer();
        // savurma izi: tepeden vurulan yana doğru yay
        const trail = add(hammer, new THREE.RingGeometry(1.3, 2.8, 24, 1, ev.side > 0 ? Math.PI / 2 - 1.7 : Math.PI / 2, 1.7), glow(0xfff0b0, 0.7), 0, -0.2, 3);
        effect(hammer, 0.4, k => {
          hammer.position.copy(view.root.position); hammer.position.y = ground(hammer.position.x, hammer.position.z) + 0.8;
          hammer.rotation.y = view.root.rotation.y;
          hammer.userData.arm.rotation.z = -ev.side * Math.min(1, k * 1.8) * 1.7;
          hammer.userData.arm.position.set(0, -0.2, 3);
          trail.material.opacity = 0.7 * (1 - k);
        });
      } else if (ev.type === 'itemGet') {
        if (view) burst(onCar, [0xffe45c, 0xffffff, 0xff9a2f], 8, 2.6, 0.45, 0.45);
      } else if (ev.type === 'itemHit') {
        if (!view) return;
        const color = new THREE.Color(ITEMS[ev.item].color).getHex();
        burst(onCar, [color, 0xffffff], 10, 4.5, 0.65, 0.85);
        shockwave(onCar, color, 4);
        if (ev.item === 'lightning') {
          const bolt = new THREE.Group();
          const outer = basic(0xffc81f), inner = basic(0xffffe6);
          for (const angle of [0, Math.PI / 2]) {
            const a = add(bolt, boltGeometry, outer); a.scale.set(5, 13, 1.6); a.rotation.y = angle;
            const b = add(bolt, boltGeometry, inner, 0, 0.6, 0); b.scale.set(2.4, 12, 2.2); b.rotation.y = angle;
          }
          effect(bolt, 0.45, k => {
            bolt.position.copy(view.root.position); bolt.position.y = ground(bolt.position.x, bolt.position.z) + 0.6;
            bolt.visible = k < 0.35 || k > 0.55; // bir kez göz kırpar
            bolt.scale.x = bolt.scale.z = 1 - k * 0.6;
          });
        }
      } else if (ev.type === 'itemTeleport') {
        if (!view) return;
        burst(onCar, [0x3fe0d0, 0xeafffc], 14, 5, 0.7, 0.8);
        shockwave(onCar, 0x3fe0d0, 6, 0.6);
        const column = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, 7, 24, 1, true), glow(0x7dfff0, 0.6));
        effect(column, 0.5, k => {
          column.position.copy(view.root.position); column.position.y = ground(column.position.x, column.position.z) + 3.5;
          column.scale.set(1 - k, 1 + k * 0.5, 1 - k);
          column.material.opacity = 0.6 * (1 - k);
        });
      } else if (ev.type === 'itemBoom') {
        const hole = ev.item === 'blackhole';
        const at = new THREE.Vector3(ev.x, ground(ev.x, ev.z), ev.z), here = () => at;
        const colors = hole ? [0xb57bff, 0xf1e0ff, 0x6a2bd9] : ev.item === 'missile' ? [0xff7a1f, 0xffd23f, 0xff3b6b]
          : ev.item === 'bomb' ? [0xff5236, 0xffd23f, 0x2b3050] : ev.item === 'fizzle' ? [0xdfe3f2, 0xaab0c8, 0xffffff] : [0xff5a5a, 0xffd23f, 0xffffff];
        burst(here, colors, hole ? 22 : 14, hole ? 12 : 5, hole ? 0.8 : 0.6, hole ? 1.2 : 0.8);
        shockwave(here, colors[0], hole ? ITEM.holeRadius : 5, hole ? 0.7 : 0.45);
        const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), glow(colors[0], 0.6));
        const size = hole ? 8 : 2.6;
        effect(ball, 0.45, k => { ball.position.set(ev.x, at.y + 1.2, ev.z); ball.scale.setScalar(0.5 + Math.sqrt(k) * size); ball.material.opacity = 0.6 * (1 - k); });
      }
    },

    update(items, cars, views, dt) {
      time += dt;
      if (items) {
        while (boxes.length < items.boxes.length) boxes.push(makeBox());
        items.boxes.forEach((b, i) => { boxes[i].position.set(b.x, ground(b.x, b.z), b.z); boxes[i].visible = b.t <= 0; floatBox(boxes[i], time); });
        const alive = new Set();
        for (const h of items.hazards) {
          if (h.type === 'storm') continue;
          alive.add(h.id);
          let o = hazards.get(h.id);
          if (!o) { o = makeHazard(h, cars, views); o.userData.born = time; hazards.set(h.id, o); }
          if (h.type === 'fake') { o.position.set(h.x, ground(h.x, h.z), h.z); floatBox(o, time); }
          else {
            if (o.userData.live) Object.assign(o.userData.live, h);   // ağdan her pakette yeni nesne gelir
            o.userData.animate?.(time, time - o.userData.born);
            if (o.userData.live) o.position.y = ground(o.position.x, o.position.z);   // füze ve bomba yokuşu izler
          }
        }
        for (const [id, o] of hazards) if (!alive.has(id)) { dispose(o); hazards.delete(id); }
      }

      for (const car of cars) {
        const view = views.get(car.id), k = car.kart;
        if (!view) continue;
        // taşınan çekiç: aracın önünde sallanır
        let hammer = hammers.get(car.id);
        if (k.hammerTimer > 0) {
          if (!hammer) { hammer = makeHammer(); scene.add(hammer); hammers.set(car.id, hammer); }
          hammer.position.copy(view.root.position); hammer.position.y = ground(hammer.position.x, hammer.position.z) + 0.8;
          hammer.rotation.y = view.root.rotation.y;
          // sürücünün görüşünü kapatmasın diye sağ önde yatık taşınır
          hammer.userData.arm.position.set(-1.2, -0.2, 2.4);
          hammer.userData.arm.rotation.z = 1.05 + Math.sin(time * 6) * 0.2;
        } else if (hammer) { dispose(hammer); hammers.delete(car.id); }

        let mark = marks.get(car.id);
        const warned = k.zapWarn > 0, zapped = k.zapTimer > 0, shrunk = k.shrinkTimer > 0;
        const reversed = k.reverseTimer > 0, glitched = k.glitchTimer > 0;
        if (warned || zapped || shrunk || reversed || glitched) {
          if (!mark) { mark = makeMark(); marks.set(car.id, mark); }
          const { cloud, warn, sparks, ring, swap, noise } = mark.userData;
          swap.visible = reversed; noise.visible = glitched;
          if (reversed) { swap.position.y = 3.6; for (const a of swap.children) a.rotation.y = time * 5 * a.userData.turn; }
          if (glitched) for (const m of noise.children) {
            if (Math.random() < 0.25) { m.position.set((Math.random() - 0.5) * 3.6, Math.random() * 3, (Math.random() - 0.5) * 4); m.scale.set(0.4 + Math.random() * 2.4, 0.3 + Math.random() * 0.8, 0.4 + Math.random()); }
            m.visible = Math.random() > 0.25;
          }
          mark.position.copy(view.root.position);
          cloud.visible = warned; sparks.visible = zapped; ring.visible = shrunk;
          cloud.position.y = 4.1 + Math.sin(time * 7) * 0.1;
          cloud.rotation.y = view.root.rotation.y;
          warn.visible = Math.sin(time * 18) > -0.3;
          sparks.position.y = 2.6; sparks.rotation.y = time * 7;
          const rise = (time * 1.6) % 1;
          ring.position.y = 0.3 + rise * 1.6;
          ring.scale.setScalar(view.scale * (1.25 - rise * 0.5));
        } else if (mark) { dispose(mark); marks.delete(car.id); }
      }

      for (let i = effects.length - 1; i >= 0; i--) {
        const e = effects[i];
        e.life -= dt;
        if (e.life <= 0) { dispose(e.object); effects.splice(i, 1); } else e.update(1 - e.life / e.max);
      }
    },
  };
}
