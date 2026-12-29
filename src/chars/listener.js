import * as THREE from 'three';
import { buildRiggedBody, makeRigAnimator } from './rig.js';
import { getMaterial } from '../core/materials.js';

const TAU = Math.PI * 2;

/**
 * Custom skeleton for "청취자" (The Listener): oversized arms, long shins,
 * hunched spine. It walks on two legs but its hands can reach the floor.
 */
const LISTENER_BONES = [
  { name: 'root', parent: null, pos: [0, 0, 0] },
  { name: 'hips', parent: 'root', pos: [0, 1.08, 0] },
  { name: 'spine', parent: 'hips', pos: [0, 0.17, -0.02] },
  { name: 'chest', parent: 'spine', pos: [0, 0.26, 0.01] },
  { name: 'neck', parent: 'chest', pos: [0, 0.12, 0.02] },
  { name: 'head', parent: 'neck', pos: [0, 0.13, 0] },

  { name: 'clavL', parent: 'chest', pos: [0.06, 0.155, 0] },
  { name: 'upperArmL', parent: 'clavL', pos: [0.145, 0.02, 0] },
  { name: 'lowerArmL', parent: 'upperArmL', pos: [0, -0.42, 0] },
  { name: 'handL', parent: 'lowerArmL', pos: [0, -0.4, 0] },

  { name: 'clavR', parent: 'chest', pos: [-0.06, 0.155, 0] },
  { name: 'upperArmR', parent: 'clavR', pos: [-0.145, 0.02, 0] },
  { name: 'lowerArmR', parent: 'upperArmR', pos: [0, -0.42, 0] },
  { name: 'handR', parent: 'lowerArmR', pos: [0, -0.4, 0] },

  { name: 'thighL', parent: 'hips', pos: [0.1, -0.04, 0] },
  { name: 'shinL', parent: 'thighL', pos: [0, -0.5, 0] },
  { name: 'footL', parent: 'shinL', pos: [0, -0.5, 0] },

  { name: 'thighR', parent: 'hips', pos: [-0.1, -0.04, 0] },
  { name: 'shinR', parent: 'thighR', pos: [0, -0.5, 0] },
  { name: 'footR', parent: 'shinR', pos: [0, -0.5, 0] },
];

const TIPS = {
  footL: [0, -0.02, 0.19],
  footR: [0, -0.02, 0.19],
  head: [0, 0.2, 0.02],
  handL: [0, -0.14, 0.02],
  handR: [0, -0.14, 0.02],
};

export function createListener({ scale = 1.0 } = {}) {
  const skin = getMaterial('skin-pale').clone();
  skin.color.setHex(0xb4ada2);
  skin.roughness = 0.62;
  const rag = getMaterial('fabric').clone();
  rag.color.setHex(0x2a2620);
  const teethMat = new THREE.MeshStandardMaterial({ color: 0xd8d2bd, roughness: 0.35, metalness: 0.05 });
  const gumMat = new THREE.MeshStandardMaterial({ color: 0x2a0f10, roughness: 0.55 });

  const body = buildRiggedBody({
    boneDefs: LISTENER_BONES,
    tips: TIPS,
    materials: { suit: skin, skin, vest: skin, glove: skin, boot: skin },
    name: 'listener',
    accessories: (b) => {
      const head = b.bones.head;
      const chest = b.bones.chest;
      const hips = b.bones.hips;

      // elongated skull
      const skull = new THREE.Mesh(new THREE.SphereGeometry(0.125, 18, 14), skin);
      skull.scale.set(0.92, 1.15, 1.28);
      skull.position.set(0, 0.06, -0.02);
      skull.castShadow = true;
      head.add(skull);

      // brow ridge — blind, no eyes
      const brow = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 10), skin);
      brow.scale.set(1.02, 0.42, 0.62);
      brow.position.set(0, 0.045, 0.075);
      brow.castShadow = true;
      head.add(brow);

      // sunken eye sockets (dark, empty)
      for (const s of [-1, 1]) {
        const socket = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), gumMat);
        socket.position.set(s * 0.045, 0.02, 0.105);
        socket.scale.set(1, 0.85, 0.5);
        head.add(socket);
      }

      // jaw hinge
      const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), skin);
      jaw.scale.set(1.0, 0.55, 1.25);
      jaw.position.set(0, -0.075, 0.045);
      jaw.castShadow = true;
      head.add(jaw);

      // mouth cavity
      const cavity = new THREE.Mesh(new THREE.SphereGeometry(0.062, 14, 10), gumMat);
      cavity.scale.set(0.95, 0.7, 1.0);
      cavity.position.set(0, -0.05, 0.06);
      head.add(cavity);

      // ring of teeth
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * TAU;
        const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.0085, 0.045, 5), teethMat);
        const r = 0.052;
        tooth.position.set(Math.cos(a) * r, -0.045 + Math.sin(a) * r * 0.62, 0.072 + Math.sin(a) * 0.028);
        tooth.lookAt(0, -0.05, 0.06);
        tooth.rotateX(Math.PI / 2);
        head.add(tooth);
      }

      // ear membranes
      for (const s of [-1, 1]) {
        const ear = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), skin);
        ear.scale.set(0.18, 1.0, 0.7);
        ear.position.set(s * 0.115, 0.03, -0.01);
        head.add(ear);
      }

      // spine ridges
      for (let i = 0; i < 6; i++) {
        const ridge = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.055, 5), skin);
        ridge.position.set(0, 0.16 - i * 0.075, -0.1 - i * 0.004);
        ridge.rotation.x = -0.5;
        chest.add(ridge);
      }

      // tattered cloth around the waist
      const cloth = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.23, 0.42, 14, 1, true), rag);
      cloth.position.set(0, -0.06, 0);
      cloth.material.side = THREE.DoubleSide;
      hips.add(cloth);

      // long fingers
      for (const side of ['L', 'R']) {
        const hand = b.bones[`hand${side}`];
        for (let i = 0; i < 4; i++) {
          const finger = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.004, 0.17, 5), skin);
          finger.position.set((i - 1.5) * 0.024, -0.14, 0.006);
          finger.rotation.z = (i - 1.5) * 0.06;
          hand.add(finger);
        }
      }
    },
  });

  const animator = makeRigAnimator(body);
  const root = new THREE.Group();
  root.add(body.group);
  root.scale.setScalar(scale);

  const headBone = body.bones.head;
  const baseHeadQuat = headBone.quaternion.clone();

  let twitchT = 0;
  let twitchPhase = 0;

  return {
    root,
    body,
    animator,
    height: 1.95 * scale,
    setState(state, time, opts = {}) {
      animator.play(state === 'stalk' ? 'walk' : state, time, opts);
      headBone.quaternion.copy(baseHeadQuat);

      // unsettling head behaviour layered on top of the gait
      const twitch =
        Math.sin(time * 12.3) * 0.06 * (Math.sin(time * 0.7) > 0.55 ? 1 : 0.15) +
        Math.sin(time * 3.1) * 0.05;
      headBone.rotateZ(twitch * 2.4);
      headBone.rotateX(-0.18 + Math.sin(time * 1.7) * 0.08);
      if (state === 'chase' || state === 'attack') {
        headBone.rotateX(-0.35);
        headBone.rotateZ(Math.sin(time * 22) * 0.05);
      }
      if (state === 'idle') {
        headBone.rotateY(Math.sin(time * 0.6) * 0.6);
        headBone.rotateX(Math.sin(time * 0.9) * 0.2);
      }
      if (state === 'scream') {
        headBone.rotateX(-0.55);
        headBone.rotateZ(Math.sin(time * 30) * 0.08);
      }
      void twitchT;
      void twitchPhase;
    },
    dispose() {
      root.traverse((o) => {
        if (o.isMesh) o.geometry?.dispose?.();
      });
    },
  };
}
