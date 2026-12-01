// Menü kartlarının görselleri: araçlar oyundaki modellerden bir kez çizilir, haritalar pist çizgisinden SVG olur.
import * as THREE from 'three';
import { VEHICLES } from '/shared/sim.js';
import { buildKart } from './vehicles.js';
import { THEMES } from './themes.js';

// araçların saydam zeminli küçük resimleri: list = [{ color, type }] → aynı sırayla dataURL; WebGL açılamazsa boş döner
const cache = new Map();
export function kartPictures(list, width = 240, height = 156) {
  const key = k => k.color + ':' + k.type + ':' + width;
  const missing = list.filter(k => !cache.has(key(k)));
  if (missing.length) draw(missing, width, height, key);
  return list.map(k => cache.get(key(k)) || '');
}
function draw(list, width, height, key) {
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); }
  catch (e) { return; }
  renderer.setSize(width, height, false);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xeaf6ff, 0x8f86a8, 1.6));
  const sun = new THREE.DirectionalLight(0xfff1d6, 2); sun.position.set(4, 8, 6); scene.add(sun);
  const camera = new THREE.PerspectiveCamera(24, width / height, 0.1, 100);
  const view = new THREE.Vector3(0.85, 0.42, 0.75).normalize();         // önden, hafif yandan ve yukarıdan
  for (const item of list) {
    const kart = buildKart(item.color, 0xff5a3c, item.type);
    for (const part of [...kart.flames, ...kart.sparks]) part.visible = false;
    scene.add(kart.root);
    const sphere = new THREE.Box3().setFromObject(kart.body).getBoundingSphere(new THREE.Sphere());
    camera.position.copy(view).multiplyScalar(sphere.radius * 3.9).add(sphere.center);
    camera.lookAt(sphere.center);
    renderer.render(scene, camera);
    cache.set(key(item), renderer.domElement.toDataURL());
    scene.remove(kart.root);
    kart.root.traverse(o => { o.geometry?.dispose(); if (o.material && !o.material.userData.shared) o.material.dispose(); });
  }
  renderer.dispose(); renderer.forceContextLoss();
}
// menü ve lobideki araç kartları: { tür: dataURL }
export function vehiclePreviews() {
  const types = Object.keys(VEHICLES), pictures = kartPictures(types.map(type => ({ color: 0x1f8fff, type })));
  return Object.fromEntries(types.map((type, i) => [type, pictures[i]]));
}

const css = color => (typeof color === 'number' ? '#' + color.toString(16).padStart(6, '0') : color);

// harita kartının resmi: temanın göğü ve zemini üstünde pistin kuş bakışı çizgisi
export function mapPreview(track) {
  const theme = THEMES[track.theme];
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, path = '';
  for (let i = 0; i < track.n; i += 5) {
    const x = track.px[i], z = track.pz[i];
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    path += (i ? 'L' : 'M') + x.toFixed(1) + ' ' + z.toFixed(1);
  }
  const pad = 30, box = [minX - pad, minZ - pad, maxX - minX + pad * 2, maxZ - minZ + pad * 2].map(v => v.toFixed(0)).join(' ');
  const line = (color, width, extra = '') => `<path d="${path}Z" fill="none" stroke="${color}" stroke-width="${width}" stroke-linejoin="round" ${extra}/>`;
  return `<span class="mapart" style="background:linear-gradient(${css(theme.sky.mid)}, ${css(theme.ground[0])})">`
    + `<svg viewBox="${box}" aria-hidden="true">${line('#1b1f3a', 38)}${line(css(theme.curb[1]), 30)}${line(css(theme.road), 19)}`
    + `${line(css(theme.centerLine), 3, 'stroke-dasharray="9 11"')}<circle cx="${track.px[0].toFixed(1)}" cy="${track.pz[0].toFixed(1)}" r="13" fill="#ffd23f" stroke="#1b1f3a" stroke-width="6"/></svg></span>`;
}
