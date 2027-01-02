// The human of the fetch mode: a pair of eyes and a floating hand, without physics. Walks, looks around,
// takes the ball and throws it where they look.
import { HX, HY } from './lawn.js';

const EYE = 0.7;                             // m, height of the eyes
const WALK = 0.8, TURN = 1.8;                // m/s, rad/s
const LOOK = 0.005;                          // rad per dragged pixel
const START = { x: 1.2, y: 0, yaw: Math.PI, pitch: -0.4 };     // facing the dog, which looks along +x
const HAND = [0.3, -0.11, -0.12];            // hand from the eyes: forward, left, up
const REST = 0.062;                          // ball in front of the palm
// Throwing arm, at the right edge of the view; charging winds it up and out of sight
const COCKED = [0.24, -0.17, -0.07], WOUND = [0.1, -0.24, 0.02];
const SWING = 0.25, SWUNG = [0.4, -0.12, -0.1];                  // s and end of the follow-through
const AWAY = -5;                             // m, height of the hand when hidden: under the lawn
const REACH = 0.7;                           // m, horizontal distance to take the ball
const SPEED = [1, 4.5], CHARGE = 1.2;        // m/s: weakest and strongest throw; s to charge it
const LIFT = 0.3;                            // rad, throws go above the line of sight
const ACTION = ['Space', 'Enter', 'KeyF'];
const MOVES = {                              // code: [forward, left, turn]
  KeyW: [1, 0, 0], ArrowUp: [1, 0, 0], KeyS: [-1, 0, 0], ArrowDown: [-1, 0, 0],
  KeyA: [0, 1, 0], KeyD: [0, -1, 0], ArrowLeft: [0, 0, 1], ArrowRight: [0, 0, -1],
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mix = (a, b, k) => a.map((x, i) => x + k * (b[i] - x));

// quaternions, as MuJoCo's (w, x, y, z)
const turn = (axis, a) => [Math.cos(a / 2), ...axis.map(x => x * Math.sin(a / 2))];
const mul = ([a, b, c, d], [e, f, g, h]) => [a * e - b * f - c * g - d * h, a * f + b * e + c * h - d * g,
  a * g - b * h + c * e + d * f, a * h + b * g - c * f + d * e];
const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
// palm forward, fingers up, elbow slightly out; wind tips the hand back
const cocked = wind => mul(turn(X, -0.35), mul(turn(Y, -1.4 - 0.8 * wind), turn(X, Math.PI)));

export function createHuman(root) {
  const canvas = root.querySelector('[data-role="canvas3d"]');
  const prompt = root.querySelector('[data-role="prompt"]');
  const bar = root.querySelector('[data-role="power"]');
  const hand = root.querySelector('[data-role="throw"]');
  const down = new Set();
  let analog = [0, 0];                        // forward, left from a joystick, -1 .. 1
  let viewer = null, model = null, last = 0, me = { ...START };
  let recalled = false;                        // the ball came back by magic, not from the dog
  let swing = 0, strength = 0;                 // time left and power of the follow-through
  let holding = true, charging = false, power = 0, thrown = false, finger = null, px = 0, py = 0;

  const release = () => { down.clear(); analog = [0, 0]; charging = false; power = 0; finger = null; hud(false); };

  /** Magic: the ball is back in the hand, wherever it was. */
  function recall() {
    if (!model || holding) return;
    holding = recalled = true;
  }

  function hud(near) {
    prompt.hidden = !near;
    hand.dataset.pose = holding ? 'throw' : 'pick';
    hand.disabled = !holding && !near;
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

  /** The arm: throwing while the ball is held, reaching when it can be taken, otherwise hidden. */
  function pose(sim, reach, dt) {
    const eyes = mul(turn(Z, me.yaw), turn(Y, -me.pitch));
    let at = null, local = [1, 0, 0, 0];                       // reaching: open hand, palm up
    if (holding) { at = mix(COCKED, WOUND, power); local = cocked(power); swing = 0; }
    else if (swing > 0) {
      const k = 1 - swing / SWING;
      at = mix(mix(COCKED, WOUND, strength), SWUNG, k); local = cocked(strength * (1 - k) - k);
      swing -= dt;
    } else if (reach) at = HAND;
    const q = mul(eyes, local), pos = at ? fromEyes(at) : [me.x, me.y, AWAY];
    sim.data.mocap_pos.set(pos, 0);
    sim.data.mocap_quat.set(q, 0);
    if (!holding) return;
    const [w, x, y, z] = q;
    const normal = [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)];    // the hand's z axis
    setBall(sim, pos.map((v, i) => v + REST * normal[i]), [0, 0, 0]);
  }

  /** Called before every physics step: moves the human and keeps a held ball in the hand. */
  function step(sim) {
    const { model: m, data } = sim;
    if (m.nmocap !== 1) return;                                 // the lawn is not loaded yet
    if (m !== model || data.time < last) {                      // new game, robot or reset
      model = m; me = { ...START }; holding = true; charging = thrown = recalled = false; power = swing = 0;
    }
    last = data.time;
    const dt = m.opt.timestep;

    let [f, l] = analog, t = 0;
    for (const code of down) { const k = MOVES[code]; if (k) { f += k[0]; l += k[1]; t += k[2]; } }
    f = clamp(f, -1, 1); l = clamp(l, -1, 1);
    const v = WALK * dt / Math.max(1, Math.hypot(f, l)), c = Math.cos(me.yaw), s = Math.sin(me.yaw);
    me.x = clamp(me.x + v * (f * c - l * s), 0.2 - HX, HX - 0.2);
    me.y = clamp(me.y + v * (f * s + l * c), 0.2 - HY, HY - 0.2);
    me.yaw += TURN * dt * clamp(t, -1, 1);
    look();

    if (charging) power = Math.min(1, power + dt / CHARGE);
    const hand = fromEyes(HAND), rest = [hand[0], hand[1], hand[2] + REST];     // the ball leaves from here
    if (thrown) {
      swing = SWING; strength = power;
      const speed = SPEED[0] + (SPEED[1] - SPEED[0]) * power, up = Math.min(1.2, me.pitch + LIFT);
      setBall(sim, rest, [speed * Math.cos(up) * c, speed * Math.cos(up) * s, speed * Math.sin(up)]);
      holding = thrown = recalled = false; power = 0;
    } else if (!holding) {
      const [x, y, z] = ballAt(sim);
      if (Math.abs(x) > HX + 0.2 || Math.abs(y) > HY + 0.2 || z < -1) recall();     // out of bounds: back to the hand
    }
    const reach = !holding && near(ballAt(sim));
    pose(sim, reach, dt);
    hud(reach);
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

  /** Joysticks: how much to walk forward and to the left, each in -1 .. 1. */
  const walk = (forward, left) => { analog = [forward, left]; };

  /** Turns the eyes: rad to the left and up. */
  function gaze(left, up) {
    me.yaw += left;
    me.pitch = clamp(me.pitch + up, -1.3, 1);
    look();                                  // even when paused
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
    gaze(LOOK * (e.clientX - px), LOOK * (e.clientY - py));
    px = e.clientX; py = e.clientY;
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    canvas.addEventListener(type, e => { if (e.pointerId === finger) finger = null; });

  return {
    step, key, walk, gaze, release, recall,
    attach(v) { viewer = v; look(); },
    show(on) { active = on; model = null; release(); if (on) { me = { ...START }; look(); } },
    ball: sim => (!holding && sim.model === model ? ballAt(sim) : null),
    get state() { return { x: me.x, y: me.y, holding, recalled }; },
  };
}
