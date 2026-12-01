// Yokuşlu haritalar: zemini ve üstündekileri tepelere oturtur. Yalnızca görünüm; yükseklik shared/sim.js'ten gelir.
// ground(x, z): o noktadaki yükseklik.
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const STEP = 0.5;
const slopeX = (ground, x, z) => (ground(x + STEP, z) - ground(x - STEP, z)) / (2 * STEP);
const slopeZ = (ground, x, z) => (ground(x, z + STEP) - ground(x, z - STEP)) / (2 * STEP);

// aracın burnunu yokuşa uyduran x dönüşü (yokuş yukarı eksi)
export function tiltAt(ground, x, z, heading) {
  const sin = Math.sin(heading), cos = Math.cos(heading);
  return -Math.atan((ground(x + sin, z + cos) - ground(x - sin, z - cos)) / 2);
}

// yerdeki geniş şekilleri yamaca yatıran dönüş
export function slopeQuaternion(ground, x, z) {
  const normal = new THREE.Vector3(-slopeX(ground, x, z), 1, -slopeZ(ground, x, z)).normalize();
  return new THREE.Quaternion().setFromUnitVectors(UP, normal);
}

// tepeli zemin düzlemi (render.js bunu -90° yatırır: yerel y = dünya -z, yerel z = yükseklik)
export function createGroundGeometry(ground) {
  const geometry = new THREE.PlaneGeometry(1200, 1200, 400, 400);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, ground(p.getX(i), -p.getY(i)));
  geometry.computeVertexNormals();
  return geometry;
}

// düz kurulmuş haritayı tepelere oturtur: bantların köşeleri tek tek, çok kopyalı süsler eğime göre,
// diğer nesneler bulundukları noktanın yüksekliği kadar kaldırılır
export function drapeLevel(level, ground) {
  const matrix = new THREE.Matrix4(), shear = new THREE.Matrix4();
  for (const object of level.children) {
    if (object.isInstancedMesh) {
      for (let i = 0; i < object.count; i++) {
        object.getMatrixAt(i, matrix);
        const x = matrix.elements[12], z = matrix.elements[14];
        const sx = slopeX(ground, x, z), sz = slopeZ(ground, x, z), h = ground(x, z);
        if (!h && !sx && !sz) continue;
        // yalnızca yükseklik değişir: y' = y + h + sx·(x' − x) + sz·(z' − z)
        shear.set(1, 0, 0, 0,  sx, 1, sz, h - sx * x - sz * z,  0, 0, 1, 0,  0, 0, 0, 1);
        object.setMatrixAt(i, matrix.premultiply(shear));
      }
      object.instanceMatrix.needsUpdate = true;
    } else if (object.userData.drape) {
      const p = object.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + ground(p.getX(i), p.getZ(i)));
      object.geometry.computeVertexNormals();
    } else object.position.y += ground(object.position.x, object.position.z);
  }
}
