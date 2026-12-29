import * as THREE from 'three';

const V = THREE.Vector3;

/* ------------------------------------------------------------------ *
 * Skeleton
 * ------------------------------------------------------------------ */

export const HUMANOID_BONES = [
  { name: 'root', parent: null, pos: [0, 0, 0] },
  { name: 'hips', parent: 'root', pos: [0, 1.02, 0] },
  { name: 'spine', parent: 'hips', pos: [0, 0.14, 0] },
  { name: 'chest', parent: 'spine', pos: [0, 0.19, 0] },
  { name: 'neck', parent: 'chest', pos: [0, 0.11, 0] },
  { name: 'head', parent: 'neck', pos: [0, 0.1, 0] },

  { name: 'clavL', parent: 'chest', pos: [0.055, 0.14, 0] },
  { name: 'upperArmL', parent: 'clavL', pos: [0.115, 0, 0] },
  { name: 'lowerArmL', parent: 'upperArmL', pos: [0, -0.29, 0] },
  { name: 'handL', parent: 'lowerArmL', pos: [0, -0.25, 0] },

  { name: 'clavR', parent: 'chest', pos: [-0.055, 0.14, 0] },
  { name: 'upperArmR', parent: 'clavR', pos: [-0.115, 0, 0] },
  { name: 'lowerArmR', parent: 'upperArmR', pos: [0, -0.29, 0] },
  { name: 'handR', parent: 'lowerArmR', pos: [0, -0.25, 0] },

  { name: 'thighL', parent: 'hips', pos: [0.095, -0.03, 0] },
  { name: 'shinL', parent: 'thighL', pos: [0, -0.46, 0] },
  { name: 'footL', parent: 'shinL', pos: [0, -0.44, 0] },

  { name: 'thighR', parent: 'hips', pos: [-0.095, -0.03, 0] },
  { name: 'shinR', parent: 'thighR', pos: [0, -0.46, 0] },
  { name: 'footR', parent: 'shinR', pos: [0, -0.44, 0] },
];

export function buildSkeleton(boneDefs = HUMANOID_BONES) {
  const group = new THREE.Group();
  const bones = {};
  const list = [];

  for (const def of boneDefs) {
    const bone = new THREE.Bone();
    bone.name = def.name;
    bone.position.set(def.pos[0], def.pos[1], def.pos[2]);
    if (def.parent) {
      if (!bones[def.parent]) throw new Error(`missing parent bone ${def.parent}`);
      bones[def.parent].add(bone);
    } else {
      group.add(bone);
    }
    bones[def.name] = bone;
    list.push(bone);
  }
  group.updateMatrixWorld(true);
  return { group, bones, list };
}

/** Bone segments in bind pose, used for skin weighting. */
function boneSegments(bones, boneDefs, tips = {}) {
  const segs = {};
  for (const def of boneDefs) {
    const bone = bones[def.name];
    const start = bone.getWorldPosition(new V());
    const childBones = bone.children.filter((c) => c.isBone);
    let end;
    if (tips[def.name]) {
      end = start.clone().add(new V(...tips[def.name]));
    } else if (childBones.length) {
      end = childBones[0].getWorldPosition(new V());
    } else {
      end = start.clone().add(new V(0, -0.08, 0));
    }
    if (end.distanceToSquared(start) < 1e-8) end = start.clone().add(new V(0, 0.05, 0));
    segs[def.name] = { start, end };
  }
  return segs;
}

/* ------------------------------------------------------------------ *
 * Skinning
 * ------------------------------------------------------------------ */

function segDistance(p, a, b) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const apx = p.x - a.x;
  const apy = p.y - a.y;
  const apz = p.z - a.z;
  const lenSq = abx * abx + aby * aby + abz * abz || 1e-6;
  let t = (apx * abx + apy * aby + apz * abz) / lenSq;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = apx - abx * t;
  const dy = apy - aby * t;
  const dz = apz - abz * t;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * Assign up to 3 bone influences per vertex, by inverse distance to the
 * allowed bone segments. Produces smooth joints without hand-painted weights.
 */
export function skinGeometry(geometry, segs, allowed, { power = 3.1, influences = 3 } = {}) {
  const pos = geometry.attributes.position;
  const count = pos.count;
  const indices = new Uint16Array(count * 4);
  const weights = new Float32Array(count * 4);
  const names = allowed.filter((n) => segs[n]);
  const boneIndex = {};
  names.forEach((n, i) => (boneIndex[n] = i));

  // Map bone name -> skeleton index is resolved by the caller through this array
  const order = names.map((n) => n);
  const tmp = [];
  const p = new V();

  for (let v = 0; v < count; v++) {
    p.fromBufferAttribute(pos, v);
    tmp.length = 0;
    let sum = 0;
    for (let i = 0; i < order.length; i++) {
      const s = segs[order[i]];
      const d = Math.max(segDistance(p, s.start, s.end), 0.008);
      const w = 1 / Math.pow(d, power);
      tmp.push({ i, w });
      sum += w;
    }
    tmp.sort((a, b) => b.w - a.w);
    const top = tmp.slice(0, influences);
    const topSum = top.reduce((a, b) => a + b.w, 0) || 1;
    for (let k = 0; k < 4; k++) {
      if (k < top.length) {
        indices[v * 4 + k] = top[k].i;
        weights[v * 4 + k] = top[k].w / topSum;
      } else {
        indices[v * 4 + k] = 0;
        weights[v * 4 + k] = 0;
      }
    }
  }

  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(indices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  return { geometry, bones: order };
}

/**
 * Build a SkinnedMesh whose skinIndex values point into the shared skeleton.
 * Skin indices are remapped from the part-local bone list to skeleton order.
 */
export function skinnedPart(geometry, material, skeleton, partBones) {
  const skeletonIndex = {};
  skeleton.bones.forEach((b, i) => (skeletonIndex[b.name] = i));

  const idx = geometry.attributes.skinIndex;
  const wgt = geometry.attributes.skinWeight;
  for (let v = 0; v < idx.count; v++) {
    for (let k = 0; k < 4; k++) {
      const local = idx.getComponent(v, k);
      const w = wgt.getComponent(v, k);
      if (w <= 0.0001) {
        idx.setComponent(v, k, 0);
        wgt.setComponent(v, k, 0);
        continue;
      }
      const name = partBones[local];
      idx.setComponent(v, k, skeletonIndex[name] ?? 0);
    }
  }
  idx.needsUpdate = true;
  wgt.needsUpdate = true;

  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.bind(skeleton);
  return mesh;
}

/* ------------------------------------------------------------------ *
 * Geometry helpers (all baked into bind-pose world space)
 * ------------------------------------------------------------------ */

/** Tapered capsule between two points. */
export function limbGeometry(a, b, r0, r1, { radial = 12, caps = true, segments = 1 } = {}) {
  const dir = b.clone().sub(a);
  const len = dir.length() || 0.001;
  const geo = new THREE.CylinderGeometry(r1, r0, len, radial, segments, false);
  const q = new THREE.Quaternion().setFromUnitVectors(new V(0, 1, 0), dir.clone().normalize());
  const m = new THREE.Matrix4().compose(a.clone().add(dir.clone().multiplyScalar(0.5)), q, new V(1, 1, 1));
  geo.applyMatrix4(m);

  const parts = [geo];
  if (caps) {
    for (const [center, r] of [[a, r0], [b, r1]]) {
      const cap = new THREE.SphereGeometry(r, radial, 8);
      cap.translate(center.x, center.y, center.z);
      parts.push(cap);
    }
  }
  return mergeSimple(parts);
}

/** Lofted body form from elliptical cross sections. */
export function loftGeometry(sections, { radial = 16, closeBottom = true, closeTop = true } = {}) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const rings = sections.length;

  for (let r = 0; r < rings; r++) {
    const s = sections[r];
    for (let i = 0; i <= radial; i++) {
      const a = (i / radial) * Math.PI * 2;
      const x = (s.cx || 0) + Math.cos(a) * s.rx;
      const z = (s.cz || 0) + Math.sin(a) * s.rz;
      positions.push(x, s.y, z);
      uvs.push(i / radial, r / (rings - 1));
    }
  }
  for (let r = 0; r < rings - 1; r++) {
    for (let i = 0; i < radial; i++) {
      const a = r * (radial + 1) + i;
      const b = a + radial + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const addCap = (section, flip) => {
    const centerIdx = positions.length / 3;
    positions.push(section.cx || 0, section.y, section.cz || 0);
    uvs.push(0.5, 0.5);
    const start = positions.length / 3;
    for (let i = 0; i <= radial; i++) {
      const a = (i / radial) * Math.PI * 2;
      positions.push((section.cx || 0) + Math.cos(a) * section.rx, section.y, (section.cz || 0) + Math.sin(a) * section.rz);
      uvs.push(0.5, 0.5);
    }
    for (let i = 0; i < radial; i++) {
      if (flip) indices.push(centerIdx, start + i, start + i + 1);
      else indices.push(centerIdx, start + i + 1, start + i);
    }
  };
  if (closeBottom) addCap(sections[0], true);
  if (closeTop) addCap(sections[rings - 1], false);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Merge geometries that only carry position/uv/normal. */
export function mergeSimple(geos) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  let offset = 0;
  for (const g of geos) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      positions.push(p.getX(i), p.getY(i), p.getZ(i));
      normals.push(n.getX(i), n.getY(i), n.getZ(i));
      uvs.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
    }
    const idx = g.index;
    if (idx) {
      for (let i = 0; i < idx.count; i++) indices.push(idx.getX(i) + offset);
    } else {
      for (let i = 0; i < p.count; i++) indices.push(i + offset);
    }
    offset += p.count;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/** Sphere with sculpting callback in local unit space. */
export function sculptedSphere(radius, shapeFn, { width = 20, height = 16, scale = [1, 1, 1] } = {}) {
  const geo = new THREE.SphereGeometry(radius, width, height);
  const pos = geo.attributes.position;
  const v = new V();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    v.x *= scale[0];
    v.y *= scale[1];
    v.z *= scale[2];
    shapeFn(v, radius);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

/* ------------------------------------------------------------------ *
 * Character assembly
 * ------------------------------------------------------------------ */

/**
 * Assemble a rigged humanoid. `profile` controls proportions and dress.
 * Returns { object3D, skeleton, bones, height, head, hands }.
 */
export function buildRiggedBody({
  boneDefs = HUMANOID_BONES,
  tips = {},
  skinBones = {},
  materials = {},
  accessories = null,
  name = 'body',
} = {}) {
  const { group, bones, list } = buildSkeleton(boneDefs);
  const skeleton = new THREE.Skeleton(list);
  const segs = boneSegments(bones, boneDefs, tips);
  const parts = [];

  const add = (geo, mat, allowed) => {
    const { geometry } = skinGeometry(geo, segs, allowed);
    const mesh = skinnedPart(geometry, mat, skeleton, allowed);
    mesh.name = `${name}-part`;
    group.add(mesh);
    parts.push(mesh);
    return mesh;
  };

  const bpos = (n) => bones[n].getWorldPosition(new V());
  const solid = (n) => materials[n] || materials.suit || materials.skin;

  // Torso: pelvis -> waist -> chest -> collar
  const chest = bpos('chest');
  const hipsP = bpos('hips');
  const neckP = bpos('neck');
  const torso = loftGeometry(
    [
      { y: hipsP.y - 0.13, rx: 0.145, rz: 0.1 },
      { y: hipsP.y - 0.02, rx: 0.16, rz: 0.108 },
      { y: hipsP.y + 0.12, rx: 0.142, rz: 0.098 },
      { y: chest.y + 0.02, rx: 0.168, rz: 0.112 },
      { y: chest.y + 0.1, rx: 0.175, rz: 0.115 },
      { y: neckP.y - 0.01, rx: 0.125, rz: 0.09 },
    ],
    { radial: 18 },
  );
  add(torso, solid('suit'), ['hips', 'spine', 'chest', 'neck']);

  // Neck
  add(limbGeometry(bpos('neck'), bpos('head'), 0.052, 0.05, { radial: 10 }), solid('skin'), ['neck', 'head', 'chest']);

  // Arms
  for (const side of ['L', 'R']) {
    const up = bpos(`upperArm${side}`);
    const lo = bpos(`lowerArm${side}`);
    const hand = bpos(`hand${side}`);
    const allowed = ['chest', `clav${side}`, `upperArm${side}`, `lowerArm${side}`, `hand${side}`];
    add(limbGeometry(up, lo, 0.055, 0.042, { radial: 10 }), solid('suit'), allowed);
    add(limbGeometry(lo, hand, 0.043, 0.033, { radial: 10 }), solid('suit'), allowed);
    // glove
    const glove = new THREE.BoxGeometry(0.075, 0.115, 0.052);
    glove.translate(hand.x, hand.y - 0.045, hand.z + 0.005);
    add(glove, solid('glove'), [`hand${side}`, `lowerArm${side}`]);
    // shoulder pad
    const pad = new THREE.SphereGeometry(0.072, 12, 10);
    pad.scale(1, 0.8, 1);
    pad.translate(up.x, up.y + 0.005, up.z);
    add(pad, solid('vest'), allowed);
  }

  // Legs
  for (const side of ['L', 'R']) {
    const th = bpos(`thigh${side}`);
    const sh = bpos(`shin${side}`);
    const ft = bpos(`foot${side}`);
    const allowed = ['hips', `thigh${side}`, `shin${side}`, `foot${side}`];
    add(limbGeometry(th, sh, 0.082, 0.055, { radial: 12 }), solid('suit'), allowed);
    add(limbGeometry(sh, ft, 0.056, 0.042, { radial: 12 }), solid('suit'), allowed);
    // boot
    const boot = new THREE.BoxGeometry(0.098, 0.1, 0.24);
    boot.translate(ft.x, ft.y - 0.04, ft.z + 0.055);
    add(boot, solid('boot'), [`foot${side}`, `shin${side}`]);
  }

  // Head
  const head = bpos('head');
  const headGeo = sculptedSphere(0.1, (v) => {
    v.z *= 0.96;
    if (v.y < -0.02) v.z *= 0.94;
    if (v.y < -0.05) v.x *= 0.88;
  }, { width: 22, height: 18, scale: [0.95, 1.12, 1] });
  headGeo.translate(head.x, head.y + 0.02, head.z);
  add(headGeo, solid('skin'), ['head', 'neck']);

  const body = { group, bones, skeleton, parts, boneDefs };
  if (accessories) accessories(body, { bpos, add, materials });
  return body;
}

/* ------------------------------------------------------------------ *
 * Animation
 * ------------------------------------------------------------------ */

function captureRest(bones) {
  const rest = {};
  for (const [name, b] of Object.entries(bones)) {
    rest[name] = { quat: b.quaternion.clone(), pos: b.position.clone() };
  }
  return rest;
}

const _e = new THREE.Euler();

function rot(bone, rest, x, y, z) {
  _e.set(x, y, z, 'XYZ');
  bone.quaternion.setFromEuler(_e);
  void rest;
}

const smoothstep = (t) => t * t * (3 - 2 * t);

/**
 * Procedural animation. `state` is one of:
 * idle | walk | run | crouch | crouchwalk | scared | dead | reach | crawl
 */
export function animateHumanoid(rig, state, time, opts = {}) {
  const { bones, rest } = rig;
  const speed = opts.speed ?? 1;
  const intensity = opts.intensity ?? 1;
  const b = bones;
  const r = rest;

  // reset
  for (const name in b) {
    b[name].quaternion.copy(r[name].quat);
    b[name].position.copy(r[name].pos);
  }

  const p = time * 2.2 * speed;
  const breathe = Math.sin(time * 1.35) * 0.5 + 0.5;

  if (state === 'idle') {
    b.chest.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(breathe * 0.02, Math.sin(time * 0.4) * 0.05, 0)));
    b.spine.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.01, Math.sin(time * 0.31) * 0.06, 0)));
    b.head.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.sin(time * 0.23) * 0.06, Math.sin(time * 0.17 + 1) * 0.16, 0)));
    for (const s of ['L', 'R']) {
      b[`upperArm${s}`].quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.05, 0, s === 'L' ? -0.08 : 0.08)));
      b[`lowerArm${s}`].quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.18 - breathe * 0.02, 0, 0)));
    }
    b.hips.position.y += Math.sin(time * 1.35) * 0.004;
  }

  if (state === 'walk' || state === 'run' || state === 'crouchwalk') {
    const isRun = state === 'run';
    const crouch = state === 'crouchwalk';
    const amp = (isRun ? 0.85 : crouch ? 0.34 : 0.5) * intensity;
    const swing = Math.sin(p);
    const swing2 = Math.sin(p + Math.PI);

    b.thighL.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-swing * amp, 0, 0)));
    b.thighR.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-swing2 * amp, 0, 0)));
    b.shinL.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.max(0, -swing + 0.25) * amp * 1.5, 0, 0)));
    b.shinR.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.max(0, -swing2 + 0.25) * amp * 1.5, 0, 0)));
    b.footL.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(swing * 0.2, 0, 0)));
    b.footR.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(swing2 * 0.2, 0, 0)));

    b.upperArmL.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(swing * amp * 0.75, 0, -0.09)));
    b.upperArmR.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(swing2 * amp * 0.75, 0, 0.09)));
    b.lowerArmL.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.35 - Math.max(0, -swing) * 0.5, 0, 0)));
    b.lowerArmR.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.35 - Math.max(0, -swing2) * 0.5, 0, 0)));

    b.spine.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(isRun ? -0.18 : crouch ? -0.3 : -0.05, swing * 0.07, 0)));
    b.chest.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, swing * -0.05, 0)));
    b.head.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(isRun ? 0.14 : 0.04, Math.sin(time * 0.7) * 0.08, 0)));

    b.hips.position.y += Math.abs(Math.sin(p)) * (isRun ? 0.045 : 0.022) - (isRun ? 0.01 : 0.012);
    b.hips.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.sin(p) * 0.06, Math.sin(p) * 0.03)));

    if (crouch) {
      b.hips.position.y -= 0.28;
      b.thighL.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.5, 0, 0)));
      b.thighR.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.5, 0, 0)));
      b.shinL.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.85, 0, 0)));
      b.shinR.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.85, 0, 0)));
    }
  }

  if (state === 'crouch') {
    b.hips.position.y -= 0.3;
    b.thighL.quaternion.setFromEuler(new THREE.Euler(-0.55, 0, 0));
    b.thighR.quaternion.setFromEuler(new THREE.Euler(-0.55, 0, 0));
    b.shinL.quaternion.setFromEuler(new THREE.Euler(0.9, 0, 0));
    b.shinR.quaternion.setFromEuler(new THREE.Euler(0.9, 0, 0));
    b.spine.quaternion.setFromEuler(new THREE.Euler(-0.28, 0, 0));
    b.upperArmL.quaternion.setFromEuler(new THREE.Euler(-0.3, 0, -0.12));
    b.upperArmR.quaternion.setFromEuler(new THREE.Euler(-0.3, 0, 0.12));
    b.lowerArmL.quaternion.setFromEuler(new THREE.Euler(-0.6, 0, 0));
    b.lowerArmR.quaternion.setFromEuler(new THREE.Euler(-0.6, 0, 0));
    b.head.quaternion.setFromEuler(new THREE.Euler(0.22, Math.sin(time * 0.6) * 0.1, 0));
  }

  if (state === 'scared') {
    const shake = Math.sin(time * 34) * 0.02;
    b.spine.quaternion.setFromEuler(new THREE.Euler(0.06, 0, shake));
    b.upperArmL.quaternion.setFromEuler(new THREE.Euler(-1.5, 0, -0.5 + shake));
    b.upperArmR.quaternion.setFromEuler(new THREE.Euler(-1.5, 0, 0.5 - shake));
    b.lowerArmL.quaternion.setFromEuler(new THREE.Euler(-1.2, 0, 0));
    b.lowerArmR.quaternion.setFromEuler(new THREE.Euler(-1.2, 0, 0));
    b.head.quaternion.setFromEuler(new THREE.Euler(-0.2, Math.sin(time * 9) * 0.12, 0));
  }

  if (state === 'dead') {
    const t = Math.min(1, (opts.deadTime ?? 0) * 1.6);
    const s = smoothstep(t);
    b.hips.position.y -= 0.85 * s;
    b.hips.quaternion.setFromEuler(new THREE.Euler(0, 0, 1.45 * s));
    b.spine.quaternion.setFromEuler(new THREE.Euler(-0.2 * s, 0, -0.2 * s));
    b.thighL.quaternion.setFromEuler(new THREE.Euler(-1.1 * s, 0, 0.2 * s));
    b.thighR.quaternion.setFromEuler(new THREE.Euler(-0.5 * s, 0, -0.3 * s));
    b.shinL.quaternion.setFromEuler(new THREE.Euler(0.9 * s, 0, 0));
    b.shinR.quaternion.setFromEuler(new THREE.Euler(0.4 * s, 0, 0));
    b.upperArmL.quaternion.setFromEuler(new THREE.Euler(-0.6 * s, 0, -1.1 * s));
    b.upperArmR.quaternion.setFromEuler(new THREE.Euler(-0.3 * s, 0, 1.2 * s));
    b.head.quaternion.setFromEuler(new THREE.Euler(0.3 * s, 0, 0.5 * s));
  }

  if (state === 'reach') {
    const reach = Math.sin(time * 1.6) * 0.12;
    b.spine.quaternion.setFromEuler(new THREE.Euler(-0.1, 0, 0));
    b.upperArmL.quaternion.setFromEuler(new THREE.Euler(-1.9 + reach, 0, -0.16));
    b.upperArmR.quaternion.setFromEuler(new THREE.Euler(-1.9 - reach, 0, 0.16));
    b.lowerArmL.quaternion.setFromEuler(new THREE.Euler(-0.2, 0, 0));
    b.lowerArmR.quaternion.setFromEuler(new THREE.Euler(-0.2, 0, 0));
    b.head.quaternion.setFromEuler(new THREE.Euler(-0.1, 0, 0));
  }
}

export function makeRigAnimator(body) {
  const rest = captureRest(body.bones);
  const rig = { bones: body.bones, rest, skeleton: body.skeleton };
  return {
    rig,
    play(state, time, opts) {
      animateHumanoid(rig, state, time, opts);
    },
  };
}

/* ------------------------------------------------------------------ *
 * Utilities
 * ------------------------------------------------------------------ */

export function makeNameTag(text, color = '#e8d79a') {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 512, 128);
  ctx.font = '600 54px "Malgun Gothic", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(0, 26, 512, 76);
  ctx.fillStyle = color;
  ctx.fillText(text, 256, 66);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
  sprite.scale.set(0.9, 0.225, 1);
  sprite.position.y = 2.05;
  sprite.renderOrder = 10;
  return sprite;
}

/** Simple capsule-only placeholder used before a rig finishes loading. */
export function makeFallbackFigure(color = 0x333333) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.8 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.9, 4, 8), mat);
  body.position.y = 1.1;
  body.castShadow = true;
  g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), mat);
  head.position.y = 1.75;
  head.castShadow = true;
  g.add(head);
  return g;
}
