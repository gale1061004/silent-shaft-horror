import * as THREE from 'three';
import './ui/style.css';
import { app, initEngine, renderFrame, setFade, setFear } from './core/app.js';
import { audio } from './core/audio.js';
import { buildMaze, updateLamps } from './world/maze.js';
import { buildLobby } from './world/lobby.js';
import { BOARD_PAGES, SINGLE_BEATS, COOP_BEATS, ENDINGS, OBJECTIVES } from './world/story.js';
import { Player, input } from './game/player.js';
import { Listener } from './game/monster.js';
import { createExplorer } from './chars/explorer.js';
import { ui } from './ui/ui.js';
import { Net } from './net/net.js';

const V = THREE.Vector3;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const G = {
  phase: 'boot',
  mode: null,
  level: null,
  lobby: null,
  player: null,
  lobbyPlayer: null,
  monster: null,
  net: null,
  keys: 0,
  seed: 0,
  remotes: new Map(),
  names: new Map(),
  dust: null,
  lamps: [],
  cutscene: false,
  ended: false,
  lastNetSync: 0,
  chatOpen: false,
  boardCooldown: 0,
  isClient: false,
  hostId: '',
  volume: 0.85,
  playedIntro: false,
};

/* ------------------------------------------------------------------ *
 * Boot
 * ------------------------------------------------------------------ */

async function boot() {
  ui.init();
  ui.showBoot();
  ui.bootProgress(0.05, '렌더러 초기화…');
  initEngine(document.getElementById('viewport'));
  input.init(app.renderer.domElement);

  await wait(60);
  ui.bootProgress(0.18, '대기실을 짓는 중…');
  G.lobby = buildLobby();
  G.lobby.group.visible = false;
  app.scene.add(G.lobby.group);

  await wait(60);
  ui.bootProgress(0.4, '콘크리트와 녹을 만드는 중…');
  const { getMaterial } = await import('./core/materials.js');
  ['concrete', 'floor', 'rust', 'wood', 'metal'].forEach((m) => getMaterial(m));
  await wait(30);
  ui.bootProgress(0.6, '캐릭터를 조립하는 중…');
  const { createListener } = await import('./chars/listener.js');
  void createListener;
  await wait(30);
  ui.bootProgress(0.82, '오디오 준비…');
  await wait(60);
  ui.bootProgress(1, '준비 완료');
  await wait(180);

  setupMenu();
  setupKeys();
  ui.showMenu();
  G.phase = 'menu';
  requestAnimationFrame(loop);
}

function setupMenu() {
  ui.bindMenu(async (act) => {
    audio.start();
    audio.uiHover();
    if (act === 'single') {
      await startSingle();
    } else if (act === 'coop') {
      enterLobby();
    } else if (act === 'howto') {
      ui.openPanel(
        '조작 방법',
        `<div><span class="k">WASD</span> 이동 · <span class="k">Shift</span> 달리기 · <span class="k">Ctrl</span> 앉기</div>
         <div><span class="k">F</span> 손전등 · <span class="k">E</span> 줍기 / 사용</div>
         <div><span class="k">마우스</span> 시점 · <span class="k">Enter</span> 채팅 · <span class="k">V</span> 마이크</div>
         <div style="margin-top:14px;color:#8b8578">달리면 소리가 커지고, 괴물 "청취자"는 소리와 빛을 따라옵니다. 앉아서 이동하면 훨씬 조용합니다.</div>`,
      );
    } else if (act === 'settings') {
      const body = ui.openPanel(
        '설정',
        `<div>마스터 볼륨 <input id="vol" type="range" min="0" max="100" value="${Math.round(G.volume * 100)}" style="width:220px;vertical-align:middle" /></div>
         <div style="margin-top:16px;color:#8b8578">권장: 헤드폰 + 어두운 방. 브라우저 탭이 비활성화되면 사운드가 멈춥니다.</div>`,
      );
      const slider = body.querySelector('#vol');
      slider.oninput = () => {
        G.volume = Number(slider.value) / 100;
        audio.setVolume(G.volume);
      };
    }
  });
}

/* ------------------------------------------------------------------ *
 * Lobby
 * ------------------------------------------------------------------ */

function enterLobby() {
  G.phase = 'lobby';
  G.mode = null;
  ui.hideMenu();
  ui.showHud(false);
  ui.showLobbyUi(true);
  ui.setNetStatus('');

  if (!G.lobbyPlayer) {
    const adapter = {
      spawn: G.lobby.spawnPoints[2].clone(),
      collides: G.lobby.collides,
      solidAt: () => false,
      cell: 1,
      farFree: () => new V(),
    };
    G.lobbyPlayer = new Player({ camera: app.camera, level: adapter, name: '탐사대원' });
    G.lobbyPlayer.flashlightOn = false;
    G.lobbyPlayer.flashlight.intensity = 0;
    G.lobbyPlayer.fill.intensity = 0.25;
    G.lobbyPlayer.yaw = 0;
  }
  G.lobbyPlayer.reset();
  G.lobbyPlayer.yaw = 0;
  G.lobbyPlayer.pos.copy(G.lobby.spawnPoints[2]);
  G.lobbyPlayer._applyCamera();

  app.scene.fog.density = 0.012;
  G.lobby.group.visible = true;
  if (G.level) G.level.group.visible = false;
  input.lock(app.renderer.domElement);
  updateLobbyPanel();
}

function updateLobbyPanel() {
  const count = G.net ? G.net.playerCount() : 1;
  const room = G.net?.roomId;
  ui.el.lobbyInfo.innerHTML = `
    접속 인원 <b>${count}명</b>${room ? `<br>방 코드 <b>${room}</b>` : ''}
    <br><br>
    <b>[1]</b> 싱글 플레이 시작<br>
    <b>[2]</b> 방 만들기 (호스트)<br>
    <b>[3]</b> 방 입장 (코드 입력)<br>
    <b>[4]</b> 협동 시작 ${G.net?.isHost ? '' : '(호스트만)'}<br>
    <b>[Q/E]</b> 칠판 넘기기 · <b>[V]</b> 마이크
  `;
}

function updateLobby(dt) {
  const p = G.lobbyPlayer;
  p.update(dt);
  G.lobby.update(app.elapsed);
  G.boardCooldown = Math.max(0, G.boardCooldown - dt);
  audio.updateListener(app.camera);
  audio.setThreat(0.05);
}

/* ------------------------------------------------------------------ *
 * Game start
 * ------------------------------------------------------------------ */

async function startSingle() {
  ui.loading(true, '갱도를 생성하는 중…');
  await wait(40);
  const seed = Math.floor(Math.random() * 1e9);
  await startGame('single', seed, { asClient: false });
}

async function startCoop(seed, asClient) {
  ui.loading(true, '갱도를 생성하는 중…');
  await wait(40);
  await startGame('coop', seed, { asClient });
}

async function startGame(mode, seed, { asClient = false } = {}) {
  cleanupLevel();
  G.mode = mode;
  G.seed = seed;
  G.isClient = asClient;
  G.keys = 0;
  G.ended = false;
  G.cutscene = false;
  G.playedIntro = false;
  G.remotes.forEach((r) => {
    r.model.root.visible = true;
  });

  ui.hideMenu();
  ui.closePanel();
  ui.showLobbyUi(false);
  ui.showHud(true);
  ui.setKeys(0);
  ui.setBattery(100);
  ui.setSanity(100);

  const level = buildMaze({ seed, size: 15, cell: 3.7, height: 3.5 });
  G.level = level;
  app.scene.add(level.group);
  level.group.visible = true;
  G.lamps = level.lamps;
  app.scene.fog.density = 0.085;
  if (G.lobby.group) G.lobby.group.visible = false;

  addDust(level);

  const player = new Player({ camera: app.camera, level });
  G.player = player;
  player.reset();
  player.yaw = Math.PI * 0.5;
  player._applyCamera();

  // monster exists but stays dormant until the director wakes it
  const monster = new Listener({ level, scale: 1.06 });
  G.monster = monster;
  level.group.add(monster.root);

  // remote squad mates
  G.remotes.forEach((r) => {
    if (!r.model.root.parent) level.group.add(r.model.root);
  });

  setFade(1);
  ui.loading(false);
  G.phase = 'playing';
  ui.setObjective(OBJECTIVES[mode].find(0));
  input.lock(app.renderer.domElement);
  requestAnimationFrame(() => setFade(0));

  setTimeout(() => {
    const beat = mode === 'single' ? SINGLE_BEATS.intro : COOP_BEATS.intro;
    ui.say(beat.lines, beat.who, 3800);
    if (mode === 'single') {
      audio.radioStatic(1.6);
    }
  }, 900);
  if (mode === 'single') audio.tapePlay();
}

function cleanupLevel() {
  if (G.monster) {
    G.monster.despawn();
    G.monster = null;
  }
  if (G.level) {
    app.scene.remove(G.level.group);
    G.level.group.traverse((o) => {
      if (o.isMesh) {
        // shared procedural materials are cached, only dispose geometry
        o.geometry?.dispose?.();
      }
    });
    G.level = null;
  }
  if (G.dust) {
    G.dust.geometry.dispose();
    G.dust.material.dispose();
    G.dust = null;
  }
  G.lamps = [];
  G.player = null;
  G.remotes.forEach((r) => {
    r.model.root.visible = false;
  });
}

/* ------------------------------------------------------------------ *
 * Dust motes
 * ------------------------------------------------------------------ */

function addDust(level) {
  const count = 900;
  const span = level.size * level.cell;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = Math.random() * span;
    positions[i * 3 + 1] = 0.15 + Math.random() * (level.height - 0.3);
    positions[i * 3 + 2] = Math.random() * span;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    color: 0xb9c2c4,
    size: 0.022,
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  level.group.add(points);
  G.dust = points;
}

/* ------------------------------------------------------------------ *
 * Play update
 * ------------------------------------------------------------------ */

function updatePlay(dt) {
  const p = G.player;
  const m = G.monster;
  if (!p || !G.level) return;

  p.update(dt, { allowMove: !G.cutscene && !G.ended });
  p.sanity = Math.min(100, p.sanity + dt * 0.6);
  if (p.sanity < 0) p.sanity = 0;

  audio.updateListener(app.camera);
  updateLamps(G.lamps, app.elapsed, audio.threat);

  if (G.dust) G.dust.rotation.y += dt * 0.008;

  // keys spin + prompt
  let nearest = null;
  let nearestDist = 999;
  for (const k of G.level.keys) {
    if (k.taken) continue;
    k.holder.rotation.y += dt * 1.2;
    k.mesh.rotation.x += dt * 0.8;
    if (k.glow) k.glow.lookAt(app.camera.position);
    const d = k.holder.position.distanceTo(p.pos);
    if (d < 2.2 && d < nearestDist) {
      nearest = k;
      nearestDist = d;
    }
  }
  if (nearest && p.alive && !G.cutscene) {
    ui.prompt(`[E] ${G.mode === 'single' ? '테이프' : '퓨즈'} 회수`);
    G.nearKey = nearest;
  } else {
    ui.prompt(null);
    G.nearKey = null;
  }

  // exit prompt
  const exitDist = p.pos.distanceTo(G.level.exit);
  if (G.keys >= 3 && exitDist < 3 && p.alive && !G.ended) {
    ui.prompt('[E] 탈출');
    G.nearExit = true;
  } else {
    G.nearExit = false;
  }

  // monster
  if (m) {
    if (G.isClient) {
      m.model.setState(m.state, app.elapsed, { speed: 1.1 });
    } else {
      m.update(dt, p, {
        onKill: () => {
          doDeath();
        },
      });
      if (G.net && G.net.connected) {
        G.lastNetSync += dt;
        if (G.lastNetSync > 0.1) {
          G.lastNetSync = 0;
          m.root.position.copy(m.pos);
          G.net.relay({
            t: 'mon',
            x: m.pos.x,
            z: m.pos.z,
            yaw: m.yaw,
            state: m.state,
            active: m.active,
          });
        }
      }
    }
    audio.setThreat(Math.max(m.threat * (m.state === 'chase' ? 1 : 0.8), 0.05));
    if (m.state === 'chase') setFear(0.5);
    else setFear(Math.max(0, 0.5 - dt));
  } else {
    audio.setThreat(0.08);
  }
  audio.update(dt);

  // sanity -> UI + danger vignette
  ui.setBattery(p.battery);
  ui.setSanity(p.sanity);
  const dangerFromSanity = (100 - p.sanity) / 100;
  const dangerFromMonster = m && m.active ? Math.max(0, 1 - m.pos.distanceTo(p.pos) / 12) : 0;
  ui.danger(Math.max(dangerFromSanity * 0.6, dangerFromMonster * 0.8));

  // objectives
  if (G.keys >= 3 && !G.objectiveReturned) {
    G.objectiveReturned = true;
    ui.setObjective(OBJECTIVES[G.mode].return);
  }

  updateRemotes(dt);

  if (G.player.alive && !G.cutscene && !G.ended) syncPosition(dt);
}

function syncPosition(dt) {
  if (!G.net || !G.net.connected) return;
  G.lastNetSync += dt;
  if (G.lastNetSync < 0.085) return;
  G.lastNetSync = 0;
  const p = G.player;
  G.net.relay({
    t: 'pos',
    x: p.pos.x,
    z: p.pos.z,
    yaw: p.yaw,
    s: p.speed,
    c: p.crouch ? 1 : 0,
  });
}

function tryPickup() {
  if (G.phase !== 'playing' || G.cutscene || !G.player?.alive) return;
  if (G.nearKey) {
    const key = G.nearKey;
    takeKey(key, false);
    if (G.net?.connected) G.net.relay({ t: 'key', i: key.index });
    return;
  }
  if (G.nearExit) {
    winGame();
  }
}

function takeKey(key, remote) {
  if (key.taken) return;
  key.taken = true;
  key.holder.visible = false;
  G.keys += 1;
  G.player?.recharge(45);
  if (!remote) {
    audio.pickup();
    ui.flash(0.18, 220);
  }
  ui.setKeys(G.keys);
  ui.setObjective(OBJECTIVES[G.mode].find(G.keys));

  if (!remote) {
    const beatSet = G.mode === 'single' ? SINGLE_BEATS : COOP_BEATS;
    const beat = G.keys === 1 ? beatSet.key1 : G.keys === 2 ? beatSet.key2 : beatSet.key3;
    if (G.mode === 'single') {
      audio.tapePlay();
      const tape = G.keys === 1 ? SINGLE_BEATS.tape1 : G.keys === 2 ? SINGLE_BEATS.tape2 : SINGLE_BEATS.tape3;
      setTimeout(() => {
        ui.say(tape.lines, tape.who, 4600);
      }, 2600);
    }
    ui.say(beat.lines, beat.who, 3600);
  }

  // director beats
  if (G.keys === 2 && !G.midScareDone) {
    G.midScareDone = true;
    midScare();
  }
  if (G.keys >= 3 && G.monster) {
    G.monster.aggression = 1.6;
    if (G.monster.active) G.monster.state = 'chase';
    else if (!G.isClient) G.monster.spawnAt(G.level.farFree());
  }
}

/* ------------------------------------------------------------------ *
 * Scares / endings
 * ------------------------------------------------------------------ */

async function midScare() {
  G.cutscene = true;
  const m = G.monster;
  const p = G.player;
  if (!m || !p) {
    G.cutscene = false;
    return;
  }
  audio.stinger(1.2);
  audio.scream(0.85);
  ui.flash(0.75, 400);
  await wait(320);

  // place the creature right in front of the player, facing them
  const fwd = p.forwardVector.clone().setY(0).normalize();
  const spot = p.pos.clone().add(fwd.multiplyScalar(3.2));
  spot.y = 0;
  m.spawnAt(spot);
  m.state = 'attack';
  m.yaw = Math.atan2(p.pos.x - spot.x, p.pos.z - spot.z);
  m.root.rotation.y = m.yaw;

  // snap the player's view to it
  const dx = spot.x - p.pos.x;
  const dz = spot.z - p.pos.z;
  p.yaw = Math.atan2(-dx, -dz);
  p.pitch = 0.05;
  ui.flash(0.95, 900);
  p.sanity = Math.max(10, p.sanity - 35);
  setFear(1);
  await wait(1500);
  ui.flash(1, 700);
  m.despawn();
  G.cutscene = false;
  ui.alert('전원이 나갔다. …방금 그것은 무엇이었나.');
  p.sanity = Math.max(5, p.sanity - 10);
}

async function doDeath() {
  if (G.ended) return;
  G.ended = true;
  G.cutscene = true;
  const p = G.player;
  const m = G.monster;
  p.kill();
  ui.danger(1);
  audio.scream(1.2);
  audio.stinger(1.1);
  ui.flash(0.9, 700);
  if (m && p) {
    const dx = m.pos.x - p.pos.x;
    const dz = m.pos.z - p.pos.z;
    p.yaw = Math.atan2(-dx, -dz);
    p.pitch = 0.1;
  }
  if (G.net?.connected) G.net.relay({ t: 'dead', id: G.net.roomId });
  await wait(1500);
  ui.flash(1, 1400);
  await wait(900);
  const lines = ENDINGS[G.mode]?.lose || [['', '당신은 쓰러졌다.']];
  lines.forEach(([who, text], i) => setTimeout(() => ui.subtitle(who, text, 5200), i * 2200));
  await wait(1200);
  showEndPanel('당신은 쓰러졌다', false);
}

async function winGame() {
  if (G.ended) return;
  G.ended = true;
  G.cutscene = true;
  G.phase = 'ending';
  if (G.net?.connected) G.net.relay({ t: 'win' });
  audio.stinger(0.5);
  setFade(0.15);
  await wait(1200);
  setFade(0.9);
  await wait(900);
  const lines = ENDINGS[G.mode]?.win || [['', '탈출했다.']];
  lines.forEach(([who, text], i) => setTimeout(() => ui.subtitle(who, text, 5400), i * 2400));
  await wait(1600);
  showEndPanel('탈출', true);
}

function showEndPanel(title, win) {
  document.exitPointerLock?.();
  document.body.classList.remove('playing');
  G.phase = 'ended';
  const body = ui.openPanel(
    title,
    `<div style="line-height:2.1;color:#b9b3a6">
      ${win ? '당신은 살아서 지상으로 돌아왔다.' : '관측소는 다시 조용해졌다.'}<br>
      <span style="color:#8b8578">모드: ${G.mode === 'single' ? '싱글 · 아버지의 목소리' : '협동 · 구조탐사대'} · 회수 ${G.keys}/3</span>
    </div>`,
  );
  const again = document.createElement('button');
  again.className = 'btn primary';
  again.textContent = '다시 시작';
  again.style.marginTop = '18px';
  again.style.width = '100%';
  again.onclick = () => {
    ui.closePanel();
    if (G.mode === 'single') startSingle();
    else startCoop(Math.floor(Math.random() * 1e9), false);
  };
  body.appendChild(again);

  const lobbyBtn = document.createElement('button');
  lobbyBtn.className = 'btn';
  lobbyBtn.textContent = '대기실로';
  lobbyBtn.style.marginTop = '10px';
  lobbyBtn.style.width = '100%';
  lobbyBtn.onclick = () => {
    ui.closePanel();
    cleanupLevel();
    ui.showHud(false);
    enterLobby();
  };
  body.appendChild(lobbyBtn);
}

/* ------------------------------------------------------------------ *
 * Remote players
 * ------------------------------------------------------------------ */

function hashColor(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 360;
  return new THREE.Color().setHSL(h / 360, 0.28, 0.55);
}

function ensureRemote(id, name) {
  if (G.remotes.has(id)) return G.remotes.get(id);
  const model = createExplorer({
    name: name || `탐사대원 ${id.slice(0, 3)}`,
    showName: true,
    suitTint: hashColor(id).getHex(),
  });
  const root = model.root;
  root.position.set(G.level ? G.level.spawn.x : 0, 0, G.level ? G.level.spawn.z : 0);
  if (G.level) G.level.group.add(root);
  const remote = {
    id,
    model,
    root,
    pos: root.position.clone(),
    target: root.position.clone(),
    yaw: 0,
    targetYaw: 0,
    speed: 0,
    crouch: false,
    lastSeen: performance.now(),
  };
  G.remotes.set(id, remote);
  return remote;
}

function updateRemotes(dt) {
  for (const r of G.remotes.values()) {
    if (!r.root.visible) continue;
    r.pos.lerp(r.target, Math.min(1, dt * 9));
    let diff = r.targetYaw - r.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    r.yaw += diff * Math.min(1, dt * 9);
    r.root.position.set(r.pos.x, 0, r.pos.z);
    r.root.rotation.y = r.yaw;
    const moving = r.speed > 0.6;
    const state = r.crouch ? 'crouchwalk' : moving ? (r.speed > 3.6 ? 'run' : 'walk') : 'idle';
    r.model.setState(state, performance.now() * 0.001, { speed: Math.max(0.6, Math.min(1.6, r.speed / 2.4)) });
  }
}

/* ------------------------------------------------------------------ *
 * Networking
 * ------------------------------------------------------------------ */

function setupNet() {
  const net = new Net();
  G.net = net;

  net.on('error', (err) => {
    const msg = err?.type === 'peer-unavailable' ? '방을 찾을 수 없습니다. 코드를 확인하세요.' : `네트워크 오류 (${err?.type || 'unknown'})`;
    ui.alert(msg);
    ui.loading(false);
    ui.setNetStatus('오프라인');
  });
  net.on('join', ({ id }) => {
    const name = `탐사대원 ${id.slice(0, 3)}`;
    const r = ensureRemote(id, name);
    r.root.visible = false;
    ui.sys(`${name} 입장`);
    updateLobbyPanel();
    if (G.phase === 'playing' && G.mode === 'coop') {
      net.send({ t: 'welcome', seed: G.seed }, net.conns.find((c) => c.peer === id));
    }
  });
  net.on('leave', ({ id }) => {
    const r = G.remotes.get(id);
    if (r) {
      r.root.parent?.remove(r.root);
      G.remotes.delete(id);
    }
    ui.sys('한 명이 떠났다');
    updateLobbyPanel();
  });
  net.on('status', (msg) => ui.setNetStatus(msg));
  net.on('voice', () => ui.sys('음성 연결됨'));

  net.on('hello', (data) => {
    ui.sys('새 탐사대원 접속');
  });

  net.on('pos', (d) => {
    const r = ensureRemote(d.id || `p${Math.random().toString(36).slice(2, 6)}`, d.name);
    if (!r.root.parent && G.level) G.level.group.add(r.root);
    r.root.visible = true;
    r.target.set(d.x, 0, d.z);
    r.targetYaw = d.yaw;
    r.speed = d.s || 0;
    r.crouch = !!d.c;
    r.lastSeen = performance.now();
  });

  net.on('chat', (d) => {
    ui.chat(d.name || '탐사대원', d.text || '');
  });

  net.on('key', (d) => {
    const k = G.level?.keys?.[d.i];
    if (k && !k.taken) takeKey(k, true);
  });

  net.on('start', async (d) => {
    if (d.mode === 'coop') {
      await startCoop(d.seed, true);
    }
  });

  net.on('mon', (d) => {
    const m = G.monster;
    if (!m) return;
    if (d.active && !m.active) {
      m.pos.set(d.x, 0, d.z);
      m.spawnAt(m.pos.clone());
    }
    m.pos.set(d.x, 0, d.z);
    m.root.position.set(d.x, 0, d.z);
    m.yaw = d.yaw;
    m.root.rotation.y = d.yaw;
    m.state = d.state;
    if (!d.active) m.despawn();
  });

  net.on('dead', () => {
    ui.alert('동료의 무전이 끊겼다.');
  });
  net.on('win', () => {
    ui.alert('동료가 탈출했다.');
  });

  return net;
}

async function hostRoom() {
  if (G.net) G.net.destroy();
  ui.loading(true, '방을 만드는 중…');
  const net = setupNet();
  try {
    await net.host('호스트');
    ui.loading(false);
    updateLobbyPanel();
    input.lock(app.renderer.domElement);
    const body = ui.openPanel(
      '방이 만들어졌습니다',
      `<div>아래 코드를 친구에게 알려 주세요.</div>
       <div class="code" style="margin:12px 0">${net.roomId}</div>
       <div style="color:#8b8578;font-size:12px">친구는 대기실에서 [3] 방 입장으로 들어옵니다.</div>`,
    );
    void body;
  } catch (e) {
    ui.loading(false);
    ui.alert('방을 만들지 못했습니다. 네트워크를 확인하세요.');
  }
}

function joinRoomPanel() {
  input.unlock();
  const body = ui.openPanel(
    '방 입장',
    `<div>호스트의 방 코드를 입력하세요.</div>
     <input id="joincode" placeholder="방 코드" autocomplete="off" spellcheck="false" />
     <button class="btn primary" id="join-go" style="margin-top:14px;width:100%">입장</button>`,
  );
  const inp = body.querySelector('#joincode');
  const go = async () => {
    const code = inp.value.trim();
    if (!code) return;
    ui.loading(true, '연결하는 중…');
    if (G.net) G.net.destroy();
    const net = setupNet();
    try {
      await net.join(code, '탐사대원');
      ui.loading(false);
      ui.closePanel();
      updateLobbyPanel();
      input.lock(app.renderer.domElement);
      ui.sys('방에 입장했습니다');
      net.relay({ t: 'hello', name: '탐사대원' });
    } catch (e) {
      ui.loading(false);
      ui.alert('입장에 실패했습니다.');
    }
  };
  body.querySelector('#join-go').onclick = go;
  inp.addEventListener('keydown', (e) => {
    if (e.code === 'Enter') go();
  });
  setTimeout(() => inp.focus(), 60);
}

async function toggleMic() {
  if (!G.net) {
    ui.sys('마이크는 멀티플레이에서만 사용할 수 있습니다');
    return;
  }
  const stream = await G.net.enableMic();
  ui.sys(stream ? '마이크 켜짐 (V)' : '마이크를 사용할 수 없습니다');
}

/* ------------------------------------------------------------------ *
 * Input
 * ------------------------------------------------------------------ */

function setupKeys() {
  window.addEventListener('keydown', (e) => {
    if (e.target && e.target.tagName === 'INPUT') return;
    if (e.repeat) return;

    if (e.code === 'KeyV') {
      toggleMic();
      return;
    }
    if (e.code === 'KeyF' && G.phase === 'playing' && G.player) {
      G.player.toggleFlashlight();
      return;
    }
    if (e.code === 'KeyE') {
      if (G.phase === 'playing') tryPickup();
      else if (G.phase === 'lobby' && G.boardCooldown <= 0) {
        G.lobby.blackboard.next();
        G.boardCooldown = 0.35;
        audio.click();
      }
      return;
    }
    if (e.code === 'KeyQ' && G.phase === 'lobby' && G.boardCooldown <= 0) {
      G.lobby.blackboard.prev();
      G.boardCooldown = 0.35;
      audio.click();
      return;
    }
    if (e.code === 'Enter') {
      if (G.phase === 'playing' || G.phase === 'lobby') {
        if (G.chatOpen) return;
        G.chatOpen = true;
        input.unlock();
        ui.openChatInput((text) => {
          G.chatOpen = false;
          if (G.net?.connected) {
            G.net.relay({ t: 'chat', text, name: `나` });
          }
          ui.chat('나', text);
          if (G.phase === 'playing') input.lock(app.renderer.domElement);
        });
      }
      return;
    }
    if (G.phase === 'lobby') {
      if (e.code === 'Digit1') {
        audio.start();
        startSingle();
      } else if (e.code === 'Digit2') {
        audio.start();
        hostRoom();
      } else if (e.code === 'Digit3') {
        audio.start();
        joinRoomPanel();
      } else if (e.code === 'Digit4') {
        if (G.net?.isHost) {
          const seed = Math.floor(Math.random() * 1e9);
          G.net.broadcast({ t: 'start', mode: 'coop', seed });
          startCoop(seed, false);
        } else {
          ui.sys('협동은 방장만 시작할 수 있습니다');
        }
      }
    }
  });
}

/* ------------------------------------------------------------------ *
 * Main loop
 * ------------------------------------------------------------------ */

function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(app.clock.getDelta(), 0.05);
  app.elapsed += dt;

  if (G.phase === 'lobby') {
    updateLobby(dt);
  } else if (G.phase === 'playing' || G.phase === 'ending' || G.phase === 'dying') {
    updatePlay(dt);
  } else if (G.phase === 'menu' || G.phase === 'boot') {
    // slow orbit in the menu for a bit of life
    app.camera.position.set(Math.sin(app.elapsed * 0.1) * 1.2, 1.6, Math.cos(app.elapsed * 0.1) * 1.2);
    app.camera.rotation.set(0, app.elapsed * 0.1, 0);
  }

  renderFrame();
}

/* ------------------------------------------------------------------ *
 * Lifecycle
 * ------------------------------------------------------------------ */

window.addEventListener('beforeunload', () => {
  G.net?.destroy();
});

document.addEventListener('click', () => {
  if (!audio.ready) audio.start();
});

window.__silentShaft = { app, G, audio };

boot();
