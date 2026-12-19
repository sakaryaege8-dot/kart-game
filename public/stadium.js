// Araba Futbolu'nun çevresi: gece stadyumu. Tribünler ve oyuncak seyirciler, dört köşede projektör, iki kale arkasında
// dev skor tabelası, golde konfeti. Yalnızca görünüm. Kıpırdamayan parçalar ve seyirciler gölge yapmaz (FPS).
import * as THREE from 'three';
import { TEAMS } from '/shared/football.js';
import { toon } from './toon.js';

const ROWS = 6, DEPTH = 2.6, RISE = 1.7;      // tribün basamakları
const CONFETTI = 260;
const PLAIN = [0xffd23f, 0xf4f6ff, 0x35d6b5, 0xb57bff, 0xff4d5e];

function seeded(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }

// dört tribün: saha kenarından geride başlar (kamera duvarın dışına taşınca önünü kapatmasın)
const standsOf = (W, L) => [
  { x: W + 11, z: 0, turn: 0, len: 2 * L + 4 },
  { x: -(W + 11), z: 0, turn: Math.PI, len: 2 * L + 4 },
  { x: 0, z: L + 16, turn: -Math.PI / 2, len: 2 * W + 4 },
  { x: 0, z: -(L + 16), turn: Math.PI / 2, len: 2 * W + 4 },
];

function buildStands(level, W, L) {
  const concrete = toon(0x3a4066), edge = toon(0x585f8e);
  const seats = [];
  const rnd = seeded(31);
  for (const s of standsOf(W, L)) {
    const group = new THREE.Group();
    group.position.set(s.x, 0, s.z); group.rotation.y = s.turn;       // yerel +x sahadan dışarı
    for (let r = 0; r < ROWS; r++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(DEPTH, RISE * (r + 1), s.len), r % 2 ? edge : concrete);
      step.position.set(r * DEPTH, RISE * (r + 1) / 2, 0);
      group.add(step);
      for (let z = -s.len / 2 + 1; z < s.len / 2 - 1; z += 1.9) {
        if (rnd() < 0.18) continue;                                    // boş koltuk
        const p = new THREE.Vector3(r * DEPTH, RISE * (r + 1), z + (rnd() - 0.5) * 0.5);
        p.applyAxisAngle(new THREE.Vector3(0, 1, 0), s.turn).add(group.position);
        seats.push({ x: p.x, y: p.y, z: p.z, phase: rnd() * 6.3, pick: rnd() });
      }
    }
    level.add(group);
  }
  return seats;
}
// seyirciler: gövde ve baş, iki örneklenmiş ağ. Kendi yarısındaki takımın rengi ağır basar
function buildCrowd(level, seats) {
  const bodies = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.45, 0.62, 1.2, 8), toon(0xffffff), seats.length);
  const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.46, 8, 6), toon(0xffd6b0), seats.length);
  const color = new THREE.Color(), m = new THREE.Matrix4();
  seats.forEach((s, i) => {
    const team = TEAMS[s.z < 0 ? 0 : 1].color;
    bodies.setColorAt(i, color.set(s.pick < 0.6 ? team : PLAIN[Math.floor(s.pick * 97) % PLAIN.length]));
  });
  const place = (time, excitement) => {
    seats.forEach((s, i) => {
      const hop = excitement ? Math.abs(Math.sin(time * 7 + s.phase)) * 0.9 * excitement : 0;
      bodies.setMatrixAt(i, m.makeTranslation(s.x, s.y + 0.6 + hop, s.z));
      heads.setMatrixAt(i, m.makeTranslation(s.x, s.y + 1.55 + hop, s.z));
    });
    bodies.instanceMatrix.needsUpdate = heads.instanceMatrix.needsUpdate = true;
  };
  place(0, 0);
  bodies.frustumCulled = heads.frustumCulled = false;
  level.add(bodies, heads);
  return place;
}
function buildLights(level, W, L) {
  const pole = toon(0x8a90b8), box = toon(0x2a2f52);
  const lamp = new THREE.MeshBasicMaterial({ color: 0xfff6d8 });
  const glowCanvas = document.createElement('canvas'); glowCanvas.width = glowCanvas.height = 128;
  const g = glowCanvas.getContext('2d'), grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,248,215,.9)'); grad.addColorStop(1, 'rgba(255,248,215,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  const glow = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(glowCanvas), depthWrite: false, blending: THREE.AdditiveBlending });
  const x = W + 11 + ROWS * DEPTH + 1, z = L + 16 + ROWS * DEPTH + 1;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.1, 34, 8), pole);
    mast.position.set(sx * x, 17, sz * z); level.add(mast);
    const head = new THREE.Group();
    head.position.set(sx * x, 35, sz * z);
    head.lookAt(0, 0, 0);
    head.add(new THREE.Mesh(new THREE.BoxGeometry(9, 5, 1.2), box));
    for (let i = -1; i <= 1; i++) for (let j = 0; j < 2; j++) {
      const bulb = new THREE.Mesh(new THREE.CircleGeometry(1, 12), lamp);
      bulb.position.set(i * 2.7, j * 2.3 - 1.15, 0.65); head.add(bulb);
    }
    const halo = new THREE.Sprite(glow); halo.scale.set(22, 16, 1); halo.position.z = 2; head.add(halo);
    level.add(head);
  }
}
// iki kale arkasında skor tabelası; yazı yalnızca değişince yeniden çizilir
function buildBoards(level, L) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 192;
  const g = cv.getContext('2d'), tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter;     // saniyede bir yenilenir: küçük kopyaları üretilmez
  const hex = n => '#' + n.toString(16).padStart(6, '0');
  let shown = '';
  const draw = (score, label) => {
    const key = `${score}|${label}`;
    if (key === shown) return;
    shown = key;
    g.fillStyle = '#10142e'; g.fillRect(0, 0, 512, 192);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    TEAMS.forEach((t, i) => {
      const x = i ? 400 : 112;
      g.fillStyle = hex(t.color); g.fillRect(x - 88, 20, 176, 152);
      g.fillStyle = '#ffffff'; g.font = '700 34px system-ui, sans-serif'; g.fillText(t.name.toLocaleUpperCase('tr'), x, 48);
      g.font = '800 104px system-ui, sans-serif'; g.fillText(String(score[i]), x, 122);
    });
    g.fillStyle = '#ffd23f'; g.font = `800 ${label.length > 5 ? 34 : 56}px system-ui, sans-serif`; g.fillText(label, 256, 98);
    tex.needsUpdate = true;
  };
  draw([0, 0], '3:00');
  const z = L + 16 + ROWS * DEPTH + 2;
  for (const sz of [-1, 1]) {
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(32, 12), new THREE.MeshBasicMaterial({ map: tex }));
    screen.position.set(0, 21, sz * z); screen.rotation.y = sz > 0 ? Math.PI : 0;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(34, 14, 1), toon(0x585f8e));
    frame.position.set(0, 21, sz * (z + 0.6));
    for (const sx of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(1.2, 15, 1.2), toon(0x585f8e));
      leg.position.set(sx * 13, 7.5, sz * (z + 0.6)); level.add(leg);
    }
    level.add(frame, screen);
  }
  return draw;
}
function buildConfetti(level) {
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.55, 0.9), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), CONFETTI);
  const bits = Array.from({ length: CONFETTI }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), spin: 0 }));
  const color = new THREE.Color(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), axis = new THREE.Vector3(1, 1, 0.3).normalize(), one = new THREE.Vector3(1, 1, 1);
  let left = 0;
  for (let i = 0; i < CONFETTI; i++) mesh.setColorAt(i, color.set(0xffffff));
  mesh.visible = false; mesh.frustumCulled = false;
  level.add(mesh);
  return {
    burst(z, team) {
      left = 3;
      mesh.visible = true;
      bits.forEach((b, i) => {
        b.p.set((Math.random() - 0.5) * 22, 1 + Math.random() * 4, z);
        b.v.set((Math.random() - 0.5) * 22, 10 + Math.random() * 18, -Math.sign(z) * Math.random() * 20);
        b.spin = Math.random() * 6.3;
        mesh.setColorAt(i, color.set(i % 3 ? TEAMS[team].color : PLAIN[i % PLAIN.length]));
      });
      mesh.instanceColor.needsUpdate = true;
    },
    update(dt) {
      if (!mesh.visible) return;
      left -= dt;
      if (left <= 0) { mesh.visible = false; return; }
      bits.forEach((b, i) => {
        b.v.y -= 16 * dt; b.v.multiplyScalar(Math.exp(-1.1 * dt));
        b.p.addScaledVector(b.v, dt); b.spin += dt * 9;
        if (b.p.y < 0.1) { b.p.y = 0.1; b.v.set(0, 0, 0); }
        mesh.setMatrixAt(i, m.compose(b.p, q.setFromAxisAngle(axis, b.spin), one));
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

export function buildStadium(level, field) {
  const { halfW: W, halfL: L } = field;
  const crowd = buildCrowd(level, buildStands(level, W, L));
  buildLights(level, W, L);
  const board = buildBoards(level, L);
  const confetti = buildConfetti(level);
  let time = 0, excitement = 0, celebrating = false;
  return {
    update(dt, world) {
      time += dt;
      const goal = world.celebrate > 0 || (world.over && world.golden);
      if (goal && !celebrating) confetti.burst((world.lastGoal === 0 ? 1 : -1) * L, world.lastGoal);
      celebrating = goal;
      const want = goal || world.over ? 1 : 0;
      excitement += (want - excitement) * Math.min(1, dt * 4);
      if (excitement > 0.02) crowd(time, excitement);
      else if (excitement > 0) { excitement = 0; crowd(time, 0); }
      confetti.update(dt);
      const left = Math.ceil(world.clock);
      board(world.score, goal ? 'GOL!' : world.over ? 'BİTTİ' : world.golden ? 'ALTIN GOL' : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`);
    },
  };
}
