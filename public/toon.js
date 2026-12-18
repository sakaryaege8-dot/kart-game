// "Parlak oyuncak" tarzı: basamaklı gölgeli malzeme, dış çizgi ve gökyüzü.
import * as THREE from 'three';

export const HORIZON = 0xcdeeff;
const OUTLINE = 0x1b1f3a;

// ışığı üç net basamağa böler (çizgi film gölgesi)
const gradient = new THREE.DataTexture(new Uint8Array([120, 195, 255]), 3, 1, THREE.RedFormat);
gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
gradient.needsUpdate = true;

export function toon(color, extra = {}) {
  return new THREE.MeshToonMaterial({ color, gradientMap: gradient, ...extra });
}

// ters kabuk yöntemi: biraz büyük, yalnızca arka yüzü çizilen koyu kopya
export const outlineMaterial = new THREE.MeshBasicMaterial({ color: OUTLINE, side: THREE.BackSide });
outlineMaterial.userData.shared = true; // görünümler silinirken dispose edilmez

export function addOutline(mesh, thickness = 0.045) {
  mesh.geometry.computeBoundingBox();
  const size = mesh.geometry.boundingBox.getSize(new THREE.Vector3());
  if (Math.min(size.x, size.y, size.z) < 0.1) return mesh; // ince parçalarda çizgi parçayı yutar
  const shell = new THREE.Mesh(mesh.geometry, outlineMaterial);
  shell.scale.set(1 + 2 * thickness / size.x, 1 + 2 * thickness / size.y, 1 + 2 * thickness / size.z);
  mesh.add(shell);
  return mesh;
}

// kıpırdamayan parçaları tek çizimde toplar: aynı malzemeyi (ya da aynı malzeme dizisini) paylaşan meshler → tek mesh.
// Köşe verisi (konum, normal, uv) parçanın yerine taşınır; dizili malzemede gruplar malzemeye göre ardışık olur.
export function mergeStatic(meshes) {
  const material = meshes[0].material, slots = Array.isArray(material) ? material.length : 1;
  const out = { position: [], normal: [], uv: [] }, groups = [];
  const parts = meshes.map(mesh => {
    mesh.updateMatrix();
    const geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    return geo.applyMatrix4(mesh.matrix);
  });
  for (let m = 0; m < slots; m++) {
    const start = out.position.length / 3;
    for (const geo of parts) {
      const ranges = slots > 1 ? geo.groups.filter(g => g.materialIndex === m) : [{ start: 0, count: geo.attributes.position.count }];
      for (const r of ranges) for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]]) {
        const a = geo.attributes[name].array;
        for (let i = r.start * size; i < (r.start + r.count) * size; i++) out[name].push(a[i]);
      }
    }
    groups.push([start, out.position.length / 3 - start, m]);
  }
  for (const geo of parts) geo.dispose();
  const merged = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]]) merged.setAttribute(name, new THREE.Float32BufferAttribute(out[name], size));
  if (slots > 1) for (const g of groups) merged.addGroup(...g);
  return new THREE.Mesh(merged, material);
}

// çok parçalı bir modeli tek renkli-köşe geometrisine ve tek dış çizgiye indirir (araç başına az çizim çağrısı)
export function bake(meshes, thickness = 0.045) {
  const body = { position: [], normal: [], color: [] }, shell = { position: [] };
  const size = new THREE.Vector3(), scale = new THREE.Matrix4();
  for (const mesh of meshes) {
    mesh.updateMatrix();
    const part = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    part.computeBoundingBox(); part.boundingBox.getSize(size);
    if (Math.min(size.x, size.y, size.z) >= 0.1) {
      const outer = part.clone().applyMatrix4(scale.makeScale(1 + 2 * thickness / size.x, 1 + 2 * thickness / size.y, 1 + 2 * thickness / size.z)).applyMatrix4(mesh.matrix);
      for (const v of outer.attributes.position.array) shell.position.push(v);
      outer.dispose();
    }
    part.applyMatrix4(mesh.matrix);
    for (const v of part.attributes.position.array) body.position.push(v);
    for (const v of part.attributes.normal.array) body.normal.push(v);
    const c = mesh.material.color;
    for (let i = 0; i < part.attributes.position.count; i++) body.color.push(c.r, c.g, c.b);
    part.dispose(); mesh.geometry.dispose(); mesh.material.dispose();
  }
  const geometry = (data) => {
    const g = new THREE.BufferGeometry();
    for (const [name, values] of Object.entries(data)) g.setAttribute(name, new THREE.Float32BufferAttribute(values, 3));
    return g;
  };
  const result = new THREE.Mesh(geometry(body), toon(0xffffff, { vertexColors: true }));
  result.castShadow = true;
  result.add(new THREE.Mesh(geometry(shell), outlineMaterial));
  return result;
}

// geçişli gökyüzü ve tombul bulutlar; kamerayla birlikte taşınır
export function createSky() {
  const sky = new THREE.Group();
  const palette = { top: new THREE.Color(), mid: new THREE.Color(), low: new THREE.Color() };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 24, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: palette.top }, mid: { value: palette.mid }, low: { value: palette.low } },
    vertexShader: `varying float h;
      void main() { h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 top, mid, low; varying float h;
      void main() {
        vec3 c = mix(low, mid, smoothstep(0.0, 0.16, h));
        gl_FragColor = vec4(mix(c, top, smoothstep(0.16, 0.7, h)), 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  dome.renderOrder = -1;
  sky.add(dome);

  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const puffG = new THREE.SphereGeometry(1, 14, 10);
  // alt yarısı hafif mavi: hacim hissi
  const colors = [], white = new THREE.Color(0xffffff), shade = new THREE.Color(0xcfe3ff), c = new THREE.Color();
  for (let i = 0; i < puffG.attributes.position.count; i++) {
    c.copy(shade).lerp(white, THREE.MathUtils.smoothstep(puffG.attributes.position.getY(i), -0.4, 0.5));
    colors.push(c.r, c.g, c.b);
  }
  puffG.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const puffM = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  const COUNT = 14;
  for (let i = 0; i < COUNT; i++) {
    const cloud = new THREE.Group();
    const a = (i + rnd() * 0.6) / COUNT * Math.PI * 2, r = 520 + rnd() * 160;
    cloud.position.set(Math.sin(a) * r, 70 + rnd() * 150, Math.cos(a) * r);
    cloud.rotation.y = a;
    const s = 14 + rnd() * 14;
    for (const [x, y, k] of [[-1.5, -0.1, 0.8], [-0.5, 0.25, 1.15], [0.6, 0.15, 1], [1.5, -0.15, 0.7]]) {
      const puff = new THREE.Mesh(puffG, puffM);
      puff.position.set(x * s, y * s, rnd() * s * 0.3);
      puff.scale.set(k * s, k * s * 0.65, k * s * 0.8);
      cloud.add(puff);
    }
    sky.add(cloud);
  }
  // harita temasına göre gök ve bulut renkleri
  sky.userData.paint = ({ top, mid, low, cloud }) => {
    palette.top.set(top); palette.mid.set(mid); palette.low.set(low);
    for (const child of sky.children) if (child !== dome) child.visible = cloud != null;
    if (cloud != null) puffM.color.set(cloud);
  };
  return sky;
}
