// Araç modelleri (kodla üretilen yuvarlak hatlı oyuncak araçlar). Yalnızca görünüm.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toon, bake } from './toon.js';

// Model ölçüleri: flame (egzoz alevi), engine (duman), spark (drift kıvılcımı), wheelRadius,
// cam (takip mesafesi/yüksekliği/bakış yüksekliği), roll (kayarken dışa yatma), lean (virajda içe yatma)
export const MODEL_SPECS = {
  car:   { flameX: [0.26, -0.26], flameY: 0.72, flameZ: -1.75, engine: [1.0, -1.3], sparks: [[0.98, -1.45], [-0.98, -1.45]], tracks: [[0.98, -0.95], [-0.98, -0.95]], tireWidth: 0.44, wheelRadius: 0.32, tagY: 2.7, camDist: 7, camHeight: 3.1, lookY: 1.2, roll: 0.35, lean: 0 },
  moto:  { flameX: [0.27], flameY: 0.62, flameZ: -1.5, engine: [0.9, -0.8], sparks: [[0, -1.35]], tracks: [[0, -1.05]], tireWidth: 0.3, wheelRadius: 0.45, tagY: 3, camDist: 6.2, camHeight: 2.8, lookY: 1.2, roll: 0, lean: 0.9 },
  truck: { flameX: [0.75, -0.75], flameY: 0.7, flameZ: -2.75, engine: [2.1, 1.6], sparks: [[1.35, -2.1], [-1.35, -2.1]], tracks: [[1.3, -1.85], [-1.3, -1.85]], tireWidth: 0.5, wheelRadius: 0.5, tagY: 4.4, camDist: 9, camHeight: 4.6, lookY: 2.3, roll: 0.18, lean: 0 },
};

const DARK = 0x2b3050, GREY = 0xaab3c9, CHROME = 0xe6ecfa, SUIT = 0xffffff, GLASS = 0x8fe3ff,
  TIRE = 0x23263a, LAMP = 0xfff2a8, STOP = 0xff3b30, YELLOW = 0xffd23f;
const UP = new THREE.Vector3(0, 1, 0);

// bir gövdeye parça ekleyen yardımcılar
function partsFor(parent) {
  const add = (geometry, color, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geometry, toon(color));
    m.position.set(x, y, z); parent.add(m); return m;
  };
  return {
    // yuvarlatılmış kutu
    block: (w, h, d, x, y, z, color, radius = 0.12) =>
      add(new RoundedBoxGeometry(w, h, d, Math.min(w, h, d) < 0.25 ? 1 : 2, Math.min(radius, w / 2, h / 2, d / 2) * 0.98), color, x, y, z),
    // küre / elipsoit (w, h, d tam ölçüler)
    ball: (w, h, d, x, y, z, color) => add(new THREE.SphereGeometry(0.5, 14, 9).scale(w, h, d), color, x, y, z),
    // iki nokta arasında yuvarlak uçlu çubuk
    limb: (a, b, radius, color) => {
      const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b), dir = to.clone().sub(from);
      const m = add(new THREE.CapsuleGeometry(radius, dir.length(), 2, 8), color);
      m.position.copy(from).addScaledVector(dir, 0.5);
      m.quaternion.setFromUnitVectors(UP, dir.normalize());
      return m;
    },
    // düz kapaklı silindir (varil)
    can: (radius, height, x, y, z, color) => add(new THREE.CylinderGeometry(radius, radius, height, 18), color, x, y, z),
    ring: (radius, tube, x, y, z, color, tilt = 0) => {
      const m = add(new THREE.TorusGeometry(radius, tube, 6, 16), color, x, y, z);
      m.rotation.x = tilt; return m;
    },
  };
}

function helmet(p, x, y, z, color) {
  p.ball(0.72, 0.68, 0.72, x, y, z, color);
  p.block(0.52, 0.22, 0.2, x, y - 0.01, z + 0.29, DARK, 0.1);   // vizör
  p.block(0.14, 0.1, 0.5, x, y + 0.31, z - 0.03, SUIT, 0.05);   // tepe şeridi
}

// yuvarlak omuzlu lastik + jant; x ekseninde döner
function tireGeometry(radius, width) {
  const h = width / 2, edge = Math.min(0.13, h * 0.7, radius * 0.4);
  const points = [[0.001, -h], [radius - edge, -h], [radius - edge * 0.3, -h + edge * 0.3], [radius, -h + edge],
    [radius, h - edge], [radius - edge * 0.3, h - edge * 0.3], [radius - edge, h], [0.001, h]];
  return new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), 18).rotateZ(-Math.PI / 2);
}

function buildWheel(width, diameter, hubSides) {
  const r = diameter / 2, group = new THREE.Group();
  const add = (geometry, color, x = 0) => { const m = new THREE.Mesh(geometry, toon(color)); m.position.x = x; group.add(m); return m; };
  add(tireGeometry(r, width), TIRE);
  for (const side of hubSides) {
    add(new THREE.CylinderGeometry(r * 0.56, r * 0.56, 0.1, 18).rotateZ(Math.PI / 2), CHROME, side * (width / 2));
    // kollar dönüşü görünür kılar
    for (const a of [0, Math.PI / 2]) {
      add(new THREE.BoxGeometry(0.04, r * 0.9, r * 0.17), DARK, side * (width / 2 + 0.06)).rotation.x = a;
    }
    add(new THREE.CylinderGeometry(r * 0.16, r * 0.16, 0.1, 12).rotateZ(Math.PI / 2), YELLOW, side * (width / 2 + 0.08));
  }
  return bake([...group.children], 0.035);
}

function buildCar(p, main, helmetColor, wheel, root) {
  p.block(1.55, 0.32, 2.7, 0, 0.45, 0, main, 0.16);              // şasi
  p.ball(1.25, 0.55, 1.5, 0, 0.48, 1.35, main);                  // burun
  p.block(0.22, 0.08, 0.75, 0, 0.75, 1.35, SUIT, 0.04);          // burun şeridi
  p.limb([-0.8, 0.36, 2.05], [0.8, 0.36, 2.05], 0.15, DARK);     // ön tampon
  for (const s of [1, -1]) {
    p.block(0.46, 0.42, 1.35, s * 0.8, 0.5, -0.05, YELLOW, 0.2); // yan kasalar
    p.ball(0.22, 0.22, 0.2, s * 0.38, 0.6, 1.98, LAMP);          // farlar
    p.limb([s * 0.55, 0.65, -1.3], [s * 0.65, 1.15, -1.45], 0.07, DARK); // kanat ayakları
    p.block(0.14, 0.34, 0.6, s * 0.95, 1.22, -1.47, DARK, 0.07); // kanat uçları
    p.limb([s * 0.26, 0.72, -1.3], [s * 0.26, 0.72, -1.66], 0.1, CHROME); // egzozlar
    p.limb([s * 0.34, 1.2, -0.38], [s * 0.22, 1.05, 0.27], 0.1, SUIT);    // kollar
    p.ball(0.2, 0.2, 0.2, s * 0.22, 1.05, 0.3, DARK);            // eldivenler
  }
  p.block(1.8, 0.12, 0.5, 0, 1.2, -1.47, main, 0.06);            // arka kanat
  p.block(0.95, 0.75, 0.32, 0, 0.92, -0.78, DARK, 0.15);         // koltuk
  p.block(0.66, 0.68, 0.46, 0, 0.98, -0.42, SUIT, 0.22);         // sürücü gövde
  p.block(0.69, 0.16, 0.49, 0, 0.98, -0.42, main, 0.06);         // forma şeridi
  helmet(p, 0, 1.6, -0.38, helmetColor);
  p.ring(0.24, 0.055, 0, 1.02, 0.38, DARK, -0.45);               // direksiyon
  p.limb([0, 0.55, 0.65], [0, 1.0, 0.39], 0.05, DARK);
  p.block(0.85, 0.42, 0.52, 0, 0.74, -1.12, GREY, 0.14);         // motor
  for (const [x, z, front] of [[0.98, 1.05, true], [-0.98, 1.05, true], [0.98, -0.95, false], [-0.98, -0.95, false]]) {
    wheel(root, x, front ? 0.32 : 0.38, z, front ? 0.38 : 0.5, front ? 0.64 : 0.76, front, [Math.sign(x)]);
  }
}

function buildMoto(p, main, helmetColor, wheel, body) {
  p.limb([0, 0.72, -0.7], [0, 0.72, 0.65], 0.2, main);           // şasi
  p.ball(0.62, 0.5, 0.9, 0, 0.98, 0.22, main);                   // depo
  p.ball(0.62, 0.62, 0.55, 0, 1.05, 0.82, main);                 // ön kaporta
  p.ball(0.3, 0.26, 0.2, 0, 1.08, 1.08, LAMP);                   // far
  p.block(0.44, 0.2, 0.85, 0, 0.94, -0.52, DARK, 0.1);           // sele
  p.ball(0.46, 0.34, 0.72, 0, 1.02, -1.05, main);                // kuyruk
  p.ball(0.2, 0.14, 0.12, 0, 1.02, -1.41, STOP);
  p.block(0.52, 0.42, 0.62, 0, 0.52, 0.08, GREY, 0.14);          // motor
  p.limb([0.27, 0.55, -0.25], [0.27, 0.62, -1.38], 0.11, CHROME); // egzoz
  p.block(0.42, 0.14, 0.62, 0, 0.99, 1.25, main, 0.07);          // ön çamurluk
  p.limb([-0.5, 1.34, 0.68], [0.5, 1.34, 0.68], 0.055, DARK);    // gidon
  p.limb([0, 1.4, -0.4], [0, 1.64, -0.1], 0.26, SUIT);           // sürücü gövde
  p.limb([0, 1.18, -0.5], [0, 1.28, -0.44], 0.25, DARK);         // kalça
  for (const s of [1, -1]) {
    p.limb([s * 0.21, 0.45, 1.2], [s * 0.2, 1.3, 0.72], 0.06, CHROME);   // ön çatal
    p.limb([s * 0.23, 0.45, -1.05], [s * 0.2, 0.65, -0.35], 0.065, DARK); // arka kol
    p.limb([s * 0.27, 1.65, -0.08], [s * 0.42, 1.43, 0.3], 0.095, SUIT);  // üst kol
    p.limb([s * 0.42, 1.43, 0.3], [s * 0.44, 1.35, 0.65], 0.08, main);    // alt kol
    p.limb([s * 0.2, 1.12, -0.42], [s * 0.4, 0.98, 0.12], 0.12, DARK);    // uyluk
    p.limb([s * 0.4, 0.98, 0.12], [s * 0.38, 0.55, -0.12], 0.1, DARK);    // baldır
    p.ball(0.24, 0.18, 0.36, s * 0.38, 0.5, -0.04, main);                 // bot
  }
  helmet(p, 0, 2.02, 0.06, helmetColor);
  wheel(body, 0, 0.45, 1.2, 0.3, 0.9, true, [1, -1]);   // tekerlekler gövdeyle birlikte yatar
  wheel(body, 0, 0.45, -1.05, 0.38, 0.9, false, [1, -1]);
}

function buildTruck(p, main, helmetColor, wheel, root) {
  p.block(2.2, 0.4, 5.0, 0, 0.75, 0, DARK, 0.15);                // şasi
  p.block(2.5, 1.5, 1.75, 0, 1.65, 1.43, main, 0.42);            // kabin
  p.block(2.05, 0.6, 0.14, 0, 1.9, 2.27, GLASS, 0.07);           // ön cam
  p.block(1.7, 0.45, 0.12, 0, 1.95, 0.57, GLASS, 0.06);          // arka cam
  p.block(1.5, 0.34, 0.12, 0, 1.22, 2.29, DARK, 0.06);           // ızgara
  p.limb([-1.15, 0.8, 2.55], [1.15, 0.8, 2.55], 0.2, CHROME);    // ön tampon
  p.block(0.7, 0.14, 0.6, 0, 2.43, 1.4, DARK, 0.06);             // tepe lambası tabanı
  p.ball(0.62, 0.5, 0.55, 0, 2.55, 1.4, helmetColor);            // tepe lambası (kendi aracını ayırt etmek için)
  p.block(2.3, 0.22, 3.0, 0, 1.05, -0.97, main, 0.08);           // kasa tabanı
  p.block(2.5, 0.55, 0.22, 0, 1.35, -2.43, main, 0.1);           // arka kapak
  p.block(1.5, 0.14, 0.06, 0, 1.35, -2.56, SUIT, 0.03);          // kapak şeridi
  for (const s of [1, -1]) {
    p.block(0.22, 0.55, 3.0, s * 1.14, 1.35, -0.97, main, 0.1);  // kasa kenarları
    p.limb([s * 1.14, 1.66, -2.3], [s * 1.14, 1.66, 0.3], 0.07, CHROME);
    p.block(0.12, 0.55, 0.75, s * 1.22, 1.9, 1.55, GLASS, 0.06); // yan camlar
    p.ball(0.4, 0.34, 0.2, s * 0.9, 1.22, 2.29, LAMP);           // farlar
    p.limb([s * 1.1, 1.2, 0.45], [s * 1.1, 2.4, 0.45], 0.13, CHROME);  // egzoz boruları
    p.ball(0.34, 0.1, 0.34, s * 1.1, 2.55, 0.45, DARK);
    p.block(0.32, 0.24, 0.14, s * 0.85, 0.78, -2.52, STOP, 0.07); // stop lambaları
    p.block(0.55, 0.16, 1.25, s * 1.25, 1.1, 1.6, DARK, 0.08);   // çamurluklar
    p.block(0.55, 0.16, 2.35, s * 1.25, 1.1, -1.28, DARK, 0.08);
  }
  // kasadaki yük: iki varil ve bir sandık
  for (const [x, z, color] of [[-0.52, -1.7, YELLOW], [0.52, -1.7, GREY]]) {
    p.can(0.38, 0.66, x, 1.49, z, color);
    p.ring(0.39, 0.05, x, 1.66, z, DARK, Math.PI / 2);
    p.can(0.1, 0.1, x + 0.15, 1.84, z, DARK);
  }
  p.block(1.2, 0.5, 0.85, 0, 1.42, -0.4, 0xd89455, 0.07);
  p.block(1.24, 0.12, 0.2, 0, 1.45, -0.4, 0xa86a35, 0.05);
  for (const [z, front] of [[1.6, true], [-0.7, false], [-1.85, false]]) {
    for (const side of [1, -1]) wheel(root, side * 1.3, 0.5, z, 0.52, 1.02, front, [side]);
  }
}

export function buildKart(mainColor, helmetColor, type) {
  const spec = MODEL_SPECS[type] || MODEL_SPECS.car;
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const wheels = [], steerPivots = [];
  // hubSides: jant kapağının baktığı yönler
  const wheel = (parent, x, y, z, width, diameter, front, hubSides) => {
    const pivot = new THREE.Group(); pivot.position.set(x, y, z); parent.add(pivot);
    const w = buildWheel(width, diameter, hubSides); pivot.add(w);
    wheels.push(w); if (front) steerPivots.push(pivot);
  };

  const shell = new THREE.Group();
  if (type === 'moto') buildMoto(partsFor(shell), mainColor, helmetColor, wheel, body);
  else if (type === 'truck') buildTruck(partsFor(shell), mainColor, helmetColor, wheel, root);
  else buildCar(partsFor(shell), mainColor, helmetColor, wheel, root);
  body.add(bake([...shell.children])); // gövde tek çizim

  // turbo alevi
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xff8a1f, transparent: true, opacity: 0.72, depthWrite: false });
  // damla biçimli alev, içinde açık renk çekirdek
  const flameShape = new THREE.LatheGeometry([[0.001, -0.5], [0.13, -0.42], [0.21, -0.24], [0.17, 0], [0.08, 0.28], [0.001, 0.5]]
    .map(([r, y]) => new THREE.Vector2(r, y)), 10);
  const coreMat = new THREE.MeshBasicMaterial({ color: 0xfff6d0 });
  const flames = spec.flameX.map(x => {
    const f = new THREE.Mesh(flameShape, flameMat);
    const core = new THREE.Mesh(flameShape, coreMat);
    core.scale.set(0.55, 0.6, 0.55); core.position.y = -0.18;
    f.add(core);
    f.rotation.x = -Math.PI / 2; // uç geriye
    f.position.set(x, spec.flameY, spec.flameZ);
    body.add(f); return f;
  });
  // drift kıvılcımları
  const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.95 });
  const sparks = spec.sparks.map(([x, z]) => {
    const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.22), sparkMat);
    m.position.set(x, 0.15, z);
    root.add(m); return m;
  });
  return { root, body, wheels, steerPivots, flames, flameMat, sparks, sparkMat, spec };
}
