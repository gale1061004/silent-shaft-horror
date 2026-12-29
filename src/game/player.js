import * as THREE from 'three';
import { audio } from '../core/audio.js';

const V = THREE.Vector3;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const input = {
  keys: new Set(),
  mouseDX: 0,
  mouseDY: 0,
  locked: false,
  sensitivity: 0.0022,
  init(canvas) {
    window.addEventListener('keydown', (e) => {
      if (e.target && e.target.tagName === 'INPUT') return;
      this.keys.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouseDX += e.movementX || 0;
      this.mouseDY += e.movementY || 0;
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
    });
    canvas.addEventListener('click', () => {
      this.lock(canvas);
    });
  },
  lock(canvas) {
    try {
      const r = canvas.requestPointerLock?.();
      if (r && typeof r.catch === 'function') r.catch(() => {});
    } catch (e) {
      /* pointer lock can be refused without a user gesture */
    }
  },
  unlock() {
    document.exitPointerLock?.();
  },
  down(code) {
    return this.keys.has(code);
  },
  consumeMouse() {
    const dx = this.mouseDX;
    const dy = this.mouseDY;
    this.mouseDX = 0;
    this.mouseDY = 0;
    return { dx, dy };
  },
  clearMouse() {
    this.mouseDX = 0;
    this.mouseDY = 0;
  },
};

export class Player {
  constructor({ camera, level, name = '탐사대원' }) {
    this.camera = camera;
    this.level = level;
    this.name = name;
    this.pos = level.spawn.clone();
    this.pos.y = 1.65;
    this.yaw = Math.PI;
    this.pitch = 0;
    this.velY = 0;
    this.velocity = new V();
    this.crouch = false;
    this.sprinting = false;
    this.battery = 100;
    this.sanity = 100;
    this.alive = true;
    this.flashlightOn = true;
    this.noise = 0;
    this.stepPhase = 0;
    this.bob = 0;
    this.headOffset = 0;
    this.speed = 0;
    this.frozen = false;
    this.interactCooldown = 0;
    this.keys = 0;
    this.deadTime = 0;
    this.footstepTimer = 0;

    this._buildFlashlight();
  }

  _buildFlashlight() {
    const cam = this.camera;
    const spot = new THREE.SpotLight(0xfff0d0, 42, 34, 0.52, 0.42, 1.35);
    spot.position.set(0.16, -0.12, 0.05);
    spot.castShadow = true;
    spot.shadow.mapSize.set(1024, 1024);
    spot.shadow.bias = -0.0016;
    spot.shadow.camera.near = 0.2;
    spot.shadow.camera.far = 34;
    const target = new THREE.Object3D();
    target.position.set(0, 0, -1);
    cam.add(spot);
    cam.add(target);
    spot.target = target;
    this.flashlight = spot;

    // soft spill so the world is not pitch black around the cone edge
    const fill = new THREE.PointLight(0xa8bccc, 0.55, 6.5, 2);
    fill.position.set(0, 0, 0);
    cam.add(fill);
    this.fill = fill;

    this.canvas = document.createElement('canvas');
    this.canvas.width = 256;
    this.canvas.height = 256;
    this.ctx = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
  }

  get eyeHeight() {
    return this.crouch ? 1.05 : 1.65;
  }

  reset() {
    this.pos.copy(this.level.spawn);
    this.yaw = Math.PI;
    this.pitch = 0;
    this.battery = 100;
    this.sanity = 100;
    this.alive = true;
    this.crouch = false;
    this.keys = 0;
    this.deadTime = 0;
    this.frozen = false;
  }

  look(dx, dy) {
    this.yaw -= dx * input.sensitivity;
    this.pitch = clamp(this.pitch - dy * input.sensitivity, -1.45, 1.45);
    this.yaw = ((this.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  }

  update(dt, { allowMove = true } = {}) {
    if (!this.alive) {
      this.deadTime += dt;
      this._applyCamera(0);
      return;
    }

    const crouchKey = input.down('ControlLeft') || input.down('ControlRight') || input.down('KeyC');
    this.crouch = crouchKey && this.alive;
    const forward = (input.down('KeyW') || input.down('ArrowUp') ? 1 : 0) - (input.down('KeyS') || input.down('ArrowDown') ? 1 : 0);
    const strafe = (input.down('KeyD') || input.down('ArrowRight') ? 1 : 0) - (input.down('KeyA') || input.down('ArrowLeft') ? 1 : 0);
    const wantSprint = (input.down('ShiftLeft') || input.down('ShiftRight')) && !this.crouch;
    this.sprinting = wantSprint && forward > 0;

    let speed = this.crouch ? 1.25 : this.sprinting ? 4.9 : 2.75;
    if (!allowMove || this.frozen) speed = 0;

    const dir = new V(Math.sin(this.yaw) * -forward + Math.cos(this.yaw) * strafe, 0, Math.cos(this.yaw) * -forward - Math.sin(this.yaw) * strafe);
    if (dir.lengthSq() > 0) dir.normalize();

    const target = dir.multiplyScalar(speed);
    this.velocity.lerp(target, Math.min(1, dt * 14));
    this.speed = this.velocity.length();

    // axis-separated collision so we slide along walls
    const nx = this.pos.x + this.velocity.x * dt;
    if (!this.level.collides(nx, this.pos.z, 0.36)) this.pos.x = nx;
    const nz = this.pos.z + this.velocity.z * dt;
    if (!this.level.collides(this.pos.x, nz, 0.36)) this.pos.z = nz;

    // footsteps + noise
    const moving = this.speed > 0.35;
    if (moving) {
      this.stepPhase += dt * this.speed * 2.35;
      this.footstepTimer -= dt * this.speed;
      if (this.footstepTimer <= 0) {
        this.footstepTimer = this.crouch ? 1.5 : this.sprinting ? 2.0 : 1.8;
        audio.footstep(this.crouch ? 0.35 : this.sprinting ? 1.1 : 0.7);
        if (this.sprinting && Math.random() < 0.4) audio.gearRattle(0.7);
      }
    }

    this.noise = !moving ? 0.04 : this.crouch ? 0.16 : this.sprinting ? 1.0 : 0.45;
    if (this.flashlightOn) this.noise += 0.22;

    // battery
    if (this.flashlightOn) {
      this.battery = Math.max(0, this.battery - dt * 0.55);
      if (this.battery <= 0) {
        this.flashlightOn = false;
        audio.click();
      }
    }
    if (this.battery < 22 && this.flashlightOn) {
      const flicker = Math.random() > 0.94 ? 0.1 : 1;
      this.flashlight.intensity = 42 * (0.55 + Math.random() * 0.45) * flicker;
    } else {
      this.flashlight.intensity += ((this.flashlightOn ? 42 : 0) - this.flashlight.intensity) * Math.min(1, dt * 12);
    }
    this.fill.intensity = this.flashlightOn ? 0.5 : 0.12;

    // head bob
    this.bob += dt * this.speed * 2.1;
    const bobAmt = this.sprinting ? 0.055 : this.crouch ? 0.012 : 0.026;
    this.headOffset = Math.sin(this.bob) * (this.speed > 0.4 ? bobAmt : 0);

    this._applyCamera(dt);

    if (this.interactCooldown > 0) this.interactCooldown -= dt;
  }

  _applyCamera(dt) {
    const cam = this.camera;
    const targetY = this.pos.y - 1.65 + this.eyeHeight;
    cam.position.set(this.pos.x, targetY + this.headOffset, this.pos.z);
    cam.rotation.order = 'YXZ';
    cam.rotation.y = this.yaw;
    cam.rotation.x = this.pitch;
    const roll = this.velocity.length() > 0.5 ? Math.sin(this.bob * 0.5) * 0.006 : 0;
    cam.rotation.z = roll;
    void dt;
  }

  toggleFlashlight() {
    if (this.battery <= 0) return;
    this.flashlightOn = !this.flashlightOn;
    audio.click();
  }

  recharge(amount = 30) {
    this.battery = Math.min(100, this.battery + amount);
  }

  kill() {
    if (!this.alive) return;
    this.alive = false;
    this.deadTime = 0;
    this.flashlightOn = false;
    this.flashlight.intensity = 0;
  }

  get forwardVector() {
    return new V(Math.sin(this.yaw) * -Math.cos(this.pitch), Math.sin(-this.pitch), Math.cos(this.yaw) * -Math.cos(this.pitch)).normalize();
  }
}
