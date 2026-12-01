// Çöl Kasabası: ahşap kasaba, istasyon, su kulesi, kanyon kayaları, kaktüsler ve ufuktaki düz tepeli kayalar.
// Yalnızca görünüm; her şey duvarların dışında durur.
import * as THREE from 'three';

const TAU = Math.PI * 2;
const DARK = 0x3a2338, WOOD = 0xa85a30, PALE = 0xffe2b0, GLASS = 0xfff0a0, RED = 0xd6452f, TEAL = 0x2f9c95, MUSTARD = 0xffc23f;
const ROCKS = [0xc4553a, 0xde7242, 0xa8432f, 0xe8915a];   // kızıl kaya katmanları
const RAIL_X = 60;                                         // tren raylarına ayrılan hiza

const SHOPS = [
  ['SALOON', RED], ['BAKKAL', TEAL], ['ŞERİF', MUSTARD], ['BANKA', 0x8a5cb8],
  ['OTEL', 0x3f7fd0], ['NALBANT', 0xc86a2e], ['BERBER', 0xe0607a], ['POSTA', 0x4f9a5a],
];

function signBoard(text, width, height) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = Math.round(512 * height / width);
  const g = cv.getContext('2d');
  g.fillStyle = '#ffe2b0'; g.fillRect(0, 0, cv.width, cv.height);
  g.lineWidth = 14; g.strokeStyle = '#3a2338'; g.strokeRect(0, 0, cv.width, cv.height);
  g.font = `900 ${Math.round(cv.height * 0.62)}px system-ui, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#3a2338';
  g.fillText(text, cv.width / 2, cv.height / 2 + 4, cv.width - 40);
  const texture = new THREE.CanvasTexture(cv); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
  return new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: texture }));
}

// kasaba ve kanyon: pist boyunca yerleşenler (süslerden önce kurulur, kapladıkları yeri ayırır)
export function buildDesertTown(tools) {
  const { scene, track, part, box, cylinder, bake, rnd, pick, beside, clearance, free, taken, steps, crowd, scatter } = tools;
  const WD = track.wallDist, n = track.n;
  for (let z = -230; z <= 230; z += 6) taken.push({ x: RAIL_X, z, r: 7 });

  // yerel +z piste bakacak biçimde bir grubu yola yerleştirir
  const stand = (i, side, offset, parts, extras = []) => {
    const p = beside(i, side * offset), group = new THREE.Group();
    group.position.set(p.x, 0, p.z);
    group.rotation.y = Math.atan2(-track.nx[i] * side, -track.nz[i] * side);
    group.add(bake(parts, 0.08), ...extras);
    scene.add(group); group.updateMatrixWorld();
    return group;
  };
  // verilen yarıçap pistin dışında ve boş mu
  const fits = (i, side, offset, radius) => {
    const p = beside(i, side * offset);
    return clearance(p.x, p.z) > radius * 0.55 && free(p.x, p.z, radius * 0.8);
  };
  const claim = (i, side, offset, r) => taken.push({ ...beside(i, side * offset), r });
  const at = new THREE.Vector3();
  const folk = (group, x, y, z) => {
    group.localToWorld(at.set(x, y, z));
    crowd.push({ x: at.x, y: at.y, z: at.z, color: pick([RED, TEAL, MUSTARD, 0x3f7fd0]), phase: rnd() * TAU });
  };

  // pist üzerinde verilen noktaya en yakın yer
  const near = (x, z) => track.query(x, z).idx;

  /* ---- istasyon ve su kulesi: ilk geçidin yanında ---- */
  {
    const i = near(36, -120), side = -Math.sign(track.nz[i]) || 1, offset = WD + 8;   // güney (dış) taraf
    const parts = [
      box(18, 0.6, 9, 0, 0.3, 0, WOOD), box(13, 5, 5, 0, 3.1, -1.4, PALE), box(15, 0.5, 8.6, 0, 5.9, 0, RED, 0.2),
      box(2, 3, 0.2, 0, 2.1, 1.15, DARK), box(2.2, 1.6, 0.2, -4, 3.2, 1.15, GLASS), box(2.2, 1.6, 0.2, 4, 3.2, 1.15, GLASS),
      ...[-7, -2.4, 2.4, 7].map(x => box(0.35, 5.2, 0.35, x, 3.1, 3.7, DARK)),
    ];
    const sign = signBoard('İSTASYON', 9, 1.7); sign.position.set(0, 7.1, 4.2);
    const group = stand(i, side, offset, parts, [sign]);
    for (const x of [-5.5, -4.2, 3.4, 5.8]) folk(group, x, 0.6, 2.4);
    claim(i, side, offset, 11);

    const j = near(34, -120), tower = WD + 9;
    const legs = [];
    for (const x of [-2.4, 2.4]) for (const z of [-2.4, 2.4]) legs.push(cylinder(0.28, 0.36, 9, x, 4.5, z, DARK, 8));
    legs.push(box(6, 0.4, 6, 0, 9, 0, WOOD), cylinder(3.4, 3.2, 5, 0, 11.7, 0, WOOD, 14),
      ...[10, 11.7, 13.4].map(y => cylinder(3.48, 3.48, 0.3, 0, y, 0, DARK, 14)),
      part(new THREE.ConeGeometry(4.1, 2.6, 14), RED, 0, 15.5, 0), box(5.4, 0.25, 0.25, 0, 4.6, 2.4, DARK), box(5.4, 0.25, 0.25, 0, 4.6, -2.4, DARK));
    stand(j, -side, tower, legs);
    claim(j, -side, tower, 6);
  }

  /* ---- kasaba caddesi: iki yanda sahte cepheli ahşap dükkânlar ---- */
  {
    let shop = 0;
    for (let i = 0; i < n; i += steps(15)) {
      if (track.pz[i] > -112 || track.px[i] < -130 || track.px[i] > 44) continue;
      for (const side of [1, -1]) {
        const offset = WD + 6.5;
        if (!fits(i, side, offset, 7)) continue;
        const [name, color] = SHOPS[shop++ % SHOPS.length];
        const tall = 5 + (shop % 3) * 0.9, front = tall + 2.4;
        const parts = [
          box(11, tall, 6, 0, tall / 2, -0.6, color, 0.2), box(11.6, front - tall + 1, 0.6, 0, tall + (front - tall) / 2 - 0.5, 2.5, color, 0.2),
          box(12, 0.45, 0.9, 0, front, 2.5, PALE), box(11.4, 0.4, 3.2, 0, 3.7, 3.9, WOOD), box(11.4, 0.35, 3, 0, 0.18, 3.8, WOOD),
          ...[-5.3, -1.8, 1.8, 5.3].map(x => box(0.3, 3.6, 0.3, x, 1.9, 5.2, DARK)),
          box(1.9, 2.8, 0.2, 0, 1.6, 2.45, DARK), box(2.3, 1.7, 0.2, -3.4, 2.1, 2.45, GLASS), box(2.3, 1.7, 0.2, 3.4, 2.1, 2.45, GLASS),
        ];
        const sign = signBoard(name, 8, 1.7); sign.position.set(0, tall + 0.7, 2.86);
        const group = stand(i, side, offset, parts, [sign]);
        for (const x of [-3.6, 3.2]) if (rnd() < 0.65) folk(group, x, 0.35, 4.2);
        claim(i, side, offset, 7);
      }
    }
  }

  /* ---- kanyon: virajların iki yanında yüksek kızıl kayalar ---- */
  {
    const variants = [[], [], []];
    for (let i = 0; i < n; i += steps(6)) {
      if (track.px[i] < 84 || track.pz[i] < -88 || track.pz[i] > 92) continue;
      for (const side of [1, -1]) for (const [extra, size] of [[4.5, 1], [13, 1.5]]) {
        const s = size * (0.75 + rnd() * 0.5), p = beside(i, side * (WD + extra + rnd() * 3), (rnd() - 0.5) * 3);
        if (clearance(p.x, p.z) < 3.2 * s + 0.6 || !free(p.x, p.z, 0.5)) continue;
        variants[Math.floor(rnd() * variants.length)].push({ x: p.x, z: p.z, s, turn: rnd() * TAU, tall: 0.7 + rnd() * 0.8 });
        taken.push({ x: p.x, z: p.z, r: 2.5 * s });
      }
    }
    variants.forEach((places, v) => {
      if (!places.length) return;
      // üst üste daralan katmanlar
      let y = 0;
      const layers = [[3.2, 3.4], [2.7, 2.6], [2.9, 1.2], [2.1, 2.4]].map(([radius, height], k) => {
        const m = cylinder(radius * 0.88, radius, height, (k % 2 ? 0.25 : -0.2) * v, y + height / 2, 0, ROCKS[(k + v) % ROCKS.length], 7);
        m.rotation.y = k * 0.5; y += height; return m;
      });
      scatter(layers, places, { thickness: 0.09 });
    });
  }
}

// açık arazi: kaktüsler, kuru çalılar, kayalar
export function plantDesert({ part, cylinder, scatter, places, tall }) {
  const limb = (r, h, x, y, color) => [cylinder(r, r, h, x, y, 0, color, 9), part(new THREE.SphereGeometry(r, 9, 6), color, x, y + h / 2, 0)];
  const arm = (side, y, color) => {
    const across = part(new THREE.CylinderGeometry(0.34, 0.34, 1.3, 9).rotateZ(Math.PI / 2), color, side * 0.95, y, 0);
    return [across, part(new THREE.SphereGeometry(0.36, 9, 6), color, side * 1.55, y, 0), ...limb(0.34, 1.7, side * 1.55, y + 0.85, color)];
  };
  // dev kaktüsler
  for (const green of [0x2f9c62, 0x4fb05a]) {
    scatter([...limb(0.6, 5, 0, 2.5, green), ...arm(1, 2.2, green), ...arm(-1, 3.2, green)], places(34, 3.5, 260, [0.8, 1.5], tall), { thickness: 0.08 });
  }
  // fıçı kaktüsü, tepesinde çiçek
  scatter([part(new THREE.SphereGeometry(0.75, 10, 8).scale(1, 1.1, 1), 0x3da060, 0, 0.7, 0), part(new THREE.SphereGeometry(0.24, 8, 6), 0xff6fa0, 0, 1.55, 0)],
    places(60, 2.5, 60, [0.6, 1.2]), { thickness: 0.06, shadow: false });
  // kuru çalılar
  scatter([[0, 0.45, 0, 0.65], [0.6, 0.3, 0.2, 0.42], [-0.55, 0.32, -0.15, 0.46]].map(([x, y, z, r]) => part(new THREE.IcosahedronGeometry(r, 0), 0xa8793a, x, y, z)),
    places(100, 2.2, 80, [0.5, 1.2]), { thickness: 0.05, shadow: false });
  // kaya öbekleri
  scatter([part(new THREE.DodecahedronGeometry(1.3, 0).scale(1.2, 0.75, 1), ROCKS[0], 0, 0.6, 0), part(new THREE.DodecahedronGeometry(0.7, 0), ROCKS[2], 1.5, 0.35, 0.4)],
    places(70, 3, 120, [0.5, 1.7]), { thickness: 0.06 });
}

// ufuk: düz tepeli kayalar ve batan güneş
export function buildMesas({ scene, toon, rnd, cx, cz, reach }) {
  const shape = new THREE.CylinderGeometry(0.78, 1, 1, 9).translate(0, 0.5, 0);
  const materials = [0xb8503e, 0xcc6a4a, 0x94405a].map(c => toon(c)), caps = toon(0xe8915a);
  const COUNT = 20;
  for (let i = 0; i < COUNT; i++) {
    const a = (i + rnd() * 0.6) / COUNT * TAU, far = i % 2, r = 18 + rnd() * 30 + far * 18;
    const d = reach + 110 + far * 130 + rnd() * 50, h = 22 + rnd() * 30 + far * 18;
    const x = cx + Math.sin(a) * d, z = cz + Math.cos(a) * d;
    const rock = new THREE.Mesh(shape, materials[i % materials.length]);
    rock.position.set(x, -1, z); rock.scale.set(r, h, r * (0.6 + rnd() * 0.4)); rock.rotation.y = rnd() * TAU;
    const top = new THREE.Mesh(shape, caps);
    top.position.set(x, h - 1, z); top.scale.set(r * 0.66, h * 0.22, rock.scale.z * 0.66); top.rotation.y = rock.rotation.y;
    scene.add(rock, top);
  }
  // güneş: start düzlüğünün karşısında, ufka yakın
  const glow = (radius, color, opacity, back) => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(radius, 32), new THREE.MeshBasicMaterial({ color, fog: false, transparent: opacity < 1, opacity }));
    m.position.set(cx + reach + 330 + back, 52, cz - 90); m.rotation.y = -Math.PI / 2;
    scene.add(m);
  };
  glow(34, 0xffe08a, 1, 0); glow(50, 0xffb05a, 0.4, 1);
}
