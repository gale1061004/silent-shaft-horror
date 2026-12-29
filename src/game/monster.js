import * as THREE from 'three';
import { createListener } from '../chars/listener.js';
import { audio } from '../core/audio.js';

const V = THREE.Vector3;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** BFS path over the level grid; returns world-space waypoints. */
export function findPath(level, from, to) {
  const { grid, size, cell } = level;
  const sx = clamp(Math.round(from.x / cell), 0, size - 1);
  const sz = clamp(Math.round(from.z / cell), 0, size - 1);
  const tx = clamp(Math.round(to.x / cell), 0, size - 1);
  const tz = clamp(Math.round(to.z / cell), 0, size - 1);
  if (sx === tx && sz === tz) return [new V(to.x, 0, to.z)];

  const key = (x, z) => z * size + x;
  const prev = new Map();
  const queue = [key(sx, sz)];
  const seen = new Set(queue);
  let found = false;
  while (queue.length) {
    const cur = queue.shift();
    const cx = cur % size;
    const cz = Math.floor(cur / size);
    if (cx === tx && cz === tz) {
      found = true;
      break;
    }
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
      if (grid[nz][nx] !== 0) continue;
      const k = key(nx, nz);
      if (seen.has(k)) continue;
      seen.add(k);
      prev.set(k, cur);
      queue.push(k);
    }
  }
  if (!found) return [to.clone()];

  const path = [];
  let cur = key(tx, tz);
  while (cur !== key(sx, sz)) {
    const cx = cur % size;
    const cz = Math.floor(cur / size);
    path.push(new V(cx * cell, 0, cz * cell));
    cur = prev.get(cur);
    if (cur === undefined) break;
  }
  path.reverse();
  // final approach point
  path.push(new V(to.x, 0, to.z));
  return path;
}

export class Listener {
  constructor({ level, scale = 1.05 }) {
    this.level = level;
    this.model = createListener({ scale });
    this.model.root.visible = false;
    this.root = this.model.root;
    this.pos = level.farFree();
    this.root.position.copy(this.pos);
    this.yaw = 0;
    this.state = 'dormant';
    this.target = null;
    this.path = [];
    this.pathIndex = 0;
    this.repathTimer = 0;
    this.stateTimer = 0;
    this.time = 0;
    this.speed = 0;
    this.lastKnown = null;
    this.attackCooldown = 0;
    this.breathTimer = 2;
    this.stepTimer = 0;
    this.active = false;
    this.aggression = 1;
  }

  spawnAt(pos) {
    this.pos.copy(pos);
    this.root.position.copy(this.pos);
    this.root.visible = true;
    this.active = true;
    this.state = 'patrol';
    this.stateTimer = 0;
    this.path = [];
  }

  despawn() {
    this.root.visible = false;
    this.active = false;
    this.state = 'dormant';
  }

  canSee(player) {
    const toP = new V().subVectors(player.pos, this.pos);
    const dist = toP.length();
    if (dist > 16) return false;
    if (!player.flashlightOn && dist > 6) return false;
    // sample along the line for walls
    const steps = Math.ceil(dist / (this.level.cell * 0.4));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = this.pos.x + toP.x * t;
      const z = this.pos.z + toP.z * t;
      if (this.level.solidAt(x, z)) return false;
    }
    return true;
  }

  hear(player) {
    const dist = this.pos.distanceTo(player.pos);
    const radius = 3 + player.noise * 16;
    return dist < radius;
  }

  setPathTo(target) {
    this.path = findPath(this.level, this.pos, target);
    this.pathIndex = 0;
    this.target = target.clone();
  }

  update(dt, player, { onKill } = {}) {
    this.time += dt;
    if (!this.active) return;

    const dist = this.pos.distanceTo(player.pos);
    const sees = this.canSee(player);
    const hears = this.hear(player);

    // ---- state machine
    if (sees || (hears && this.state !== 'chase')) {
      if (this.state !== 'chase') {
        this.state = 'chase';
        if (dist < 18) audio.monsterBreath(this.pos);
      }
      this.lastKnown = player.pos.clone();
    }

    if (this.state === 'chase') {
      const lostTime = this.stateTimer;
      if (!sees && !hears && lostTime > 6) {
        this.state = 'search';
        this.stateTimer = 0;
        this.setPathTo(this.lastKnown || player.pos);
      } else {
        this.stateTimer = 0;
        this.repathTimer -= dt;
        if (this.repathTimer <= 0 || !this.target) {
          this.repathTimer = 0.45;
          this.setPathTo(player.pos);
        }
      }
    } else if (this.state === 'search') {
      if (sees || hears) {
        this.state = 'chase';
        this.stateTimer = 0;
      }
      this.stateTimer += dt;
      if (this.stateTimer > 12) {
        this.state = 'patrol';
        this.stateTimer = 0;
        this.path = [];
      }
    } else if (this.state === 'patrol') {
      if (!this.path.length || this.pathIndex >= this.path.length) {
        const spot = this.level.farFree();
        this.setPathTo(spot);
      }
    }

    // ---- movement speed
    let speed = 1.15;
    if (this.state === 'chase') speed = 3.55 + this.aggression * 0.35;
    else if (this.state === 'search') speed = 1.9;
    speed = Math.min(speed, 4.4);

    this.speed = speed;

    if (this.path.length && this.pathIndex < this.path.length) {
      const wp = this.path[this.pathIndex];
      const toWp = new V().subVectors(wp, this.pos);
      toWp.y = 0;
      const d = toWp.length();
      if (d < 0.42) {
        this.pathIndex++;
      } else {
        toWp.normalize();
        const step = Math.min(speed * dt, d);
        const nx = this.pos.x + toWp.x * step;
        const nz = this.pos.z + toWp.z * step;
        // avoid clipping corners
        if (!this.level.collides(nx, this.pos.z, 0.3)) this.pos.x = nx;
        if (!this.level.collides(this.pos.x, nz, 0.3)) this.pos.z = nz;
        const targetYaw = Math.atan2(toWp.x, toWp.z);
        this.yaw = this._turnYaw(this.yaw, targetYaw, dt * (this.state === 'chase' ? 7 : 3.5));
      }
    }

    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;

    // ---- animation state
    const animState = this.state === 'chase' ? (dist < 2.2 ? 'attack' : 'chase') : this.state === 'dormant' ? 'idle' : this.state === 'search' ? 'stalk' : 'walk';
    const animSpeed = this.state === 'chase' ? 1.55 : this.state === 'search' ? 1.0 : 0.62;
    this.model.setState(animState, this.time, { speed: animSpeed, intensity: 1.1 });

    // ---- audio
    this.breathTimer -= dt;
    if (this.breathTimer <= 0) {
      this.breathTimer = this.state === 'chase' ? 0.9 : 2.4;
      audio.monsterBreath(this.pos);
    }
    if (this.speed > 0.5) {
      this.stepTimer -= dt * (this.speed / 2);
      if (this.stepTimer <= 0) {
        this.stepTimer = 0.55;
        audio.footstep(0.5, 'stone');
      }
    }

    // ---- attack
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    if (dist < 1.45 && this.attackCooldown <= 0 && player.alive) {
      this.attackCooldown = 1.6;
      audio.scream(1);
      onKill?.();
    }

    // ---- sanity pressure near the creature
    if (dist < 9) {
      player.sanity = Math.max(0, player.sanity - dt * (9 - dist) * 1.5);
    }
  }

  _turnYaw(current, target, amount) {
    let diff = target - current;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return current + clamp(diff, -amount, amount);
  }

  get threat() {
    if (!this.active) return 0;
    if (this.state === 'chase') return 1;
    if (this.state === 'search') return 0.55;
    return 0.22;
  }
}
