import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const container = document.querySelector('#webgl-container');
const scene = new THREE.Scene();
// Sin scene.background: el canvas es transparente y el fondo lo pone el CSS (body)
scene.fog = new THREE.FogExp2(0x080911, 0.06);

// Ritmo global del concierto
const BPM = 128;
const MIKU_TEAL = 0x39c5bb;
const CYAN = 0x00f3ff;
const PINK = 0xff007f;

// map(): convierte un valor de un rango a otro (la misma función de la clase)
function map(valor, inMin, inMax, outMin, outMax) {
  const t = (valor - inMin) / (inMax - inMin);
  return outMin + t * (outMax - outMin);
}

// Capas para el parallax: cada grupo se desplaza según su profundidad (ver animate)
const screenLayer = new THREE.Group();
const beamLayer = new THREE.Group();
const crowdLayer = new THREE.Group();
const particleLayer = new THREE.Group();
scene.add(screenLayer, beamLayer, crowdLayer, particleLayer);

// 1. Cámara y Renderizador
const camera = new THREE.PerspectiveCamera(
  40,
  window.innerWidth / window.innerHeight,
  0.1,
  1000
);
const isMobileViewport = () => window.matchMedia('(max-width: 700px)').matches;
const baseCameraPos = new THREE.Vector3(0, 1.2, 3.8);
camera.position.copy(baseCameraPos);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, isMobileViewport() ? 1.5 : 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.4;
container.appendChild(renderer.domElement);

// 2. Iluminación Cyberpunk
scene.add(new THREE.AmbientLight(0xffffff, 0.8));

const mainLight = new THREE.DirectionalLight(CYAN, 2.5);
mainLight.position.set(3, 5, 4);
mainLight.castShadow = true;
mainLight.shadow.mapSize.set(1024, 1024); // 1024 basta y cuesta 4× menos que 2048
scene.add(mainLight);

const rimLight = new THREE.DirectionalLight(PINK, 3.5);
rimLight.position.set(-4, 3, -2);
scene.add(rimLight);

const fillLight = new THREE.PointLight(CYAN, 2, 10);
fillLight.position.set(0, 1, 2.5);
scene.add(fillLight);

// Luces de escenario que laten con el ritmo
const stageLightL = new THREE.PointLight(PINK, 0, 6);
stageLightL.position.set(-1.2, 0.3, 1.2);
scene.add(stageLightL);
const stageLightR = new THREE.PointLight(MIKU_TEAL, 0, 6);
stageLightR.position.set(2.2, 0.3, 1.2);
scene.add(stageLightR);

// 3. Escenario
const STAGE_X = 0.5;
const STAGE_RADIUS = 1.6;
const PIT_Y = -0.9;

const stage = new THREE.Mesh(
  new THREE.CylinderGeometry(STAGE_RADIUS, STAGE_RADIUS + 0.15, -PIT_Y, 64),
  new THREE.MeshStandardMaterial({ color: 0x10131f, metalness: 0.6, roughness: 0.35 })
);
stage.position.set(STAGE_X, PIT_Y / 2, 0);
stage.receiveShadow = true;
scene.add(stage);

const stageShadow = new THREE.Mesh(
  new THREE.CircleGeometry(STAGE_RADIUS, 64),
  new THREE.ShadowMaterial({ opacity: 0.45 })
);
stageShadow.rotation.x = -Math.PI / 2;
stageShadow.position.set(STAGE_X, 0.002, 0);
stageShadow.receiveShadow = true;
scene.add(stageShadow);

function makeRing(radius, color, y) {
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(radius, 0.02, 8, 96),
    new THREE.MeshBasicMaterial({ color, toneMapped: false, transparent: true })
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.set(STAGE_X, y, 0);
  scene.add(ring);
  return ring;
}
const topRing = makeRing(STAGE_RADIUS, CYAN, 0.01);
const bottomRing = makeRing(STAGE_RADIUS + 0.15, PINK, PIT_Y + 0.01);

// Suelo de la pista (público)
const gridHelper = new THREE.GridHelper(20, 30, CYAN, PINK);
gridHelper.position.y = PIT_Y;
scene.add(gridHelper);

// 4. Pantalla LED con ecualizador
const SCREEN_Z = -3.5;
const screenBacking = new THREE.Mesh(
  new THREE.PlaneGeometry(10, 4.2),
  new THREE.MeshBasicMaterial({ color: 0x0b1020 })
);
screenBacking.position.set(STAGE_X, 1.9, SCREEN_Z - 0.05);
screenLayer.add(screenBacking);

const BAR_COUNT = 44;
const BAR_SPACING = 9.4 / BAR_COUNT;
const eqBars = new THREE.InstancedMesh(
  new THREE.BoxGeometry(1, 1, 0.04),
  new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, opacity: 0.45 }),
  BAR_COUNT
);
const barColor = new THREE.Color();
for (let i = 0; i < BAR_COUNT; i++) {
  const t = i / (BAR_COUNT - 1);
  barColor.setHex(CYAN).lerp(new THREE.Color(PINK), Math.abs(t - 0.5) * 2);
  eqBars.setColorAt(i, barColor);
}
screenLayer.add(eqBars);

// 5. Haces de luz (reflectores)
const beamMaterialBase = {
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  blending: THREE.AdditiveBlending,
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform vec3 uColor;
    uniform float uIntensity;
    varying vec2 vUv;
    void main() {
      float fade = pow(vUv.y, 1.6);
      gl_FragColor = vec4(uColor, fade * uIntensity * 0.32);
    }
  `
};

const beams = [];
const beamColors = [CYAN, PINK, MIKU_TEAL, PINK, CYAN, MIKU_TEAL];
beamColors.forEach((color, i) => {
  const pivot = new THREE.Group();
  const x = STAGE_X - 4 + i * 1.6;
  pivot.position.set(x, 5.5, -1.5);
  const cone = new THREE.Mesh(
    new THREE.ConeGeometry(0.9, 7, 32, 1, true),
    new THREE.ShaderMaterial({
      ...beamMaterialBase,
      uniforms: {
        uColor: { value: new THREE.Color(color) },
        uIntensity: { value: 1 }
      }
    })
  );
  cone.position.y = -3.5;
  pivot.add(cone);
  beamLayer.add(pivot);
  beams.push({ pivot, cone, phase: i * 1.3, side: x < STAGE_X ? 1 : -1 });
});

// 6. Público con barras de luz
function makeGlowTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.3, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

const CROWD_COUNT = 150;
const STICK_LENGTH = 0.22;
const silhouetteMaterial = new THREE.MeshBasicMaterial({ color: 0x04050a });
const bodies = new THREE.InstancedMesh(
  new THREE.CapsuleGeometry(0.17, 0.55, 4, 8),
  silhouetteMaterial,
  CROWD_COUNT
);
const heads = new THREE.InstancedMesh(
  new THREE.SphereGeometry(0.12, 12, 8),
  silhouetteMaterial,
  CROWD_COUNT
);
const sticks = new THREE.InstancedMesh(
  new THREE.CylinderGeometry(0.012, 0.012, STICK_LENGTH, 6),
  new THREE.MeshBasicMaterial({ toneMapped: false }),
  CROWD_COUNT
);
const glows = new THREE.InstancedMesh(
  new THREE.PlaneGeometry(1, 1),
  new THREE.MeshBasicMaterial({
    map: makeGlowTexture(),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false
  }),
  CROWD_COUNT
);

const crowd = [];
const tmpMatrix = new THREE.Matrix4();
const tmpQuat = new THREE.Quaternion();
const tmpPos = new THREE.Vector3();
const tmpScale = new THREE.Vector3();
const zAxis = new THREE.Vector3(0, 0, 1);
const stickColor = new THREE.Color();

for (let i = 0; i < CROWD_COUNT; i++) {
  const x = STAGE_X + (Math.random() - 0.5) * 9;
  const z = 1.9 + Math.random() * 1.0;
  const height = 1.12 + Math.random() * 0.15;
  const bodyY = PIT_Y + height * 0.42;
  const headY = PIT_Y + height;

  tmpMatrix.makeTranslation(x, bodyY, z);
  bodies.setMatrixAt(i, tmpMatrix);
  tmpMatrix.makeTranslation(x, headY, z);
  heads.setMatrixAt(i, tmpMatrix);

  // La mayoría con el color de Miku; algunos rosas
  stickColor.setHex(Math.random() < 0.8 ? MIKU_TEAL : PINK);
  sticks.setColorAt(i, stickColor);
  glows.setColorAt(i, stickColor);

  crowd.push({
    hand: new THREE.Vector3(x + (Math.random() < 0.5 ? -0.14 : 0.14), headY + 0.06, z),
    phase: (Math.random() - 0.5) * 0.6
  });
}
[bodies, heads, sticks, glows].forEach((mesh) => crowdLayer.add(mesh));

// 7. Partículas de fondo (polvo / humo)
const particleCount = 250;
const particleGeometry = new THREE.BufferGeometry();
const particlePositions = new Float32Array(particleCount * 3);

for (let i = 0; i < particleCount * 3; i += 3) {
  particlePositions[i] = (Math.random() - 0.5) * 10;
  particlePositions[i + 1] = Math.random() * 5;
  particlePositions[i + 2] = (Math.random() - 0.5) * 10;
}

particleGeometry.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
const particleMaterial = new THREE.PointsMaterial({
  color: CYAN,
  size: 0.03,
  transparent: true,
  opacity: 0.7
});
const particleSystem = new THREE.Points(particleGeometry, particleMaterial);
particleLayer.add(particleSystem);

// 7b. Objeto héroe: micrófono holográfico hecho solo con primitivas
const mic = new THREE.Group();      // posición en escena (flota)
const micTilt = new THREE.Group();  // rotación hacia el cursor
mic.add(micTilt);
scene.add(mic);

const micMetal = new THREE.MeshStandardMaterial({ color: 0x1a1f2e, metalness: 0.9, roughness: 0.25 });
const micChrome = new THREE.MeshStandardMaterial({ color: 0xcfd8e6, metalness: 1, roughness: 0.15 });
const micTeal = new THREE.MeshBasicMaterial({ color: MIKU_TEAL, toneMapped: false });
const micPink = new THREE.MeshBasicMaterial({ color: PINK, toneMapped: false });

// Cabeza: esfera cromada + rejilla de alambre teal encima
const micHead = new THREE.Mesh(new THREE.SphereGeometry(0.16, 32, 16), micChrome);
micHead.position.y = 0.42;
const micGrille = new THREE.Mesh(
  new THREE.IcosahedronGeometry(0.168, 2),
  new THREE.MeshBasicMaterial({ color: MIKU_TEAL, wireframe: true, toneMapped: false, transparent: true, opacity: 0.8 })
);
micGrille.position.y = 0.42;
// Aro rosa en el ecuador de la cabeza
const micBand = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.014, 8, 48), micPink);
micBand.rotation.x = Math.PI / 2;
micBand.position.y = 0.42;
// Cuello y mango (conos truncados)
const micNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.05, 0.1, 24), micChrome);
micNeck.position.y = 0.25;
const micHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.034, 0.55, 24), micMetal);
micHandle.position.y = -0.07;
// Botón de encendido y tapa inferior
const micButton = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.07, 0.02), micTeal);
micButton.position.set(0, 0.06, 0.047);
const micCap = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.01, 8, 24), micPink);
micCap.rotation.x = Math.PI / 2;
micCap.position.y = -0.345;
// Halo holográfico que gira alrededor
const micHalo = new THREE.Mesh(
  new THREE.TorusGeometry(0.3, 0.006, 6, 64),
  new THREE.MeshBasicMaterial({ color: CYAN, toneMapped: false, transparent: true, opacity: 0.6 })
);
micHalo.position.y = 0.42;

micTilt.add(micHead, micGrille, micBand, micNeck, micHandle, micButton, micCap, micHalo);

function placeMic() {
  if (isMobileViewport()) {
    mic.position.set(STAGE_X + 0.55, 2.25, 0.3);
    mic.scale.setScalar(0.75);
  } else {
    mic.position.set(STAGE_X + 1.35, 1.35, 0.6);
    mic.scale.setScalar(1);
  }
}
placeMic();

// 8. Variables de Movimiento e Interacción
const BASE_DANCE_SPEED = 1.0;
let lastMousePos = { x: 0, y: 0 };
let lastMouseMoveTime = performance.now();
let targetDanceSpeed = BASE_DANCE_SPEED;
let currentDanceSpeed = BASE_DANCE_SPEED;

let isDragging = false;
let previousDragPos = { x: 0, y: 0 };
let targetRotationY = 0;
let targetRotationX = 0;
let jumpProgress = 1;

// Puntero normalizado: -1 a 1, centro en 0, +1 arriba.
// En el evento solo se guarda; en animate() se suaviza y se mapea.
const pointerTarget = { x: 0, y: 0 };
const pointer = { x: 0, y: 0 };
const POINTER_COF = 0.08;

window.addEventListener('pointermove', (e) => {
  pointerTarget.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointerTarget.y = -(e.clientY / window.innerHeight) * 2 + 1;
});

function triggerJump() {
  if (jumpProgress < 1) return;
  jumpProgress = 0;
}

function boostDance(distance, dt) {
  if (dt > 0) {
    const rawSpeed = distance / (dt * 1000);
    targetDanceSpeed = BASE_DANCE_SPEED + Math.min(rawSpeed * 1.8, 3.0);
  }
}

window.addEventListener('keydown', (event) => {
  if (event.code !== 'Space' || event.repeat) return;
  event.preventDefault();
  triggerJump();
});

window.addEventListener('mousedown', (e) => {
  isDragging = true;
  previousDragPos = { x: e.clientX, y: e.clientY };
  document.body.style.cursor = 'grabbing';
});

window.addEventListener('mouseup', () => {
  isDragging = false;
  document.body.style.cursor = 'default';
});

window.addEventListener('mousemove', (e) => {
  const now = performance.now();
  const dt = (now - lastMouseMoveTime) / 1000;
  lastMouseMoveTime = now;

  const dx = e.clientX - lastMousePos.x;
  const dy = e.clientY - lastMousePos.y;
  boostDance(Math.sqrt(dx * dx + dy * dy), dt);
  lastMousePos = { x: e.clientX, y: e.clientY };

  if (isDragging) {
    const deltaX = e.clientX - previousDragPos.x;
    const deltaY = e.clientY - previousDragPos.y;

    targetRotationY += deltaX * 0.008;
    targetRotationX += deltaY * 0.005;
    targetRotationX = Math.max(-0.3, Math.min(0.4, targetRotationX));

    previousDragPos = { x: e.clientX, y: e.clientY };
  }
});

window.addEventListener('touchstart', (e) => {
  if (e.touches.length === 1) {
    isDragging = true;
    previousDragPos = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    lastMousePos = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    lastMouseMoveTime = performance.now();
  }
});

window.addEventListener('touchend', () => { isDragging = false; });
window.addEventListener('touchmove', (e) => {
  if (e.touches.length !== 1) return;
  const touchX = e.touches[0].clientX;
  const touchY = e.touches[0].clientY;

  const now = performance.now();
  const dt = (now - lastMouseMoveTime) / 1000;
  lastMouseMoveTime = now;

  const dx = touchX - lastMousePos.x;
  const dy = touchY - lastMousePos.y;
  boostDance(Math.sqrt(dx * dx + dy * dy), dt);
  lastMousePos = { x: touchX, y: touchY };

  if (isDragging) {
    const deltaX = touchX - previousDragPos.x;
    const deltaY = touchY - previousDragPos.y;

    // Arrastre horizontal gira a Miku; el vertical deja hacer scroll a la página
    if (Math.abs(deltaX) > Math.abs(deltaY)) {
      e.preventDefault();
      targetRotationY += deltaX * 0.008;
    }

    previousDragPos = { x: touchX, y: touchY };
  }
}, { passive: false });

// Oculta la guía de controles al bajar a las fechas
const guide = document.querySelector('.interaction-guide');
window.addEventListener('scroll', () => {
  if (guide) guide.style.opacity = window.scrollY > 80 ? '0' : '1';
}, { passive: true });

// 9. Carga de Modelo GLTF (Ruta compatible con Vite dev server)
let characterModel;
let mixer;
const modelBasePosition = new THREE.Vector3(STAGE_X, 0, 0);

const loader = new GLTFLoader();
const modelUrl = `${import.meta.env.BASE_URL}modelos/personaje.glb`.replace('//', '/');

function frameModel(model) {
  const initialBounds = new THREE.Box3();
  model.updateMatrixWorld(true);
  model.traverse((child) => {
    if (child.isMesh) initialBounds.expandByObject(child);
  });
  const initialSize = initialBounds.getSize(new THREE.Vector3());

  const targetHeight = 1.95;
  if (initialSize.y > 0) {
    model.scale.setScalar(targetHeight / initialSize.y);
  }

  model.updateMatrixWorld(true);
  const bounds = new THREE.Box3();
  model.traverse((child) => {
    if (child.isMesh) bounds.expandByObject(child);
  });
  const center = bounds.getCenter(new THREE.Vector3());

  model.userData.frameOffset = new THREE.Vector3(
    -center.x,
    -bounds.min.y,
    -center.z
  );
  model.position.copy(modelBasePosition).add(model.userData.frameOffset);
}

loader.load(
  modelUrl,
  (gltf) => {
    characterModel = gltf.scene;
    characterModel.position.copy(modelBasePosition);

    characterModel.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });

    frameModel(characterModel);
    characterModel.userData.basePosition = characterModel.position.clone();
    scene.add(characterModel);

    if (gltf.animations && gltf.animations.length > 0) {
      mixer = new THREE.AnimationMixer(characterModel);
      mixer.clipAction(gltf.animations[0]).play();
    }
  },
  undefined,
  (err) => console.error('Error al cargar personaje:', err)
);

const clock = new THREE.Clock();

// Profundidad (z) de cada capa secundaria: la cámara está en z ≈ 3.8
const NEAR_Z = 2.4, FAR_Z = -3.5;        // público (cerca) … pantalla (lejos)
const NEAR_RANGE = 0.25, FAR_RANGE = 0.03;
const parallaxLayers = [
  { group: crowdLayer, z: 2.4 },
  { group: particleLayer, z: 0 },
  { group: beamLayer, z: -1.5 },
  { group: screenLayer, z: -3.5 }
];

// 10. Bucle Animado 3D
function animate() {
  requestAnimationFrame(animate);

  const delta = clock.getDelta();
  const t = clock.elapsedTime;
  const beat = t * (BPM / 60);
  const pulse = Math.exp(-(beat % 1) * 4); // golpe fuerte en cada tiempo que se apaga

  jumpProgress = Math.min(jumpProgress + delta / 0.8, 1);
  if (performance.now() - lastMouseMoveTime > 60) {
    targetDanceSpeed = BASE_DANCE_SPEED;
  }

  currentDanceSpeed += (targetDanceSpeed - currentDanceSpeed) * 0.15;

  if (mixer) {
    mixer.update(delta * currentDanceSpeed);
  }

  // Suavizar el puntero (interpolación)
  pointer.x += (pointerTarget.x - pointer.x) * POINTER_COF;
  pointer.y += (pointerTarget.y - pointer.y) * POINTER_COF;

  // ── Objeto héroe: el micrófono se inclina para apuntar al cursor
  //   x del mouse  -1 → 1   →  rotation.z   0.5 → -0.5   (la cabeza se va hacia el cursor)
  //   x del mouse  -1 → 1   →  rotation.y  -0.6 →  0.6   (gira para dar volumen 3D)
  //   y del mouse  -1 → 1   →  rotation.x   0.7 → -0.2   (abajo: se inclina hacia ti)
  micTilt.rotation.z = map(pointer.x, -1, 1, 0.5, -0.5);
  micTilt.rotation.y = map(pointer.x, -1, 1, -0.6, 0.6);
  micTilt.rotation.x = map(pointer.y, -1, 1, 0.7, -0.2);
  micTilt.position.y = Math.sin(t * 1.6) * 0.04; // flota
  micHalo.rotation.x = Math.PI / 2 + Math.sin(t * 0.9) * 0.5;
  micHalo.rotation.y = t * 1.2;
  micGrille.rotation.y = -t * 0.4;
  micHalo.material.opacity = 0.35 + pulse * 0.5;

  // ── Extensión 1: parallax por profundidad (dos map)
  //   1) la profundidad decide el rango: más cerca de la cámara → más movimiento
  //   2) el mouse decide cuánto de ese rango se usa
  parallaxLayers.forEach(({ group, z }) => {
    const range = map(z, NEAR_Z, FAR_Z, NEAR_RANGE, FAR_RANGE);
    group.position.x = map(pointer.x, -1, 1, range, -range);
    group.position.y = map(pointer.y, -1, 1, range * 0.5, -range * 0.5);
  });

  // ── Extensión 2: el mouse mueve la luz de relleno (y con ella el brillo sobre Miku y el micro)
  fillLight.position.x = map(pointer.x, -1, 1, STAGE_X - 2, STAGE_X + 2);
  fillLight.position.y = map(pointer.y, -1, 1, -0.2, 2.6);

  if (characterModel) {
    const basePosition =
      characterModel.userData.basePosition ?? characterModel.position;
    const jumpOffset = Math.sin(jumpProgress * Math.PI) * 0.45;
    characterModel.position.y = basePosition.y + jumpOffset;
    // Miku también voltea un poco hacia el cursor (rango chico), más lo que gires arrastrando
    const lookY = targetRotationY + map(pointer.x, -1, 1, -0.35, 0.35);
    const lookX = targetRotationX + map(pointer.y, -1, 1, 0.08, -0.08);
    characterModel.rotation.y += (lookY - characterModel.rotation.y) * 0.08;
    characterModel.rotation.x += (lookX - characterModel.rotation.x) * 0.08;

    camera.lookAt(characterModel.position.x, 1.0, characterModel.position.z);
  }

  // Luces al ritmo
  rimLight.intensity = 2.5 + pulse * 2.5;
  stageLightL.intensity = pulse * 6;
  stageLightR.intensity = Math.exp(-((beat + 0.5) % 1) * 4) * 6;
  topRing.material.opacity = 0.5 + pulse * 0.5;
  bottomRing.material.opacity = 0.4 + (1 - pulse) * 0.4;

  // Reflectores que barren el escenario
  beams.forEach(({ pivot, cone, phase, side }) => {
    pivot.rotation.z = side * 0.35 + Math.sin(t * 0.7 + phase) * 0.4;
    pivot.rotation.x = 0.25 + Math.sin(t * 0.5 + phase * 2) * 0.15;
    cone.material.uniforms.uIntensity.value = 0.6 + pulse * 0.6;
  });

  // Ecualizador de la pantalla
  for (let i = 0; i < BAR_COUNT; i++) {
    const wave = Math.abs(Math.sin(i * 0.37 + t * 2.1) * Math.sin(i * 0.13 - t * 1.3));
    const h = 0.15 + 2.6 * (0.35 * pulse + 0.65 * wave);
    tmpPos.set(STAGE_X - 4.7 + i * BAR_SPACING + BAR_SPACING / 2, 0.15 + h / 2, SCREEN_Z);
    tmpScale.set(BAR_SPACING * 0.7, h, 1);
    tmpMatrix.compose(tmpPos, tmpQuat.identity(), tmpScale);
    eqBars.setMatrixAt(i, tmpMatrix);
  }
  eqBars.instanceMatrix.needsUpdate = true;

  // Barras de luz del público, sincronizadas con el ritmo
  for (let i = 0; i < CROWD_COUNT; i++) {
    const { hand, phase } = crowd[i];
    const angle = Math.sin(beat * Math.PI * 0.5 + phase) * 0.55;
    tmpQuat.setFromAxisAngle(zAxis, angle);
    tmpPos.set(
      hand.x - Math.sin(angle) * STICK_LENGTH / 2,
      hand.y + Math.cos(angle) * STICK_LENGTH / 2,
      hand.z
    );
    tmpMatrix.compose(tmpPos, tmpQuat, tmpScale.set(1, 1, 1));
    sticks.setMatrixAt(i, tmpMatrix);

    const glowSize = 0.18 + pulse * 0.08;
    tmpMatrix.compose(tmpPos, tmpQuat.identity(), tmpScale.set(glowSize, glowSize * 1.6, 1));
    glows.setMatrixAt(i, tmpMatrix);
  }
  sticks.instanceMatrix.needsUpdate = true;
  glows.instanceMatrix.needsUpdate = true;

  particleSystem.rotation.y += 0.0005;
  particleMaterial.size = 0.03 + pulse * 0.015;

  renderer.render(scene, camera);
}

animate();

function updateViewport() {
  const isMobile = isMobileViewport();
  const width = window.innerWidth;
  const height = window.innerHeight;

  camera.fov = isMobile ? 44 : 40;
  camera.position.set(0, isMobile ? 1.1 : 1.2, isMobile ? 4.8 : 3.8);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, isMobile ? 1.5 : 2));
  renderer.setSize(width, height);
  placeMic();
}

window.addEventListener('resize', updateViewport);
window.addEventListener('orientationchange', () => {
  window.setTimeout(updateViewport, 100);
});

updateViewport();
