// Kum hortumu görünümü: dönen huni, savrulan taşlar ve yerdeki iz. Yalnızca görünüm;
// hortumun yeri shared/sim.js'ten gelir (çarpışmayla aynı saat).
import * as THREE from 'three';
import { TRAPS, tornadoAt, goTime } from '/shared/sim.js';
import { toon } from './toon.js';

const HEIGHT = 11, RINGS = 11, PEBBLES = 16;

export function buildTornadoes(level, track, ground) {
  if (!track.tornadoes?.length) return () => {};
  const R = TRAPS.tornado.radius;
  const basic = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
  const sand = [basic(0xffdca0, 0.82), basic(0xc98a4a, 0.82)], core = basic(0x8f5a34, 0.55), swirl = basic(0xfff0cc, 0.95);
  const stone = toon(0xa8432f), pebble = new THREE.DodecahedronGeometry(0.32, 0);

  const list = track.tornadoes.map(o => {
    const group = new THREE.Group();
    // üst üste genişleyen, her biri biraz kaçık duran halkalar
    const rings = Array.from({ length: RINGS }, (_, k) => {
      const u = k / (RINGS - 1), low = 0.55 + u * u * 2.9, high = 0.75 + (u + 0.1) ** 2 * 2.9;
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(high, low, HEIGHT / RINGS * 1.12, 14, 1, true), sand[k % 2]);
      ring.position.y = (k + 0.5) * HEIGHT / RINGS;
      // dönüş belli olsun diye halkanın üstünde açık renkli bir yay
      const streak = new THREE.Mesh(new THREE.TorusGeometry((low + high) / 2 + 0.12, 0.09, 5, 16, Math.PI * 1.1).rotateX(Math.PI / 2), swirl);
      streak.rotation.y = k * 1.9; ring.add(streak);
      group.add(ring);
      return ring;
    });
    const spine = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 0.3, HEIGHT * 0.9, 10, 1, true), core);
    spine.position.y = HEIGHT * 0.45; group.add(spine);
    // yerdeki iz çarpışma alanını gösterir
    const patch = new THREE.Mesh(new THREE.CircleGeometry(R, 28).rotateX(-Math.PI / 2), basic(0x6b3a24, 0.4));
    patch.position.y = 0.12; group.add(patch);
    const mark = new THREE.Mesh(new THREE.TorusGeometry(R, 0.16, 6, 26, Math.PI * 1.5).rotateX(Math.PI / 2), swirl);
    mark.position.y = 0.2; group.add(mark);
    const stones = Array.from({ length: PEBBLES }, () => { const m = new THREE.Mesh(pebble, stone); group.add(m); return m; });
    level.add(group);
    return { o, group, rings, mark, stones };
  });

  return clock => {
    const time = clock - goTime();
    for (const { o, group, rings, mark, stones } of list) {
      const p = tornadoAt(o, time);
      group.position.set(p.x, ground(p.x, p.z), p.z);
      rings.forEach((ring, k) => {
        const u = k / (RINGS - 1);
        ring.rotation.y = time * (9 - u * 4) + k;
        ring.position.x = Math.sin(time * 4 + k * 0.7) * 0.7 * u;
        ring.position.z = Math.cos(time * 3.3 + k * 0.6) * 0.7 * u;
      });
      mark.rotation.y = time * 8;
      stones.forEach((m, k) => {
        const u = (time * 0.45 + k / PEBBLES) % 1, r = 1.2 + u * 3.4, a = time * 7 + k * 2.4;
        m.position.set(Math.cos(a) * r, 0.3 + u * HEIGHT * 0.8, Math.sin(a) * r);
        m.rotation.set(time * 5 + k, time * 4, 0);
        m.scale.setScalar(Math.sin(Math.PI * u) * 1.2);
      });
    }
  };
}
