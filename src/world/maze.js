import * as THREE from 'three';
import { getMaterial, makeLightShaft } from '../core/materials.js';
import { mergeSimple } from '../chars/rig.js';

const V = THREE.Vector3;

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

/** Box geometry whose UVs are scaled by real-world size, so texture density
 *  is consistent on small trim and big walls alike. */
export function makeBox(w, h, d, uvPerMeter = 0.5) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv;
  const k = uvPerMeter;
  // BoxGeometry face order: +x, -x, +y, -y, +z, -z (4 verts each)
  const dims = [
    [d, h], [d, h],
    [w, d], [w, d],
    [w, h], [w, h],
  ];
  for (let f = 0; f < 6; f++) {
    const [su, sv] = dims[f];
    for (let i = 0; i < 4; i++) {
      const idx = f * 4 + i;
      uv.setXY(idx, uv.getX(idx) * su * k, uv.getY(idx) * sv * k);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

function planeGeo(w, d, uvPerMeter = 0.5) {
  const geo = new THREE.PlaneGeometry(w, d);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * w * uvPerMeter, uv.getY(i) * d * uvPerMeter);
  }
  uv.needsUpdate = true;
  return geo;
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------------ *
 * Signage / decals (canvas textures)
 * ------------------------------------------------------------------ */

const signCache = new Map();

export function makeSignTexture(lines, { warn = false, w = 512, h = 256 } = {}) {
  const key = lines.join('|') + warn;
  if (signCache.has(key)) return signCache.get(key);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = warn ? '#8d7a1c' : '#1d2226';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = warn ? '#2a2408' : '#0b0e10';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, w - 14, h - 14);
  ctx.fillStyle = warn ? '#151204' : '#c9c2b0';
  ctx.font = `bold ${Math.floor(h / (lines.length + 1.4))}px "Malgun Gothic", sans-serif`;
  ctx.textAlign = 'center';
  lines.forEach((line, i) => {
    ctx.fillText(line, w / 2, (h / (lines.length + 1)) * (i + 1) + 8);
  });
  // grime
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = `rgba(10,8,6,${Math.random() * 0.22})`;
    ctx.fillRect(Math.random() * w, Math.random() * h, Math.random() * 40, Math.random() * 26);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  signCache.set(key, tex);
  return tex;
}

function makeStainTexture(size = 256, color = 'rgba(52,10,8,') {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  const cx = size / 2;
  const cy = size / 2;
  for (let i = 0; i < 26; i++) {
    const r = size * (0.06 + Math.random() * 0.3);
    const a = Math.random() * Math.PI * 2;
    const d = Math.random() * size * 0.22;
    const g = ctx.createRadialGradient(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 0, cx + Math.cos(a) * d, cy + Math.sin(a) * d, r);
    g.addColorStop(0, color + (0.22 + Math.random() * 0.3) + ')');
    g.addColorStop(1, color + '0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* ------------------------------------------------------------------ *
 * Level generation
 * ------------------------------------------------------------------ */

export function buildMaze({ seed = 1234, size = 15, cell = 3.7, height = 3.5 } = {}) {
  const rand = rng(seed);
  const group = new THREE.Group();
  group.name = 'level';

  // --- grid: 1 = wall
  const grid = Array.from({ length: size }, () => new Array(size).fill(1));
  const carve = (x, z) => {
    if (x <= 0 || z <= 0 || x >= size - 1 || z >= size - 1) return;
    grid[z][x] = 0;
    const dirs = [
      [2, 0],
      [-2, 0],
      [0, 2],
      [0, -2],
    ].sort(() => rand() - 0.5);
    for (const [dx, dz] of dirs) {
      const nx = x + dx;
      const nz = z + dz;
      if (nx > 0 && nz > 0 && nx < size - 1 && nz < size - 1 && grid[nz][nx] === 1) {
        grid[z + dz / 2][x + dx / 2] = 0;
        carve(nx, nz);
      }
    }
  };
  carve(1, 1);

  // --- loops so co-op players are not stuck in dead ends
  for (let i = 0; i < Math.floor(size * 1.6); i++) {
    const x = 2 + Math.floor(rand() * (size - 4));
    const z = 2 + Math.floor(rand() * (size - 4));
    if (grid[z][x] === 1) {
      const horiz = grid[z][x - 1] === 0 && grid[z][x + 1] === 0;
      const vert = grid[z - 1][x] === 0 && grid[z + 1][x] === 0;
      if (horiz || vert) grid[z][x] = 0;
    }
  }

  // --- rooms: clear rectangular areas, keep a border
  const rooms = [];
  const roomCount = 4;
  for (let attempt = 0; attempt < 40 && rooms.length < roomCount; attempt++) {
    const rw = 2 + Math.floor(rand() * 2);
    const rh = 2 + Math.floor(rand() * 2);
    const rx = 2 + Math.floor(rand() * (size - rw - 4));
    const rz = 2 + Math.floor(rand() * (size - rh - 4));
    const overlaps = rooms.some((r) => Math.abs(r.x - rx) < r.w + 2 && Math.abs(r.z - rz) < r.h + 2);
    if (overlaps) continue;
    let hasNeighbour = false;
    for (let z = rz - 1; z <= rz + rh; z++) {
      for (let x = rx - 1; x <= rx + rw; x++) {
        if (grid[z]?.[x] === 0) hasNeighbour = true;
      }
    }
    if (!hasNeighbour) continue;
    for (let z = rz; z < rz + rh; z++) {
      for (let x = rx; x < rx + rw; x++) grid[z][x] = 0;
    }
    rooms.push({ x: rx, z: rz, w: rw, h: rh });
  }

  // --- free cells and BFS distances from spawn
  const free = [];
  for (let z = 1; z < size - 1; z++) {
    for (let x = 1; x < size - 1; x++) if (grid[z][x] === 0) free.push([x, z]);
  }
  const spawnCell = [1, 1];
  const dist = new Map();
  const q = [spawnCell];
  dist.set('1,1', 0);
  while (q.length) {
    const [x, z] = q.shift();
    const d = dist.get(`${x},${z}`);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const nz = z + dz;
      if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
      if (grid[nz][nx] !== 0) continue;
      const k = `${nx},${nz}`;
      if (dist.has(k)) continue;
      dist.set(k, d + 1);
      q.push([nx, nz]);
    }
  }
  const sorted = [...free].sort((a, b) => (dist.get(`${b[0]},${b[1]}`) ?? 0) - (dist.get(`${a[0]},${a[1]}`) ?? 0));

  const worldOf = (cx, cz) => new V(cx * cell, 0, cz * cell);
  const cellOf = (x, z) => [Math.round(x / cell), Math.round(z / cell)];
  const inBounds = (cx, cz) => cx >= 0 && cz >= 0 && cx < size && cz < size;
  const isWallCell = (cx, cz) => !inBounds(cx, cz) || grid[cz][cx] === 1;

  // --- geometry buckets
  const wallGeos = [];
  const trimGeos = [];
  const floorGeos = [];

  const wallThickness = cell * 0.92;

  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      if (grid[z][x] !== 1) continue;
      const neighbours = [
        [1, 0], [-1, 0], [0, 1], [0, -1],
      ];
      const exposed = neighbours.some(([dx, dz]) => inBounds(x + dx, z + dz) && grid[z + dz][x + dx] === 0);
      if (!exposed) continue;
      const isRoomWall = rooms.some((r) => x >= r.x - 1 && x <= r.x + r.w && z >= r.z - 1 && z <= r.z + r.h);
      const geo = makeBox(wallThickness, height, wallThickness, 0.42);
      geo.translate(x * cell, height / 2, z * cell);
      wallGeos.push(geo);

      // baseboard + top trim on exposed sides
      if (rng(x * 73 + z * 131)() > 0.15) {
        for (const [dx, dz] of neighbours) {
          const nx = x + dx;
          const nz = z + dz;
          if (!(inBounds(nx, nz) && grid[nz][nx] === 0)) continue;
          const bx = x * cell + dx * wallThickness * 0.5;
          const bz = z * cell + dz * wallThickness * 0.5;
          const base = makeBox(dx ? 0.06 : wallThickness, 0.14, dz ? 0.06 : wallThickness, 1.2);
          base.translate(bx, 0.07, bz);
          trimGeos.push(base);
          const top = makeBox(dx ? 0.05 : wallThickness, 0.1, dz ? 0.05 : wallThickness, 1.2);
          top.translate(bx, height - 0.08, bz);
          trimGeos.push(top);
        }
      }
      void isRoomWall;
    }
  }

  const wallMat = getMaterial('concrete');
  const walls = new THREE.Mesh(mergeSimple(wallGeos), wallMat);
  walls.castShadow = true;
  walls.receiveShadow = true;
  walls.name = 'walls';
  group.add(walls);

  const trims = new THREE.Mesh(mergeSimple(trimGeos), getMaterial('rust'));
  trims.castShadow = false;
  trims.receiveShadow = true;
  group.add(trims);

  // floor + ceiling
  const span = size * cell;
  const floor = new THREE.Mesh(planeGeo(span, span, 0.28), getMaterial('floor'));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(span / 2 - cell / 2, 0, span / 2 - cell / 2);
  floor.receiveShadow = true;
  floorGeos.push(floor);
  group.add(floor);

  const ceiling = new THREE.Mesh(planeGeo(span, span, 0.2), getMaterial('concrete-dark'));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(span / 2 - cell / 2, height, span / 2 - cell / 2);
  ceiling.receiveShadow = true;
  group.add(ceiling);

  // ceiling beams
  const beamGeos = [];
  for (let i = 0; i < size; i += 2) {
    const beam = makeBox(span, 0.18, 0.24, 0.9);
    beam.translate(span / 2 - cell / 2, height - 0.1, i * cell);
    beamGeos.push(beam);
  }
  const beams = new THREE.Mesh(mergeSimple(beamGeos), getMaterial('metal-dark'));
  beams.castShadow = false;
  beams.receiveShadow = true;
  group.add(beams);

  // --- lamps
  const lamps = [];
  const lampMatBulb = getMaterial('emissive-warm');
  const lampCageMat = getMaterial('metal-dark');
  const lampCells = [];
  for (let z = 1; z < size - 1; z += 2) {
    for (let x = 1; x < size - 1; x += 2) {
      if (grid[z][x] !== 0) continue;
      if (rand() > 0.34) continue;
      lampCells.push([x, z]);
    }
  }
  const limitedLampCells = lampCells.slice(0, 8);
  for (const [x, z] of limitedLampCells) {
    const pos = new V(x * cell, height - 0.45, z * cell);
    const lampGroup = new THREE.Group();
    lampGroup.position.copy(pos);

    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), lampMatBulb.clone());
    lampGroup.add(bulb);
    const cage = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.012, 6, 14), lampCageMat);
    cage.rotation.x = Math.PI / 2;
    lampGroup.add(cage);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.4, 5), lampCageMat);
    stem.position.y = 0.24;
    lampGroup.add(stem);

    const shaft = makeLightShaft(0xffc188, height - 0.5, 1.9, 0.045);
    shaft.position.y = 0.0;
    lampGroup.add(shaft);

    const light = new THREE.PointLight(0xffb877, 7, 11, 2);
    light.position.y = -0.05;
    lampGroup.add(light);

    group.add(lampGroup);
    lamps.push({
      group: lampGroup,
      light,
      bulb,
      baseIntensity: 5.5 + rand() * 3,
      flickerSeed: rand() * 100,
      pos,
      on: true,
      dead: rand() < 0.22,
    });
  }

  // --- props
  const propGroup = new THREE.Group();
  group.add(propGroup);
  const barrelMat = getMaterial('rust');
  const crateMat = getMaterial('wood');
  const metalMat = getMaterial('metal');

  const spawnProp = (x, z) => {
    const r = rand();
    const px = x * cell + (rand() - 0.5) * cell * 0.55;
    const pz = z * cell + (rand() - 0.5) * cell * 0.55;
    if (r < 0.3) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.88, 14), barrelMat);
      b.position.set(px, 0.44, pz);
      b.rotation.y = rand() * 3;
      b.castShadow = b.receiveShadow = true;
      propGroup.add(b);
    } else if (r < 0.6) {
      const size = 0.5 + rand() * 0.35;
      const c = new THREE.Mesh(makeBox(size, size, size, 1.1), crateMat);
      c.position.set(px, size / 2, pz);
      c.rotation.y = rand() * 3;
      c.castShadow = c.receiveShadow = true;
      propGroup.add(c);
      if (rand() > 0.5) {
        const c2 = new THREE.Mesh(makeBox(size * 0.7, size * 0.7, size * 0.7, 1.1), crateMat);
        c2.position.set(px + 0.1, size + size * 0.35, pz);
        c2.rotation.y = rand() * 3;
        c2.castShadow = true;
        propGroup.add(c2);
      }
    } else if (r < 0.78) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, cell * 0.9, 10), metalMat);
      pipe.rotation.z = Math.PI / 2;
      pipe.position.set(px, 0.5 + rand() * 0.6, pz);
      pipe.rotation.y = rand() * 3;
      pipe.castShadow = true;
      propGroup.add(pipe);
    } else {
      // puddle
      const p = new THREE.Mesh(
        new THREE.CircleGeometry(0.5 + rand() * 0.8, 18),
        new THREE.MeshStandardMaterial({
          color: 0x0a1014,
          roughness: 0.04,
          metalness: 0.7,
          transparent: true,
          opacity: 0.85,
        }),
      );
      p.rotation.x = -Math.PI / 2;
      p.position.set(px, 0.012, pz);
      p.receiveShadow = false;
      propGroup.add(p);
    }
  };

  free.forEach(([x, z]) => {
    if (rand() < 0.55) spawnProp(x, z);
  });

  // signs and stains on walls
  const wallFaces = [];
  for (let z = 1; z < size - 1; z++) {
    for (let x = 1; x < size - 1; x++) {
      if (grid[z][x] !== 1) continue;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const nz = z + dz;
        if (inBounds(nx, nz) && grid[nz][nx] === 0) {
          wallFaces.push({ x, z, dx, dz });
        }
      }
    }
  }
  const signTexts = [
    ['하데스 관측소', 'A-2 구역 · 출입 금지'],
    ['경고', '저주파 측정 중 · 보호구 착용'],
    ['비상구', '이 방향 아님'],
    ['연구동', 'B-1 · 통신실'],
    ['주의', '바닥 결빙'],
    ['', '대피로 폐쇄'],
  ];
  const stainTex = makeStainTexture();
  const stainMat = new THREE.MeshBasicMaterial({ map: stainTex, transparent: true, depthWrite: false, opacity: 0.85 });
  for (let i = 0; i < Math.min(14, wallFaces.length); i++) {
    const f = wallFaces[Math.floor(rand() * wallFaces.length)];
    const posx = f.x * cell + f.dx * (wallThickness * 0.5 + 0.02);
    const posz = f.z * cell + f.dz * (wallThickness * 0.5 + 0.02);
    if (rand() < 0.55) {
      const text = signTexts[Math.floor(rand() * signTexts.length)];
      const tex = makeSignTexture(text.filter(Boolean), { warn: text[0] === '경고' || text[0] === '주의' });
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(1.1, 0.55),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0.1, emissive: 0x0a0a08, emissiveIntensity: 0.4 }),
      );
      sign.position.set(posx, 1.75, posz);
      sign.rotation.y = Math.atan2(f.dx, f.dz);
      sign.receiveShadow = true;
      group.add(sign);
    } else {
      const stain = new THREE.Mesh(new THREE.PlaneGeometry(1.4 + rand(), 1.4 + rand()), stainMat);
      stain.position.set(posx, 0.75 + rand() * 0.8, posz);
      stain.rotation.y = Math.atan2(f.dx, f.dz);
      stain.rotation.z = rand() * 3;
      group.add(stain);
    }
  }

  // --- doors at room boundaries
  for (const room of rooms) {
    const doorCandidates = [];
    for (let x = room.x - 1; x <= room.x + room.w; x++) {
      for (const z of [room.z - 1, room.z + room.h]) {
        if (grid[z]?.[x] === 0 && grid[z + (z < room.z ? -1 : 1)]?.[x] === 0) doorCandidates.push([x, z, 0]);
      }
    }
    for (let z = room.z - 1; z <= room.z + room.h; z++) {
      for (const x of [room.x - 1, room.x + room.w]) {
        if (grid[z]?.[x] === 0 && grid[z]?.[x + (x < room.x ? -1 : 1)] === 0) doorCandidates.push([x, z, 1]);
      }
    }
    for (let i = 0; i < Math.min(2, doorCandidates.length); i++) {
      const [x, z] = doorCandidates[i];
      const frame = new THREE.Group();
      const vertical = 2.35;
      const postGeo = makeBox(0.12, vertical, 0.12, 1.2);
      const side = cell * 0.34;
      const p1 = new THREE.Mesh(postGeo, getMaterial('metal'));
      p1.position.set(-side, vertical / 2, 0);
      const p2 = new THREE.Mesh(postGeo, getMaterial('metal'));
      p2.position.set(side, vertical / 2, 0);
      const lintel = new THREE.Mesh(makeBox(side * 2 + 0.12, 0.14, 0.14, 1.2), getMaterial('metal'));
      lintel.position.y = vertical;
      frame.add(p1, p2, lintel);
      const panel = new THREE.Mesh(makeBox(side * 1.9, vertical - 0.1, 0.06, 0.9), getMaterial('rust'));
      panel.position.set(side * 0.95, (vertical - 0.1) / 2, 0.1);
      panel.rotation.y = -0.9;
      frame.add(panel);
      frame.position.set(x * cell, 0, z * cell);
      if (doorCandidates[i][2] === 1) frame.rotation.y = Math.PI / 2;
      frame.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
      group.add(frame);
    }
  }

  // --- key / fuse pickups
  const keySpecs = [];
  const used = new Set();
  for (let i = 0; i < 3; i++) {
    let pick = null;
    for (const c of sorted) {
      const k = c.join(',');
      if (used.has(k)) continue;
      pick = c;
      break;
    }
    if (!pick) pick = sorted[i] || [1, 1];
    used.add(pick.join(','));
    keySpecs.push(pick);
    // walk a few cells to the middle of the sorted list for spread
    sorted.splice(0, 0);
    sorted.push(...sorted.splice(Math.min(3, sorted.length - 1), 1));
  }

  const keys = keySpecs.map(([x, z], i) => {
    const holder = new THREE.Group();
    holder.position.set(x * cell, 1.15, z * cell);
    const keyMesh = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.045, 10, 22), getMaterial('key'));
    keyMesh.castShadow = true;
    holder.add(keyMesh);
    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.4, 1.4),
      new THREE.MeshBasicMaterial({
        color: 0xffb228,
        transparent: true,
        opacity: 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    glow.userData.billboard = true;
    holder.add(glow);
    holder.userData.index = i;
    holder.userData.taken = false;
    group.add(holder);
    return { holder, mesh: keyMesh, glow, pos: holder.position.clone(), index: i, taken: false };
  });

  // --- exit marker at spawn
  const exitGeo = new THREE.RingGeometry(0.62, 0.82, 28);
  const exitMat = new THREE.MeshBasicMaterial({ color: 0x2fbf6a, transparent: true, opacity: 0.5, side: THREE.DoubleSide });
  const exitRing = new THREE.Mesh(exitGeo, exitMat);
  exitRing.rotation.x = -Math.PI / 2;
  exitRing.position.set(cell, 0.03, cell);
  group.add(exitRing);

  // --- collision helpers
  const solidAt = (x, z) => {
    const cx = Math.round(x / cell);
    const cz = Math.round(z / cell);
    if (!inBounds(cx, cz)) return true;
    if (grid[cz][cx] === 1) return true;
    // props block roughly too
    return false;
  };
  const collides = (x, z, radius = 0.36) => {
    return (
      solidAt(x + radius, z) ||
      solidAt(x - radius, z) ||
      solidAt(x, z + radius) ||
      solidAt(x, z - radius) ||
      solidAt(x + radius * 0.7, z + radius * 0.7) ||
      solidAt(x - radius * 0.7, z - radius * 0.7) ||
      solidAt(x + radius * 0.7, z - radius * 0.7) ||
      solidAt(x - radius * 0.7, z + radius * 0.7)
    );
  };

  const spawn = new V(spawnCell[0] * cell, 1.65, spawnCell[1] * cell);
  const exit = new V(spawnCell[0] * cell, 0, spawnCell[1] * cell);

  const randomFreeWorld = () => {
    const [x, z] = free[Math.floor(rand() * free.length)];
    return new V(x * cell + (rand() - 0.5) * cell * 0.5, 0, z * cell + (rand() - 0.5) * cell * 0.5);
  };

  const farFree = () => {
    const c = sorted[Math.floor(rand() * Math.min(12, sorted.length))];
    return new V(c[0] * cell, 0, c[1] * cell);
  };

  return {
    group,
    grid,
    size,
    cell,
    height,
    rooms,
    free,
    spawn,
    exit,
    keys,
    lamps,
    collides,
    solidAt,
    worldOf,
    cellOf,
    randomFreeWorld,
    farFree,
    dist,
    doorCount: rooms.length,
  };
}

/** Animate flickering lamps. Call every frame. */
export function updateLamps(lamps, time, threat = 0) {
  for (const lamp of lamps) {
    if (!lamp.light) continue;
    if (lamp.dead) {
      lamp.light.intensity = 0;
      lamp.bulb.material.emissiveIntensity = 0.02;
      continue;
    }
    const s = lamp.flickerSeed;
    const slow = Math.sin(time * 1.3 + s) * 0.5 + 0.5;
    const fast = Math.sin(time * 27 + s * 3) > 0.86 ? 0.25 : 1;
    const sputter = Math.sin(time * 9.1 + s * 2) > 0.97 ? 0.1 : 1;
    const dip = 1 - threat * 0.25;
    const v = (0.62 + slow * 0.38) * fast * sputter * dip;
    lamp.light.intensity = lamp.baseIntensity * v;
    lamp.bulb.material.emissiveIntensity = 6 * v + 0.4;
  }
}
