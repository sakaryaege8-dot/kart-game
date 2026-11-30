// Buz Diyarı: karlı çamlar, kardan adamlar, buz kristalleri, iglolar, penguenler ve kar yağışı. Yalnızca görünüm.
import * as THREE from 'three';

const TAU = Math.PI * 2;
const WHITE = 0xf4f9ff, SNOW = 0xe2eefc, DARK = 0x2b3050, ORANGE = 0xff8a1f;

// araçlar scenery.js'ten gelir: part/cylinder parça üretir, scatter çok kopya yerleştirir, places boş yer seçer
export function plantIce({ part, cylinder, scatter, places, tall }) {
  const cone = (radius, height, y, color) => part(new THREE.ConeGeometry(radius, height, 9), color, 0, y, 0);
  const ball = (r, x, y, z, color, detail = 1) => part(new THREE.IcosahedronGeometry(r, detail), color, x, y, z);
  // karlı çam: her katın tepesinde kar
  for (const green of [0x1f7f74, 0x2a9a86]) {
    scatter([cylinder(0.35, 0.45, 1.8, 0, 0.9, 0, 0x8a5a3a, 8),
      cone(2.6, 2.8, 2.8, green), cone(1.55, 1.2, 3.75, WHITE), cone(2.05, 2.5, 4.5, green), cone(1.2, 1.1, 5.35, WHITE),
      cone(1.45, 2.3, 6.1, green), cone(0.85, 1.15, 6.75, WHITE)],
      places(60, 5, 400, [0.75, 1.5], tall));
  }
  // buz kristalleri
  for (const [light, dark] of [[0xbff0ff, 0x6fd0ff], [0xd9dcff, 0x9fa8ff]]) {
    const shard = (r, h, x, z, lean, color) => {
      const m = part(new THREE.CylinderGeometry(0, r, h, 6).translate(0, h / 2, 0), color, x, 0, z);
      m.rotation.set(z * 0.18, 0, -x * lean); return m;
    };
    scatter([shard(1, 5.2, 0, 0, 0, dark), shard(0.7, 3.2, 1.2, 0.3, 0.28, light), shard(0.6, 2.6, -1.1, -0.4, 0.3, light), shard(0.45, 1.8, 0.2, 1.1, 0.2, dark)],
      places(34, 3, 150, [0.7, 1.7]), { thickness: 0.07 });
  }
  // kar yığınları (çalı yerine)
  scatter([[0, 0, 0, 1.2], [1, 0, 0.3, 0.8], [-0.9, 0, -0.2, 0.7]].map(([x, y, z, r]) => part(new THREE.SphereGeometry(r, 12, 8, 0, TAU, 0, Math.PI / 2).scale(1, 0.7, 1), SNOW, x, y, z)),
    places(110, 2.5, 70, [0.6, 1.6]), { thickness: 0.05, shadow: false });
  // kardan adam
  scatter([ball(1.3, 0, 1.1, 0, WHITE, 2), ball(0.95, 0, 2.8, 0, WHITE, 2), ball(0.65, 0, 4.1, 0, WHITE, 2),
    part(new THREE.ConeGeometry(0.16, 0.8, 8).rotateX(Math.PI / 2), ORANGE, 0, 4.1, 0.95),
    ball(0.1, 0.24, 4.35, 0.58, DARK), ball(0.1, -0.24, 4.35, 0.58, DARK),
    part(new THREE.TorusGeometry(0.68, 0.2, 8, 16).rotateX(Math.PI / 2), 0xff4d5e, 0, 3.6, 0),
    cylinder(0.75, 0.75, 0.14, 0, 4.65, 0, DARK, 14), cylinder(0.45, 0.45, 0.75, 0, 5.05, 0, DARK, 14),
    ball(0.13, 0, 3.0, 0.93, DARK), ball(0.13, 0, 2.55, 0.9, DARK)],
    places(16, 2.5, 40, [0.8, 1.25]), { thickness: 0.06 });
  // iglo
  scatter([part(new THREE.SphereGeometry(3.2, 20, 10, 0, TAU, 0, Math.PI / 2), SNOW),
    part(new THREE.TorusGeometry(2.78, 0.07, 6, 32).rotateX(Math.PI / 2), 0xa9c8ea, 0, 1.6, 0),
    part(new THREE.TorusGeometry(1.75, 0.07, 6, 32).rotateX(Math.PI / 2), 0xa9c8ea, 0, 2.68, 0),
    part(new THREE.CylinderGeometry(1.35, 1.35, 1.8, 14, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2), WHITE, 0, 0, 3.3),
    part(new THREE.CircleGeometry(0.95, 14, 0, Math.PI), DARK, 0, 0.02, 4.22)],
    places(9, 5, 90, [0.8, 1.3]), { thickness: 0.08 });
  // penguenler
  const body = (r, sx, sy, sz, x, y, z, color) => part(new THREE.SphereGeometry(r, 14, 10).scale(sx, sy, sz), color, x, y, z);
  scatter([body(0.9, 1, 1.35, 0.95, 0, 1.3, 0, DARK), body(0.72, 0.95, 1.25, 0.7, 0, 1.15, 0.38, WHITE), ball(0.62, 0, 2.7, 0.05, DARK, 2),
    ball(0.17, 0.24, 2.85, 0.5, WHITE), ball(0.17, -0.24, 2.85, 0.5, WHITE), ball(0.08, 0.24, 2.86, 0.66, DARK), ball(0.08, -0.24, 2.86, 0.66, DARK),
    part(new THREE.ConeGeometry(0.2, 0.55, 8).rotateX(Math.PI / 2), ORANGE, 0, 2.6, 0.78),
    body(0.5, 0.28, 1.25, 0.55, 0.95, 1.4, 0, DARK), body(0.5, 0.28, 1.25, 0.55, -0.95, 1.4, 0, DARK),
    body(0.35, 1, 0.35, 1.5, 0.4, 0.12, 0.3, ORANGE), body(0.35, 1, 0.35, 1.5, -0.4, 0.12, 0.3, ORANGE)],
    places(30, 2.2, 45, [0.65, 1.15]), { thickness: 0.05 });
}

// kameranın çevresinde dönüp duran kar taneleri; dönen fonksiyon her karede çağrılır
export function createSnowfall(level) {
  const COUNT = 900, BOX = 70, HIGH = 28;
  const cv = document.createElement('canvas'); cv.width = cv.height = 32;
  const g = cv.getContext('2d');
  const glow = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  glow.addColorStop(0, '#fff'); glow.addColorStop(0.55, '#fff'); glow.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = glow; g.fillRect(0, 0, 32, 32);
  const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace;
  const flakes = new Float32Array(COUNT * 3);
  for (let i = 0; i < COUNT; i++) { flakes[i * 3] = Math.random() * BOX; flakes[i * 3 + 1] = Math.random() * HIGH; flakes[i * 3 + 2] = Math.random() * BOX; }
  const attribute = new THREE.BufferAttribute(flakes, 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', attribute);
  const points = new THREE.Points(geometry, new THREE.PointsMaterial({ map, size: 0.28, transparent: true, depthWrite: false }));
  points.frustumCulled = false;
  level.add(points);
  let time = 0;
  const around = (value, center) => center + ((((value - center) % BOX) + BOX * 1.5) % BOX) - BOX / 2;
  return (dt, camera) => {
    time += dt;
    const { x, z } = camera.position;
    for (let i = 0; i < COUNT; i++) {
      const o = i * 3;
      flakes[o] = around(flakes[o] + Math.sin(time * 0.9 + i) * 0.5 * dt, x);
      flakes[o + 2] = around(flakes[o + 2] + Math.cos(time * 0.7 + i * 2) * 0.4 * dt, z);
      flakes[o + 1] -= (1.6 + (i % 5) * 0.35) * dt;
      if (flakes[o + 1] < 0) flakes[o + 1] += HIGH;
    }
    attribute.needsUpdate = true;
  };
}
