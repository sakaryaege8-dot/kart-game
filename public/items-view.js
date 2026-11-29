// Eşyaların görünümü: kutular, pistteki nesneler ve kısa efektler. Yalnızca durum okur.
import * as THREE from 'three';

export function createItemsView(scene) {
  const basic = (color, opacity = 1, extra = {}) =>
    new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1, ...extra });
  const add = (parent, geometry, material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); parent.add(m); return m;
  };

  // kutu dokusu: gerçek ve sahte kutu birebir aynı görünür
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64;
  {
    const g = canvas.getContext('2d');
    g.fillStyle = '#ffb21f'; g.fillRect(0, 0, 64, 64);
    g.strokeStyle = '#fff3c4'; g.lineWidth = 8; g.strokeRect(4, 4, 56, 56);
    g.fillStyle = '#5a3200'; g.font = 'bold 44px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('?', 32, 35);
  }
  const boxGeometry = new THREE.BoxGeometry(1.5, 1.5, 1.5);
  const boxMaterial = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, opacity: 0.92 });
  const makeBox = () => { const m = new THREE.Mesh(boxGeometry, boxMaterial); scene.add(m); return m; };

  let boxes = [];
  const hazards = new Map();   // id → nesne
  const hammers = new Map();   // arabaId → çekiç
  const effects = [];          // { object, life, max, update }
  const marks = new Map();     // arabaId → yıldırım çarpması işaretleri
  let time = 0;

  function dispose(object) {
    object.parent?.remove(object);
    object.traverse(o => {
      if (o.geometry && o.geometry !== boxGeometry) o.geometry.dispose();
      if (o.material && o.material !== boxMaterial) o.material.dispose();
    });
  }

  function makeHammer() {
    const pivot = new THREE.Group();
    const wood = new THREE.MeshLambertMaterial({ color: 0x9a6a3a }), metal = new THREE.MeshLambertMaterial({ color: 0x9aa2b0 });
    const arm = new THREE.Group(); pivot.add(arm);
    add(arm, new THREE.BoxGeometry(0.3, 2.6, 0.3), wood, 0, 1.3, 0);
    add(arm, new THREE.BoxGeometry(2.2, 1.2, 1.2), metal, 0, 2.9, 0);
    add(arm, new THREE.BoxGeometry(0.25, 1.35, 1.35), new THREE.MeshLambertMaterial({ color: 0xff8a1f }), 1.15, 2.9, 0);
    add(arm, new THREE.BoxGeometry(0.25, 1.35, 1.35), new THREE.MeshLambertMaterial({ color: 0xff8a1f }), -1.15, 2.9, 0);
    arm.scale.setScalar(0.7);
    pivot.userData.arm = arm;
    return pivot;
  }

  function makeHazard(h, cars, views) {
    if (h.type === 'fake') return makeBox();
    const g = new THREE.Group(); g.position.set(h.x, 0, h.z);
    if (h.type === 'portal') {
      add(g, new THREE.TorusGeometry(2.3, 0.28, 8, 28), basic(0x3fe0d0), 0, 2.4, 0);
      add(g, new THREE.TorusGeometry(1.6, 0.12, 8, 24), basic(0xc8fffa), 0, 2.4, 0);
      add(g, new THREE.CircleGeometry(2.2, 28), basic(0x1b8f9c, 0.55, { side: THREE.DoubleSide }), 0, 2.4, 0);
      const owner = cars.find(c => c.id === h.owner);
      if (owner) g.rotation.y = owner.kart.heading;
    } else if (h.type === 'hole') {
      add(g, new THREE.SphereGeometry(1.3, 16, 12), basic(0x08030f), 0, 1.6, 0);
      for (const [r, tilt] of [[2.2, 1.3], [3, 1.8]]) add(g, new THREE.TorusGeometry(r, 0.14, 6, 32), basic(0xb57bff, 0.85), 0, 1.6, 0).rotation.x = tilt;
      add(g, new THREE.RingGeometry(13.2, 14, 40), basic(0xb57bff, 0.4, { side: THREE.DoubleSide }), 0, 0.12, 0).rotation.x = -Math.PI / 2;
    } else if (h.type === 'beam') {
      const from = views.get(h.owner)?.root.position;
      const a = new THREE.Vector3(from ? from.x : h.x, 1.1, from ? from.z : h.z), b = new THREE.Vector3(h.x2, 1.1, h.z2);
      const beam = add(g, new THREE.CylinderGeometry(0.22, 0.22, Math.max(0.1, a.distanceTo(b)), 8), basic(0x7dff6a, 0.85));
      g.position.set(0, 0, 0);
      beam.position.copy(a).add(b).multiplyScalar(0.5);
      beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize());
    }
    scene.add(g);
    return g;
  }

  function reset() {
    for (const m of boxes) scene.remove(m);
    boxes = [];
    for (const o of hazards.values()) dispose(o);
    hazards.clear();
    for (const o of hammers.values()) dispose(o);
    hammers.clear();
    for (const e of effects) dispose(e.object);
    effects.length = 0;
    for (const o of marks.values()) dispose(o);
    marks.clear();
  }

  function effect(object, life, update) { scene.add(object); effects.push({ object, life, max: life, update }); }

  return {
    reset,
    // olaylardan doğan kısa efektler
    onEvent(ev, views) {
      if (ev.type === 'itemSwing') {
        const view = views.get(ev.car);
        if (!view) return;
        const hammer = makeHammer();
        effect(hammer, 0.4, k => {
          hammer.position.copy(view.root.position); hammer.position.y = 0.8;
          hammer.rotation.y = view.root.rotation.y;
          hammer.userData.arm.rotation.z = -ev.side * Math.min(1, k * 1.8) * 1.7;
          hammer.userData.arm.position.set(0, -0.2, 3);
        });
      } else if (ev.type === 'itemHit' && ev.item === 'lightning') {
        const view = views.get(ev.car);
        if (!view) return;
        const bolt = new THREE.Group(), material = basic(0xfff26b, 0.95);
        for (let i = 0; i < 6; i++) {
          const part = add(bolt, new THREE.BoxGeometry(0.35, 2.4, 0.35), material, (i % 2 ? 0.7 : -0.7), 2.5 + i * 2.1, 0);
          part.rotation.z = i % 2 ? 0.6 : -0.6;
        }
        effect(bolt, 0.4, () => { bolt.position.copy(view.root.position); bolt.visible = Math.random() > 0.2; });
      } else if (ev.type === 'itemBoom') {
        const color = ev.item === 'blackhole' ? 0xb57bff : 0xff5a3c;
        const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), basic(color, 0.8));
        ball.position.set(ev.x, 1.2, ev.z);
        const size = ev.item === 'blackhole' ? 12 : 4;
        effect(ball, 0.45, k => { ball.scale.setScalar(1 + k * size); ball.material.opacity = 0.8 * (1 - k); });
      }
    },

    update(items, cars, views, dt) {
      time += dt;
      const float = m => { m.position.y = 1.15 + Math.sin(time * 3) * 0.15; m.rotation.y = time * 1.4; };
      if (items) {
        while (boxes.length < items.boxes.length) boxes.push(makeBox());
        items.boxes.forEach((b, i) => { boxes[i].position.x = b.x; boxes[i].position.z = b.z; boxes[i].visible = b.t <= 0; float(boxes[i]); });
        const alive = new Set();
        for (const h of items.hazards) {
          if (h.type === 'storm') continue;
          alive.add(h.id);
          let o = hazards.get(h.id);
          if (!o) { o = makeHazard(h, cars, views); hazards.set(h.id, o); }
          if (h.type === 'fake') { o.position.x = h.x; o.position.z = h.z; float(o); }
          else if (h.type === 'portal') { o.children[0].rotation.z = time * 4; o.children[1].rotation.z = -time * 6; }
          else if (h.type === 'hole') {
            o.children[0].scale.setScalar(1 + Math.sin(time * 14) * 0.08);
            o.children[1].rotation.z = time * 5; o.children[2].rotation.z = -time * 3;
          }
        }
        for (const [id, o] of hazards) if (!alive.has(id)) { dispose(o); hazards.delete(id); }
      }

      for (const car of cars) {
        const view = views.get(car.id), k = car.kart;
        if (!view) continue;
        // taşınan çekiç: aracın önünde sallanır
        let hammer = hammers.get(car.id);
        if (k.hammerTimer > 0) {
          if (!hammer) { hammer = makeHammer(); scene.add(hammer); hammers.set(car.id, hammer); }
          hammer.position.copy(view.root.position); hammer.position.y = 0.8;
          hammer.rotation.y = view.root.rotation.y;
          // sürücünün görüşünü kapatmasın diye sağ önde yatık taşınır
          hammer.userData.arm.position.set(-1.2, -0.2, 2.4);
          hammer.userData.arm.rotation.z = 1.05 + Math.sin(time * 6) * 0.2;
        } else if (hammer) { dispose(hammer); hammers.delete(car.id); }
        // yıldırımdan yavaşlayan ya da uyarı alan aracın üstünde dönen kıvılcımlar
        let mark = marks.get(car.id);
        if (k.zapTimer > 0 || k.zapWarn > 0) {
          if (!mark) {
            mark = new THREE.Group();
            const material = basic(0xffe14a);
            for (let i = 0; i < 3; i++) add(mark, new THREE.BoxGeometry(0.28, 0.28, 0.28), material, Math.cos(i * 2.1) * 1.2, 0, Math.sin(i * 2.1) * 1.2);
            scene.add(mark); marks.set(car.id, mark);
          }
          mark.position.copy(view.root.position); mark.position.y = 3.2;
          mark.rotation.y = time * 8;
        } else if (mark) { dispose(mark); marks.delete(car.id); }
      }

      for (let i = effects.length - 1; i >= 0; i--) {
        const e = effects[i];
        e.life -= dt;
        if (e.life <= 0) { dispose(e.object); effects.splice(i, 1); } else e.update(1 - e.life / e.max);
      }
    },
  };
}
