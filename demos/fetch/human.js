// The human of the fetch mode: a pair of eyes and a floating hand, without physics. Walks, looks around,
// takes the ball and throws it where they look.
import { HX, HY } from './lawn.js';

const EYE = 0.7;                             // m, height of the eyes
const WALK = 0.8, TURN = 1.8;                // m/s, rad/s
const LOOK = 0.005;                          // rad per dragged pixel
const START = { x: 1.2, y: 0, yaw: Math.PI, pitch: -0.4 };     // facing the dog, which looks along +x
const HAND = [0.3, -0.11, -0.12];            // hand from the eyes: forward, left, up
const REST = 0.062;                          // ball above the palm
const REACH = 0.7;                           // m, horizontal distance to take the ball
const SPEED = [1, 4.5], CHARGE = 1.2;        // m/s: weakest and strongest throw; s to charge it
const LIFT = 0.3;                            // rad, throws go above the line of sight
const ACTION = ['Space', 'Enter', 'KeyF'];
const MOVES = {                              // code: [forward, left, turn]
  KeyW: [1, 0, 0], ArrowUp: [1, 0, 0], KeyS: [-1, 0, 0], ArrowDown: [-1, 0, 0],
  KeyA: [0, 1, 0], KeyD: [0, -1, 0], ArrowLeft: [0, 0, 1], ArrowRight: [0, 0, -1],
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createHuman(root) {
  const canvas = root.querySelector('[data-role="canvas3d"]');
  const prompt = root.querySelector('[data-role="prompt"]');
  const bar = root.querySelector('[data-role="power"]');
  const down = new Set();
  let viewer = null, model = null, last = 0, me = { ...START };
  let recalled = false;                        // the ball came back by magic, not from the dog
  let holding = true, charging = false, power = 0, thrown = false, finger = null, px = 0, py = 0;

  const release = () => { down.clear(); charging = false; power = 0; finger = null; hud(false); };

  /** Magic: the ball is back in the hand, wherever it was. */
  function recall() {
    if (!model || holding) return;
    holding = recalled = true;
  }

  function hud(near) {
    prompt.hidden = !near;
    bar.hidden = !charging;
    bar.firstElementChild.style.width = `${100 * power}%`;
  }
  const look = () => viewer?.lookFrom(me.x, me.y, EYE, me.yaw, me.pitch);

  // point given in the eyes' frame (forward, left, up) to the world
  function fromEyes([f, l, u]) {
    const cy = Math.cos(me.yaw), sy = Math.sin(me.yaw), cp = Math.cos(me.pitch), sp = Math.sin(me.pitch);
    const ahead = f * cp - u * sp;
    return [me.x + ahead * cy - l * sy, me.y + ahead * sy + l * cy, EYE + f * sp + u * cp];
  }

  // the ball's free joint is the last one
  function setBall({ model: m, data }, pos, vel) {
    const q = m.nq - 7, v = m.nv - 6;
    [...pos, 1, 0, 0, 0].forEach((x, k) => { data.qpos[q + k] = x; });
    [...vel, 0, 0, 0].forEach((x, k) => { data.qvel[v + k] = x; });
  }

  const ballAt = ({ model: m, data }) => [...data.qpos.slice(m.nq - 7, m.nq - 4)];
  const near = ([x, y, z]) => Math.hypot(x - me.x, y - me.y) < REACH && z < 1.2;

  /** Called before every physics step: moves the human and keeps a held ball in the hand. */
  function step(sim) {
    const { model: m, data } = sim;
    if (m.nmocap !== 1) return;                                 // the lawn is not loaded yet
    if (m !== model || data.time < last) {                      // new game, robot or reset
      model = m; me = { ...START }; holding = true; charging = thrown = recalled = false; power = 0;
    }
    last = data.time;
    const dt = m.opt.timestep;

    let f = 0, l = 0, t = 0;
    for (const code of down) { const k = MOVES[code]; if (k) { f += k[0]; l += k[1]; t += k[2]; } }
    f = clamp(f, -1, 1); l = clamp(l, -1, 1);
    const v = WALK * dt / Math.max(1, Math.hypot(f, l)), c = Math.cos(me.yaw), s = Math.sin(me.yaw);
    me.x = clamp(me.x + v * (f * c - l * s), 0.2 - HX, HX - 0.2);
    me.y = clamp(me.y + v * (f * s + l * c), 0.2 - HY, HY - 0.2);
    me.yaw += TURN * dt * clamp(t, -1, 1);
    look();

    const hand = fromEyes(HAND);
    data.mocap_pos.set(hand, 0);
    const cy = Math.cos(me.yaw / 2), sy = Math.sin(me.yaw / 2), cp = Math.cos(me.pitch / 2), sp = -Math.sin(me.pitch / 2);
    data.mocap_quat.set([cy * cp, -sy * sp, cy * sp, sy * cp], 0);

    if (charging) power = Math.min(1, power + dt / CHARGE);
    const rest = [hand[0], hand[1], hand[2] + REST];
    if (thrown) {
      const speed = SPEED[0] + (SPEED[1] - SPEED[0]) * power, up = Math.min(1.2, me.pitch + LIFT);
      setBall(sim, rest, [speed * Math.cos(up) * c, speed * Math.cos(up) * s, speed * Math.sin(up)]);
      holding = thrown = recalled = false; power = 0;
    } else if (holding) setBall(sim, rest, [0, 0, 0]);
    else {
      const [x, y, z] = ballAt(sim);
      if (Math.abs(x) > HX + 0.2 || Math.abs(y) > HY + 0.2 || z < -1) recall();     // out of bounds: back to the hand
    }
    hud(!holding && near(ballAt(sim)));
  }

  /** code: KeyboardEvent.code. Returns whether the key is one of the human's. */
  function key(code, pressed, repeat) {
    if (code === 'KeyR') { if (pressed && !repeat) recall(); return true; }
    if (ACTION.includes(code)) {
      if (!pressed) { thrown ||= charging; charging = false; }
      else if (!repeat && model) {
        if (holding) charging = true;
        else if (viewer?.sim && near(ballAt(viewer.sim))) holding = true;      // this press does not throw
      }
      return true;
    }
    if (!(code in MOVES)) return false;
    if (pressed) down.add(code); else down.delete(code);
    return true;
  }

  // drag to look around: the scenery follows the pointer, as in third person
  let active = false;
  canvas.addEventListener('pointerdown', e => {
    if (!active || finger !== null) return;
    finger = e.pointerId; px = e.clientX; py = e.clientY;
    canvas.setPointerCapture(finger);
  });
  canvas.addEventListener('pointermove', e => {
    if (e.pointerId !== finger) return;
    me.yaw += LOOK * (e.clientX - px);
    me.pitch = clamp(me.pitch + LOOK * (e.clientY - py), -1.3, 1);
    px = e.clientX; py = e.clientY;
    look();                                  // even when paused
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    canvas.addEventListener(type, e => { if (e.pointerId === finger) finger = null; });

  return {
    step, key, release, recall,
    attach(v) { viewer = v; look(); },
    show(on) { active = on; model = null; release(); if (on) { me = { ...START }; look(); } },
    ball: sim => (!holding && sim.model === model ? ballAt(sim) : null),
    get state() { return { x: me.x, y: me.y, holding, recalled }; },
  };
}
