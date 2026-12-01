// Glitch yeteneği: kurbanın ekranındaki bozulmalar, yanıltıcı yazılar ve yoldaki sahte araçlar. Yalnızca görünüm.
import * as THREE from 'three';
import { buildKart } from './vehicles.js';

const W = 192, H = 108;
const COLORS = ['#35f2b0', '#ff3bd4', '#3bd4ff', '#ffffff', '#10101c', '#ffe14a'];
const LIES = ['FÜZE GELİYOR', 'TERS YÖN!', 'MOTOR PATLADI', 'SON TUR', 'HATA 0x7F', 'BAĞLANTI KOPTU'];
const pick = list => list[Math.floor(Math.random() * list.length)];

// ekran katmanı: kayan şeritler, kareler, sahte yazılar; oyun görüntüsü de titreyip renk değiştirir
export function createGlitch(overlay, game) {
  overlay.width = W; overlay.height = H;
  const g = overlay.getContext('2d');
  let wait = 0, lie = '', lieTime = 0;
  return {
    update(remaining, dt) {
      if (!(remaining > 0)) {
        if (!overlay.hidden) { overlay.hidden = true; game.style.filter = game.style.transform = ''; }
        return;
      }
      overlay.hidden = false;
      wait -= dt; lieTime -= dt;
      if (wait > 0) return;
      wait = 0.07;
      g.clearRect(0, 0, W, H);
      g.globalAlpha = 0.75;
      for (let i = 0; i < 9; i++) { // yatay şeritler
        g.fillStyle = pick(COLORS);
        g.fillRect(Math.random() < 0.5 ? 0 : Math.random() * W, Math.random() * H, 20 + Math.random() * W, 0.6 + Math.random() * 3);
      }
      for (let i = 0; i < 14; i++) { g.fillStyle = pick(COLORS); g.fillRect(Math.random() * W, Math.random() * H, 2 + Math.random() * 12, 2 + Math.random() * 7); }
      g.globalAlpha = 1;
      if (lieTime <= 0) { lieTime = 0.35 + Math.random() * 0.4; lie = Math.random() < 0.75 ? pick(LIES) : ''; }
      if (lie) {
        const x = W / 2 + (Math.random() - 0.5) * 6, y = H * 0.3 + (Math.random() - 0.5) * 4;
        g.font = '900 13px system-ui, sans-serif'; g.textAlign = 'center';
        g.fillStyle = '#35f2b0'; g.fillText(lie, x - 1.2, y);
        g.fillStyle = '#ff3bd4'; g.fillText(lie, x + 1.2, y);
        g.fillStyle = '#ffffff'; g.fillText(lie, x, y);
      }
      const jump = Math.random() < 0.3;
      game.style.transform = jump ? `translate(${(Math.random() - 0.5) * 36}px, ${(Math.random() - 0.5) * 14}px) skewX(${(Math.random() - 0.5) * 5}deg) scale(1.04)` : '';
      game.style.filter = Math.random() < 0.35 ? `hue-rotate(${Math.floor(Math.random() * 360)}deg) saturate(${1 + Math.random() * 2}) contrast(1.3)` : '';
    },
  };
}

// yolda beliren sahte araçlar: yalnızca ekranı bozulan oyuncu görür, çarpışmaz
export function createGhosts(scene, ground) {
  let cars = [];
  const clear = () => {
    for (const c of cars) {
      scene.remove(c.view.root);
      c.view.root.traverse(o => { o.geometry?.dispose(); if (o.material && !o.material.userData.shared) o.material.dispose(); });
    }
    cars = [];
  };
  const forward = new THREE.Vector2();
  return {
    reset: clear,
    update(me, dt) {
      const k = me?.kart;
      if (!k || !(k.glitchTimer > 0)) { if (cars.length) clear(); return; }
      if (!cars.length) {
        cars = [0xe5383b, 0xf5c518, 0x8d5bd6].map((color, i) => {
          const view = buildKart(color, 0xf4f4f4, ['car', 'truck', 'moto'][i]);
          scene.add(view.root); return { view, wait: 0, ahead: 0, side: 0 };
        });
      }
      forward.set(Math.sin(k.heading), Math.cos(k.heading));
      for (const c of cars) {
        c.wait -= dt;
        if (c.wait <= 0) { c.wait = 0.25 + Math.random() * 0.55; c.ahead = 9 + Math.random() * 22; c.side = (Math.random() - 0.5) * 14; }
        const x = k.x + forward.x * c.ahead + forward.y * c.side, z = k.z + forward.y * c.ahead - forward.x * c.side;
        c.view.root.position.set(x, ground(x, z), z);
        c.view.root.rotation.y = k.heading;
        c.view.root.visible = Math.random() > 0.2;
      }
    },
  };
}
