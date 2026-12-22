import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const GEOM_BOX = 6;
const Y = new THREE.Vector3(0, 1, 0);
const cssVar = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

/**
 * Three.js view of a sim from mj.js: scene, follow camera, geom sync, motion helpers.
 * Options: vRef (m/s) and wRef (rad/s) = "full scale", deadzone (fraction of full scale), arrowStart,
 * arrowLen, arcRadius (m), readout (element or null).
 */
export function createView(canvas, o = {}) {
  const { vRef = 0.1, wRef = 0.4, deadzone = 0.05, arrowStart = 0.25, arrowLen = 0.2, arcRadius = 0.5, readout = null } = o;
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
  scene.add(headingArrow, velArrow);
  const ARC_N = 48, ARC_W = 0.006, arcPos = new Float32Array((ARC_N + 1) * 6), arcIdx = [];
  for (let i = 0; i < ARC_N; i++) { const a = 2 * i; arcIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const arcGeom = new THREE.BufferGeometry();
  arcGeom.setAttribute('position', new THREE.BufferAttribute(arcPos, 3)); arcGeom.setIndex(arcIdx);
  const arcMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const arcMesh = new THREE.Mesh(arcGeom, arcMat); arcMesh.frustumCulled = false;
  const arcHead = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.05, 12), arcMat);
  scene.add(arcMesh, arcHead);

  // state
  let sim = null, meshes = [], vs = 0, ws = 0, lastTxt = '', W = 0, H = 0;
  const root = new THREE.Vector3(), lastRoot = new THREE.Vector3(), delta = new THREE.Vector3();
  const heading = new THREE.Vector3(), tan = new THREE.Vector3();
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const toThree = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1);   // MuJoCo Z-up -> Three Y-up
  const toThreeInv = toThree.clone().invert(), world = new THREE.Matrix4();
  const rootPos = out => { const q = sim.data.qpos; return out.set(q[0], q[2], -q[1]); };

  function clearMeshes() { for (const { mesh } of meshes) { scene.remove(mesh); mesh.material.dispose(); } meshes = []; }

  function setSim(s) {
    clearMeshes(); sim = s; vs = ws = 0;
    if (!s) return;
    const m = s.model;
    for (let g = 0; g < m.ngeom; g++) {
      if (m.geom_type[g] !== GEOM_BOX) continue;               // plane is drawn by `ground`
      const a = m.geom_rgba[g * 4 + 3];
      const mesh = new THREE.Mesh(unitBox, new THREE.MeshStandardMaterial({
        color: new THREE.Color(m.geom_rgba[g * 4], m.geom_rgba[g * 4 + 1], m.geom_rgba[g * 4 + 2]),
        transparent: a < 1, opacity: a, roughness: 0.5,
      }));
      mesh.scale.set(2 * m.geom_size[g * 3], 2 * m.geom_size[g * 3 + 1], 2 * m.geom_size[g * 3 + 2]);
      mesh.matrixAutoUpdate = false; scene.add(mesh); meshes.push({ g, mesh });
    }
    // recentre on the new robot, keeping the current orbit angle and zoom
    rootPos(root); delta.copy(root).sub(lastRoot); delta.y = 0;
    camera.position.add(delta); controls.target.add(delta); lastRoot.copy(root);  }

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

  function motion(dt) {
    const R = sim.data.xmat, qv = sim.data.qvel, b = 9 * sim.rootBody;
    let hx = R[b], hy = R[b + 3]; const hn = Math.hypot(hx, hy) || 1; hx /= hn; hy /= hn;
    heading.set(hx, 0, -hy);
    const v = qv[0] * hx + qv[1] * hy;                                         // world-frame linear velocity
    const w = R[b + 6] * qv[3] + R[b + 7] * qv[4] + R[b + 8] * qv[5];          // body-frame angular velocity -> world z
    const k = 1 - Math.exp(-dt / 0.5);
    vs += (v - vs) * k; ws += (w - ws) * k;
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
      const txt = `speed ${vn.toFixed(2)} (${mv}) · ${vs.toFixed(3)} m/s\nrotation: ${turn} · ${ws.toFixed(2)} rad/s`;
      if (txt !== lastTxt) { readout.textContent = txt; lastTxt = txt; }
    }
  }

  const timings = { sync: 0, render: 0 };

  function update(dt) {
    resize(); if (!sim) return;
    follow(); motion(dt);
    const t0 = performance.now(); syncGeoms(); const t1 = performance.now();
    controls.update(); renderer.render(scene, camera);
    timings.sync = t1 - t0; timings.render = performance.now() - t1;
  }

  function update(dt) {
    resize(); if (!sim) return;
    follow(); motion(dt); syncGeoms(); controls.update(); renderer.render(scene, camera);
  }

  function dispose() { mq.removeEventListener('change', refreshColors); clearMeshes(); controls.dispose(); renderer.dispose(); }

  return { setSim, update, refreshColors, dispose, timings };
}
