import * as THREE from 'three';
import { getMaterial } from '../core/materials.js';
import { makeBox } from './maze.js';
import { BOARD_PAGES } from './story.js';
import { createExplorer } from '../chars/explorer.js';

const V = THREE.Vector3;
const TAU = Math.PI * 2;

/* ------------------------------------------------------------------ *
 * Blackboard
 * ------------------------------------------------------------------ */

const BOARD_W = 1024;
const BOARD_H = 620;

function drawBoard(ctx, page, index, total) {
  // slate
  const g = ctx.createLinearGradient(0, 0, BOARD_W, BOARD_H);
  g.addColorStop(0, '#1b2a24');
  g.addColorStop(0.5, '#16241f');
  g.addColorStop(1, '#101a17');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, BOARD_W, BOARD_H);

  // chalk dust clouds
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = `rgba(220,230,220,${Math.random() * 0.02})`;
    ctx.beginPath();
    ctx.ellipse(Math.random() * BOARD_W, Math.random() * BOARD_H, 40 + Math.random() * 120, 20 + Math.random() * 60, Math.random() * 3, 0, TAU);
    ctx.fill();
  }

  // erased ghost writing
  ctx.save();
  ctx.globalAlpha = 0.06;
  ctx.fillStyle = '#dfe8e0';
  ctx.font = 'bold 40px "Malgun Gothic", sans-serif';
  ctx.fillText('7 · 12 · 관측 중지', 90, 120);
  ctx.fillText('소리를 따라가지 말 것', 380, 520);
  ctx.restore();

  const chalk = (alpha = 0.92) => `rgba(232,238,228,${alpha})`;

  // title with hand-drawn feel
  ctx.save();
  ctx.fillStyle = chalk(0.95);
  ctx.font = 'bold 54px "Malgun Gothic", sans-serif';
  ctx.shadowColor = 'rgba(220,230,220,0.35)';
  ctx.shadowBlur = 12;
  ctx.fillText(page.title, 58, 92);
  ctx.restore();

  // underline
  ctx.strokeStyle = chalk(0.5);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(56, 112);
  ctx.bezierCurveTo(240, 108, 420, 118, 560, 110);
  ctx.stroke();

  // body
  ctx.fillStyle = chalk(0.88);
  ctx.font = '30px "Malgun Gothic", sans-serif';
  let y = 176;
  for (const line of page.lines) {
    if (line === '') {
      y += 22;
      continue;
    }
    ctx.save();
    ctx.translate(0, Math.sin(y * 0.7) * 1.2);
    ctx.fillText(line, 60, y);
    ctx.restore();
    y += 42;
  }

  // footer
  ctx.fillStyle = chalk(0.45);
  ctx.font = '22px sans-serif';
  ctx.fillText(`Q  ◀     ${index + 1} / ${total}     ▶  E`, BOARD_W - 330, BOARD_H - 30);

  // chalk ledge smudges
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = `rgba(230,235,225,${Math.random() * 0.05})`;
    ctx.fillRect(Math.random() * BOARD_W, BOARD_H - 12 + Math.random() * 10, Math.random() * 90, 2);
  }
}

export function createBlackboard() {
  const canvas = document.createElement('canvas');
  canvas.width = BOARD_W;
  canvas.height = BOARD_H;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;

  drawBoard(ctx, BOARD_PAGES[0], 0, BOARD_PAGES.length);
  texture.needsUpdate = true;

  const group = new THREE.Group();

  const board = new THREE.Mesh(
    new THREE.PlaneGeometry(4.4, 2.66),
    new THREE.MeshStandardMaterial({
      map: texture,
      roughness: 0.92,
      metalness: 0.0,
      emissive: 0xffffff,
      emissiveMap: texture,
      emissiveIntensity: 0.6,
    }),
  );
  board.position.y = 1.95;
  group.add(board);

  // wooden frame
  const frameMat = getMaterial('wood');
  const frameThickness = 0.1;
  const frameDepth = 0.09;
  const parts = [
    [4.62, frameThickness, frameDepth, 0, 2.66 / 2 + 1.95 - 2.66 / 2 + 1.33],
    [4.62, frameThickness, frameDepth, 0, 0.62],
    [frameThickness, 2.66, frameDepth, -2.26, 1.95],
    [frameThickness, 2.66, frameDepth, 2.26, 1.95],
  ];
  for (const [w, h, d, x, y] of parts) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), frameMat);
    m.position.set(x, y, 0.01);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }

  // chalk tray
  const tray = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.05, 0.14), frameMat);
  tray.position.set(0, 0.58, 0.08);
  group.add(tray);
  for (let i = 0; i < 3; i++) {
    const chalkStick = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.09, 6),
      new THREE.MeshStandardMaterial({ color: 0xe8e8dd, roughness: 0.9 }),
    );
    chalkStick.rotation.z = Math.PI / 2;
    chalkStick.rotation.y = Math.PI / 2;
    chalkStick.position.set(-1 + i * 0.55, 0.61, 0.09);
    group.add(chalkStick);
  }

  let page = 0;
  return {
    group,
    get page() {
      return page;
    },
    setPage(next) {
      page = ((next % BOARD_PAGES.length) + BOARD_PAGES.length) % BOARD_PAGES.length;
      drawBoard(ctx, BOARD_PAGES[page], page, BOARD_PAGES.length);
      texture.needsUpdate = true;
    },
    next() {
      this.setPage(page + 1);
    },
    prev() {
      this.setPage(page - 1);
    },
    title: () => BOARD_PAGES[page].title,
  };
}

/* ------------------------------------------------------------------ *
 * Lobby room
 * ------------------------------------------------------------------ */

export function buildLobby() {
  const group = new THREE.Group();
  group.name = 'lobby';

  const W = 13;
  const D = 15;
  const H = 3.8;

  const wallMat = getMaterial('concrete');
  const floorMat = getMaterial('floor');

  // floor
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  // ceiling
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), getMaterial('concrete-dark'));
  ceil.rotation.x = Math.PI / 2;
  ceil.position.y = H;
  ceil.receiveShadow = true;
  group.add(ceil);

  // walls
  const wallSpecs = [
    [W, H, 0.3, 0, H / 2, -D / 2],
    [W, H, 0.3, 0, H / 2, D / 2],
    [0.3, H, D, -W / 2, H / 2, 0],
    [0.3, H, D, W / 2, H / 2, 0],
  ];
  for (const [w, h, d, x, y, z] of wallSpecs) {
    const m = new THREE.Mesh(makeBox(w, h, d, 0.4), wallMat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }

  // blackboard on the back wall
  const blackboard = createBlackboard();
  blackboard.group.position.set(0, 0, -D / 2 + 0.2);
  group.add(blackboard.group);

  // warm hanging lamp
  const lampLight = new THREE.SpotLight(0xffb070, 58, 13, 1.0, 0.75, 1.4);
  lampLight.position.set(0, H - 0.35, 1.4);
  lampLight.target.position.set(0, 0, -1);
  lampLight.castShadow = true;
  lampLight.shadow.mapSize.set(1024, 1024);
  lampLight.shadow.bias = -0.0012;
  group.add(lampLight, lampLight.target);

  const lampShade = new THREE.Mesh(
    new THREE.ConeGeometry(0.5, 0.42, 20, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x2a2620, roughness: 0.7, metalness: 0.5, side: THREE.DoubleSide }),
  );
  lampShade.position.set(0, H - 0.3, 1.4);
  group.add(lampShade);

  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.085, 12, 10),
    new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffbf88, emissiveIntensity: 7 }),
  );
  bulb.position.set(0, H - 0.46, 1.4);
  group.add(bulb);

  const cord = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008, 0.008, 0.5, 5),
    getMaterial('metal-dark'),
  );
  cord.position.set(0, H - 0.25, 1.4);
  group.add(cord);

  // table with a map and a lantern
  const table = new THREE.Group();
  const top = new THREE.Mesh(makeBox(2.4, 0.08, 1.2, 1.2), getMaterial('wood'));
  top.position.y = 0.88;
  top.castShadow = top.receiveShadow = true;
  table.add(top);
  for (const [x, z] of [[-1.05, -0.45], [1.05, -0.45], [-1.05, 0.45], [1.05, 0.45]]) {
    const leg = new THREE.Mesh(makeBox(0.1, 0.88, 0.1, 1.4), getMaterial('wood'));
    leg.position.set(x, 0.44, z);
    leg.castShadow = true;
    table.add(leg);
  }
  // map sheet
  const mapCanvas = document.createElement('canvas');
  mapCanvas.width = 512;
  mapCanvas.height = 256;
  const mc = mapCanvas.getContext('2d');
  mc.fillStyle = '#cdbf9f';
  mc.fillRect(0, 0, 512, 256);
  mc.strokeStyle = '#4a3a26';
  mc.lineWidth = 3;
  for (let i = 0; i < 16; i++) {
    mc.beginPath();
    mc.moveTo(Math.random() * 512, Math.random() * 256);
    mc.lineTo(Math.random() * 512, Math.random() * 256);
    mc.stroke();
  }
  mc.strokeStyle = '#8b2b22';
  mc.lineWidth = 5;
  mc.beginPath();
  mc.arc(390, 90, 26, 0, TAU);
  mc.stroke();
  mc.font = 'bold 26px "Malgun Gothic"';
  mc.fillStyle = '#3a2f22';
  mc.fillText('A-2 · 하데스', 40, 50);
  mc.fillText('탈출 경로 미확인', 40, 220);
  const mapTex = new THREE.CanvasTexture(mapCanvas);
  mapTex.colorSpace = THREE.SRGBColorSpace;
  const map = new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 0.75),
    new THREE.MeshStandardMaterial({ map: mapTex, roughness: 0.95 }),
  );
  map.rotation.x = -Math.PI / 2;
  map.rotation.z = 0.14;
  map.position.set(-0.2, 0.925, 0);
  table.add(map);
  // lantern
  const lantern = new THREE.PointLight(0xff9a4a, 4.5, 5.5, 2);
  lantern.position.set(0.75, 1.05, 0.1);
  table.add(lantern);
  const lanternBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.08, 0.2, 10),
    new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffa050, emissiveIntensity: 5 }),
  );
  lanternBody.position.set(0.75, 0.99, 0.1);
  table.add(lanternBody);
  table.position.set(0, 0, 2.4);
  group.add(table);

  // lockers along the wall
  for (let i = 0; i < 4; i++) {
    const locker = new THREE.Group();
    const bodyMesh = new THREE.Mesh(makeBox(0.7, 2.0, 0.55, 1.0), getMaterial('rust'));
    bodyMesh.position.y = 1.0;
    bodyMesh.castShadow = bodyMesh.receiveShadow = true;
    locker.add(bodyMesh);
    const door = new THREE.Mesh(makeBox(0.64, 1.86, 0.04, 1.1), getMaterial('metal'));
    door.position.set(0, 1.0, 0.29);
    door.castShadow = true;
    locker.add(door);
    for (let v = 0; v < 3; v++) {
      const vent = new THREE.Mesh(makeBox(0.42, 0.02, 0.01, 2), getMaterial('metal-dark'));
      vent.position.set(0, 1.6 - v * 0.08, 0.315);
      locker.add(vent);
    }
    locker.position.set(-W / 2 + 1.2 + i * 0.78, 0, -1.2);
    locker.rotation.y = Math.PI / 2;
    group.add(locker);
  }

  // supply crates
  for (let i = 0; i < 5; i++) {
    const s = 0.55 + Math.random() * 0.25;
    const crate = new THREE.Mesh(makeBox(s, s, s, 1.3), getMaterial('wood'));
    crate.position.set(-4.4 + Math.random() * 1.4, s / 2, 3.4 + i * 0.62);
    crate.rotation.y = Math.random() * 0.7;
    crate.castShadow = crate.receiveShadow = true;
    group.add(crate);
  }

  // spawn pads
  const spawnPoints = [];
  for (let i = 0; i < 4; i++) {
    const x = -2.4 + i * 1.6;
    const pad = new THREE.Mesh(
      new THREE.RingGeometry(0.32, 0.42, 22),
      new THREE.MeshBasicMaterial({ color: 0x3f8f6a, transparent: true, opacity: 0.35, side: THREE.DoubleSide }),
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(x, 0.02, 5.0);
    group.add(pad);
    spawnPoints.push(new V(x, 1.65, 5.0));
  }

  // idle crew waiting in the staging area (real skinned characters)
  const actors = [];
  const actorSpots = [
    [-1.7, 1.1, Math.PI * 0.86, 0x9aa3a6, 0x76806f],
    [1.15, 1.9, Math.PI * 1.05, 0xbeb094, 0x9aa088],
    [-2.5, 2.9, Math.PI * 0.6, 0x7d8a90, 0x646e5c],
  ];
  for (const [x, z, ry, suitTint, vestTint] of actorSpots) {
    const model = createExplorer({
      suitTint,
      vestTint,
      name: '',
      showName: false,
      headlamp: false,
    });
    model.root.position.set(x, 0, z);
    model.root.rotation.y = ry;
    group.add(model.root);
    actors.push({ model, phase: Math.random() * 6.0 });
  }

  // ceiling pipes
  for (let i = 0; i < 3; i++) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, D - 0.6, 10), getMaterial('metal'));
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(-3 + i * 1.1, H - 0.25, 0);
    group.add(pipe);
  }

  // ambient fill
  const fill = new THREE.HemisphereLight(0x33485a, 0x0d1014, 3.4);
  group.add(fill);
  const ambient = new THREE.AmbientLight(0x55636e, 1.6);
  group.add(ambient);
  const bounce = new THREE.PointLight(0x9db4c0, 6.5, 16, 2);
  const boardFill = new THREE.PointLight(0xffd9b0, 9, 9, 2);
  boardFill.position.set(0, 2.7, -5.2);
  group.add(boardFill);
  bounce.position.set(0, 2.6, 4);
  group.add(bounce);

  const bounds = { minX: -W / 2 + 0.4, maxX: W / 2 - 0.4, minZ: -D / 2 + 0.4, maxZ: D / 2 - 0.4 };
  const collides = (x, z, r = 0.35) =>
    x - r < bounds.minX || x + r > bounds.maxX || z - r < bounds.minZ || z + r > bounds.maxZ;

  return {
    group,
    blackboard,
    spawnPoints,
    collides,
    bounds,
    center: new V(0, 0, 0),
    height: H,
    update(time) {
      for (const a of actors) a.model.setState('idle', time + a.phase);
      // gentle lamp breathing
      lampLight.intensity = 54 + Math.sin(time * 1.1) * 1.6 + Math.sin(time * 7.3) * 0.3;
    },
  };
}
