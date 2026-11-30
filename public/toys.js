// Oyuncak Odası: harfli küpler, boya kalemleri, toplar, peluş ayılar, oda duvarları ve dev masalar. Yalnızca görünüm.
import * as THREE from 'three';
import { dominoAt, goTime, TRAPS } from '/shared/sim.js';
import { toon, bake } from './toon.js';

const TAU = Math.PI * 2;
const RED = 0xff4d5e, BLUE = 0x2f8cff, YELLOW = 0xffd23f, GREEN = 0x3fcf6e, PURPLE = 0x9a6bff, ORANGE = 0xff8a1f;
const WHITE = 0xfff6ea, DARK = 0x2b2438, WOOD = 0xc8925a, WOOD_DARK = 0x9a6638;

// araçlar scenery.js'ten gelir: part/cylinder parça üretir, scatter çok kopya yerleştirir, places boş yer seçer
export function plantToys({ part, cylinder, scatter, places, tall }) {
  const box = (w, h, d, x, y, z, color) => part(new THREE.BoxGeometry(w, h, d), color, x, y, z);
  const ball = (r, x, y, z, color, detail = 2) => part(new THREE.IcosahedronGeometry(r, detail), color, x, y, z);
  // oyun küpleri: kenar çıtalı, ön yüzünde şekil
  for (const [base, mark] of [[RED, YELLOW], [BLUE, WHITE], [GREEN, RED], [YELLOW, PURPLE]]) {
    scatter([box(3.4, 3.4, 3.4, 0, 1.7, 0, base), box(2.4, 2.4, 3.55, 0, 1.7, 0, WHITE), box(3.55, 2.4, 2.4, 0, 1.7, 0, WHITE),
      part(new THREE.CylinderGeometry(0.75, 0.75, 3.7, 3).rotateX(Math.PI / 2), mark, 0, 1.7, 0),
      part(new THREE.TorusGeometry(0.65, 0.22, 8, 18).rotateY(Math.PI / 2), mark, 1.82, 1.7, 0)],
      places(18, 3, 150, [0.8, 1.7]), { thickness: 0.09 });
  }
  // dik duran boya kalemleri
  for (const color of [RED, BLUE, GREEN, ORANGE, PURPLE]) {
    scatter([cylinder(0.65, 0.65, 6.4, 0, 3.2, 0, color, 6), cylinder(0.68, 0.68, 0.5, 0, 1.2, 0, DARK, 6),
      part(new THREE.ConeGeometry(0.65, 1.5, 6), 0xf0c993, 0, 7.15, 0), part(new THREE.ConeGeometry(0.24, 0.55, 6), color, 0, 7.68, 0)],
      places(14, 3.5, 200, [0.8, 1.6], tall), { thickness: 0.07 });
  }
  // zıpzıp toplar
  for (const [color, band] of [[RED, WHITE], [BLUE, YELLOW], [PURPLE, GREEN]]) {
    scatter([ball(1.6, 0, 1.6, 0, color), part(new THREE.TorusGeometry(1.55, 0.2, 8, 28).rotateX(Math.PI / 2), band, 0, 1.6, 0),
      part(new THREE.TorusGeometry(1.55, 0.14, 8, 28), band, 0, 1.6, 0)], places(13, 3, 90, [0.6, 1.8]), { thickness: 0.08 });
  }
  // halkalı kule
  scatter([cylinder(2.2, 2.4, 0.5, 0, 0.25, 0, WOOD, 16), cylinder(0.3, 0.3, 5.4, 0, 2.9, 0, WOOD, 10),
    ...[[1.9, RED], [1.65, ORANGE], [1.4, YELLOW], [1.15, GREEN], [0.9, BLUE]].map(([r, color], k) => part(new THREE.TorusGeometry(r, 0.45, 10, 24).rotateX(Math.PI / 2), color, 0, 0.95 + k * 0.86, 0)),
    ball(0.6, 0, 5.8, 0, PURPLE)], places(12, 3.5, 80, [0.8, 1.4]), { thickness: 0.07 });
  // peluş ayılar
  for (const [fur, muzzle] of [[0xb9743f, 0xf2d2a8], [0xe8a6c4, 0xffe3ee]]) {
    scatter([ball(1.7, 0, 1.9, 0, fur), ball(1.25, 0, 4.2, 0.1, fur), ball(0.5, 0.95, 5.2, 0, fur), ball(0.5, -0.95, 5.2, 0, fur),
      ball(0.55, 0, 3.95, 1.1, muzzle), ball(0.17, 0, 4.15, 1.62, DARK, 1), ball(0.14, 0.42, 4.55, 1.2, DARK, 1), ball(0.14, -0.42, 4.55, 1.2, DARK, 1),
      ball(1.05, 0, 1.8, 0.85, muzzle), ball(0.65, 1.55, 2.4, 0.5, fur), ball(0.65, -1.55, 2.4, 0.5, fur), ball(0.8, 1, 0.65, 1.2, fur), ball(0.8, -1, 0.65, 1.2, fur),
      part(new THREE.TorusGeometry(0.95, 0.22, 8, 20).rotateX(Math.PI / 2), RED, 0, 3.25, 0.05)],
      places(8, 3.5, 70, [0.9, 1.7]), { thickness: 0.08 });
  }
  // geçmeli yapı tuğlaları
  for (const color of [RED, BLUE, YELLOW, GREEN]) {
    scatter([box(4.2, 1.5, 2.1, 0, 0.75, 0, color), ...[-1.4, 0, 1.4].flatMap(x => [-0.5, 0.5].map(z => cylinder(0.4, 0.4, 0.4, x, 1.65, z, color, 10)))],
      places(16, 2.5, 55, [0.6, 1.3]), { thickness: 0.06 });
  }
}

// odanın duvarları: duvar kâğıdı, süpürgelik, pencereler ve köşelerde dev mobilyalar
export function buildRoom(scene, cx, cz, reach) {
  const half = reach + 130, H = 150;
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256;
  const g = cv.getContext('2d');
  g.fillStyle = '#ffdf9e'; g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#ffd283'; for (let x = 0; x < 256; x += 64) g.fillRect(x, 0, 32, 256);
  g.fillStyle = '#ff9a7a';
  for (const [x, y] of [[48, 64], [176, 192]]) {
    g.beginPath();
    for (let k = 0; k < 10; k++) { const a = k / 10 * TAU - Math.PI / 2, r = k % 2 ? 9 : 22; g[k ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r, y + Math.sin(a) * r); }
    g.fill();
  }
  const paper = new THREE.CanvasTexture(cv); paper.colorSpace = THREE.SRGBColorSpace; paper.wrapS = paper.wrapT = THREE.RepeatWrapping;
  paper.repeat.set(half * 2 / 60, H / 60);
  const wall = new THREE.MeshBasicMaterial({ map: paper });
  const flat = (w, h, color) => new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color }));
  for (let side = 0; side < 4; side++) {
    const room = new THREE.Group();
    room.position.set(cx, 0, cz); room.rotation.y = side * Math.PI / 2;
    const surface = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, H), wall);
    surface.position.set(0, H / 2, -half); room.add(surface);
    const skirting = flat(half * 2, 7, 0xf6f0e6); skirting.position.set(0, 3.5, -half + 0.5); room.add(skirting);
    // pencere: gökyüzü, bulutlar, beyaz çerçeve ve perdeler
    const x = (side % 2 ? -1 : 1) * half * 0.28;
    const frame = flat(92, 66, 0xffffff); frame.position.set(x, 62, -half + 0.6); room.add(frame);
    const sky = flat(84, 58, 0x7cc8ff); sky.position.set(x, 62, -half + 0.8); room.add(sky);
    for (const [dx, dy, r] of [[-22, 8, 9], [-12, 11, 11], [-2, 7, 8], [20, -10, 7], [28, -8, 9]]) {
      const cloud = new THREE.Mesh(new THREE.CircleGeometry(r, 18), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      cloud.position.set(x + dx, 62 + dy, -half + 0.9 + r * 0.01); room.add(cloud);
    }
    for (const [w, h, dx, dy] of [[3, 58, 0, 0], [84, 3, 0, 0]]) { const bar = flat(w, h, 0xffffff); bar.position.set(x + dx, 62 + dy, -half + 1.2); room.add(bar); }
    for (const s of [-1, 1]) { const curtain = flat(20, 84, side % 2 ? 0x6fb8e8 : 0xff7a8a); curtain.position.set(x + s * 55, 55, -half + 1.4); room.add(curtain); }
    scene.add(room);
  }
  // köşelerde kitaplık ve dev yatak
  const block = (w, h, d, x, y, z, color) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toon(color)); m.position.set(x, y, z); return m; };
  const shelf = [block(70, 4, 18, 0, 2, 0, WOOD_DARK), block(4, 90, 18, -35, 45, 0, WOOD_DARK), block(4, 90, 18, 35, 45, 0, WOOD_DARK)];
  const colors = [RED, BLUE, YELLOW, GREEN, PURPLE, ORANGE];
  for (let row = 0; row < 4; row++) {
    shelf.push(block(70, 2.5, 18, 0, 22 + row * 22, 0, WOOD));
    for (let x = -31, k = row; x < 30; k++) {
      const w = 3.5 + (k * 7 % 4), h = 12 + (k * 5 % 7);
      if (k % 7 !== 3) shelf.push(block(w, h, 13, x + w / 2, 3.5 + row * 22 + h / 2, 0, colors[k % colors.length]));
      x += w + 0.8;
    }
  }
  const bed = [block(80, 14, 130, 0, 17, 0, WHITE), block(84, 7, 134, 0, 7, 0, WOOD), block(82, 6, 92, 0, 26, 18, BLUE),
    block(58, 9, 26, 0, 29, -45, 0xffffff), block(86, 52, 6, 0, 26, -68, WOOD_DARK)];
  for (const [x, z] of [[-38, -62], [38, -62], [-38, 62], [38, 62]]) bed.push(block(7, 12, 7, x, 3, z, WOOD_DARK));
  const bookcase = bake(shelf, 0.4), furniture = bake(bed, 0.5);
  bookcase.position.set(cx - half * 0.72, 0, cz - half + 14);
  furniture.position.set(cx + half - 62, 0, cz + half - 90); furniture.rotation.y = Math.PI;
  bookcase.castShadow = furniture.castShadow = false;
  scene.add(bookcase, furniture);
}

// dev dominolar: kenarda dikilir, sallanır, yolun yarısına devrilir; dönen fonksiyon her karede yarış saatiyle çağrılır
export function buildDominoes(level, track) {
  const D = TRAPS.domino, THICK = 1.5, WIDE = 3.6;
  const list = (track.dominoes || []).map(o => {
    const parts = [new THREE.Mesh(new THREE.BoxGeometry(THICK, D.length, WIDE).translate(0, D.length / 2, 0), toon(0xfff6ea))];
    // iki geniş yüzde ayırıcı çizgi ve noktalar
    for (const face of [-1, 1]) {
      const x = face * (THICK / 2 + 0.03);
      const line = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.25, WIDE * 0.86), toon(DARK)); line.position.set(x, D.length / 2, 0); parts.push(line);
      for (const [y, z] of [[1.4, -0.9], [3.6, 0.9], [2.5, 0], [6.4, -0.9], [8.6, 0.9], [6.4, 0.9], [8.6, -0.9]]) {
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 8).scale(0.25, 1, 1), toon(DARK)); dot.position.set(x, y, z); parts.push(dot);
      }
    }
    // sürücünün gördüğü dar yüzlerde de çizgi ve noktalar: dikilirken de domino olduğu anlaşılsın
    for (const face of [-1, 1]) {
      const z = face * (WIDE / 2 + 0.03);
      const line = new THREE.Mesh(new THREE.BoxGeometry(THICK * 0.86, 0.25, 0.08), toon(DARK)); line.position.set(0, D.length / 2, z); parts.push(line);
      for (const y of [1.4, 2.6, 3.8, 6.4, 8.6]) {
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.4, 12, 8).scale(1, 1, 0.25), toon(DARK)); dot.position.set(0, y, z); parts.push(dot);
      }
    }
    const mesh = bake(parts, 0.1);
    const pivot = new THREE.Group();
    pivot.position.set(o.ax, 0, o.az); pivot.rotation.y = Math.atan2(track.tx[o.i], track.tz[o.i]);
    pivot.add(mesh); level.add(pivot);
    // yerde devrileceği alan
    const length = Math.hypot(o.bx - o.ax, o.bz - o.az) + 0.6;
    const zone = new THREE.Mesh(new THREE.PlaneGeometry(length, WIDE + 0.5).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xff3b4f, transparent: true, opacity: 0.25, depthWrite: false }));
    zone.position.set((o.ax + o.bx) / 2, 0.1, (o.az + o.bz) / 2);
    zone.rotation.y = Math.atan2(-(o.bz - o.az), o.bx - o.ax);
    level.add(zone);
    return { o, mesh, zone };
  });
  return clock => {
    for (const { o, mesh, zone } of list) {
      const p = dominoAt(o, clock - goTime()), warn = p.state === 'warn';
      const wobble = warn ? Math.sin(p.t * 22) * 0.07 * (p.t / D.warn) : 0;
      const angle = p.tilt * Math.PI / 2;
      // yerel +x pist normalinin tersidir: side yönündeki domino merkeze doğru döner
      mesh.rotation.z = -o.side * (angle + wobble);
      mesh.position.y = Math.sin(angle) * THICK / 2;
      zone.material.opacity = warn ? 0.3 + 0.55 * Math.abs(Math.sin(p.t * p.t * 11)) : p.state === 'fall' ? 0.85 : 0.14;
    }
  };
}

// yolu kapatan harfli küp duvarları ve önlerindeki yaylar; dönen fonksiyon yayları her karede hafifçe oynatır
export function buildBarriers(level, track) {
  const pads = [];
  const colors = [RED, BLUE, GREEN, YELLOW, PURPLE, ORANGE];
  const faces = ['A', 'B', 'C', '1', '2', '3'].map((letter, k) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d');
    g.fillStyle = '#fff6ea'; g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#' + colors[(k + 3) % colors.length].toString(16).padStart(6, '0');
    g.font = '900 52px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(letter, 32, 36);
    const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace; return new THREE.MeshBasicMaterial({ map });
  });
  (track.barriers || []).forEach((wall, w) => {
    const dx = wall.bx - wall.ax, dz = wall.bz - wall.az, length = Math.hypot(dx, dz) + wall.radius * 2;
    const count = Math.max(1, Math.round(length / (wall.radius * 2))), size = length / count;
    const ux = dx / Math.hypot(dx, dz), uz = dz / Math.hypot(dx, dz), yaw = Math.atan2(track.tx[wall.i], track.tz[wall.i]);
    const cubes = [];
    for (let k = 0; k < count; k++) {
      const along = -wall.radius + size * (k + 0.5), x = wall.ax + ux * along, z = wall.az + uz * along;
      const cube = new THREE.Mesh(new THREE.BoxGeometry(size - 0.08, 2.5, wall.radius * 2), toon(colors[(k + w * 2) % colors.length]));
      cube.position.set(x, 1.25, z); cube.rotation.y = yaw; cubes.push(cube);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(size * 0.68, 1.7), faces[(k + w) % faces.length]);
      face.position.set(x - track.tx[wall.i] * (wall.radius + 0.06), 1.25, z - track.tz[wall.i] * (wall.radius + 0.06));
      face.rotation.y = yaw + Math.PI; level.add(face);
    }
    level.add(bake(cubes, 0.1));
    // açık tarafı gösteren yer oku
    const arrow = new THREE.Shape();
    [[-0.5, -2], [0.5, -2], [0.5, 0.4], [1.4, 0.4], [0, 2.4], [-1.4, 0.4], [-0.5, 0.4]].forEach(([x, y], k) => arrow[k ? 'lineTo' : 'moveTo'](x, y));
    const mark = new THREE.Mesh(new THREE.ShapeGeometry(arrow).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
    const j = (wall.i - 26 + track.n) % track.n, o = wall.gap * 6.4;
    mark.position.set(track.px[j] + track.nx[j] * o, 0.09, track.pz[j] + track.nz[j] * o); mark.rotation.y = yaw; level.add(mark);
    // yaylar: halka halka tel, üstünde kırmızı-beyaz basma yüzeyi
    for (const p of wall.springs) {
      const r = p.radius;
      const base = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.08, 0.18, 24), toon(0x2b2438));
      base.position.set(p.x, 0.09, p.z); level.add(base);
      const parts = [0.28, 0.54, 0.8].map(y => { const m = new THREE.Mesh(new THREE.TorusGeometry(r * 0.62, 0.14, 8, 22).rotateX(Math.PI / 2), toon(0xc9d4ea)); m.position.y = y; return m; });
      for (const [radius, y, color] of [[r * 0.92, 1.0, RED], [r * 0.62, 1.1, WHITE], [r * 0.32, 1.18, RED]]) {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.16, 24), toon(color)); m.position.y = y; parts.push(m);
      }
      const coil = bake(parts, 0.07); coil.position.set(p.x, 0, p.z); level.add(coil); pads.push(coil);
    }
  });
  let time = 0;
  return dt => { time += dt; pads.forEach((m, k) => { m.scale.y = 0.85 + Math.abs(Math.sin(time * 4 + k)) * 0.25; }); };
}

// yolun üstünden geçen dev masalar: yolda slalom ayakları, duvarların dışında köşe ayakları, yukarıda tabla
export function buildTables(level, track) {
  const HIGH = 12;
  (track.tables || []).forEach((table, t) => {
    const wood = t % 2 ? 0x6fb8e8 : 0xe8776f, trim = t % 2 ? 0x3f86bd : 0xbd4a48;
    const mid = Math.round((table.from + table.to) / 2), length = table.to - table.from;
    const heading = Math.atan2(track.tx[mid], track.tz[mid]), half = track.wallDist + 1.5;
    const top = new THREE.Group();
    top.position.set(track.px[mid], 0, track.pz[mid]); top.rotation.y = heading;
    const block = (w, h, d, x, y, z, color) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toon(color, { emissive: 0x231a14 })); m.position.set(x, y, z); return m; };
    const parts = [block(half * 2 + 2, 1.2, length + 4, 0, HIGH + 0.6, 0, wood)];
    for (const s of [1, -1]) parts.push(block(1, 1.7, length + 4.4, s * (half + 1), HIGH + 0.1, 0, trim), block(half * 2 + 2.2, 1.7, 1, 0, HIGH + 0.1, s * (length / 2 + 2), trim));
    // dış ayaklar
    for (const x of [-half, half]) for (const z of [-length / 2, 0, length / 2]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.85, HIGH, 12), toon(trim)); leg.position.set(x, HIGH / 2, z); parts.push(leg);
    }
    const frame = bake(parts, 0.12); frame.castShadow = false;   // gölgesi yolu karartmasın
    top.add(frame);
    // girişteki yazı
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 64;
    const g = cv.getContext('2d');
    g.fillStyle = '#ffd23f'; g.fillRect(0, 0, 512, 64);
    g.fillStyle = '#2b2438'; g.font = '900 46px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('★ MASA SLALOMU ★', 256, 35);
    const texture = new THREE.CanvasTexture(cv); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(15, 1.9), new THREE.MeshBasicMaterial({ map: texture }));
    sign.position.set(0, HIGH + 0.15, -length / 2 - 2.56); sign.rotation.y = Math.PI; top.add(sign);
    level.add(top);
    // slalom ayakları: çarpışma yarıçapıyla aynı kalınlıkta, altlarında renkli pabuç
    for (const leg of table.legs) {
      const r = leg.radius;
      const piece = (rt, rb, h, y, color) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, 16), toon(color)); m.position.y = y; return m; };
      const post = bake([piece(r, r, 1, 0.5, YELLOW), piece(r * 0.86, r * 0.86, 1.4, 1.7, wood), piece(r * 0.62, r * 0.62, 6.6, 5.7, wood),
        piece(r * 0.84, r * 0.84, 1, 9.5, trim), piece(r * 0.7, r * 0.86, 2, 11, wood)], 0.1);
      post.position.set(leg.x, 0, leg.z); level.add(post);
      const ring = new THREE.Mesh(new THREE.RingGeometry(r * 1.15, r * 1.5, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
      ring.position.set(leg.x, 0.1, leg.z); level.add(ring);
    }
  });
}
