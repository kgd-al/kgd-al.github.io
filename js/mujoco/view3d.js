import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const Y = new THREE.Vector3(0, 1, 0);
const cssVar = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

const T = { PLANE: 0, HFIELD: 1, SPHERE: 2, CAPSULE: 3, ELLIPSOID: 4, CYLINDER: 5, BOX: 6, MESH: 7 };
const warned = new Set();

// Geometry in Three's local axes (x = MJ x, y = MJ z, z = -MJ y). MuJoCo cylinders and capsules run along MJ z, i.e. Three's y.
function makeGeometry(m, g) {
  const s = [m.geom_size[g * 3], m.geom_size[g * 3 + 1], m.geom_size[g * 3 + 2]], type = m.geom_type[g];
  switch (type) {
    case T.SPHERE:    return { geometry: new THREE.SphereGeometry(s[0], 24, 16) };
    case T.CAPSULE:   return { geometry: new THREE.CapsuleGeometry(s[0], 2 * s[1], 8, 16) };
    case T.CYLINDER:  return { geometry: new THREE.CylinderGeometry(s[0], s[0], 2 * s[1], 24) };
    case T.BOX:       return { geometry: new THREE.BoxGeometry(2 * s[0], 2 * s[2], 2 * s[1]) };
    case T.ELLIPSOID: return { geometry: new THREE.SphereGeometry(1, 24, 16), scale: [s[0], s[2], s[1]] };
    case T.MESH: {
      const id = m.geom_dataid[g], va = m.mesh_vertadr[id], vn = m.mesh_vertnum[id], fa = m.mesh_faceadr[id], fn = m.mesh_facenum[id];
      const src = m.mesh_vert.subarray(va * 3, (va + vn) * 3), pos = new Float32Array(src.length);
      for (let i = 0; i < vn; i++) { pos[3 * i] = src[3 * i]; pos[3 * i + 1] = src[3 * i + 2]; pos[3 * i + 2] = -src[3 * i + 1]; }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geometry.setIndex(Array.from(m.mesh_face.subarray(fa * 3, (fa + fn) * 3)));
      geometry.computeVertexNormals();
      return { geometry };
    }
    default:                                              // plane is drawn by `ground`
      if (type !== T.PLANE && !warned.has(type)) { warned.add(type); console.warn('view3d: unsupported geom type', type); }
      return null;
  }
}

function rgbaOf(m, g) {                                   // geom colour, or its material's if the geom has the default grey
  const c = [0, 1, 2, 3].map(k => m.geom_rgba[g * 4 + k]), mat = m.geom_matid[g];
  const isDefault = c[0] === 0.5 && c[1] === 0.5 && c[2] === 0.5 && c[3] === 1;
  return mat >= 0 && isDefault ? [0, 1, 2, 3].map(k => m.mat_rgba[mat * 4 + k]) : c;
}

/**
 * Three.js view of a sim from mj.js: scene, follow camera, geom sync, motion helpers.
 * Options: vRef (m/s) and wRef (rad/s) = "full scale", deadzone (fraction of full scale), arrowStart,
 * arrowLen, arcRadius (m), arrows (false hides them), readout (element or null).
 * setCamera(mode): 'fps', 'close' or 'far' (third person). Until called, the camera only translates with the robot.
 */
export function createView(canvas, o = {}) {
  const { vRef = 0.25, wRef = 0.85, deadzone = 0.05, arrowStart = 0.25, arrowLen = 0.2, arcRadius = 0.5, arrows = true, readout = null } = o;
  const W_ARC = 100 * Math.PI / 180, STEP = 0.2;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(1);
  // renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x181c24);
  const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.01, 50); camera.position.set(0.6, 0.55, 0.75);
  const controls = new OrbitControls(camera, canvas); controls.target.set(0, 0.1, 0); controls.enableDamping = true;
  scene.add(new THREE.AmbientLight(0xffffff, 0.7));
  const sun = new THREE.DirectionalLight(0xffffff, 1.1); sun.position.set(2, 4, 2); scene.add(sun);
  const groundSize = 100;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(groundSize, groundSize), new THREE.MeshStandardMaterial({ color: 0x2a3342, roughness: 0.85 }));
  ground.rotation.x = -Math.PI / 2; scene.add(ground);
  const grid = new THREE.GridHelper(groundSize, 5*groundSize, 0x3a465a, 0x2a3342); grid.position.y = 0.001; scene.add(grid);

  // colours from the page's CSS variables
  const COL = {};
  const refreshColors = () => { for (const k of ['fg', 'ok', 'bad', 'accent']) COL[k] = new THREE.Color(cssVar('--' + k)); };
  const mq = matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener('change', refreshColors); refreshColors();

  // motion helpers
  const headingArrow = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 0.2, 0xffffff, 0.07, 0.05);
  const velArrow = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 0.2, 0xffffff, 0.06, 0.045);
  if (arrows) scene.add(headingArrow, velArrow);
  const ARC_N = 48, ARC_W = 0.006, arcPos = new Float32Array((ARC_N + 1) * 6), arcIdx = [];
  for (let i = 0; i < ARC_N; i++) { const a = 2 * i; arcIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const arcGeom = new THREE.BufferGeometry();
  arcGeom.setAttribute('position', new THREE.BufferAttribute(arcPos, 3)); arcGeom.setIndex(arcIdx);
  const arcMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const arcMesh = new THREE.Mesh(arcGeom, arcMat); arcMesh.frustumCulled = false;
  const arcHead = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.05, 12), arcMat);
  if (arrows) scene.add(arcMesh, arcHead);

  // state
  let sim = null, meshes = [], vs = 0, ws = 0, lastTxt = '', W = 0, H = 0;
  const root = new THREE.Vector3(), lastRoot = new THREE.Vector3(), delta = new THREE.Vector3();
  const heading = new THREE.Vector3(), tan = new THREE.Vector3();
  const toThree = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1);   // MuJoCo Z-up -> Three Y-up
  const toThreeInv = toThree.clone().invert(), world = new THREE.Matrix4();
  const rootPos = out => { const q = sim.data.qpos; return out.set(q[0], q[2], -q[1]); };

  // --- camera modes
  const CHASE = { close: [0.7, 0.4], far: [1.8, 1.1] };     // distance behind, height (m)
  const CAM_TAU = 0.4;                                      // s, smooths out the gait's yaw wobble
  const FPS_DOWN = Math.tan(25 * Math.PI / 180);            // first person looks down, to see what is close
  const eye = { front: 0, height: 0 };                      // first person, from the robot's size
  const look = new THREE.Vector3(), offset = new THREE.Vector3();
  let camMode = null, camYaw = 0, camTime = 0;
  const free = { x: 0, y: 0, z: 1, yaw: 0, pitch: 0 };       // 'free' camera, MuJoCo frame
  const yawOf = () => { const R = sim.data.xmat, b = 9 * sim.rootBody; return Math.atan2(R[b + 3], R[b]); };

  function geomName(m, g) {
    let end = m.name_geomadr[g];
    while (m.names[end]) end++;
    return new TextDecoder().decode(m.names.slice(m.name_geomadr[g], end));
  }

  function measureEye() {             // the geom named "eye", else the front-most and top-most geom centres
    const { model: m, data } = sim, p = data.geom_xpos, yaw = yawOf();
    const x = data.xpos[3 * sim.rootBody], y = data.xpos[3 * sim.rootBody + 1];
    eye.front = eye.height = 0;
    for (let g = 0; g < m.ngeom; g++) {
      if (m.body_rootid[m.geom_bodyid[g]] !== sim.rootBody) continue;     // not the ground, walls, ball
      const front = (p[3 * g] - x) * Math.cos(yaw) + (p[3 * g + 1] - y) * Math.sin(yaw);
      if (geomName(m, g) === 'eye') {                       // just past its front face
        eye.front = front + m.geom_size[3 * g] + 0.005; eye.height = p[3 * g + 2];
        return;
      }
      eye.front = Math.max(eye.front, front);
      eye.height = Math.max(eye.height, p[3 * g + 2]);
    }
    eye.height += 0.05;
  }

  function snapCamera() {                                   // straight behind (or in) the robot
    if (!sim || !camMode) return;
    rootPos(root); lastRoot.copy(root); camYaw = yawOf(); camTime = sim.data.time;
    const chase = camMode in CHASE;
    controls.enabled = chase;                               // third person can still orbit and zoom
    camera.fov = chase ? 45 : 70; camera.updateProjectionMatrix();
    if (camMode === 'free') return placeFree();
    if (!chase) return;
    const [d, h] = CHASE[camMode];
    controls.target.set(root.x, 0.1, root.z);
    camera.position.set(root.x - d * Math.cos(camYaw), h, root.z + d * Math.sin(camYaw));
  }

  function setCamera(mode) { camMode = mode; snapCamera(); }

  function placeFree() {
    const { x, y, z, yaw, pitch } = free, c = Math.cos(pitch);
    camera.position.set(x, z, -y);
    camera.lookAt(look.set(x + c * Math.cos(yaw), z + Math.sin(pitch), -y - c * Math.sin(yaw)));
  }

  // eye position and direction of the 'free' camera: rad, yaw to the left of +x, pitch up
  function lookFrom(x, y, z, yaw, pitch) { Object.assign(free, { x, y, z, yaw, pitch }); }

  function orbit(yaw, pitch) {                              // third person only: rad around and above the target
    if (!sim || !(camMode in CHASE)) return;
    const s = new THREE.Spherical().setFromVector3(offset.copy(camera.position).sub(controls.target));
    s.theta += yaw;
    s.phi = Math.max(0.15, Math.min(1.5, s.phi + pitch));
    camera.position.copy(controls.target).add(offset.setFromSpherical(s));
  }

  function turnCamera(dt) {
    if (sim.data.time < camTime) snapCamera();              // reset
    camTime = sim.data.time;
    let turn = yawOf() - camYaw;
    turn -= 2 * Math.PI * Math.round(turn / (2 * Math.PI));
    turn *= 1 - Math.exp(-dt / CAM_TAU);
    camYaw += turn;
    if (camMode === 'free') placeFree();
    else if (camMode === 'fps') {
      const c = Math.cos(camYaw), s = Math.sin(camYaw);
      camera.position.set(root.x + c * eye.front, eye.height, root.z - s * eye.front);
      camera.lookAt(look.set(camera.position.x + c, eye.height - FPS_DOWN, camera.position.z - s));
    } else {                                                // swing around the target, keeping the user's orbit
      offset.copy(camera.position).sub(controls.target).applyAxisAngle(Y, turn);
      camera.position.copy(controls.target).add(offset);
    }
  }

  function clearMeshes() {
    for (const { mesh } of meshes) { scene.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose(); }
    meshes = [];
  }

  function setSim(s) {
    clearMeshes(); sim = s; vs = ws = 0;
    if (!s) return;
    const m = s.model;
    let pitch = false;                                        // a world that brings its own ground
    for (let g = 0; g < m.ngeom; g++) pitch ||= geomName(m, g).startsWith('pitch_');
    ground.visible = grid.visible = !pitch;
    for (let g = 0; g < m.ngeom; g++) {
      if (m.geom_group[g] > 2) continue;                      // MuJoCo's viewer hides groups 3+ (collision duplicates)
      const made = makeGeometry(m, g); if (!made) continue;
      const [r, gr, b, a] = rgbaOf(m, g);
      const mesh = new THREE.Mesh(made.geometry, new THREE.MeshStandardMaterial({
        color: new THREE.Color(r, gr, b), transparent: a < 1, opacity: a, roughness: 0.5 }));
      mesh.scale.set(...(made.scale ?? [1, 1, 1]));
      mesh.matrixAutoUpdate = false; scene.add(mesh); meshes.push({ g, mesh });
    }
    // recentre on the new robot, keeping the current orbit angle and zoom
    rootPos(root); delta.copy(root).sub(lastRoot); delta.y = 0;
    camera.position.add(delta); controls.target.add(delta); lastRoot.copy(root);
    measureEye(); snapCamera();
  }

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h || (w === W && h === H)) return;
    W = w; H = h; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  }

  function follow() {                                          // camera and orbit target move with the robot
    rootPos(root); delta.copy(root).sub(lastRoot); delta.y = 0;
    camera.position.add(delta); controls.target.add(delta); lastRoot.copy(root);
    ground.position.set(root.x, 0, root.z);
    // grid.position.set(Math.round(root.x / STEP) * STEP, 0.001, Math.round(root.z / STEP) * STEP);
  }

  function syncGeoms() {
    const xpos = sim.data.geom_xpos, xmat = sim.data.geom_xmat;
    for (const { g, mesh } of meshes) {
      const m = g * 9;
      world.set(xmat[m], xmat[m + 1], xmat[m + 2], xpos[g * 3],
                xmat[m + 3], xmat[m + 4], xmat[m + 5], xpos[g * 3 + 1],
                xmat[m + 6], xmat[m + 7], xmat[m + 8], xpos[g * 3 + 2], 0, 0, 0, 1);
      mesh.matrix.copy(toThree).multiply(world).multiply(toThreeInv).scale(mesh.scale);
    }
  }

  const WINDOW = 5; // averaging period, seconds of sim time
  let samples = [], prevT = 0, prevSim = null;

  function windowAverage(t, v, w) {
    if (sim !== prevSim || t < prevT) {          // new robot or reset
      samples = []; prevSim = sim; prevT = t;
    }
    if (t > prevT) {                             // nothing added while paused
      samples.push({ t, h: t - prevT, v, w });
      prevT = t;
    }
    while (samples.length && samples[0].t <= t - WINDOW) samples.shift();

    let sv = 0, sw = 0, T = 0;
    for (const s of samples) { sv += s.v * s.h; sw += s.w * s.h; T += s.h; }
    return T ? [sv / T, sw / T] : [0, 0];
  }

  function motion(dt) {
    const R = sim.data.xmat, qv = sim.data.qvel, b = 9 * sim.rootBody;
    let hx = R[b], hy = R[b + 3]; const hn = Math.hypot(hx, hy) || 1; hx /= hn; hy /= hn;
    heading.set(hx, 0, -hy);
    const v = qv[0] * hx + qv[1] * hy;                                         // world-frame linear velocity
    const w = R[b + 6] * qv[3] + R[b + 7] * qv[4] + R[b + 8] * qv[5];          // body-frame angular velocity -> world z
    // const k = 1 - Math.exp(-dt / 0.5);
    // vs += (v - vs) * k; ws += (w - ws) * k;
    [vs, ws] = windowAverage(sim.data.time, v, w);
    const vn = Math.max(-1.2, Math.min(1.2, vs / vRef)), wn = Math.max(-1, Math.min(1, ws / wRef));

    headingArrow.position.set(root.x, root.y + 0.12, root.z);
    headingArrow.setDirection(heading); headingArrow.setColor(COL.fg);

    if (Math.abs(vn) > deadzone) {
      const d = Math.sign(vn); velArrow.visible = true;
      velArrow.position.set(root.x + heading.x * arrowStart * d, 0.012, root.z + heading.z * arrowStart * d);
      velArrow.setDirection(tan.copy(heading).multiplyScalar(d));
      velArrow.setLength(0.03 + arrowLen * Math.abs(vn), 0.06, 0.045);
      velArrow.setColor(d > 0 ? COL.ok : COL.bad);
    } else velArrow.visible = false;

    if (Math.abs(wn) > deadzone) {
      const sweep = wn * W_ARC;
      for (let i = 0; i <= ARC_N; i++) {
        const t = sweep * i / ARC_N, c = Math.cos(t), s = Math.sin(t);
        const dx = heading.x * c + heading.z * s, dz = -heading.x * s + heading.z * c;
        arcPos[6 * i] = root.x + dx * (arcRadius - ARC_W); arcPos[6 * i + 1] = 0.012; arcPos[6 * i + 2] = root.z + dz * (arcRadius - ARC_W);
        arcPos[6 * i + 3] = root.x + dx * (arcRadius + ARC_W); arcPos[6 * i + 4] = 0.012; arcPos[6 * i + 5] = root.z + dz * (arcRadius + ARC_W);
        if (i === ARC_N) arcHead.position.set(root.x + dx * arcRadius, 0.012, root.z + dz * arcRadius);
      }
      arcGeom.attributes.position.needsUpdate = true;
      const te = sweep + Math.sign(sweep) * Math.PI / 2, c = Math.cos(te), s = Math.sin(te);
      arcHead.quaternion.setFromUnitVectors(Y, tan.set(heading.x * c + heading.z * s, 0, -heading.x * s + heading.z * c));
      arcMat.color.copy(COL.accent); arcMesh.visible = arcHead.visible = true;
    } else arcMesh.visible = arcHead.visible = false;

    if (readout) {
      const turn = Math.abs(wn) < deadzone ? 'straight' : (wn < 0 ? 'turning right ↻' : 'turning left ↺');
      const mv = Math.abs(vn) < deadzone ? 'stopped' : (vn > 0 ? 'forward' : 'reverse');
      const txt = `speed: ${(100 * vs).toFixed(3)} cm/s (${mv})\nrotation: ${turn} · ${ws.toFixed(2)} rad/s`;
      if (txt !== lastTxt) { readout.textContent = txt; lastTxt = txt; }
    }
  }

  const timings = { sync: 0, render: 0 };

  function update(dt) {
    resize(); if (!sim) return;
    follow(); if (camMode) turnCamera(dt); motion(dt);
    const t0 = performance.now(); syncGeoms(); const t1 = performance.now();
    if (!camMode || camMode in CHASE) controls.update();
    renderer.render(scene, camera);
    timings.sync = t1 - t0; timings.render = performance.now() - t1;
  }

  function dispose() { mq.removeEventListener('change', refreshColors); clearMeshes(); controls.dispose(); renderer.dispose(); }

  // MuJoCo world point as seen by the camera: view-space x (right), y (up) and whether it is on screen
  const seen = new THREE.Vector3();
  function project(x, y, z) {
    seen.set(x, z, -y).applyMatrix4(camera.matrixWorldInverse);
    const h = -seen.z * Math.tan(camera.fov * Math.PI / 360);
    return { x: seen.x, y: seen.y, visible: h > 0 && Math.abs(seen.x) <= h * camera.aspect && Math.abs(seen.y) <= h };
  }

  // recolours a geom of the current robot, by name; glow: lit whatever the lighting
  function paint(name, rgb, glow = false) {
    const { names, name_geomadr } = sim.model;
    for (const { g, mesh } of meshes) {
      let i = name_geomadr[g], n = '';
      while (names[i]) n += String.fromCharCode(names[i++]);
      if (n !== name) continue;
      mesh.material.color.setRGB(...rgb);
      if (glow) mesh.material.emissive.setRGB(...rgb);
    }
  }

  return { setSim, setCamera, lookFrom, orbit, project, paint, update, refreshColors, dispose, timings };
}
