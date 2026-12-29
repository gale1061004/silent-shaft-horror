import * as THREE from 'three';

/**
 * Procedural PBR surface factory.
 *
 * Every texture in the game is generated here from layered value-noise: no
 * downloaded images, but real albedo / normal / roughness / AO maps so the
 * surfaces respond to light like scanned materials instead of flat colour.
 */

const TAU = Math.PI * 2;

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(x, y, seed) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1013904223);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smooth = (t) => t * t * (3 - 2 * t);

function vnoise(x, y, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = smooth(x - xi);
  const yf = smooth(y - yi);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return (a * (1 - xf) + b * xf) * (1 - yf) + (c * (1 - xf) + d * xf) * yf;
}

/** Tileable-ish fbm: wrapped coordinates keep seams acceptable at 2-4 repeats. */
function fbm(x, y, seed, octaves = 5, lac = 2.02, gain = 0.5) {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * vnoise(x * freq, y * freq, seed + i * 131);
    norm += amp;
    amp *= gain;
    freq *= lac;
  }
  return sum / norm;
}

function ridged(x, y, seed, octaves = 4) {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(vnoise(x * freq, y * freq, seed + i * 71) * 2 - 1);
    sum += amp * n * n;
    norm += amp;
    amp *= 0.52;
    freq *= 2.1;
  }
  return sum / norm;
}

function makeCanvas(size) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return c;
}

function toTexture(canvas, { srgb = false, repeat = 1, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = aniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/** Sobel heightmap -> tangent space normal map. */
function heightToNormal(height, size, strength = 2.2) {
  const c = makeCanvas(size);
  const tex = c.getContext('2d');
  const img = tex.createImageData(size, size);
  const at = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx =
        at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1) -
        (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1));
      const dy =
        at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1) -
        (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1));
      let nx = dx * strength;
      let ny = dy * strength;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const i = (y * size + x) * 4;
      img.data[i] = (nx * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      img.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  tex.putImageData(img, 0, 0);
  return c;
}

/**
 * Generic surface builder.
 * spec.sample(u, v) -> { r,g,b, h, rough, ao } with channels in 0..1
 */
function buildSurface(size, seed, sample, { normalStrength = 2.2, repeat = 1 } = {}) {
  const albedo = makeCanvas(size);
  const rough = makeCanvas(size);
  const aCtx = albedo.getContext('2d');
  const rCtx = rough.getContext('2d');
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const s = sample(u, v, seed);
      const i = (y * size + x) * 4;
      aImg.data[i] = Math.max(0, Math.min(255, s.r * 255));
      aImg.data[i + 1] = Math.max(0, Math.min(255, s.g * 255));
      aImg.data[i + 2] = Math.max(0, Math.min(255, s.b * 255));
      aImg.data[i + 3] = 255;
      const ro = Math.max(0, Math.min(255, s.rough * 255));
      rImg.data[i] = ro;
      rImg.data[i + 1] = ro;
      rImg.data[i + 2] = ro;
      rImg.data[i + 3] = 255;
      height[y * size + x] = s.h;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: toTexture(albedo, { srgb: true, repeat }),
    normalMap: toTexture(heightToNormal(height, size, normalStrength), { repeat }),
    roughnessMap: toTexture(rough, { repeat }),
  };
}

/* ------------------------------------------------------------------ *
 * Surfaces
 * ------------------------------------------------------------------ */

const surfaces = {};

export function concreteSurface({ size = 512, seed = 7, repeat = 2, tone = 1 } = {}) {
  const key = `concrete-${seed}-${size}-${tone}`;
  if (surfaces[key]) return surfaces[key];
  const s = buildSurface(
    size,
    seed,
    (u, v) => {
      const broad = fbm(u * 3, v * 3, seed, 4);
      const fine = fbm(u * 26, v * 26, seed + 9, 4);
      const cracks = Math.pow(ridged(u * 5.5, v * 5.5, seed + 33, 4), 7);
      const streak = Math.pow(fbm(u * 22, v * 1.6, seed + 51, 3), 3) * (0.5 + 0.5 * v);
      const stain = Math.pow(fbm(u * 2.2, v * 2.2, seed + 77, 3), 2.4);
      const pit = fine > 0.72 ? (fine - 0.72) * 2.2 : 0;

      let base = 0.2 + broad * 0.1 + fine * 0.05;
      base *= tone;
      base *= 1 - cracks * 0.75;
      base *= 1 - streak * 0.35;
      base *= 1 - pit * 0.4;
      const warm = stain * 0.05;

      return {
        r: base * 1.02 + warm,
        g: base * 0.98 + warm * 0.6,
        b: base * 0.9,
        h: broad * 0.5 + fine * 0.35 - cracks * 0.55 - pit * 0.3,
        rough: 0.82 + fine * 0.16 - stain * 0.1,
      };
    },
    { normalStrength: 3.4, repeat },
  );
  surfaces[key] = s;
  return s;
}

export function wetFloorSurface({ size = 512, seed = 21, repeat = 4 } = {}) {
  const key = `floor-${seed}-${size}`;
  if (surfaces[key]) return surfaces[key];
  const s = buildSurface(
    size,
    seed,
    (u, v) => {
      const broad = fbm(u * 2.6, v * 2.6, seed, 4);
      const grit = fbm(u * 40, v * 40, seed + 5, 3);
      const puddle = Math.pow(fbm(u * 1.7, v * 1.7, seed + 12, 3), 2.2);
      const wet = Math.max(0, Math.min(1, (puddle - 0.32) * 3.2));
      const grout = Math.min(
        Math.abs(((u * 4) % 1) - 0.5) < 0.02 ? 0.55 : 1,
        Math.abs(((v * 4) % 1) - 0.5) < 0.02 ? 0.55 : 1,
      );
      const base = (0.13 + broad * 0.07 + grit * 0.05) * grout * (1 - wet * 0.45);
      return {
        r: base * 0.95,
        g: base * 0.97,
        b: base * 1.08,
        h: broad * 0.6 + grit * 0.25 - wet * 0.35,
        rough: 0.86 - wet * 0.72,
      };
    },
    { normalStrength: 2.6, repeat },
  );
  surfaces[key] = s;
  return s;
}

export function rustMetalSurface({ size = 256, seed = 44, repeat = 2 } = {}) {
  const key = `rust-${seed}-${size}`;
  if (surfaces[key]) return surfaces[key];
  const s = buildSurface(
    size,
    seed,
    (u, v) => {
      const plate = fbm(u * 3, v * 3, seed, 3);
      const rustMask = Math.pow(fbm(u * 4.5, v * 4.5, seed + 17, 4), 1.7);
      const flakes = fbm(u * 30, v * 30, seed + 23, 3);
      const isRust = rustMask > 0.52 ? Math.min(1, (rustMask - 0.52) * 4) : 0;
      const steel = 0.16 + plate * 0.09 + flakes * 0.03;
      const rr = 0.26 + flakes * 0.16;
      const gg = 0.12 + flakes * 0.08;
      const bb = 0.06 + flakes * 0.03;
      return {
        r: steel * (1 - isRust) + rr * isRust,
        g: steel * (1 - isRust) + gg * isRust,
        b: steel * (1 - isRust) + bb * isRust,
        h: plate * 0.4 + isRust * flakes * 0.6,
        rough: 0.42 + isRust * 0.5 + flakes * 0.08,
      };
    },
    { normalStrength: 3.0, repeat },
  );
  surfaces[key] = s;
  return s;
}

export function woodSurface({ size = 256, seed = 61, repeat = 2 } = {}) {
  const key = `wood-${seed}-${size}`;
  if (surfaces[key]) return surfaces[key];
  const s = buildSurface(
    size,
    seed,
    (u, v) => {
      const rings = Math.sin((v * 26 + fbm(u * 4, v * 2, seed, 4) * 6) * Math.PI) * 0.5 + 0.5;
      const grain = fbm(u * 3, v * 60, seed + 8, 3);
      const dark = Math.pow(ridged(u * 8, v * 3, seed + 19, 3), 3);
      const base = 0.16 + rings * 0.07 + grain * 0.05 - dark * 0.1;
      return {
        r: base * 1.45,
        g: base * 1.02,
        b: base * 0.62,
        h: rings * 0.4 + grain * 0.3 - dark * 0.3,
        rough: 0.72 + grain * 0.16,
      };
    },
    { normalStrength: 2.4, repeat },
  );
  surfaces[key] = s;
  return s;
}

export function fabricSurface({ size = 256, seed = 88, repeat = 3, tint = [0.42, 0.2, 0.11] } = {}) {
  const key = `fabric-${seed}-${tint.join('_')}`;
  if (surfaces[key]) return surfaces[key];
  const s = buildSurface(
    size,
    seed,
    (u, v) => {
      const weave =
        (Math.sin(u * Math.PI * 180) * 0.5 + 0.5) * (Math.sin(v * Math.PI * 180) * 0.5 + 0.5);
      const wear = fbm(u * 4, v * 4, seed + 3, 4);
      const dust = Math.pow(fbm(u * 12, v * 12, seed + 11, 3), 2);
      const shade = 0.82 + weave * 0.18 + wear * 0.1 - dust * 0.12;
      return {
        r: tint[0] * shade,
        g: tint[1] * shade,
        b: tint[2] * shade,
        h: weave * 0.7 + wear * 0.3,
        rough: 0.86 + weave * 0.08,
      };
    },
    { normalStrength: 1.6, repeat },
  );
  surfaces[key] = s;
  return s;
}

export function skinSurface({ size = 256, seed = 101, repeat = 1, tint = [0.56, 0.42, 0.35] } = {}) {
  const key = `skin-${seed}-${tint.join('_')}`;
  if (surfaces[key]) return surfaces[key];
  const s = buildSurface(
    size,
    seed,
    (u, v) => {
      const pores = fbm(u * 60, v * 60, seed, 2);
      const blotch = fbm(u * 5, v * 5, seed + 6, 4);
      const veins = Math.pow(ridged(u * 9, v * 9, seed + 13, 3), 6);
      const shade = 0.85 + blotch * 0.22 + pores * 0.05 - veins * 0.18;
      return {
        r: tint[0] * shade,
        g: tint[1] * shade * (1 - veins * 0.1),
        b: tint[2] * shade * (1 - veins * 0.05),
        h: pores * 0.5 + blotch * 0.4,
        rough: 0.62 + pores * 0.18,
      };
    },
    { normalStrength: 1.2, repeat },
  );
  surfaces[key] = s;
  return s;
}

export function leatherSurface({ size = 256, seed = 133, repeat = 2 } = {}) {
  const key = `leather-${seed}`;
  if (surfaces[key]) return surfaces[key];
  const s = buildSurface(
    size,
    seed,
    (u, v) => {
      const cell = fbm(u * 34, v * 34, seed, 3);
      const cracks = Math.pow(ridged(u * 14, v * 14, seed + 4, 3), 5);
      const shade = 0.6 + cell * 0.22 - cracks * 0.3;
      return {
        r: 0.14 * shade,
        g: 0.12 * shade,
        b: 0.1 * shade,
        h: cell * 0.7 - cracks * 0.5,
        rough: 0.6 + cell * 0.2,
      };
    },
    { normalStrength: 2.2, repeat },
  );
  surfaces[key] = s;
  return s;
}

/* ------------------------------------------------------------------ *
 * Materials
 * ------------------------------------------------------------------ */

const materials = new Map();

function std(params) {
  return new THREE.MeshStandardMaterial(params);
}

export function getMaterial(name) {
  if (materials.has(name)) return materials.get(name);
  let mat;
  switch (name) {
    case 'concrete': {
      const s = concreteSurface({ seed: 7, repeat: 2.6 });
      mat = std({
        map: s.map,
        normalMap: s.normalMap,
        normalScale: new THREE.Vector2(1.1, 1.1),
        roughnessMap: s.roughnessMap,
        roughness: 1,
        metalness: 0.04,
        color: 0x8a8578,
      });
      break;
    }
    case 'concrete-dark': {
      const s = concreteSurface({ seed: 19, repeat: 2.2, tone: 0.62 });
      mat = std({ map: s.map, normalMap: s.normalMap, roughnessMap: s.roughnessMap, roughness: 1, metalness: 0.05, color: 0x5f5b52 });
      break;
    }
    case 'floor': {
      const s = wetFloorSurface({ seed: 21, repeat: 7 });
      mat = std({ map: s.map, normalMap: s.normalMap, normalScale: new THREE.Vector2(0.9, 0.9), roughnessMap: s.roughnessMap, roughness: 1, metalness: 0.18, color: 0x6e6a60 });
      break;
    }
    case 'rust': {
      const s = rustMetalSurface({ seed: 44, repeat: 2 });
      mat = std({ map: s.map, normalMap: s.normalMap, normalScale: new THREE.Vector2(1.3, 1.3), roughnessMap: s.roughnessMap, roughness: 1, metalness: 0.72, color: 0x9a8f80 });
      break;
    }
    case 'wood': {
      const s = woodSurface({ seed: 61, repeat: 2 });
      mat = std({ map: s.map, normalMap: s.normalMap, roughnessMap: s.roughnessMap, roughness: 1, metalness: 0.02, color: 0x9c8a72 });
      break;
    }
    case 'coverall': {
      const s = fabricSurface({ seed: 88, tint: [0.34, 0.16, 0.08] });
      mat = std({ map: s.map, normalMap: s.normalMap, normalScale: new THREE.Vector2(0.7, 0.7), roughnessMap: s.roughnessMap, roughness: 0.95, metalness: 0, color: 0xb9a894 });
      break;
    }
    case 'vest': {
      const s = fabricSurface({ seed: 91, tint: [0.16, 0.17, 0.13] });
      mat = std({ map: s.map, normalMap: s.normalMap, roughnessMap: s.roughnessMap, roughness: 0.9, metalness: 0, color: 0x9aa08c });
      break;
    }
    case 'skin': {
      const s = skinSurface({ seed: 101 });
      mat = std({ map: s.map, normalMap: s.normalMap, normalScale: new THREE.Vector2(0.6, 0.6), roughnessMap: s.roughnessMap, roughness: 0.78, metalness: 0, color: 0xcbb2a0 });
      break;
    }
    case 'skin-pale': {
      const s = skinSurface({ seed: 104, tint: [0.62, 0.55, 0.5] });
      mat = std({ map: s.map, normalMap: s.normalMap, roughnessMap: s.roughnessMap, roughness: 0.55, metalness: 0.02, color: 0xb8b2aa });
      break;
    }
    case 'leather': {
      const s = leatherSurface({ seed: 133 });
      mat = std({ map: s.map, normalMap: s.normalMap, roughnessMap: s.roughnessMap, roughness: 0.8, metalness: 0.08, color: 0xb0a496 });
      break;
    }
    case 'metal': {
      mat = std({ color: 0x8b8d8f, roughness: 0.42, metalness: 0.95 });
      break;
    }
    case 'metal-dark': {
      mat = std({ color: 0x2b2d30, roughness: 0.55, metalness: 0.9 });
      break;
    }
    case 'rubber': {
      mat = std({ color: 0x121314, roughness: 0.92, metalness: 0.02 });
      break;
    }
    case 'glass': {
      mat = new THREE.MeshPhysicalMaterial({
        color: 0x1b2325,
        roughness: 0.08,
        metalness: 0,
        transmission: 0.55,
        thickness: 0.4,
        transparent: true,
        opacity: 0.7,
      });
      break;
    }
    case 'emissive-warm': {
      mat = std({ color: 0x000000, emissive: 0xffb877, emissiveIntensity: 6, roughness: 1 });
      break;
    }
    case 'emissive-cold': {
      mat = std({ color: 0x000000, emissive: 0x9fd8ff, emissiveIntensity: 3.2, roughness: 1 });
      break;
    }
    case 'key': {
      mat = std({ color: 0xffcf6a, emissive: 0xffb228, emissiveIntensity: 1.6, roughness: 0.28, metalness: 1 });
      break;
    }
    case 'tape': {
      mat = std({ color: 0x2a2a2c, roughness: 0.6, metalness: 0.3 });
      break;
    }
    case 'paper': {
      mat = std({ color: 0xcfc4a8, roughness: 0.94, metalness: 0 });
      break;
    }
    default:
      mat = std({ color: 0x888888 });
  }
  materials.set(name, mat);
  return mat;
}

/** Simple additive cone used for fake volumetric light shafts. */
export function makeLightShaft(color = 0xffd9a0, length = 6, radius = 2.2, opacity = 0.05) {
  const geo = new THREE.ConeGeometry(radius, length, 18, 1, true);
  geo.translate(0, -length / 2, 0);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vFresnel;
      void main(){
        vUv = uv;
        vec3 n = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position,1.0);
        vFresnel = abs(dot(n, normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying float vFresnel;
      void main(){
        float fade = smoothstep(0.0, 0.35, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
        float edge = pow(vFresnel, 1.6);
        gl_FragColor = vec4(uColor, fade * edge * uOpacity);
      }
    `,
  });
  return new THREE.Mesh(geo, mat);
}
