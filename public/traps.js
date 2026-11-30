// Pist tuzaklarının görünümü: devrilmiş şeker kamışları ve karamel göletleri (yerleri pist verisinden).
import * as THREE from 'three';
import { gumballAt, snowballAt, geyserAt, rockAt, goTime, TRAPS } from '/shared/sim.js';
import { toon, bake, addOutline } from './toon.js';

const RIVER = {
  river: [0xff5a14, 0xffd23f], jump: [0x5a2c12, 0x77401f], bridge: [0xd62a68, 0xee4f86] };   // çikolata nehri / çilek sosu

// yolu enine geçen sakız topları; dönen fonksiyon her karede yarış saatiyle çağrılır
export function buildGumballs(level, track) {
  const balls = (track.gumballs || []).map((ball, k) => {
    const r = ball.radius, color = [0x35c8ff, 0xb06bff][k % 2];
    const parts = [new THREE.Mesh(new THREE.SphereGeometry(r, 28, 20), toon(color))];
    // benekler dönüşü görünür kılar
    for (let s = 0; s < 14; s++) {
      const y = 1 - (s + 0.5) / 7, a = s * 2.4, flat = Math.sqrt(1 - y * y);
      const dot = new THREE.Mesh(new THREE.SphereGeometry(r * 0.17, 10, 8), toon(s % 2 ? 0xffffff : 0xffe14a));
      dot.position.set(Math.cos(a) * flat, y, Math.sin(a) * flat).multiplyScalar(r * 0.92);
      parts.push(dot);
    }
    const mesh = bake(parts, 0.1);
    const group = new THREE.Group(); group.rotation.y = Math.atan2(ball.tx, ball.tz); group.add(mesh);
    mesh.position.y = r;
    level.add(group);
    // geçit çizgisi: topun yolu önceden görünsün
    const dash = new THREE.PlaneGeometry(1.7, 1.2).rotateX(-Math.PI / 2), paint = new THREE.MeshBasicMaterial({ color: k % 2 ? 0xd9a8ff : 0x7fe3ff });
    for (let o = -track.roadHalf + 1.2; o < track.roadHalf - 0.5; o += 2.4) {
      for (const along of [-r, r]) {
        const m = new THREE.Mesh(dash, paint);
        m.position.set(ball.x + ball.nx * o + ball.tx * along, 0.09, ball.z + ball.nz * o + ball.tz * along);
        m.rotation.y = group.rotation.y; level.add(m);
      }
    }
    return { ball, group, mesh };
  });
  return clock => {
    for (const { ball, group, mesh } of balls) {
      const p = gumballAt(ball, clock - goTime());
      group.position.set(p.x, 0, p.z);
      mesh.rotation.z = p.d / ball.radius;   // yuvarlanma
    }
  };
}

// lav ağızları: taş halka, uyarıda büyüyen kızıllık, fışkırmada lav sütunu; dönen fonksiyon her karede yarış saatiyle çağrılır
export function buildGeysers(level, track) {
  const vents = (track.geysers || []).map((vent, index) => {
    const r = vent.radius, group = new THREE.Group();
    group.position.set(vent.x, 0, vent.z); level.add(group);
    const flat = (radius, y, color, opacity = 1) => {
      const m = new THREE.Mesh(new THREE.CircleGeometry(radius, 28).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity === 1 }));
      m.position.y = y; group.add(m); return m;
    };
    flat(r * 1.12, 0.07, 0x1f131a);
    const core = flat(r * 0.7, 0.085, 0xa8300f);
    const heat = flat(r, 0.095, 0xff8a1f, 0.5);                     // uyarı: merkezden büyür
    const rim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.16, 6, 32).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x5a2a1a }));
    rim.position.y = 0.13; group.add(rim);
    const stones = Array.from({ length: 9 }, (_, k) => {
      const a = k / 9 * Math.PI * 2 + index, m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.36, 0), toon(0x4a3640));
      m.position.set(Math.cos(a) * r * 1.16, 0.14, Math.sin(a) * r * 1.16); return m;
    });
    group.add(bake(stones, 0.05));
    // fışkırma: iç içe iki sütun ve savrulan damlalar
    const jet = new THREE.Group(); group.add(jet);
    for (const [top, bottom, color, opacity] of [[0.32, 0.82, 0xff5a14, 0.88], [0.14, 0.48, 0xffd23f, 1]]) {
      const shape = new THREE.CylinderGeometry(r * top, r * bottom, 7.5, 18, 8, true).translate(0, 3.75, 0);
      // dalgalı yüzey: düz bir boru gibi görünmesin
      const pos = shape.attributes.position;
      for (let v = 0; v < pos.count; v++) {
        const bulge = 1 + Math.sin(pos.getY(v) * 2.3 + Math.atan2(pos.getZ(v), pos.getX(v)) * 3) * 0.2;
        pos.setX(v, pos.getX(v) * bulge); pos.setZ(v, pos.getZ(v) * bulge);
      }
      jet.add(new THREE.Mesh(shape, new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, side: THREE.DoubleSide })));
    }
    // tepede kaynayan lav topakları
    [[0, 7.7, 0, 0.5, 0xffd23f], [0.7, 7.1, 0.2, 0.42, 0xff7a14], [-0.65, 7.3, -0.25, 0.38, 0xff5a14], [0.1, 8.5, -0.1, 0.3, 0xffb31f], [-0.2, 6.6, 0.6, 0.34, 0xff7a14]]
      .forEach(([x, y, z, size, color]) => {
        const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r * size, 1), new THREE.MeshBasicMaterial({ color }));
        m.position.set(x, y, z); jet.add(m);
      });
    const dropPaint = new THREE.MeshBasicMaterial({ color: 0xffb31f }), dropShape = new THREE.IcosahedronGeometry(0.45, 0);
    const drops = Array.from({ length: 12 }, () => { const m = new THREE.Mesh(dropShape, dropPaint); group.add(m); return m; });
    return { vent, core, heat, rim, jet, drops };
  });
  return clock => {
    for (const { vent, core, heat, rim, jet, drops } of vents) {
      const { state, k } = geyserAt(vent, clock - goTime());
      const warn = state === 'warn', blast = state === 'blast';
      heat.visible = warn || blast;
      heat.scale.setScalar(warn ? 0.25 + 0.75 * k : 1);
      heat.material.opacity = warn ? 0.45 + 0.35 * Math.abs(Math.sin(k * k * 22)) : 0.9;  // yaklaştıkça daha hızlı yanıp söner
      core.material.color.set(blast ? 0xffd23f : warn ? 0xff5a14 : 0x8a260c);
      rim.material.color.set(blast || warn ? 0xffc22e : 0x5a2a1a);
      const rise = blast ? Math.min(1, k * 6, (1 - k) * 4) : 0;
      jet.visible = rise > 0.01;
      jet.scale.set(1 + Math.sin(clock * 40) * 0.06, rise, 1 + Math.cos(clock * 37) * 0.06);
      drops.forEach((m, d) => {
        m.visible = blast;
        if (!blast) return;
        const u = (k * 1.6 + d / drops.length) % 1, a = d * 2.4;
        m.position.set(Math.cos(a) * (0.6 + u * 2.6), 7.5 * rise + 3.5 * u - 9 * u * u, Math.sin(a) * (0.6 + u * 2.6));
        m.scale.setScalar(1.1 - u * 0.7);
      });
    }
  };
}

// düşen kayalar: büyüyen gölge ve kırmızı halka, gökten inen kaya, dağılırken küçülme; dönen fonksiyon her karede çağrılır
export function buildRocks(level, track) {
  const R = TRAPS.rock;
  const rocks = (track.rocks || []).map((spot, index) => {
    const parts = [new THREE.Mesh(new THREE.DodecahedronGeometry(R.radius, 0), toon(0x6b525c))];
    for (const [x, y, z, s, color] of [[1.2, 0.7, 0.6, 0.9, 0x7d626c], [-1.1, 0.3, -0.7, 1, 0x57414a], [-0.3, 1.2, 0.9, 0.75, 0x6b525c], [0.4, -0.5, -1.3, 0.8, 0x7d626c]]) {
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), toon(color)); m.position.set(x, y, z); parts.push(m);
    }
    // kızgın çatlaklar
    for (let k = 0; k < 7; k++) {
      const y = 1 - (k + 0.5) / 3.5, a = k * 2.4 + index, flat = Math.sqrt(1 - y * y);
      const m = new THREE.Mesh(new THREE.TetrahedronGeometry(0.42), toon(0xff7a1f, { emissive: 0xa63a00 }));
      m.position.set(Math.cos(a) * flat, y, Math.sin(a) * flat).multiplyScalar(R.radius * 0.9); m.rotation.set(a, y * 3, 0); parts.push(m);
    }
    const mesh = bake(parts, 0.1); level.add(mesh);
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 30).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x0c0508, transparent: true, opacity: 0.5, depthWrite: false }));
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.72, 1, 36).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xff2f2f, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    level.add(shadow, ring);
    return { spot, mesh, shadow, ring, index };
  });
  // tabela: ilk ve tek başına kalan kaya noktalarından önce
  const starts = (track.rocks || []).filter((s, k, all) => !all.some(o => o.i < s.i && s.i - o.i < 90));
  if (starts.length) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 256;
    const g = cv.getContext('2d');
    g.lineJoin = 'round';
    g.beginPath(); g.moveTo(128, 16); g.lineTo(244, 232); g.lineTo(12, 232); g.closePath();
    g.fillStyle = '#ffd23f'; g.fill(); g.lineWidth = 16; g.strokeStyle = '#e5243b'; g.stroke();
    g.fillStyle = '#2a1c24';
    for (const rock of [[[96, 196], [82, 160], [112, 134], [148, 148], [154, 188], [128, 208]], [[150, 120], [142, 98], [162, 86], [178, 102], [170, 122]], [[104, 104], [100, 90], [114, 82], [122, 96]]]) {
      g.beginPath(); rock.forEach(([x, y], k) => g[k ? 'lineTo' : 'moveTo'](x, y)); g.fill();
    }
    const texture = new THREE.CanvasTexture(cv); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
    const face = new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide });
    for (const spot of starts) for (const side of [1, -1]) {
      const i = (spot.i - 24 + track.n) % track.n, o = side * (track.wallDist + 1.6);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), face);
      sign.position.set(track.px[i] + track.nx[i] * o, 2.9, track.pz[i] + track.nz[i] * o);
      sign.rotation.y = Math.atan2(track.tx[i], track.tz[i]) + Math.PI;
      level.add(sign);
    }
  }
  return clock => {
    for (const { spot, mesh, shadow, ring, index } of rocks) {
      const p = rockAt(track, spot, clock - goTime());
      const warn = p.state === 'warn', down = p.state === 'down';
      const left = down ? Math.max(0, R.stay - p.t) : R.stay;
      const size = down && left < R.crumble ? Math.max(0.05, left / R.crumble) : 1;      // sonda dağılır
      mesh.visible = down || (warn && p.y < R.height - 0.01);
      mesh.position.set(p.x, p.y + R.radius * 0.75 * size, p.z);
      mesh.scale.setScalar(size);
      mesh.rotation.set(index + p.y * 0.12, index * 2 + p.y * 0.07, 0);
      shadow.visible = warn || (down && left >= R.crumble);
      ring.visible = warn;
      const grow = warn ? 0.3 + 0.7 * p.t / R.warn : 1;
      shadow.position.set(p.x, 0.11, p.z); shadow.scale.setScalar(R.radius * 1.15 * grow);
      ring.position.set(p.x, 0.12, p.z); ring.scale.setScalar(R.radius * 1.35);
      if (warn) ring.material.opacity = 0.35 + 0.65 * Math.abs(Math.sin(p.t * p.t * 9));
    }
  };
}

// yolda sürücüye doğru yuvarlanan kartopları ve girişteki uyarı tabelaları; dönen fonksiyon her karede yarış saatiyle çağrılır
export function buildSnowballs(level, track) {
  const balls = (track.snowballs || []).map(ball => {
    const parts = [new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), toon(0xf6fbff, { emissive: 0x1a2836 }))];
    // kabartılar dönüşü görünür kılar
    for (let s = 0; s < 16; s++) {
      const y = 1 - (s + 0.5) / 8, a = s * 2.4, flat = Math.sqrt(1 - y * y);
      const lump = new THREE.Mesh(new THREE.IcosahedronGeometry(s % 3 ? 0.24 : 0.34, 1), toon(s % 2 ? 0xa9d4f5 : 0xffffff, { emissive: 0x122030 }));
      lump.position.set(Math.cos(a) * flat, y, Math.sin(a) * flat).multiplyScalar(0.86);
      parts.push(lump);
    }
    const mesh = bake(parts, 0.07);
    const group = new THREE.Group(); group.add(mesh); level.add(group);
    // yerdeki gölge: top gökten inerken nereye düşeceğini gösterir
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x14253f, transparent: true, opacity: 0.35, depthWrite: false }));
    level.add(shadow);
    return { ball, group, mesh, shadow };
  });
  // tabela: her kartopu yolunun girişinde, iki yanda
  const runs = [...new Set((track.snowballs || []).map(b => b.from))];
  if (runs.length) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 256;
    const g = cv.getContext('2d');
    g.lineJoin = 'round';
    g.beginPath(); g.moveTo(128, 16); g.lineTo(244, 232); g.lineTo(12, 232); g.closePath();
    g.fillStyle = '#ffd23f'; g.fill(); g.lineWidth = 16; g.strokeStyle = '#e5243b'; g.stroke();
    g.beginPath(); g.arc(128, 158, 50, 0, Math.PI * 2); g.fillStyle = '#ffffff'; g.fill(); g.lineWidth = 9; g.strokeStyle = '#1b1f3a'; g.stroke();
    g.beginPath(); g.arc(112, 142, 11, 0, Math.PI * 2); g.arc(148, 172, 8, 0, Math.PI * 2); g.fillStyle = '#a9d4f5'; g.fill();
    const texture = new THREE.CanvasTexture(cv); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
    const face = new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide });
    for (const from of runs) for (const side of [1, -1]) {
      const i = from - 4, o = side * (track.wallDist + 1.6);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), face);
      sign.position.set(track.px[i] + track.nx[i] * o, 2.9, track.pz[i] + track.nz[i] * o);
      sign.rotation.y = Math.atan2(track.tx[i], track.tz[i]) + Math.PI;
      level.add(sign);
    }
  }
  return clock => {
    for (const { ball, group, mesh, shadow } of balls) {
      const p = snowballAt(track, ball, clock - goTime());
      const end = TRAPS.snowball.end, gone = p.u < end ? 1 : (1 - p.u) / (1 - end);   // sonda dağılıp küçülür
      const r = p.radius * Math.max(0.01, gone);
      group.position.set(p.x, p.y + r, p.z); group.rotation.y = Math.atan2(-p.tx, -p.tz); group.scale.setScalar(r);
      mesh.rotation.x = (ball.to - p.along) / 1.8;   // yuvarlanma
      shadow.position.set(p.x, 0.1, p.z); shadow.scale.setScalar(r * 1.05);
    }
  };
}

// buz yüzeyi dokusu: parlama çizgileri ve ince çatlaklar
function iceTexture(base, crack) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const g = cv.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // doku kenarlarda kesintisiz tekrar etsin diye her çizim komşu karelere de yapılır
  const wrapped = draw => { for (const dx of [-256, 0, 256]) for (const dy of [-256, 0, 256]) { g.save(); g.translate(dx, dy); draw(); g.restore(); } };
  for (let k = 0; k < 14; k++) {
    const x = rnd() * 256, y = rnd() * 256, len = 30 + rnd() * 70, width = 3 + rnd() * 12;
    wrapped(() => { g.strokeStyle = `rgba(255,255,255,${0.25 + (k % 3) * 0.18})`; g.lineWidth = width; g.lineCap = 'round'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + len * 0.45, y - len); g.stroke(); });
  }
  for (let k = 0; k < 9; k++) {
    const path = [[rnd() * 256, rnd() * 256]];
    for (let s = 0; s < 4; s++) { const [x, y] = path[s]; path.push([x + (rnd() - 0.5) * 60, y + (rnd() - 0.5) * 60]); }
    wrapped(() => { g.strokeStyle = crack; g.lineWidth = 1.6; g.beginPath(); path.forEach(([x, y], s) => g[s ? 'lineTo' : 'moveTo'](x, y)); g.stroke(); });
  }
  const texture = new THREE.CanvasTexture(cv);
  texture.colorSpace = THREE.SRGBColorSpace; texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.anisotropy = 4;
  return texture;
}

// donmuş göl: iç tarafta genişleyen buz, sabit delikler ve girişten önce uyarı tabelası
export function buildLake(level, track) {
  const lake = track.lake;
  if (!lake) return;
  const { side } = lake, n = track.n;
  const world = (i, d) => [track.px[i] + track.nx[i] * side * d, track.pz[i] + track.nz[i] * side * d];
  const pos = [], uv = [], COLS = 10;
  for (let i = lake.from; i < lake.to; i++) {
    const j = (i + 1) % n;
    const at = (k, col) => track.roadHalf + (track.wallDist + lake.extra[k] - track.roadHalf) * col / COLS;
    for (let col = 0; col < COLS; col++) {
      const corners = [[i, col], [i, col + 1], [j, col], [i, col + 1], [j, col + 1], [j, col]];
      for (const [k, c] of corners) {
        const [x, z] = world(k, at(k, c));
        pos.push(x, 0.062, z); uv.push(x / 22, z / 22);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  // normaller her zaman yukarı baksın (dönüş yönüne göre üçgen sırası değişir)
  const normals = geometry.attributes.normal;
  for (let v = 0; v < normals.count; v++) normals.setXYZ(v, 0, 1, 0);
  const sheet = new THREE.Mesh(geometry, toon(0xffffff, { map: iceTexture('#6fbfe8', 'rgba(225,248,255,.8)'), emissive: 0x08283c, side: THREE.DoubleSide }));
  sheet.receiveShadow = true; level.add(sheet);
  // delikler: tırtıklı beyaz kenar, koyu su, yüzen buz parçaları
  let seed = 23;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const rimPaint = new THREE.MeshBasicMaterial({ color: 0xffffff }), deepPaint = new THREE.MeshBasicMaterial({ color: 0x0b2c52 });
  const waterPaint = new THREE.MeshBasicMaterial({ color: 0x1b5c8f });
  for (const hole of lake.holes) {
    const jagged = (inner, outer, y, paint) => {
      const shape = new THREE.Shape(), STEPS = 22;
      for (let s = 0; s < STEPS; s++) {
        const a = s / STEPS * Math.PI * 2, r = hole.radius * (s % 2 ? inner : outer) * (0.97 + rnd() * 0.06);
        shape[s ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
      }
      const m = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), paint);
      m.position.set(hole.x, y, hole.z); level.add(m);
    };
    jagged(1.12, 1.34, 0.075, rimPaint);
    jagged(0.96, 1.08, 0.085, waterPaint);
    jagged(0.68, 0.8, 0.095, deepPaint);
    const chunks = [[0.45, 0.2, 0.9], [-0.35, -0.4, 0.7], [-0.2, 0.5, 0.5]].map(([x, z, s]) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(s, s * 1.1, 0.3, 5), toon(0xd6f4ff, { emissive: 0x123c55 }));
      m.position.set(x * hole.radius, 0.14, z * hole.radius); m.rotation.y = rnd() * 6; return m;
    });
    const floating = bake(chunks, 0.06); floating.position.set(hole.x, 0, hole.z); level.add(floating);
  }
  // uyarı tabelası: gölden önce, yolun dış tarafında
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 192;
  const g = cv.getContext('2d');
  g.fillStyle = '#ffd23f'; g.fillRect(0, 0, 512, 192);
  g.fillStyle = '#1b1f3a'; g.fillRect(10, 10, 492, 172);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#8fe6ff'; g.font = '900 62px system-ui, sans-serif'; g.fillText('DONMUŞ GÖL', 256, 62);
  g.fillStyle = '#ffd23f'; g.font = '900 54px system-ui, sans-serif';
  g.fillText(side < 0 ? '◀ KESTİRME' : 'KESTİRME ▶', 256, 136);
  const texture = new THREE.CanvasTexture(cv); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
  const i = (lake.from - 6 + n) % n, o = -side * (track.wallDist + 1.4), heading = Math.atan2(track.tx[i], track.tz[i]);
  const sign = new THREE.Group();
  sign.position.set(track.px[i] + track.nx[i] * o, 0, track.pz[i] + track.nz[i] * o);
  sign.rotation.y = heading + Math.PI;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 2.7), new THREE.MeshBasicMaterial({ map: texture }));
  face.position.set(0, 3.9, 0.16);
  const posts = [[0, 3.9, 7.5, 2.95], [-2.6, 1.3, 0.35, 2.6], [2.6, 1.3, 0.35, 2.6]].map(([x, y, w, h]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.28), toon(0x2b3050)); m.position.set(x, y, 0); return m;
  });
  sign.add(bake(posts, 0.07), face);
  level.add(sign);
}

// kaygan buz: yolu kaplayan parlak katman, girişte iki yanda buz sütunları
export function buildIce(level, track) {
  if (!track.ice?.length) return;
  const texture = iceTexture('#8fdcfa', 'rgba(40,130,190,.55)');
  const surface = toon(0xffffff, { map: texture, emissive: 0x0d3a52, side: THREE.DoubleSide });
  const rim = new THREE.MeshBasicMaterial({ color: 0xf4fdff, side: THREE.DoubleSide });
  const half = track.roadHalf - 0.9, n = track.n;
  for (const zone of track.ice) {
    const pos = [], uv = [], edge = [];
    // uçlar tırtıklı biter
    const point = (i, o) => {
      const along = i <= zone.from ? Math.sin(o * 2.3) * 1.3 : i >= zone.to ? -Math.sin(o * 1.9) * 1.3 : 0;
      const k = ((i % n) + n) % n;
      return [track.px[k] + track.nx[k] * o + track.tx[k] * along, track.pz[k] + track.nz[k] * o + track.tz[k] * along];
    };
    const quad = (list, a, b, c, d, y) => { for (const v of [a, b, c, b, d, c]) list.push(v[0], y, v[1]); };
    const COLS = 8;
    for (let i = zone.from; i < zone.to; i++) {
      for (let col = 0; col < COLS; col++) {
        const o1 = -half + col * half * 2 / COLS, o2 = o1 + half * 2 / COLS;
        quad(pos, point(i, o1), point(i, o2), point(i + 1, o1), point(i + 1, o2), 0.065);
        const u1 = o1 / 16, u2 = o2 / 16, v1 = i / 16, v2 = (i + 1) / 16;
        uv.push(u1, v1, u2, v1, u1, v2, u2, v1, u2, v2, u1, v2);
      }
      for (const s of [1, -1]) quad(edge, point(i, s * half), point(i, s * (half - 0.35)), point(i + 1, s * half), point(i + 1, s * (half - 0.35)), 0.07);
    }
    const shape = (list, coords) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(list, 3));
      if (coords) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(coords, 2));
      geometry.computeVertexNormals();
      return geometry;
    };
    const sheet = new THREE.Mesh(shape(pos, uv), surface); sheet.receiveShadow = true;
    level.add(sheet, new THREE.Mesh(shape(edge), rim));
    // giriş sütunları: buz uzaktan fark edilsin
    for (const side of [1, -1]) {
      const o = side * (track.wallDist + 1.6);
      const spikes = [[0, 5.5, 0.9, 0x6fd8ff], [1.1, 3.2, 0.6, 0xbff0ff], [-0.9, 2.6, 0.55, 0x9be4ff]].map(([dx, h, r, color]) => {
        const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 6), toon(color, { emissive: 0x124a66 }));
        m.position.set(dx, h / 2, 0); m.rotation.z = -dx * 0.12; return m;
      });
      const cluster = bake(spikes, 0.09);
      cluster.position.set(track.px[zone.from] + track.nx[zone.from] * o, 0, track.pz[zone.from] + track.nz[zone.from] * o);
      cluster.rotation.y = Math.atan2(track.tx[zone.from], track.tz[zone.from]);
      level.add(cluster);
    }
  }
}

// zıplama parkuru ve kenarsız köprü: yolun yerinde nehir, üstünde şekerler ya da çikolata köprü
export function buildSections(level, track) {
  const { px, pz, tx, tz, nx, nz } = track;
  const heading = i => Math.atan2(tx[i], tz[i]);
  const block = (w, h, d, color) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toon(color));
  for (const s of track.sections) {
    // nehir
    const half = track.wallDist + 0.8, positions = [], colors = [], c = new THREE.Color();
    const hot = new THREE.Color(RIVER.river[1]), crust = new THREE.Color(0x7a1a10);
    for (let i = s.from; i < s.to; i++) {
      const j = i + 1;
      for (let lane = 0; lane < 16; lane++) {
        const o1 = -half + lane * half / 8, o2 = o1 + half / 8;
        const at = (k, o) => [px[k] + nx[k] * o, 0.03, pz[k] + nz[k] * o];
        const corners = [[i, o1], [i, o2], [j, o1], [i, o2], [j, o2], [j, o1]];
        for (const [k, o] of corners) positions.push(...at(k, o));
        if (s.type !== 'river') c.set(RIVER[s.type][Math.sin(i * 0.35 + lane * 1.7) > 0.55 ? 1 : 0]);
        for (const [k, o] of corners) {
          // lav: köşeden köşeye yumuşak geçen sıcak ve koyu damarlar
          if (s.type === 'river') {
            const flow = Math.sin(k * 0.55 + Math.sin(o * 0.5) * 2.2) + Math.sin(o * 0.75 + k * 0.23);
            c.set(RIVER.river[0]).lerp(hot, Math.max(0, Math.min(1, flow * 0.6)));
            c.lerp(crust, Math.max(0, Math.min(1, -flow * 0.45 - 0.15)));
          }
          colors.push(c.r, c.g, c.b);
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    // lav kendi ışığıyla parlar, diğerleri gölge alır
    const river = new THREE.Mesh(geometry, s.type === 'river' ? new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })
      : toon(0xffffff, { vertexColors: true, side: THREE.DoubleSide }));
    river.receiveShadow = true; level.add(river);   // gölge, havadaki aracın yerini gösterir
    // yolun kesildiği kenarlar
    for (const i of [s.from, s.to]) {
      const lip = block(half * 2, 0.22, 1.1, s.type === 'river' ? 0x2a1c24 : s.type === 'jump' && i === s.from ? 0x35d6b5 : 0xfff4fa);
      lip.position.set(px[i], 0.05, pz[i]); lip.rotation.y = heading(i);
      if (s.type === 'bridge') lip.scale.x = (s.halfWidth + 1) / half;
      level.add(lip);
    }

    if (s.type === 'river') buildCrossing(level, track, s);
    else if (s.type === 'jump') {
      const tints = [0xff4f8b, 0x35d6b5, 0xffb31f, 0x9a6bff, 0xff6a3d];
      s.platforms.forEach((p, k) => {
        const g = new THREE.Group(); g.position.set(p.x, 0, p.z);
        const base = new THREE.Mesh(new THREE.CylinderGeometry(p.radius, p.radius * 0.92, 0.7, 36), toon(tints[k % tints.length]));
        base.position.y = -0.24; base.receiveShadow = true; g.add(addOutline(base, 0.12));
        // sarmal şeker halkaları
        [0.74, 0.48, 0.22].forEach((f, r) => {
          const ring = new THREE.Mesh(new THREE.RingGeometry(p.radius * (f - 0.1), p.radius * f, 36).rotateX(-Math.PI / 2),
            toon(r === 1 ? 0xffe9f4 : 0xffffff));
          ring.position.y = 0.13 + r * 0.002; ring.receiveShadow = true; g.add(ring);
        });
        level.add(g);
      });
    } else {
      // çikolata tabletleri ve kenarlarda krema damlaları
      const drop = new THREE.SphereGeometry(0.32, 10, 8), cream = toon(0xfff1dc);
      for (let i = s.from, k = 0; i < s.to; i += 3, k++) {
        const tile = block(s.halfWidth * 2 + 0.4, 0.5, 3.1, k % 2 ? 0x7a431f : 0x8f522a);
        tile.position.set(px[i + 1], -0.1, pz[i + 1]); tile.rotation.y = heading(i + 1);
        tile.receiveShadow = true; level.add(tile);
        for (const side of [1, -1]) {
          const m = new THREE.Mesh(drop, cream), o = side * (s.halfWidth + 0.2);
          m.position.set(px[i] + nx[i] * o, 0.2, pz[i] + nz[i] * o); level.add(m);
        }
      }
    }
  }
}

// lav nehrinin üstü: sarı-siyah rampa, dar taş köprü, yüzen kayalar ve yol gösteren tabela
function buildCrossing(level, track, s) {
  const { ramp, bridge } = s, R = TRAPS.river;
  const at = (i, o) => [track.px[i] + track.nx[i] * o, track.pz[i] + track.nz[i] * o];
  const heading = i => Math.atan2(track.tx[i], track.tz[i]);
  // rampa: eğimli yüzey şeritlerden, yanları kapalı
  const stripes = { positions: [], colors: [] }, c = new THREE.Color();
  const quad = (a, b, cc, d, color) => {
    c.set(color);
    for (const v of [a, b, cc, b, d, cc]) { stripes.positions.push(...v); stripes.colors.push(c.r, c.g, c.b); }
  };
  const start = s.from - R.rampLength;
  const point = (i, o, up) => { const [x, z] = at(i, o); return [x, up ? 0.08 + R.rampHeight * (i - start) / R.rampLength : 0.08, z]; };
  for (let i = start; i < s.from; i++) {
    const color = (i - start) % 2 ? 0x2f2029 : 0xffc22e;
    quad(point(i, ramp.lane - ramp.half, true), point(i, ramp.lane + ramp.half, true), point(i + 1, ramp.lane - ramp.half, true), point(i + 1, ramp.lane + ramp.half, true), color);
    for (const o of [ramp.lane - ramp.half, ramp.lane + ramp.half]) quad(point(i, o, false), point(i, o, true), point(i + 1, o, false), point(i + 1, o, true), 0x6a4a52);
  }
  quad(point(s.from, ramp.lane - ramp.half, false), point(s.from, ramp.lane + ramp.half, false), point(s.from, ramp.lane - ramp.half, true), point(s.from, ramp.lane + ramp.half, true), 0x5a3a42);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(stripes.positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(stripes.colors, 3));
  geometry.computeVertexNormals();
  const slope = new THREE.Mesh(geometry, toon(0xffffff, { vertexColors: true, side: THREE.DoubleSide }));
  level.add(slope);
  // taş köprü ve kenar taşları
  const stone = new THREE.DodecahedronGeometry(0.42, 0), edgeColor = toon(0xc9b4ba);
  for (let i = s.from - 1, k = 0; i < s.to + 1; i += 3, k++) {
    const [x, z] = at(i + 1, bridge.lane);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(bridge.half * 2 + 0.3, 0.5, 3.05), toon(k % 2 ? 0x6e5c66 : 0x82707a));
    slab.position.set(x, -0.1, z); slab.rotation.y = heading(i + 1); slab.receiveShadow = true; level.add(slab);
    for (const side of [1, -1]) {
      const [ex, ez] = at(i, bridge.lane + side * (bridge.half + 0.25));
      const m = new THREE.Mesh(stone, edgeColor); m.position.set(ex, 0.28, ez); level.add(m);
    }
  }
  // lavda yüzen kara kayalar (köprü ve rampanın dışında)
  const rock = toon(0x33222a);
  for (let i = s.from + 3, k = 0; i < s.to - 2; i += 4, k++) {
    for (const o of [-11.5 + (k % 2) * 1.2, ramp.lane + ramp.half + 2.2 + (k % 3), -1.6 + (k % 2)]) {
      const [x, z] = at(i, o);
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.5 + ((k + Math.abs(o)) % 3) * 0.22, 0), rock);
      m.position.set(x, 0.05, z); m.scale.y = 0.45; m.rotation.y = k * 1.7 + o; level.add(addOutline(m, 0.07));
    }
  }
  // tabela: solda köprü, sağda rampa
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 192;
  const g = cv.getContext('2d');
  g.fillStyle = '#ffd23f'; g.fillRect(0, 0, 512, 192); g.fillStyle = '#2a1420'; g.fillRect(10, 10, 492, 172);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#ff7a1f'; g.font = '900 52px system-ui, sans-serif'; g.fillText('LAV NEHRİ', 256, 52);
  g.font = '900 46px system-ui, sans-serif';
  g.fillStyle = '#ffffff'; g.fillText('\u25C0 KÖPRÜ', 140, 134);
  g.fillStyle = '#ffd23f'; g.fillText('RAMPA \u25B6', 372, 134);
  const texture = new THREE.CanvasTexture(cv); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
  const i = s.from - 18, o = -(track.wallDist + 2);
  const sign = new THREE.Group(); const [sx, sz] = at(i, o);
  sign.position.set(sx, 0, sz); sign.rotation.y = heading(i) + Math.PI;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(8, 3), new THREE.MeshBasicMaterial({ map: texture }));
  face.position.set(0, 4.2, 0.17);
  const posts = [[0, 4.2, 8.3, 3.25], [-2.8, 1.4, 0.35, 2.8], [2.8, 1.4, 0.35, 2.8]].map(([x, y, w, h]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.3), toon(0x2a1c24)); m.position.set(x, y, 0); return m;
  });
  sign.add(bake(posts, 0.07), face);
  level.add(sign);
}

const RED = 0xe5243b, WHITE = 0xffffff;

export function buildTraps(level, track) {
  const part = (geometry, color, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geometry, toon(color)); m.position.set(x, y, z); return m;
  };

  for (const o of track.canes || []) {
    // yerel +x: duvardan (a) yolun ortasına (b) doğru
    const length = Math.hypot(o.bx - o.ax, o.bz - o.az), r = o.radius;
    const pieces = Math.round(length / 1.4), step = length / pieces;
    const parts = Array.from({ length: pieces }, (_, k) =>
      part(new THREE.CylinderGeometry(r, r, step, 18).rotateZ(Math.PI / 2), k % 2 ? WHITE : RED, (k + 0.5) * step, r * 0.92, 0));
    parts.push(part(new THREE.SphereGeometry(r, 18, 12), (pieces - 1) % 2 ? RED : WHITE, length, r * 0.92, 0));
    // kırılan kökteki kıvrım
    parts.push(part(new THREE.TorusGeometry(2.1, r, 12, 18, Math.PI), RED, 0, r * 0.92 + 2.1, 0));
    parts[parts.length - 1].rotation.z = Math.PI / 2;
    // etrafa saçılan kırıklar (yolu kapatmaz)
    for (const [x, z, s] of [[length * 0.35, 2.1, 0.4], [length * 0.7, -2.3, 0.3], [length * 0.9, 1.9, 0.25]]) {
      parts.push(part(new THREE.DodecahedronGeometry(s, 0), x > length / 2 ? WHITE : RED, x, s * 0.7, z));
    }
    const cane = bake(parts, 0.09);
    cane.position.set(o.ax, 0, o.az);
    cane.rotation.y = Math.atan2(-(o.bz - o.az), o.bx - o.ax);
    level.add(cane);
  }

  const pool = new THREE.MeshToonMaterial({ color: 0xffa51f, emissive: 0x7a3600 });
  const rim = new THREE.MeshBasicMaterial({ color: 0xa5560a });
  const shine = new THREE.MeshBasicMaterial({ color: 0xfff0b8 });
  const disc = new THREE.CircleGeometry(1, 36).rotateX(-Math.PI / 2);
  const bubble = new THREE.SphereGeometry(1, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  for (const p of track.caramel || []) {
    const g = new THREE.Group();
    g.position.set(p.x, 0, p.z);
    g.rotation.y = Math.atan2(p.tx, p.tz);
    const flat = (material, y, sx, sz, x = 0, z = 0) => {
      const m = new THREE.Mesh(disc, material); m.position.set(x, y, z); m.scale.set(sx, 1, sz); g.add(m); return m;
    };
    flat(rim, 0.095, p.halfWidth + 0.3, p.halfLength + 0.3);
    flat(pool, 0.105, p.halfWidth, p.halfLength);
    flat(shine, 0.115, p.halfWidth * 0.28, p.halfLength * 0.1, -p.halfWidth * 0.35, p.halfLength * 0.35);
    // taşan damlalar (görsel; yavaşlatma yalnızca elipsin içinde)
    flat(pool, 0.1, 0.9, 1.2, p.halfWidth * 0.8, -p.halfLength * 0.7);
    for (const [x, z, r] of [[0.3, -0.2, 0.55], [-0.45, 0.05, 0.35], [0.05, 0.5, 0.28], [-0.1, -0.6, 0.42]]) {
      const m = new THREE.Mesh(bubble, pool); m.position.set(x * p.halfWidth, 0.1, z * p.halfLength); m.scale.set(r, r * 0.55, r); g.add(m);
    }
    level.add(g);
  }
}
