// Bomba Parkı'nın dünyası (Lunapark): atlıkarınca, çarpışan araba pisti, tezgahlar, şans çarkı, korku tüneli kapıları,
// rampalar, hız pedleri ve araçların üstündeki bombalar. Yalnızca görünüm (kurallar shared/bomb.js).
// Süsler (ampuller, dönme dolap, hız treni, çadırlar) lunapark.js içinde.
import * as THREE from 'three';
import { PARK, pushOut, armsAt } from '/shared/bomb.js';
import { toon, addOutline } from './toon.js';
import { BULBS, createBulbs, stringLights, lightPole, signBoard, ferrisWheel, rollerCoaster, entranceArch, tent, floatingBalloons } from './lunapark.js';

const TAU = Math.PI * 2;
const R = PARK.radius;
const COLORS = [0xff4d5e, 0x2f8cff, 0xffd23f, 0x35d6b5, 0xb57bff, 0xff8a1f];

function seeded(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }
function canvasTexture(width, height, paint) {
  const cv = document.createElement('canvas'); cv.width = width; cv.height = height;
  paint(cv.getContext('2d'), width, height);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return tex;
}
const mesh = (geometry, material, outline = true) => {
  const m = new THREE.Mesh(geometry, material);
  m.castShadow = true; m.receiveShadow = true;
  if (outline) addOutline(m, 0.06);
  return m;
};
// engelin yerine oturan grup: kutularda uzun kenar yerel +z boyuncadır
function placed(o) {
  const g = new THREE.Group();
  g.position.set(o.x, 0, o.z);
  if (o.type === 'box') g.rotation.y = Math.atan2(o.ux, o.uz);
  return g;
}

// zemin: parke taşı; çarpışan araba pistinin içi damalı
function buildFloor(level) {
  const tex = canvasTexture(2048, 2048, (g, w) => {
    const mid = w / 2, k = mid / (R + 4), at = (x, z) => [mid + x * k, mid + z * k];
    g.fillStyle = '#6b6fb8'; g.fillRect(0, 0, w, w);
    const rnd = seeded(7), tile = 3 * k;
    for (let x = 0; x < w; x += tile) for (let y = 0; y < w; y += tile) {                    // taşlar
      g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,.045)' : 'rgba(10,0,40,.06)';
      g.fillRect(x + 2, y + 2, tile - 4, tile - 4);
    }
    // atlıkarıncanın çevresi
    g.beginPath(); g.arc(mid, mid, 23 * k, 0, TAU); g.fillStyle = '#8a7fd0'; g.fill();
    g.beginPath(); g.arc(mid, mid, 23 * k, 0, TAU); g.lineWidth = 0.6 * k; g.strokeStyle = '#ffd23f'; g.stroke();
    // çarpışan araba pistinin zemini: damalı
    const bumper = PARK.obstacles.filter(o => o.kind === 'bumper' && o.type === 'box');
    const cx = bumper.reduce((s, o) => s + o.x, 0) / bumper.length, cz = bumper.reduce((s, o) => s + o.z, 0) / bumper.length;
    const long = bumper.find(o => o.hw > 10);
    g.save(); g.translate(...at(cx, cz)); g.rotate(Math.atan2(long.uz, long.ux));
    const L = long.hw * k, W = 9 * k, sq = 2 * k;
    for (let x = -L; x < L; x += sq) for (let y = -W; y < W; y += sq) {
      g.fillStyle = (Math.round((x + L) / sq) + Math.round((y + W) / sq)) % 2 ? '#2b2f55' : '#3c4278';
      g.fillRect(x, y, sq + 1, sq + 1);
    }
    g.restore();
    // kenarda kırmızı-beyaz bant
    g.beginPath(); g.arc(mid, mid, (R - 1.2) * k, 0, TAU); g.lineWidth = 2.4 * k; g.strokeStyle = '#ffffff'; g.stroke();
    g.setLineDash([6 * k, 6 * k]); g.strokeStyle = '#ff3d4f'; g.stroke(); g.setLineDash([]);
    for (const deg of PARK.start.angles) {                                                    // başlangıç işaretleri
      const a = deg * Math.PI / 180;
      g.save(); g.translate(...at(Math.sin(a) * PARK.start.radius, Math.cos(a) * PARK.start.radius)); g.rotate(-a);
      g.fillStyle = 'rgba(255,255,255,.7)'; g.fillRect(-2.2 * k, -0.3 * k, 4.4 * k, 0.6 * k);
      g.restore();
    }
  });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(R + 4, 128).rotateX(-Math.PI / 2), toon(0xffffff, { map: tex }));
  floor.position.y = 0.02; floor.receiveShadow = true;
  level.add(floor);
}

// dış duvar: lastik tamponlar; tünel kapılarının önü açık
function buildFence(level) {
  const spots = [];
  for (let i = 0; i < 150; i++) {
    const a = i / 150 * TAU, x = Math.sin(a) * (R + 1.2), z = Math.cos(a) * (R + 1.2);
    if (PARK.tunnels.some(d => Math.hypot(d.x - x, d.z - z) < PARK.tunnel.radius + 2.5)) continue;
    spots.push([x, z, i]);
  }
  const geo = new THREE.CylinderGeometry(1.05, 1.05, 1.5, 14);
  const inst = new THREE.InstancedMesh(geo, toon(0xffffff), spots.length);
  const outline = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0x1b1f3a, side: THREE.BackSide }), spots.length);
  const o = new THREE.Object3D(), c = new THREE.Color();
  spots.forEach(([x, z, i], n) => {
    o.position.set(x, 0.75, z); o.scale.setScalar(1); o.updateMatrix(); inst.setMatrixAt(n, o.matrix);
    inst.setColorAt(n, c.set(i % 2 ? 0xffffff : 0xff3d4f));
    o.scale.setScalar(1.06); o.updateMatrix(); outline.setMatrixAt(n, o.matrix);
  });
  inst.castShadow = true;
  level.add(inst, outline);
}

// çizgili koni ya da silindir: köşe renkleriyle dilim dilim boyanır
function striped(geo, colors, slices = 16) {
  const pos = geo.attributes.position, col = new Float32Array(pos.count * 3), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    c.set(colors[Math.floor((Math.atan2(pos.getX(i), pos.getZ(i)) + Math.PI) / TAU * slices + 0.001) % colors.length]);
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}
// atlıkarınca: sabit kaide; üstünde dönen gövde, tente, ampuller, kollar ve atlar (hepsi kurallardaki açıyla döner)
function buildCarousel(level, o) {
  const base = new THREE.Group();
  base.add(mesh(new THREE.CylinderGeometry(o.r, o.r + 0.5, 1.2, 40).translate(0, 0.6, 0), toon(0xfff1d6)));
  base.add(mesh(new THREE.CylinderGeometry(o.r + 0.55, o.r + 0.55, 0.35, 40).translate(0, 1.15, 0), toon(0xffd23f), false));
  level.add(base);
  const C = PARK.carousel, spin = new THREE.Group(), bulbs = createBulbs(spin, 0.24);
  // orta sütun: aynalı, altın şeritli
  spin.add(mesh(striped(new THREE.CylinderGeometry(2, 2, 7.4, 16).translate(0, 4.9, 0), [0xff6ad5, 0xfff1d6], 8), toon(0xffffff, { vertexColors: true })));
  for (const y of [1.4, 8.4]) spin.add(mesh(new THREE.CylinderGeometry(2.4, 2.4, 0.5, 16).translate(0, y, 0), toon(0xffd23f), false));
  // tente: kırmızı-beyaz koni, kenarında dalgalı saçak
  const R = C.to + 1;
  spin.add(mesh(striped(new THREE.ConeGeometry(R, 4.6, 32, 1, true).translate(0, 11.4, 0), [0xff4d5e, 0xffffff]), toon(0xffffff, { vertexColors: true, side: THREE.DoubleSide }), false));
  spin.add(mesh(striped(new THREE.CylinderGeometry(R, R, 1.1, 32, 1, true).translate(0, 8.6, 0), [0xffd23f, 0x2f8cff]), toon(0xffffff, { vertexColors: true, side: THREE.DoubleSide }), false));
  for (let i = 0; i < 32; i++) {                                                    // saçak damlaları
    const a = (i + 0.5) / 32 * TAU, drop = new THREE.Mesh(new THREE.SphereGeometry(1.1, 8, 6), toon(i % 2 ? 0xffd23f : 0x2f8cff));
    drop.scale.set(1, 0.6, 0.35); drop.position.set(Math.sin(a) * R, 7.9, Math.cos(a) * R); drop.rotation.y = a; spin.add(drop);
  }
  for (let i = 0; i < 48; i++) { const a = i / 48 * TAU; bulbs.add(Math.sin(a) * (R + 0.15), 9.25, Math.cos(a) * (R + 0.15), BULBS[i % 3 ? 0 : 1], i); }
  for (let k = 1; k <= 3; k++) for (let i = 0; i < 16; i++) {                          // tentenin dilimlerinde ampul sıraları
    const a = i / 16 * TAU, r = R * (1 - k / 4), y = 9.1 + 4.6 * k / 4 + 0.15;
    bulbs.add(Math.sin(a) * r, y, Math.cos(a) * r, 0xffffff, i + k);
  }
  const top = mesh(new THREE.SphereGeometry(1, 14, 10), toon(0xffd23f)); top.position.y = 14; spin.add(top);
  const flag = mesh(new THREE.ConeGeometry(0.7, 2, 4).rotateZ(-Math.PI / 2).translate(1, 15.6, 0), toon(0xff4d5e), false); spin.add(flag);
  spin.add(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 2.4, 6).translate(0, 15.4, 0), toon(0xfff1d6)));
  // kollar ve atlar
  const mid = (C.from + C.to) / 2, half = (C.to - C.from) / 2;
  const horseColors = [0xffffff, 0xfff1d6, 0x9fd8ff, 0xffc4e8, 0xffffff, 0xd8c4ff];
  for (let i = 0; i < C.arms; i++) {
    const arm = new THREE.Group(); arm.rotation.y = i * TAU / C.arms;
    arm.add(mesh(new THREE.BoxGeometry(C.thick * 2, 1.1, half * 2).translate(0, 1.0, mid), toon(COLORS[i])));
    arm.add(mesh(new THREE.BoxGeometry(C.thick * 2 + 0.2, 0.25, half * 2 + 0.2).translate(0, 1.6, mid), toon(0xffd23f), false));
    for (let h = 0; h < 3; h++) {                                                    // kolun üstünde atlar, altın direkte
      const along = 0.2 + h * 0.36, horse = new THREE.Group(), color = horseColors[(i * 3 + h) % horseColors.length];
      horse.position.set(0, 1.6, C.from + along * (C.to - C.from));
      horse.add(mesh(striped(new THREE.CylinderGeometry(0.14, 0.14, 6.4, 8).translate(0, 3.2, 0), [0xffd23f, 0xffffff], 4), toon(0xffffff, { vertexColors: true }), false));
      const body = mesh(new THREE.CapsuleGeometry(0.6, 1.5, 4, 10).rotateX(Math.PI / 2), toon(color)); body.position.y = 1.7; horse.add(body);
      const neck = mesh(new THREE.CapsuleGeometry(0.32, 0.9, 4, 8), toon(color)); neck.position.set(0, 2.4, 0.95); neck.rotation.x = 0.55; horse.add(neck);
      const head = mesh(new THREE.CapsuleGeometry(0.3, 0.55, 4, 8).rotateX(Math.PI / 2), toon(color)); head.position.set(0, 2.95, 1.35); horse.add(head);
      const mane = mesh(new THREE.BoxGeometry(0.2, 0.9, 0.5), toon(COLORS[(i + h + 2) % COLORS.length]), false); mane.position.set(0, 2.75, 0.75); mane.rotation.x = 0.5; horse.add(mane);
      const saddle = mesh(new THREE.BoxGeometry(0.95, 0.25, 0.8), toon(COLORS[(i + h + 3) % COLORS.length]), false); saddle.position.y = 2.3; horse.add(saddle);
      for (const [x, z] of [[-0.3, 0.6], [0.3, 0.6], [-0.3, -0.6], [0.3, -0.6]]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.1, 1, 6), toon(color)); leg.position.set(x, 1.05, z); leg.rotation.x = z > 0 ? -0.5 : 0.5; horse.add(leg);
      }
      arm.add(horse);
    }
    spin.add(arm);
  }
  bulbs.finish();
  level.add(spin);
  return { base, spin, turn: time => { spin.rotation.y = time * C.spin; }, glow: t => bulbs.update(t) };
}

// çarpışan araba pistinin tampon duvarları ve direkleri; köşelerde direkler, üstünde ışık ağı, girişte tabela
function buildBumper(level, bulbs) {
  for (const o of PARK.obstacles.filter(o => o.kind === 'bumper')) {
    const g = placed(o);
    if (o.type === 'circle') {
      g.add(mesh(new THREE.CylinderGeometry(o.r, o.r, 1.4, 24).translate(0, 0.7, 0), toon(0xff5ac8)));
      g.add(mesh(new THREE.TorusGeometry(o.r, 0.35, 8, 24).rotateX(Math.PI / 2).translate(0, 0.9, 0), toon(0x1b1f3a), false));
      g.add(mesh(new THREE.CylinderGeometry(0.2, 0.2, 4, 8).translate(0, 3, 0), toon(0xfff1d6), false));
      const star = mesh(new THREE.OctahedronGeometry(0.9), toon(0xffd23f)); star.position.y = 5.4; g.add(star);
    } else {
      g.add(mesh(new THREE.BoxGeometry(o.hd * 2, 1.2, o.hw * 2).translate(0, 0.6, 0), toon(0x59e8ff)));
      g.add(mesh(new THREE.BoxGeometry(o.hd * 2 + 0.5, 0.45, o.hw * 2 + 0.3).translate(0, 0.55, 0), toon(0x1b1f3a), false));   // lastik bant
      for (let i = 0; i <= Math.round(o.hw); i += 2) bulbs.add(...new THREE.Vector3(0, 1.3, -o.hw + i * 2 * o.hw / Math.round(o.hw)).applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(o.ux, o.uz)).add(new THREE.Vector3(o.x, 0, o.z)).toArray(), BULBS[i % 3], i);
    }
    level.add(g);
  }
  // pistin dört köşesi
  const long = PARK.obstacles.filter(o => o.kind === 'bumper' && o.type === 'box' && o.hw > 10);
  const cx = (long[0].x + long[1].x) / 2, cz = (long[0].z + long[1].z) / 2, L = long[0];
  const vx = long[1].x - cx, vz = long[1].z - cz;                                  // merkezden bir uzun kenara
  const corners = [1, -1].flatMap(su => [1, -1].map(sv => new THREE.Vector3(cx + L.ux * L.hw * su + vx * sv * 1.08, 0, cz + L.uz * L.hw * su + vz * sv * 1.08)));
  const tops = corners.map(c => lightPole(level, c.x, c.z, 8, 0xff5ac8));
  for (const [i, j] of [[0, 1], [2, 3], [0, 2], [1, 3], [0, 3], [1, 2]]) stringLights(level, bulbs, tops[i], tops[j], 1.4, 1.5, BULBS, i * 3);
  // girişlerden birinin üstünde tabela
  const sign = signBoard('ÇARPIŞAN ARABALAR', { width: 11, height: 1.8, bg: '#ff5ac8', border: '#59e8ff' });
  sign.position.set(cx + L.ux * (L.hw + 0.5), 8.6, cz + L.uz * (L.hw + 0.5)); sign.rotation.y = Math.atan2(L.ux, L.uz);
  level.add(sign);
}
// tezgah: tezgah kutusu, iki direk ve çizgili tente
const STALL_NAMES = ['PAMUK ŞEKER', 'BALON PATLAT', 'ATIŞ', 'MISIR', 'ELMA ŞEKERİ', 'HALKA AT', 'DONDURMA', 'ŞANS OYUNU', 'LİMONATA'];
function buildStalls(level, tall, bulbs) {
  const awning = canvasTexture(256, 64, (g, w, h) => {
    for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#ffffff' : '#ff4d5e'; g.fillRect(i * w / 8, 0, w / 8, h); }
  });
  let n = 0;
  for (const o of PARK.obstacles.filter(o => o.kind === 'stall')) {
    const g = placed(o), color = COLORS[n++ % COLORS.length];
    g.add(mesh(new THREE.BoxGeometry(o.hd * 2, 1.6, o.hw * 2).translate(0, 0.8, 0), toon(color)));
    g.add(mesh(new THREE.BoxGeometry(o.hd * 2 + 0.2, 0.25, o.hw * 2 + 0.2).translate(0, 1.7, 0), toon(0xfff1d6), false));
    for (const z of [-o.hw + 0.3, o.hw - 0.3]) for (const x of [-o.hd + 0.3, o.hd - 0.3]) {
      g.add(mesh(new THREE.CylinderGeometry(0.12, 0.12, 2.2, 6).translate(x, 2.9, z), toon(0xfff1d6), false));
    }
    const roof = mesh(new THREE.BoxGeometry(o.hd * 2 + 0.8, 0.35, o.hw * 2 + 0.8), [toon(0xff4d5e), toon(0xff4d5e), toon(0xffffff, { map: awning }), toon(0xff4d5e), toon(0xff4d5e), toon(0xff4d5e)]);
    roof.position.y = 4.1; g.add(roof);
    // iki yana bakan tabela ve tente kenarında ampuller
    const sign = signBoard(STALL_NAMES[(n - 1) % STALL_NAMES.length], { width: o.hw * 1.7, height: 1.3, bg: '#' + new THREE.Color(color).getHexString(), border: '#fff1d6' });
    sign.rotation.y = Math.PI / 2; sign.position.y = 5; g.add(sign);
    // tezgahın üstündeki mallar: renkli toplar ve kutular
    for (let i = 0; i < 4; i++) {
      const item = mesh(i % 2 ? new THREE.SphereGeometry(0.35, 10, 8) : new THREE.BoxGeometry(0.55, 0.55, 0.55), toon(COLORS[(n + i) % COLORS.length]), false);
      item.position.set(0, 2.1, -o.hw + 1 + i * (o.hw * 2 - 2) / 3); g.add(item);
    }
    level.add(g); tall.push({ o, g });
    g.updateMatrixWorld(true);
    const p = new THREE.Vector3();
    for (const side of [-1, 1]) for (let i = 0; i <= 8; i++) {
      p.set(side * (o.hd + 0.45), 3.85, -o.hw - 0.4 + i * (o.hw * 2 + 0.8) / 8).applyMatrix4(g.matrixWorld);
      bulbs.add(p.x, p.y, p.z, BULBS[(i + n) % 2 ? 0 : 3], i);
    }
  }
}
// balon direkleri ve alçak çitler
function buildPosts(level, tall) {
  let n = 0;
  for (const o of PARK.obstacles.filter(o => o.kind === 'balloon')) {
    const g = placed(o);
    g.add(mesh(new THREE.CylinderGeometry(o.r, o.r + 0.2, 1.2, 16).translate(0, 0.6, 0), toon(0xfff1d6)));
    g.add(mesh(new THREE.CylinderGeometry(0.14, 0.14, 4, 6).translate(0, 3.2, 0), toon(0xc9cfe8), false));
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * TAU, b = mesh(new THREE.SphereGeometry(0.8, 14, 10), toon(COLORS[(n + i) % COLORS.length]));
      b.scale.y = 1.2; b.position.set(Math.sin(a) * 0.9, 5.6 + (i % 2) * 0.6, Math.cos(a) * 0.9); g.add(b);
    }
    n++;
    level.add(g); tall.push({ o, g });
  }
  const tex = canvasTexture(256, 64, (g, w, h) => {
    g.fillStyle = '#ffd23f'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1b1f3a';
    for (let x = -h; x < w + h; x += 48) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 24, h); g.lineTo(x + 24 + h, 0); g.lineTo(x + h, 0); g.fill(); }
  });
  tex.wrapS = THREE.RepeatWrapping;
  for (const o of PARK.obstacles.filter(o => o.kind === 'low')) {
    const g = placed(o), map = tex.clone(); map.needsUpdate = true; map.repeat.set(o.hw / 1.5, 1);
    const side = toon(0xffd23f, { map });
    g.add(mesh(new THREE.BoxGeometry(o.hd * 2, 1.3, o.hw * 2).translate(0, 0.65, 0), [side, side, toon(0xffe58a), toon(0xffd23f), toon(0xffd23f), toon(0xffd23f)]));
    level.add(g);
  }
}

// ok desenli doku (rampa ve ped)
function chevrons(bg, fg) {
  const tex = canvasTexture(128, 256, (g, w) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, 256);
    g.strokeStyle = fg; g.lineWidth = 18; g.lineCap = 'round'; g.lineJoin = 'round';
    for (const y of [60, 140, 220]) { g.beginPath(); g.moveTo(22, y); g.lineTo(w / 2, y - 40); g.lineTo(w - 22, y); g.stroke(); }
  });
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}
function buildRamps(level) {
  const P = PARK.ramp, top = chevrons('#ff8a1f', '#ffffff');
  for (const r of PARK.ramps) {
    // kama: arkası yerde, önü 1.6 yüksekte
    const L = P.half * 2, W = P.width * 2, H = 1.6;
    const shape = new THREE.Shape([new THREE.Vector2(-L / 2, 0), new THREE.Vector2(L / 2, 0), new THREE.Vector2(L / 2, H)]);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: W, bevelEnabled: false }).translate(0, 0, -W / 2);
    geo.rotateY(-Math.PI / 2);                                        // şeklin x'i +z'ye (rampanın yönüne) döner
    const body = mesh(geo, toon(0xff8a1f));
    body.position.set(r.x, 0, r.z); body.rotation.y = Math.atan2(r.tx, r.tz);
    level.add(body);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.86, Math.hypot(L, H) * 0.92), toon(0xffffff, { map: top }));
    face.rotation.order = 'YXZ';
    face.rotation.set(-Math.PI / 2 + Math.atan2(H, L), Math.atan2(r.tx, r.tz) + Math.PI, 0);   // okların ucu rampanın yönüne
    face.position.set(r.x, H / 2 + 0.03, r.z);
    level.add(face);
  }
}
function buildPads(level) {
  const tex = chevrons('#1fb7ff', '#e8fbff');
  const material = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.95 });
  for (const p of PARK.pads) {
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 6), material);
    pad.rotation.order = 'YXZ'; pad.rotation.set(-Math.PI / 2, Math.atan2(p.tx, p.tz) + Math.PI, 0);
    pad.position.set(p.x, 0.06, p.z);
    level.add(pad);
  }
  return dt => { tex.offset.y = (tex.offset.y - dt * 2.2) % 1; };
}
// şans çarkı: renkli dilimli dönen platform (kurallardaki açıyla döner)
function buildSpinner(level, bulbs) {
  const S = PARK.spinner;
  for (let i = 0; i < 28; i++) { const a = i / 28 * TAU; bulbs.add(S.x + Math.sin(a) * (S.r + 0.6), 0.35, S.z + Math.cos(a) * (S.r + 0.6), BULBS[i % 2 ? 0 : 1], i); }
  const tex = canvasTexture(512, 512, (g, w) => {
    const mid = w / 2;
    for (let i = 0; i < 12; i++) {
      g.beginPath(); g.moveTo(mid, mid); g.arc(mid, mid, mid - 6, i / 12 * TAU, (i + 1) / 12 * TAU); g.closePath();
      g.fillStyle = ['#ff4d5e', '#ffffff', '#2f8cff', '#ffffff', '#ffd23f', '#ffffff'][i % 6]; g.fill();
    }
    g.lineWidth = 12; g.strokeStyle = '#1b1f3a'; g.beginPath(); g.arc(mid, mid, mid - 6, 0, TAU); g.stroke();
    g.fillStyle = '#1b1f3a'; g.beginPath(); g.arc(mid, mid, 40, 0, TAU); g.fill();
  });
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(S.r, S.r + 0.3, 0.3, 48), [toon(0x1b1f3a), toon(0xffffff, { map: tex }), toon(0x1b1f3a)]);
  disc.position.set(S.x, 0.15, S.z); disc.receiveShadow = true;
  level.add(disc);
  return time => { disc.rotation.y = time * S.spin; };
}
// korku tüneli: duvarın dışında, kapısı sahaya bakan küçük yapı; kapının içi karanlık
function buildTunnels(level, bulbs) {
  const doors = [], ghosts = [];
  PARK.tunnels.forEach((d, i) => {
    const g = new THREE.Group(), out = Math.hypot(d.x, d.z);
    g.position.set(d.x / out * (R + 5), 0, d.z / out * (R + 5));
    g.rotation.y = Math.atan2(-d.x, -d.z);                         // yerel +z sahaya bakar
    const color = i ? 0xff8a1f : 0xb57bff;
    for (const x of [-4.6, 4.6]) g.add(mesh(new THREE.BoxGeometry(1.8, 7, 6).translate(x, 3.5, 0), toon(0x3a2f5c)));
    g.add(mesh(new THREE.BoxGeometry(11, 2.2, 6).translate(0, 8.1, 0), toon(0x3a2f5c)));
    g.add(mesh(new THREE.BoxGeometry(11.6, 0.6, 6.4).translate(0, 9.5, 0), toon(color)));
    const dark = new THREE.Mesh(new THREE.PlaneGeometry(7.4, 7), new THREE.MeshBasicMaterial({ color: 0x07040f }));
    dark.position.set(0, 3.5, 1.5); g.add(dark);
    // sivri çatı, tabela ve kapının yanında hayalet
    const roof = mesh(new THREE.ConeGeometry(8.4, 6, 4).rotateY(Math.PI / 4).translate(0, 12.8, -0.5), toon(0x241a3d)); roof.scale.z = 0.6; g.add(roof);
    const sign = signBoard('KORKU TÜNELİ', { width: 9, height: 1.7, bg: '#3a1f5c', fg: '#b6ff6a', border: i ? '#ff8a1f' : '#b57bff' });
    sign.position.set(0, 10.6, 3.3); g.add(sign);
    for (const side of [-1, 1]) {
      const ghost = new THREE.Group(); ghost.position.set(side * 6.6, 0, 3.6);
      ghost.add(mesh(new THREE.CapsuleGeometry(0.9, 1.6, 4, 12).translate(0, 2.2, 0), toon(0xf4f0ff)));
      for (const x of [-0.32, 0.32]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 6), new THREE.MeshBasicMaterial({ color: 0x1b1f3a })); e.position.set(x, 2.9, 0.82); ghost.add(e); }
      g.add(ghost); ghosts.push(ghost);
    }
    // kapının üstünde iki göz
    for (const x of [-1.4, 1.4]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.55, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffe066 }));
      eye.position.set(x, 8.1, 3.05); g.add(eye); doors.push(eye);
    }
    level.add(g);
    g.updateMatrixWorld(true);
    const p = new THREE.Vector3();
    for (let k = 0; k <= 16; k++) {                                               // kapı çevresinde ampuller
      const t = k / 16, [x, y] = t < 0.3 ? [-3.9, t / 0.3 * 7.2] : t < 0.7 ? [-3.9 + (t - 0.3) / 0.4 * 7.8, 7.2] : [3.9, (1 - t) / 0.3 * 7.2];
      p.set(x, y + 0.2, 3.1).applyMatrix4(g.matrixWorld);
      bulbs.add(p.x, p.y, p.z, i ? 0xff8a1f : 0xb57bff, k);
    }
    // yerde kapıya çeken renkli ok şeridi
    const mark = new THREE.Mesh(new THREE.CircleGeometry(PARK.tunnel.radius, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false }));
    mark.position.set(d.x, 0.07, d.z); level.add(mark);
  });
  return () => {
    const t = performance.now() / 1000, on = Math.sin(t * 3.8) > -0.6;
    for (const e of doors) e.visible = on;
    ghosts.forEach((g, i) => { g.position.y = 0.4 + Math.sin(t * 2 + i) * 0.4; });
  };
}

const polar = (deg, r) => ({ x: Math.sin(deg * Math.PI / 180) * r, z: Math.cos(deg * Math.PI / 180) * r });
const nearDoor = (x, z, gap) => PARK.tunnels.some(d => Math.hypot(d.x - x, d.z - z) < gap);
// sahanın çevresi: ışık direkleri arasında ampul zincirleri (sahanın üstüne zincir yok: kamerayı kapatıyordu)
function buildLights(level, bulbs) {
  const tops = [];
  for (let i = 0; i < 24; i++) {
    const p = polar(i * 15 + 7.5, R + 3.2);
    if (nearDoor(p.x, p.z, 9)) { tops.push(null); continue; }
    tops.push(lightPole(level, p.x, p.z, 7.5, i % 2 ? 0xff4d5e : 0x2f8cff));
  }
  tops.forEach((a, i) => { const b = tops[(i + 1) % tops.length]; if (a && b) stringLights(level, bulbs, a, b, 1.3, 1.7, BULBS, i); });
}
// parkın dışı: dönme dolap, hız treni, giriş kemeri, çadırlar, uçan balonlar, ağaçlar
function buildSurroundings(level, bulbs) {
  const rnd = seeded(31), animate = [];
  const fw = polar(165, R + 50); animate.push(ferrisWheel(level, fw.x, fw.z, 28));
  const rc = polar(30, R + 62); animate.push(rollerCoaster(level, rc.x, rc.z, 36));
  const gate = polar(300, R + 7); entranceArch(level, bulbs, gate.x, gate.z);
  const tentColors = [[0xff4d5e, 0xffffff], [0x2f8cff, 0xffd23f], [0xb57bff, 0xffffff], [0x35d6b5, 0xff6ad5]];
  for (let i = 0; i < 12; i++) {
    const deg = i * 30 + 12 + rnd() * 6, p = polar(deg, R + 20 + rnd() * 14);
    if (nearDoor(p.x, p.z, 22) || Math.hypot(p.x - fw.x, p.z - fw.z) < 38 || Math.hypot(p.x - rc.x, p.z - rc.z) < 52 || Math.hypot(p.x - gate.x, p.z - gate.z) < 16) continue;
    tent(level, bulbs, p.x, p.z, 4 + rnd() * 2.5, tentColors[i % tentColors.length]);
  }
  animate.push(floatingBalloons(level, rnd, 26, R + 15, R + 120));
  const trunk = toon(0x7a5434), leaves = [toon(0x3f9a46), toon(0x2f8a4a), toon(0x4fa83f)];
  for (let i = 0; i < 70; i++) {
    const a = rnd() * TAU, r = R + 45 + rnd() * 120, s = 0.9 + rnd() * 1.1;
    const x = Math.sin(a) * r, z = Math.cos(a) * r;
    if (Math.hypot(x - fw.x, z - fw.z) < 34 || Math.hypot(x - rc.x, z - rc.z) < 55) continue;
    const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(s);
    g.add(mesh(new THREE.CylinderGeometry(0.5, 0.7, 3, 8).translate(0, 1.5, 0), trunk, false));
    const crown = mesh(new THREE.SphereGeometry(2.6, 12, 8), leaves[i % 3]);
    crown.position.y = 4.6; g.add(crown);
    level.add(g);
  }
  return time => { for (const run of animate) run(time); };
}

// kamerayla takip edilen araç arasına giren uzun engel yarı saydam olur (görüşü kapatmasın)
function createFader(tall) {
  for (const t of tall) {
    t.fade = 0; t.materials = [];
    t.g.traverse(m => {
      if (!m.material) return;
      if (m.material.side === THREE.BackSide) { (t.shells ||= []).push(m); return; }   // dış çizgi kabuğu
      for (const mat of [m.material].flat()) { mat.transparent = true; t.materials.push(mat); }
    });
  }
  return (dt, camera, target) => {
    if (!target) return;
    for (const t of tall) {
      let hit = false;
      for (let k = 0.1; k <= 0.9 && !hit; k += 0.1) {
        const x = camera.position.x + (target.x - camera.position.x) * k, z = camera.position.z + (target.z - camera.position.z) * k;
        hit = !!pushOut(t.o, x, z, 0.8);
      }
      t.fade = THREE.MathUtils.damp(t.fade, hit ? 1 : 0, 10, dt);
      const opacity = 1 - 0.72 * t.fade;
      for (const mat of t.materials) { mat.opacity = opacity; mat.depthWrite = opacity > 0.99; }
      for (const shell of t.shells || []) shell.visible = opacity > 0.9;
    }
  };
}

// araçların üstündeki bombalar: kara top, yanan fitil, kalan saniye; süre azaldıkça hızlı yanıp söner
function createBombs(level) {
  const pool = [0, 1, 2].map(() => {
    const root = new THREE.Group();
    const body = mesh(new THREE.SphereGeometry(0.95, 20, 14), toon(0x2a2d45, { emissive: 0xff2030, emissiveIntensity: 0 }));
    root.add(body);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.3, 10), toon(0x8e9ac4)); cap.position.y = 0.98; root.add(cap);
    const spark = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 6), new THREE.MeshBasicMaterial({ color: 0xffe066 }));
    spark.position.set(0.25, 1.35, 0); root.add(spark);
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    label.scale.set(1.9, 1.9, 1); label.position.y = 2.6; label.renderOrder = 10; root.add(label);
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.4, 3, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xff2f55, transparent: true, opacity: 0.8, depthWrite: false }));
    root.visible = false; ring.visible = false;
    level.add(root); level.add(ring);
    return { root, body, spark, cv, tex, ring, shown: '' };
  });
  return (world, tails) => {
    const bombs = world?.bombs || [];
    const now = performance.now() / 1000;
    pool.forEach((p, i) => {
      const bomb = bombs[i], at = bomb && tails.get(bomb.holder), car = bomb && world.cars[bomb.holder];
      p.root.visible = p.ring.visible = !!at;
      if (!at) return;
      const left = Math.max(0, bomb.explodeAt - world.time);
      const rate = left < 3 ? 9 : left < 6 ? 5 : 2.5;
      const blink = 0.5 + 0.5 * Math.sin(now * TAU * rate);
      p.root.position.set(at.cx, (car.kart.y || 0) + 3.1, at.cz);
      p.root.scale.setScalar(1 + (left < 3 ? 0.25 : 0.1) * blink);
      p.body.material.emissiveIntensity = (left < 6 ? 0.9 : 0.45) * blink;
      p.spark.scale.setScalar(0.7 + 0.6 * Math.random());
      p.ring.position.set(at.cx, 0.08, at.cz);
      p.ring.material.opacity = 0.35 + 0.5 * blink;
      p.ring.scale.setScalar(1 + 0.15 * blink);
      const text = String(Math.ceil(left));
      if (text !== p.shown) {
        p.shown = text;
        const g = p.cv.getContext('2d');
        g.clearRect(0, 0, 128, 128);
        g.font = '900 84px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.lineWidth = 14; g.strokeStyle = '#1b1f3a'; g.strokeText(text, 64, 68);
        g.fillStyle = left < 4 ? '#ff3b5c' : '#ffffff'; g.fillText(text, 64, 68);
        p.tex.needsUpdate = true;
      }
    });
  };
}

export function buildBombPark(level) {
  buildFloor(level);
  buildFence(level);
  const bulbs = createBulbs(level), tall = [];
  const hub = PARK.obstacles.find(o => o.kind === 'carousel'), carousel = buildCarousel(level, hub);
  tall.push({ o: hub, g: carousel.base }, { o: { ...hub, r: PARK.carousel.to + 1 }, g: carousel.spin });
  buildBumper(level, bulbs);
  buildStalls(level, tall, bulbs);
  buildPosts(level, tall);
  buildRamps(level);
  const pads = buildPads(level), spinner = buildSpinner(level, bulbs), tunnels = buildTunnels(level, bulbs);
  buildLights(level, bulbs);
  const scenery = buildSurroundings(level, bulbs);
  bulbs.finish();
  const fade = createFader(tall);
  const bombs = createBombs(level);
  return {
    update(dt, camera, target) {
      const t = performance.now() / 1000;
      pads(dt); tunnels(); fade(dt, camera, target); bulbs.update(t); carousel.glow(t); scenery(t);
    },
    // tur saatiyle dönen parçalar (İz Arenası'nda bu çağrı duvarı daraltır)
    shrink(time) { const t = Math.max(0, time); carousel.turn(t); spinner(t); },
    bombs,
  };
}
