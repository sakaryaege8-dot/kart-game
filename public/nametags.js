// Diğer oyuncuların aracının üstünde duran isim etiketleri. Yalnızca görünüm.
import * as THREE from 'three';
import { clamp } from '/shared/sim.js';

const HEIGHT = 80;                    // doku yüksekliği (piksel)
const SCREEN = 0.055;                 // etiketin yüksekliği, ekran yüksekliğine göre yaklaşık sabit
const FADE_FROM = 55, FADE_TO = 95;   // bu uzaklıklar arasında solup kaybolur
const FONT = '700 44px Fredoka, "Segoe UI", system-ui, sans-serif';

export function createNameTag(name, color) {
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d');
  g.font = FONT;
  canvas.width = Math.ceil(g.measureText(name).width) + 52;
  canvas.height = HEIGHT;
  g.font = FONT; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.beginPath(); g.roundRect(5, 7, canvas.width - 10, HEIGHT - 14, 24);
  g.fillStyle = '#' + color.toString(16).padStart(6, '0'); g.fill();
  g.lineWidth = 7; g.strokeStyle = '#1b1f3a'; g.stroke();
  // yazı her araç renginde okunsun diye lacivert çizgili beyaz
  g.lineWidth = 9; g.strokeText(name, canvas.width / 2, HEIGHT / 2 + 3);
  g.fillStyle = '#ffffff'; g.fillText(name, canvas.width / 2, HEIGHT / 2 + 3);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, fog: false, sizeAttenuation: false });
  const sprite = new THREE.Sprite(material);
  sprite.center.set(0.5, 0);
  sprite.renderOrder = 10;
  sprite.visible = false;

  return {
    sprite,
    // at: arabanın ekrandaki konumu { x, y, z }; lift: tavandan yüksekliği
    place(at, lift, camera) {
      sprite.position.set(at.x, at.y + lift, at.z);
      const distance = sprite.position.distanceTo(camera.position);
      const fade = clamp((FADE_TO - distance) / (FADE_TO - FADE_FROM), 0, 1);
      sprite.visible = fade > 0;
      material.opacity = fade;
      // sizeAttenuation kapalıyken ölçek görüş açısıyla çarpılır; uzaktakiler biraz küçülür
      const height = SCREEN * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * clamp(1.15 - distance / 130, 0.55, 1);
      sprite.scale.set(height * canvas.width / HEIGHT, height, 1);
    },
    dispose() { texture.dispose(); material.dispose(); },
  };
}
