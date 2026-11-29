// Şeker Diyarı bitkileri: lolipop ağaçları, pamuk şeker, şeker kamışı, jelibon ve dev şekerler. Yalnızca görünüm.
import * as THREE from 'three';

const TAU = Math.PI * 2;
const WHITE = 0xffffff;

// araçlar scenery.js'ten gelir: part/cylinder parça üretir, scatter çok kopya yerleştirir, places boş yer seçer
export function plantCandy({ part, cylinder, scatter, places, tall }) {
  // lolipop: beyaz çubuk, halkalı yuvarlak şeker
  for (const color of [0xff4f8b, 0x35d6b5, 0xffb31f, 0x9a6bff]) {
    const face = (radius, depth, tint) => part(new THREE.CylinderGeometry(radius, radius, depth, 22).rotateX(Math.PI / 2), tint, 0, 6, 0);
    scatter([cylinder(0.22, 0.26, 5, 0, 2.5, 0, WHITE, 8), face(2.3, 0.7, color), face(1.65, 0.86, WHITE), face(1.05, 1.0, color), face(0.45, 1.14, WHITE)],
      places(22, 5, 400, [0.7, 1.35], tall));
  }
  // pamuk şeker ağacı
  for (const [light, dark] of [[0xffb7e0, 0xff94cf], [0xb9e6ff, 0x96d4ff]]) {
    const puff = (r, x, y, z, color) => part(new THREE.IcosahedronGeometry(r, 1), color, x, y, z);
    scatter([cylinder(0.28, 0.34, 3, 0, 1.5, 0, 0xf2d7a8, 8), puff(1.9, 0, 4.1, 0, light), puff(1.4, 1.3, 4.9, 0.3, dark), puff(1.3, -1.2, 4.8, -0.3, dark), puff(1.2, 0.1, 5.9, 0, light)],
      places(24, 5, 400, [0.7, 1.3], tall));
  }
  // dik şeker kamışları
  const stripes = Array.from({ length: 8 }, (_, k) => cylinder(0.42, 0.42, 0.6, 0, 0.3 + k * 0.6, 0, k % 2 ? WHITE : 0xe5243b, 10));
  stripes.push(part(new THREE.TorusGeometry(0.9, 0.42, 8, 14, Math.PI), 0xe5243b, 0.9, 4.8, 0));
  scatter(stripes, places(40, 3, 120, [0.8, 1.4]), { thickness: 0.07 });
  // jelibonlar (çalı yerine)
  for (const color of [0xff4f6d, 0x5fe05a, 0xffd23f, 0xb06bff]) {
    scatter([part(new THREE.SphereGeometry(1.1, 12, 8, 0, TAU, 0, Math.PI / 2).scale(1, 1.15, 1), color, 0, 0, 0),
      part(new THREE.CylinderGeometry(1.1, 1.1, 0.25, 12), color, 0, 0.05, 0)],
      places(24, 2.5, 55, [0.6, 1.3]), { thickness: 0.07, shadow: false });
  }
  // sarılı dev şekerler (kaya yerine)
  for (const [color, wrap] of [[0xff4f8b, 0xffd0e2], [0x35d6b5, 0xcdfff3]]) {
    const end = side => part(new THREE.ConeGeometry(0.75, 1.1, 8).rotateZ(side * Math.PI / 2), wrap, side * 1.55, 0.85, 0);
    scatter([part(new THREE.SphereGeometry(1, 14, 10), color, 0, 0.85, 0), end(1), end(-1)], places(18, 3, 60, [0.7, 1.7]), { thickness: 0.06 });
  }
  // donutlar
  scatter([part(new THREE.TorusGeometry(2.2, 1, 10, 22), 0xe0a05a, 0, 3, 0), part(new THREE.TorusGeometry(2.2, 0.82, 10, 22), 0xff6fb0, 0, 3, 0.34)],
    places(14, 8, 200, [0.9, 1.7]));
}
