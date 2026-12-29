import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/**
 * Film / lens grade pass: grain, chromatic aberration, vignette, desaturation,
 * red-shift under fear. Cheap but does a lot for the "shot on a cheap lens" look.
 */
const FilmShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSeed: { value: new THREE.Vector2(0.0, 0.0) },
    uGrain: { value: 0.008 },
    uVignette: { value: 1.0 },
    uAberration: { value: 0.0016 },
    uDesat: { value: 0.16 },
    uFear: { value: 0.0 },
    uFade: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uSeed;
    uniform float uGrain, uVignette, uAberration, uDesat, uFear, uFade;
    varying vec2 vUv;

    // Keep the hash in a small numeric range: drives with huge sin() arguments
    // produce NaN on some drivers and blank the frame.
    float hash(vec2 p){
      p = fract(p * 0.3183099 + vec2(0.71, 0.113));
      p *= 17.0;
      return fract(p.x * p.y * (p.x + p.y));
    }

    void main(){
      vec2 uv = vUv;
      vec2 c = uv - 0.5;
      float r2 = dot(c, c);
      vec2 off = c * uAberration * (1.0 + r2 * 6.0);

      vec3 col;
      col.r = texture2D(tDiffuse, uv + off).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - off).b;

      // film grain, stronger in the shadows
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      float g = hash(uv * 512.0 + uSeed) - 0.5;
      col += g * uGrain * mix(1.5, 0.4, lum);

      // grade: pull toward cold shadows, keep highlights warm
      col = mix(col, vec3(lum), uDesat);
      col.b *= 1.02;
      col.r *= 1.0 + uFear * 0.12;

      // vignette
      float vig = 1.0 - smoothstep(0.28, 0.95, length(c) * uVignette);
      col *= mix(0.55, 1.0, vig);

      // fade to black for transitions
      col *= (1.0 - uFade);

      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};

export const app = {
  scene: null,
  camera: null,
  renderer: null,
  composer: null,
  filmPass: null,
  bloomPass: null,
  clock: new THREE.Clock(),
  elapsed: 0,
  dt: 0,
  ready: false,
  container: null,
  envRT: null,
};

export function initEngine(container) {
  app.container = container;

  const renderer = new THREE.WebGLRenderer({
    antialias: false,
    powerPreference: 'high-performance',
    stencil: false,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.22;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);
  app.renderer = renderer;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050607);
  scene.fog = new THREE.FogExp2(0x05070a, 0.085);
  app.scene = scene;

  const camera = new THREE.PerspectiveCamera(74, window.innerWidth / window.innerHeight, 0.04, 140);
  camera.position.set(0, 1.65, 0);
  scene.add(camera);
  app.camera = camera;

  // Soft indirect light so PBR metal/wet surfaces have something to reflect.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = new RoomEnvironment();
  const envRT = pmrem.fromScene(env, 0.06);
  scene.environment = envRT.texture;
  if ('environmentIntensity' in scene) scene.environmentIntensity = 0.1;
  env.dispose?.();
  pmrem.dispose();
  app.envRT = envRT;

  const size = new THREE.Vector2(window.innerWidth, window.innerHeight);
  // NOTE: a multisampled float render target renders black on some drivers
  // (and in software GL). The default composer target is the safe choice.
  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  composer.setSize(size.x, size.y);
  composer.addPass(new RenderPass(scene, camera));

  // Bloom is intentionally not used: UnrealBloomPass blanks the frame on some
  // software GL stacks, and the emissive lamp + light-shaft props already read
  // as a glowing source.

  const film = new ShaderPass(FilmShader);
  composer.addPass(film);
  app.filmPass = film;

  composer.addPass(new OutputPass());
  app.composer = composer;

  window.addEventListener('resize', () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    composer.setSize(w, h);
  });

  app.ready = true;
  return app;
}

export function renderFrame() {
  app.composer.render();
  if (app.filmPass) {
    const seed = app.filmPass.uniforms.uSeed.value;
    seed.set(Math.random() * 97.0, Math.random() * 89.0);
  }
}

export function setFade(v) {
  if (app.filmPass) app.filmPass.uniforms.uFade.value = Math.max(0, Math.min(1, v));
}

export function setFear(v) {
  if (app.filmPass) app.filmPass.uniforms.uFear.value = Math.max(0, Math.min(1, v));
}
