import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import * as CANNON from 'cannon-es';
import { SoundEngine } from './src/sound.js';
import { ScreenRecorder } from './src/recorder.js';
import { EMSimulation } from './src/em.js';
import { TimelineManager } from './src/timeline.js';
import { ScenarioManager } from './src/scenarios.js';
import { DragForceSystem } from './src/drag-force.js';

// ===== Globals =====
const soundEngine = new SoundEngine();
let screenRecorder; // init after renderer

// ===== Scene =====
const container = document.getElementById('canvas-container');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf1f5f9);
scene.fog = new THREE.Fog(0xf1f5f9, 30, 150);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 1000);
camera.position.set(-30, 20, 40);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);
screenRecorder = new ScreenRecorder(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.target.set(0, 5, 0);

scene.add(new THREE.AmbientLight(0xffffff, 0.7));
const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
dirLight.position.set(20, 50, -20);
dirLight.castShadow = true;
dirLight.shadow.mapSize.set(2048, 2048);
dirLight.shadow.camera.left = -50; dirLight.shadow.camera.right = 50;
dirLight.shadow.camera.top = 50; dirLight.shadow.camera.bottom = -50;
dirLight.shadow.bias = -0.0001;
scene.add(dirLight);

const groundMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(300, 300),
  new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.8, metalness: 0.1 })
);
groundMesh.rotation.x = -Math.PI / 2;
groundMesh.receiveShadow = true;
scene.add(groundMesh);
const grid = new THREE.GridHelper(300, 150, 0x94a3b8, 0xcbd5e1);
grid.position.y = 0.01;
scene.add(grid);

// ===== Physics =====
const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.8, 0) });
const defaultPhysMat = new CANNON.Material('standard');
world.addContactMaterial(new CANNON.ContactMaterial(defaultPhysMat, defaultPhysMat, { friction: 0.4, restitution: 0.5 }));
const groundBody = new CANNON.Body({ mass: 0, shape: new CANNON.Plane(), material: defaultPhysMat });
groundBody.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
world.addBody(groundBody);

// ===== EM =====
const emSim = new EMSimulation(scene);

// ===== Spawning =====
let spawnedObjects = [];
// Suspension data: objId -> { fixedBody, constraint, wire }
const suspensions = new Map();
// Continuous force: objId -> { force: CANNON.Vec3, arrow: THREE.ArrowHelper }
const continuousForces = new Map();

function getRandomColor() {
  return new THREE.Color().setHSL(Math.random(), 0.7 + Math.random() * 0.3, 0.4 + Math.random() * 0.2);
}

function applyChargeGlow(mesh, charge, magnetic) {
  if (Math.abs(charge) > 0.1) {
    mesh.material.emissive.setHex(charge > 0 ? 0xff3333 : 0x3366ff);
    mesh.material.emissiveIntensity = Math.abs(charge) * 0.04;
  } else if (Math.abs(magnetic) > 0.1) {
    mesh.material.emissive.setHex(magnetic > 0 ? 0x33ff88 : 0xff8833);
    mesh.material.emissiveIntensity = Math.abs(magnetic) * 0.04;
  } else {
    mesh.material.emissive.setHex(0x000000);
    mesh.material.emissiveIntensity = 0;
  }
}

function spawnShape(type, x, y, z, opts = {}) {
  const color = opts.color ? new THREE.Color(opts.color) : getRandomColor();
  const mass = opts.mass ?? 2;
  const restitution = opts.restitution ?? 0.5;
  const friction = opts.friction ?? 0.4;
  const charge = opts.charge ?? 0;
  const magnetic = opts.magnetic ?? 0;

  let mesh, shape;
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0.2 });

  if (type === 'sphere') {
    mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 32), mat);
    shape = new CANNON.Sphere(1);
  } else if (type === 'box') {
    mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), mat);
    shape = new CANNON.Box(new CANNON.Vec3(1, 1, 1));
  } else if (type === 'cylinder') {
    mesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 2, 32), mat);
    shape = new CANNON.Cylinder(1, 1, 2, 32);
    const q = new CANNON.Quaternion();
    q.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
    shape.transformAllPoints(new CANNON.Vec3(), q);
  }

  mesh.castShadow = true; mesh.receiveShadow = true;
  scene.add(mesh);

  // Visual physics
  mat.metalness = Math.min(mass / 50, 1) * 0.6;
  mat.roughness = 0.8 - restitution * 0.7;

  const physMat = new CANNON.Material('b' + Date.now() + Math.random());
  physMat._friction = friction; physMat._restitution = restitution;

  const body = new CANNON.Body({ mass, position: new CANNON.Vec3(x, y, z), shape, material: physMat });
  world.addBody(body);

  world.addContactMaterial(new CANNON.ContactMaterial(physMat, defaultPhysMat, { friction, restitution }));
  spawnedObjects.forEach(o => {
    if (o.body.material) {
      world.addContactMaterial(new CANNON.ContactMaterial(physMat, o.body.material, {
        friction: (friction + (o.body.material._friction ?? 0.4)) / 2,
        restitution: (restitution + (o.body.material._restitution ?? 0.5)) / 2,
      }));
    }
  });

  body.addEventListener('collide', (e) => {
    soundEngine.playCollision(Math.abs(e.contact.getImpactVelocityAlongNormal()), e.body === groundBody, body.id, e.body.id);
  });

  applyChargeGlow(mesh, charge, magnetic);

  const objData = { id: body.id, mesh, body, originalColor: color.clone(), type, opts: { mass, restitution, friction, charge, magnetic, color: color.getHexString() }, charge, magnetic };
  mesh.userData = objData;
  spawnedObjects.push(objData);
  return objData;
}

// Initial State Management
let initialState = [];
function saveInitialState() {
  initialState = serializeObjects();
}
function serializeObjects() {
  return spawnedObjects.map(o => ({
    type: o.type,
    x: o.body.position.x,
    y: o.body.position.y,
    z: o.body.position.z,
    opts: o.opts
  }));
}
function clearScene() {
  deselectObject();
  spawnedObjects.forEach(o => {
    scene.remove(o.mesh); world.removeBody(o.body);
    o.mesh.geometry.dispose(); o.mesh.material.dispose();
    if (suspensions.has(o.id)) releaseObject(o);
    if (continuousForces.has(o.id)) stopContinuousForce(o);
  });
  spawnedObjects = [];
  suspensions.clear();
  continuousForces.clear();
}
function resetToInitialState() {
  clearScene();
  initialState.forEach(obj => {
    spawnShape(obj.type, obj.x, obj.y, obj.z, obj.opts);
  });
}

function spawnBlockCluster(w, h, d, bx, by, bz, opts = {}) {
  if (w * h * d > 512) return;
  for (let ix = 0; ix < w; ix++)
    for (let iy = 0; iy < h; iy++)
      for (let iz = 0; iz < d; iz++)
        spawnShape('box', bx + (ix - (w - 1) / 2) * 2, by + iy * 2 + 1, bz + (iz - (d - 1) / 2) * 2, opts);
}

// ===== Suspension =====
function suspendObject(obj) {
  if (suspensions.has(obj.id)) return;
  const fb = new CANNON.Body({ mass: 0 });
  fb.position.set(obj.body.position.x, obj.body.position.y + 6, obj.body.position.z);
  world.addBody(fb);
  const c = new CANNON.PointToPointConstraint(fb, new CANNON.Vec3(0, 0, 0), obj.body, new CANNON.Vec3(0, 0, 0));
  world.addConstraint(c);
  const geo = new THREE.BufferGeometry();
  const wireMat = new THREE.LineBasicMaterial({ color: 0xffffff });
  const wire = new THREE.Line(geo, wireMat);
  scene.add(wire);
  suspensions.set(obj.id, { fixedBody: fb, constraint: c, wire });
}

function releaseObject(obj) {
  const s = suspensions.get(obj.id);
  if (!s) return;
  world.removeConstraint(s.constraint);
  world.removeBody(s.fixedBody);
  scene.remove(s.wire);
  s.wire.geometry.dispose(); s.wire.material.dispose();
  suspensions.delete(obj.id);
}

function updateSuspensionWires() {
  suspensions.forEach((s, id) => {
    const obj = spawnedObjects.find(o => o.id === id);
    if (!obj) return;
    const pts = new Float32Array([
      s.fixedBody.position.x, s.fixedBody.position.y, s.fixedBody.position.z,
      obj.body.position.x, obj.body.position.y, obj.body.position.z,
    ]);
    s.wire.geometry.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    s.wire.geometry.attributes.position.needsUpdate = true;
  });
}

// ===== Continuous Force =====
function applyContinuousForce(obj, forceVec) {
  stopContinuousForce(obj);
  const arrow = new THREE.ArrowHelper(
    forceVec.clone().normalize(), new THREE.Vector3(), forceVec.length() * 0.1, 0xffaa00, 0.4, 0.2
  );
  scene.add(arrow);
  continuousForces.set(obj.id, { force: new CANNON.Vec3(forceVec.x, forceVec.y, forceVec.z), arrow });
}

function stopContinuousForce(obj) {
  const cf = continuousForces.get(obj.id);
  if (!cf) return;
  scene.remove(cf.arrow); cf.arrow.dispose();
  continuousForces.delete(obj.id);
}

function updateContinuousForces() {
  continuousForces.forEach((cf, id) => {
    const obj = spawnedObjects.find(o => o.id === id);
    if (!obj) { continuousForces.delete(id); return; }
    obj.body.applyForce(cf.force, obj.body.position);
    cf.arrow.position.copy(obj.body.position);
  });
}

// ===== Selection =====
const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();
let selectedObject = null;
const selectionPanel = document.getElementById('selection-panel');

function selectObject(obj) {
  deselectObject();
  selectedObject = obj;
  obj.mesh.material.emissive.setHex(0x444444);
  obj.mesh.material.emissiveIntensity = 0.5;
  selectionPanel.style.display = 'block';
  document.getElementById('selected-color').value = '#' + obj.originalColor.getHexString();
  document.getElementById('selected-mass').value = obj.mass;
  document.getElementById('selected-mass-val').textContent = obj.mass.toFixed(1);
  document.getElementById('selected-restitution').value = obj.restitution;
  document.getElementById('selected-restitution-val').textContent = obj.restitution.toFixed(2);
  document.getElementById('selected-charge').value = obj.charge;
  document.getElementById('selected-charge-val').textContent = obj.charge.toFixed(1);
  document.getElementById('selected-magnet').value = obj.magnetic;
  document.getElementById('selected-magnet-val').textContent = obj.magnetic.toFixed(1);
  // Update stop button visibility
  document.getElementById('stop-force-btn').style.display = continuousForces.has(obj.id) ? 'block' : 'none';
}

function deselectObject() {
  if (selectedObject) {
    applyChargeGlow(selectedObject.mesh, selectedObject.charge, selectedObject.magnetic);
    selectedObject = null;
  }
  selectionPanel.style.display = 'none';
}

// ===== UI =====
// Camera
document.getElementById('cam-side').addEventListener('click', () => { camera.position.set(-30, 20, 40); controls.target.set(0, 5, 0); });
document.getElementById('cam-top').addEventListener('click', () => { camera.position.set(0, 60, 0); controls.target.set(0, 0, 0); });
document.getElementById('cam-back').addEventListener('click', () => { camera.position.set(-40, 10, 0); controls.target.set(0, 5, 0); });

// Gravity
const uiGrav = document.getElementById('gravity');
uiGrav.addEventListener('input', (e) => {
  const g = parseFloat(e.target.value);
  document.getElementById('gravity-val').textContent = g.toFixed(1);
  world.gravity.set(0, g, 0);
});

// Sound
document.getElementById('sound-toggle').addEventListener('change', (e) => { soundEngine.enabled = e.target.checked; });
document.getElementById('volume').addEventListener('input', (e) => {
  const v = parseInt(e.target.value);
  document.getElementById('volume-val').textContent = v + '%';
  soundEngine.setVolume(v / 100);
});

// Spawn sliders
const sliderBind = (id, valId, fmt) => {
  const el = document.getElementById(id);
  el.addEventListener('input', () => { document.getElementById(valId).textContent = fmt(el.value); });
};
sliderBind('spawn-mass', 'spawn-mass-val', v => parseFloat(v).toFixed(1));
sliderBind('spawn-restitution', 'spawn-restitution-val', v => parseFloat(v).toFixed(2));
sliderBind('spawn-friction', 'spawn-friction-val', v => parseFloat(v).toFixed(2));
sliderBind('spawn-charge', 'spawn-charge-val', v => parseFloat(v).toFixed(1));
sliderBind('spawn-magnet', 'spawn-magnet-val', v => parseFloat(v).toFixed(1));
sliderBind('force-strength', 'force-strength-val', v => v);

// Magnetic toggle
document.getElementById('spawn-magnetic').addEventListener('change', (e) => {
  document.getElementById('spawn-magnetic-strength-group').style.display = e.target.checked ? 'block' : 'none';
});

// Color random toggle
const uiColorRandom = document.getElementById('spawn-color-random');
const uiColorPicker = document.getElementById('spawn-color');
uiColorRandom.addEventListener('change', (e) => { uiColorPicker.disabled = e.target.checked; uiColorPicker.style.opacity = e.target.checked ? '0.4' : '1'; });
uiColorPicker.disabled = uiColorRandom.checked; uiColorPicker.style.opacity = uiColorRandom.checked ? '0.4' : '1';

function getSpawnOpts() {
  const opts = {
    mass: parseFloat(document.getElementById('spawn-mass').value),
    restitution: parseFloat(document.getElementById('spawn-restitution').value),
    friction: parseFloat(document.getElementById('spawn-friction').value),
    charge: parseFloat(document.getElementById('spawn-charge').value),
    magnetic: document.getElementById('spawn-magnetic').checked ? parseFloat(document.getElementById('spawn-magnet').value) : 0,
  };
  if (!uiColorRandom.checked) opts.color = uiColorPicker.value;
  return opts;
}

// Spawn
document.getElementById('spawn-btn').addEventListener('click', () => {
  spawnShape(
    document.getElementById('spawn-shape').value,
    parseFloat(document.getElementById('spawn-x').value),
    parseFloat(document.getElementById('spawn-y').value),
    parseFloat(document.getElementById('spawn-z').value),
    getSpawnOpts()
  );
});

// Block cluster
document.getElementById('cluster-btn').addEventListener('click', () => {
  const w = Math.min(parseInt(document.getElementById('cluster-w').value) || 1, 8);
  const h = Math.min(parseInt(document.getElementById('cluster-h').value) || 1, 8);
  const d = Math.min(parseInt(document.getElementById('cluster-d').value) || 1, 8);
  spawnBlockCluster(w, h, d,
    parseFloat(document.getElementById('cluster-x').value) || 0,
    parseFloat(document.getElementById('cluster-y').value) || 0,
    parseFloat(document.getElementById('cluster-z').value) || 0,
    getSpawnOpts());
});

// Selected object controls
document.getElementById('selected-color').addEventListener('input', (e) => {
  if (!selectedObject) return;
  const c = new THREE.Color(e.target.value);
  selectedObject.mesh.material.color.copy(c); selectedObject.originalColor.copy(c);
});
document.getElementById('selected-mass').addEventListener('input', (e) => {
  const m = parseFloat(e.target.value);
  document.getElementById('selected-mass-val').textContent = m.toFixed(1);
  if (!selectedObject) return;
  selectedObject.body.mass = m; selectedObject.body.updateMassProperties(); selectedObject.mass = m;
  selectedObject.mesh.material.metalness = Math.min(m / 50, 1) * 0.6;
});
document.getElementById('selected-restitution').addEventListener('input', (e) => {
  const r = parseFloat(e.target.value);
  document.getElementById('selected-restitution-val').textContent = r.toFixed(2);
  if (!selectedObject) return;
  selectedObject.restitution = r;
  if (selectedObject.body.material) selectedObject.body.material._restitution = r;
  selectedObject.mesh.material.roughness = 0.8 - r * 0.7;
});
document.getElementById('selected-charge').addEventListener('input', (e) => {
  const q = parseFloat(e.target.value);
  document.getElementById('selected-charge-val').textContent = q.toFixed(1);
  if (!selectedObject) return;
  selectedObject.charge = q;
  applyChargeGlow(selectedObject.mesh, q, selectedObject.magnetic);
  selectedObject.mesh.material.emissiveIntensity = Math.max(selectedObject.mesh.material.emissiveIntensity, 0.5); // keep selection highlight
});
document.getElementById('selected-magnet').addEventListener('input', (e) => {
  const m = parseFloat(e.target.value);
  document.getElementById('selected-magnet-val').textContent = m.toFixed(1);
  if (!selectedObject) return;
  selectedObject.magnetic = m;
  applyChargeGlow(selectedObject.mesh, selectedObject.charge, m);
  selectedObject.mesh.material.emissiveIntensity = Math.max(selectedObject.mesh.material.emissiveIntensity, 0.5);
});

// Suspend / Release
document.getElementById('suspend-btn').addEventListener('click', () => { if (selectedObject) suspendObject(selectedObject); });
document.getElementById('release-btn').addEventListener('click', () => { if (selectedObject) releaseObject(selectedObject); });

// Force mode
let forceMode = 'impulse';
document.getElementById('mode-impulse').addEventListener('click', () => {
  forceMode = 'impulse';
  document.getElementById('mode-impulse').classList.add('active');
  document.getElementById('mode-continuous').classList.remove('active');
  document.getElementById('stop-force-btn').style.display = 'none';
});
document.getElementById('mode-continuous').addEventListener('click', () => {
  forceMode = 'continuous';
  document.getElementById('mode-continuous').classList.add('active');
  document.getElementById('mode-impulse').classList.remove('active');
});

// Force presets
document.querySelectorAll('.force-presets button').forEach(btn => {
  btn.addEventListener('click', () => {
    const strength = parseFloat(document.getElementById('force-strength').value);
    document.getElementById('force-x').value = parseFloat(btn.dataset.fx) * strength;
    document.getElementById('force-y').value = parseFloat(btn.dataset.fy) * strength;
    document.getElementById('force-z').value = parseFloat(btn.dataset.fz) * strength;
  });
});

// Apply force
document.getElementById('apply-force-btn').addEventListener('click', () => {
  if (!selectedObject) return;
  const fx = parseFloat(document.getElementById('force-x').value);
  const fy = parseFloat(document.getElementById('force-y').value);
  const fz = parseFloat(document.getElementById('force-z').value);
  if (forceMode === 'impulse') {
    selectedObject.body.applyImpulse(new CANNON.Vec3(fx, fy, fz), new CANNON.Vec3(0, 0, 0));
  } else {
    applyContinuousForce(selectedObject, new THREE.Vector3(fx, fy, fz));
    document.getElementById('stop-force-btn').style.display = 'block';
  }
});
document.getElementById('stop-force-btn').addEventListener('click', () => {
  if (selectedObject) stopContinuousForce(selectedObject);
  document.getElementById('stop-force-btn').style.display = 'none';
});

// EM field toggle
document.getElementById('field-toggle').addEventListener('change', (e) => { emSim.setFieldVisible(e.target.checked); });

// ===== App Interface for Managers =====
const appInterface = {
  world, scene, emSim, controls,
  spawnShape,
  getSpawnedObject: (index) => spawnedObjects[index],
  getSpawnedObjects: () => spawnedObjects,
  setObjectMass: (obj, m) => {
    obj.body.mass = m; obj.body.updateMassProperties(); obj.mass = m;
    obj.mesh.material.metalness = Math.min(m / 50, 1) * 0.6;
    if (selectedObject === obj) {
      document.getElementById('selected-mass').value = m;
      document.getElementById('selected-mass-val').textContent = m.toFixed(1);
    }
  },
  setObjectCharge: (obj, q) => {
    obj.charge = q; applyChargeGlow(obj.mesh, q, obj.magnetic);
    if (selectedObject === obj) {
      document.getElementById('selected-charge').value = q;
      document.getElementById('selected-charge-val').textContent = q.toFixed(1);
      obj.mesh.material.emissiveIntensity = Math.max(obj.mesh.material.emissiveIntensity, 0.5);
    }
  },
  setObjectMagnetic: (obj, m) => {
    obj.magnetic = m; applyChargeGlow(obj.mesh, obj.charge, m);
    if (selectedObject === obj) {
      document.getElementById('selected-magnet').value = m;
      document.getElementById('selected-magnet-val').textContent = m.toFixed(1);
      obj.mesh.material.emissiveIntensity = Math.max(obj.mesh.material.emissiveIntensity, 0.5);
    }
  },
  applyForceToObject: (obj, fx, fy, fz, isContinuous) => {
    if (isContinuous) {
      applyContinuousForce(obj, new THREE.Vector3(fx, fy, fz));
      if (selectedObject === obj) document.getElementById('stop-force-btn').style.display = 'block';
    } else {
      obj.body.applyImpulse(new CANNON.Vec3(fx, fy, fz), new CANNON.Vec3(0, 0, 0));
    }
  },
  setGravity: (g) => {
    world.gravity.set(0, g, 0);
    document.getElementById('gravity').value = g;
    document.getElementById('gravity-val').textContent = g.toFixed(1);
  },
  suspendObject, releaseObject,
  selectObject,
  getForceMode: () => forceMode,
  getForceStrengthMultiplier: () => parseFloat(document.getElementById('force-strength').value) / 10,
  tick: (dt) => {
    world.step(1/60, dt, 3);
    emSim.applyForces(spawnedObjects);
    emSim.updateFieldVisuals(spawnedObjects);
    updateContinuousForces();
  },
  serializeObjects,
  saveInitialState,
  clearScene,
  resetToInitialState
};

// Initialize Managers
const timeline = new TimelineManager(appInterface);
const scenarioManager = new ScenarioManager(appInterface, timeline);
const dragForceSystem = new DragForceSystem(scene, camera, renderer, raycaster, appInterface);

// Hooks for UI updates from Timeline
timeline.onTimeUpdate = (time) => {
  document.getElementById('tp-time').textContent = time.toFixed(2) + 's';
};
timeline.onEventsChange = () => {
  renderTimelineList();
};

// Hooks for UI updates from Scenario
scenarioManager.onScenariosChange = () => {
  renderScenarioList();
};

// Transport Bar UI
const tpPlayBtn = document.getElementById('tp-play');
tpPlayBtn.addEventListener('click', () => {
  if (timeline.playing) {
    timeline.pause();
    tpPlayBtn.textContent = '▶';
  } else {
    timeline.play();
    tpPlayBtn.textContent = '⏸';
  }
});
document.getElementById('tp-step').addEventListener('click', () => {
  timeline.step();
});
document.getElementById('tp-reset').addEventListener('click', () => {
  timeline.reset();
  tpPlayBtn.textContent = '▶';
});
document.querySelectorAll('.transport-rate button').forEach(btn => {
  btn.addEventListener('click', (e) => {
    document.querySelectorAll('.transport-rate button').forEach(b => b.classList.remove('active'));
    e.target.classList.add('active');
    timeline.setRate(parseFloat(e.target.dataset.rate));
  });
});

// Timeline UI
function renderTimelineList() {
  const list = document.getElementById('timeline-list');
  list.innerHTML = '';
  timeline.events.forEach(evt => {
    const div = document.createElement('div');
    div.className = `timeline-item ${evt.fired ? 'fired' : ''}`;
    div.innerHTML = `
      <div>
        <span class="tl-time">${evt.time.toFixed(1)}s</span>
        <span class="tl-type">${evt.type}</span>
      </div>
      <div class="tl-actions">
        <button data-id="${evt.id}" class="tl-del" title="削除">×</button>
      </div>
    `;
    list.appendChild(div);
  });
  list.querySelectorAll('.tl-del').forEach(btn => {
    btn.addEventListener('click', (e) => timeline.removeEvent(e.target.dataset.id));
  });
}

document.getElementById('tl-clear-btn').addEventListener('click', () => {
  timeline.clearEvents();
});

// Scenario UI
function renderScenarioList() {
  const list = document.getElementById('scenario-list');
  list.innerHTML = '';
  scenarioManager.getScenarios().forEach(s => {
    const div = document.createElement('div');
    div.className = 'scenario-item';
    div.innerHTML = `
      <div class="scenario-header">
        <span class="scenario-name">${s.name}</span>
        <div class="scenario-actions">
          <button data-id="${s.id}" class="sc-load accent-cyan">読込</button>
          <button data-id="${s.id}" class="sc-del secondary">削</button>
        </div>
      </div>
      <div style="font-size:0.7rem; color:#94a3b8;">
        Obj: ${s.initialObjects.length} | Evt: ${s.events.length}
      </div>
    `;
    list.appendChild(div);
  });
  list.querySelectorAll('.sc-load').forEach(btn => {
    btn.addEventListener('click', (e) => {
      scenarioManager.loadScenario(e.target.dataset.id);
      tpPlayBtn.textContent = '▶';
    });
  });
  list.querySelectorAll('.sc-del').forEach(btn => {
    btn.addEventListener('click', (e) => scenarioManager.deleteScenario(e.target.dataset.id));
  });
}
document.getElementById('sc-save-btn').addEventListener('click', () => {
  const name = document.getElementById('scenario-name').value;
  scenarioManager.saveCurrentState(name);
  document.getElementById('scenario-name').value = '';
});

// Modal UI for adding events
const eventModal = document.getElementById('event-modal');
const evtTypeSelect = document.getElementById('evt-type');
const evtParamsContainer = document.getElementById('evt-params-container');

const paramTemplates = {
  'spawn': `<div class="xyz-inputs"><input type="number" id="ep-x" value="0" placeholder="X"><input type="number" id="ep-y" value="10" placeholder="Y"><input type="number" id="ep-z" value="0" placeholder="Z"></div>`,
  'set_mass': `<input type="number" id="ep-target" value="0" placeholder="Target Index (0,1..)" style="width:100%; margin-bottom:4px; padding:4px;"><input type="number" id="ep-val" value="5" placeholder="Mass" style="width:100%; padding:4px;">`,
  'set_charge': `<input type="number" id="ep-target" value="0" placeholder="Target Index" style="width:100%; margin-bottom:4px; padding:4px;"><input type="number" id="ep-val" value="5" placeholder="Charge" style="width:100%; padding:4px;">`,
  'set_magnetic': `<input type="number" id="ep-target" value="0" placeholder="Target Index" style="width:100%; margin-bottom:4px; padding:4px;"><input type="number" id="ep-val" value="5" placeholder="Magnetic" style="width:100%; padding:4px;">`,
  'apply_force': `<input type="number" id="ep-target" value="0" placeholder="Target Index" style="width:100%; margin-bottom:4px; padding:4px;"><div class="xyz-inputs"><input type="number" id="ep-fx" value="0" placeholder="fX"><input type="number" id="ep-fy" value="50" placeholder="fY"><input type="number" id="ep-fz" value="0" placeholder="fZ"></div>`,
  'set_gravity': `<input type="number" id="ep-val" value="-9.8" placeholder="Gravity Y" style="width:100%; padding:4px;">`
};

document.getElementById('tl-add-btn').addEventListener('click', () => {
  eventModal.classList.add('active');
  evtTypeSelect.dispatchEvent(new Event('change'));
});
document.getElementById('evt-cancel').addEventListener('click', () => {
  eventModal.classList.remove('active');
});
evtTypeSelect.addEventListener('change', () => {
  evtParamsContainer.innerHTML = paramTemplates[evtTypeSelect.value] || '';
});
document.getElementById('evt-save').addEventListener('click', () => {
  const type = evtTypeSelect.value;
  const time = parseFloat(document.getElementById('evt-time').value);
  const params = {};
  
  if (type === 'spawn') {
    params.shape = 'sphere'; params.x = parseFloat(document.getElementById('ep-x').value)||0; params.y = parseFloat(document.getElementById('ep-y').value)||0; params.z = parseFloat(document.getElementById('ep-z').value)||0;
    params.mass = 2; params.restitution = 0.5; params.friction = 0.4; params.charge = 0; params.magnetic = 0; params.color = getRandomColor().getHexString();
  } else if (['set_mass', 'set_charge', 'set_magnetic'].includes(type)) {
    params.targetIndex = parseInt(document.getElementById('ep-target').value)||0;
    params[type.split('_')[1]] = parseFloat(document.getElementById('ep-val').value)||0;
  } else if (type === 'apply_force') {
    params.targetIndex = parseInt(document.getElementById('ep-target').value)||0;
    params.fx = parseFloat(document.getElementById('ep-fx').value)||0; params.fy = parseFloat(document.getElementById('ep-fy').value)||0; params.fz = parseFloat(document.getElementById('ep-fz').value)||0;
    params.continuous = false;
  } else if (type === 'set_gravity') {
    params.gravity = parseFloat(document.getElementById('ep-val').value)||0;
  }

  timeline.addEvent({ time, type, params });
  eventModal.classList.remove('active');
});

// Reset
document.getElementById('reset-btn').addEventListener('click', () => {
  timeline.pause(); tpPlayBtn.textContent = '▶';
  timeline.clearEvents();
  clearScene();
  saveInitialState();
  timeline.reset();
});

// Panel toggle
const panel = document.getElementById('ui-panel');
const toggleBtn = document.getElementById('panel-toggle-btn');
let panelVisible = true;
function togglePanel() {
  panelVisible = !panelVisible;
  panel.classList.toggle('panel-hidden', !panelVisible);
  toggleBtn.classList.toggle('shifted', !panelVisible);
  toggleBtn.textContent = panelVisible ? '☰' : '☰';
}
toggleBtn.addEventListener('click', togglePanel);
window.addEventListener('keydown', (e) => {
  if (e.key === 'h' || e.key === 'H') {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    togglePanel();
  }
});

// Recording
const recordBtn = document.getElementById('record-btn');
const recordTimer = document.getElementById('record-timer');
recordBtn.addEventListener('click', () => {
  if (!screenRecorder.recording) {
    screenRecorder.start((t) => { recordTimer.textContent = t; });
    recordBtn.classList.add('recording');
    recordTimer.style.display = 'inline';
  } else {
    screenRecorder.stop();
    recordBtn.classList.remove('recording');
    recordTimer.style.display = 'none';
  }
});

// Resize
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ===== Animation Loop =====
const timeStep = 1 / 60;
let lastCallTime = performance.now();

function animate() {
  requestAnimationFrame(animate);
  const now = performance.now();
  const dt = (now - lastCallTime) / 1000;
  lastCallTime = now;

  timeline.update(dt);

  // Sync visuals
  spawnedObjects.forEach(o => {
    o.mesh.position.copy(o.body.position);
    o.mesh.quaternion.copy(o.body.quaternion);
  });

  // Suspension wires
  updateSuspensionWires();

  controls.update();
  renderer.render(scene, camera);
}

// Initial objects
spawnShape('box', 0, 5, 0);
spawnShape('sphere', 4, 15, -2);
spawnShape('cylinder', -3, 8, 3);

// Initialize state and UI
saveInitialState();
renderScenarioList();
renderTimelineList();
timeline.play(); // Auto-start
tpPlayBtn.textContent = '⏸';

animate();
