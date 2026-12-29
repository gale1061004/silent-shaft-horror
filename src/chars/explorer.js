import * as THREE from 'three';
import { buildRiggedBody, makeRigAnimator, makeNameTag, limbGeometry, mergeSimple } from './rig.js';
import { getMaterial } from '../core/materials.js';

const V = THREE.Vector3;
const TAU = Math.PI * 2;

/** Attach a mesh to a bone with local offset. */
function attach(bone, mesh, pos = [0, 0, 0], rot = [0, 0, 0], scale = null) {
  mesh.position.set(pos[0], pos[1], pos[2]);
  mesh.rotation.set(rot[0], rot[1], rot[2]);
  if (scale) mesh.scale.set(scale[0], scale[1], scale[2]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  bone.add(mesh);
  return mesh;
}

function matClone(name, overrides = {}) {
  const m = getMaterial(name).clone();
  Object.assign(m, overrides);
  return m;
}

export function createExplorer({
  suitTint = 0xb9a894,
  vestTint = 0x9aa08c,
  accent = 0xffa53a,
  name = '',
  showName = false,
  headlamp = true,
} = {}) {
  const suit = matClone('coverall', { color: suitTint });
  const vest = matClone('vest', { color: vestTint });
  const glove = matClone('leather', { color: 0x6b6055 });
  const boot = matClone('leather', { color: 0x3a342d });
  const skin = getMaterial('skin');
  const darkMetal = getMaterial('metal-dark');
  const steel = getMaterial('metal');
  const glass = matClone('glass', { opacity: 0.55, color: 0x0a1416 });
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0x000000,
    emissive: accent,
    emissiveIntensity: 8,
    roughness: 1,
  });

  const body = buildRiggedBody({
    materials: { suit, vest, glove, boot, skin },
    name: 'explorer',
    accessories: (b, { bpos }) => {
      const head = b.bones.head;
      const chest = b.bones.chest;
      const hips = b.bones.hips;
      const handR = b.bones.handR;
      const handL = b.bones.handL;

      // --- helmet shell
      const shell = new THREE.Mesh(
        new THREE.SphereGeometry(0.128, 20, 14, 0, TAU, 0, Math.PI * 0.62),
        matClone('rust', { color: 0x9a8a6e, roughness: 0.62, metalness: 0.55 }),
      );
      attach(head, shell, [0, 0.035, -0.005], [0.06, 0, 0], [1.04, 1.0, 1.02]);

      // helmet rim
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.124, 0.012, 8, 26), steel);
      attach(head, rim, [0, 0.033, -0.005], [Math.PI / 2 - 0.06, 0, 0]);

      // head lamp housing + lens
      const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.038, 0.04, 14), darkMetal);
      attach(head, housing, [0, 0.075, 0.105], [Math.PI / 2 - 0.25, 0, 0]);
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.012, 14), lampMat);
      attach(head, lens, [0, 0.088, 0.122], [Math.PI / 2 - 0.25, 0, 0]);

      // --- goggles
      const goggleGeo = new THREE.BoxGeometry(0.145, 0.045, 0.035);
      const goggles = new THREE.Mesh(goggleGeo, glass);
      attach(head, goggles, [0, 0.012, 0.093], [-0.08, 0, 0]);
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.098, 0.008, 6, 22), glove);
      attach(head, strap, [0, 0.012, 0], [Math.PI / 2, 0, 0]);

      // --- respirator
      const mask = new THREE.Mesh(new THREE.SphereGeometry(0.06, 14, 10, 0, TAU, 0, Math.PI * 0.6), darkMetal);
      attach(head, mask, [0, -0.055, 0.062], [Math.PI * 0.62, 0, 0], [1.0, 0.9, 0.75]);
      const filter = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.032, 0.045, 14), darkMetal);
      attach(head, filter, [0, -0.085, 0.078], [Math.PI / 2 + 0.3, 0, 0]);

      // --- chest rig: straps + radio
      const strapGeo = new THREE.BoxGeometry(0.035, 0.34, 0.012);
      for (const s of [-1, 1]) {
        const st = new THREE.Mesh(strapGeo, glove);
        attach(chest, st, [s * 0.075, 0.03, 0.098], [0.05, 0, s * 0.12]);
        const back = new THREE.Mesh(strapGeo, glove);
        attach(chest, back, [s * 0.075, 0.03, -0.1], [-0.05, 0, s * 0.12]);
      }
      const radio = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.115, 0.045), darkMetal);
      attach(chest, radio, [0.115, 0.02, 0.082], [0, -0.3, 0]);
      const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.22, 6), steel);
      attach(chest, antenna, [0.135, 0.16, 0.08], [0.1, 0, -0.12]);
      const led = new THREE.Mesh(
        new THREE.SphereGeometry(0.0075, 8, 6),
        new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0x35ff88, emissiveIntensity: 5 }),
      );
      attach(chest, led, [0.115, 0.07, 0.106]);

      // --- backpack + bedroll
      const pack = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.32, 0.13), matClone('fabric' , { color: 0x4a4038 }));
      attach(chest, pack, [0, 0.0, -0.155], [0.04, 0, 0]);
      const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.3, 12), matClone('fabric', { color: 0x2f3a2c }));
      attach(chest, roll, [0, 0.19, -0.15], [0, 0, Math.PI / 2]);

      // --- belt + pouches + rope
      const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.162, 0.162, 0.045, 22, 1, true), matClone('leather', { color: 0x2b241d }));
      attach(hips, belt, [0, 0.02, 0], [0, 0, 0], [1, 1, 0.72]);
      for (const s of [-1, 1]) {
        const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.085, 0.05), matClone('leather', { color: 0x4b3f31 }));
        attach(hips, pouch, [s * 0.12, -0.02, 0.09], [0, 0, s * 0.12]);
      }
      const rope = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.018, 8, 18), matClone('fabric', { color: 0x6b5a42 }));
      attach(hips, rope, [-0.1, -0.03, -0.11], [0.3, 0.4, 0]);

      // --- hand flashlight
      const torch = new THREE.Group();
      const bodyMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.16, 14), darkMetal);
      bodyMesh.rotation.x = Math.PI / 2;
      torch.add(bodyMesh);
      const headMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.028, 0.05, 14), darkMetal);
      headMesh.rotation.x = Math.PI / 2;
      headMesh.position.z = 0.1;
      torch.add(headMesh);
      const glassMesh = new THREE.Mesh(new THREE.CircleGeometry(0.03, 14), lampMat);
      glassMesh.position.z = 0.126;
      torch.add(glassMesh);
      torch.traverse((o) => {
        if (o.isMesh) o.castShadow = true;
      });
      attach(handR, torch, [0, -0.06, 0.02], [Math.PI * 0.5, 0, 0]);

      // --- left hand: carried sample canister
      const canister = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.12, 12), matClone('rust', { color: 0x5c6b66 }));
      attach(handL, canister, [0, -0.08, 0.01], [0, 0, 0]);

      // headlamp light (cheap, wide, no shadow)
      if (headlamp) {
        const spot = new THREE.SpotLight(accent, 3.2, 7, 0.85, 0.7, 1.6);
        spot.position.set(0, 0.075, 0.12);
        const target = new THREE.Object3D();
        target.position.set(0, 0.02, 1.4);
        head.add(spot);
        head.add(target);
        spot.target = target;
        b.lampLight = spot;
      }
    },
  });

  const animator = makeRigAnimator(body);
  const root = new THREE.Group();
  root.add(body.group);
  root.userData.rig = body;

  if (showName && name) {
    const tag = makeNameTag(name);
    root.add(tag);
    root.userData.tag = tag;
  }

  return {
    root,
    body,
    animator,
    height: 1.75,
    setState(state, t, opts) {
      animator.play(state, t, opts);
    },
    dispose() {
      root.traverse((o) => {
        if (o.isMesh) {
          o.geometry?.dispose?.();
        }
      });
    },
  };
}

/** Ceiling lamp prop used around the level. */
export function createCageLamp() {
  const group = new THREE.Group();
  const cage = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.012, 6, 16), getMaterial('metal-dark'));
  cage.rotation.x = Math.PI / 2;
  group.add(cage);
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.06, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffb877, emissiveIntensity: 6, roughness: 1 }),
  );
  group.add(bulb);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.4, 5), getMaterial('metal-dark'));
  rod.position.y = 0.22;
  group.add(rod);
  return { group, bulb };
}

export { attach, matClone, mergeSimple, limbGeometry };
