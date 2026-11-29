// Pist tuzaklarının görünümü: devrilmiş şeker kamışları ve karamel göletleri (yerleri pist verisinden).
import * as THREE from 'three';
import { gumballAt, goTime } from '/shared/sim.js';
import { toon, bake, addOutline } from './toon.js';

const RIVER = { jump: [0x5a2c12, 0x77401f], bridge: [0xd62a68, 0xee4f86] };   // çikolata nehri / çilek sosu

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

// zıplama parkuru ve kenarsız köprü: yolun yerinde nehir, üstünde şekerler ya da çikolata köprü
export function buildSections(level, track) {
  const { px, pz, tx, tz, nx, nz } = track;
  const heading = i => Math.atan2(tx[i], tz[i]);
  const block = (w, h, d, color) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toon(color));
  for (const s of track.sections) {
    // nehir
    const half = track.wallDist + 0.8, positions = [], colors = [], c = new THREE.Color();
    for (let i = s.from; i < s.to; i++) {
      const j = i + 1;
      for (let lane = 0; lane < 8; lane++) {
        const o1 = -half + lane * half / 4, o2 = o1 + half / 4;
        const at = (k, o) => [px[k] + nx[k] * o, 0.03, pz[k] + nz[k] * o];
        for (const v of [at(i, o1), at(i, o2), at(j, o1), at(i, o2), at(j, o2), at(j, o1)]) positions.push(...v);
        c.set(RIVER[s.type][Math.sin(i * 0.35 + lane * 1.7) > 0.55 ? 1 : 0]);
        for (let v = 0; v < 6; v++) colors.push(c.r, c.g, c.b);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    const river = new THREE.Mesh(geometry, toon(0xffffff, { vertexColors: true, side: THREE.DoubleSide }));
    river.receiveShadow = true; level.add(river);   // gölge, havadaki aracın yerini gösterir
    // yolun kesildiği kenarlar
    for (const i of [s.from, s.to]) {
      const lip = block(half * 2, 0.22, 1.1, s.type === 'jump' && i === s.from ? 0x35d6b5 : 0xfff4fa);
      lip.position.set(px[i], 0.05, pz[i]); lip.rotation.y = heading(i);
      if (s.type === 'bridge') lip.scale.x = (s.halfWidth + 1) / half;
      level.add(lip);
    }

    if (s.type === 'jump') {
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
