// The dog of the fetch mode: always automatic, from the global positions (no vision). It fetches the thrown ball,
// brings it to the human and waits there until they take it, and follows them while they hold it.
import { createSteer } from './auto.js';

const STOP = 0.55, AGAIN = 0.8;              // m from the human: stops with the ball, starts again
const HEEL = 1, FAR = 1.5;                   // m from the human: the same, while they hold the ball
const MOVED = 0.3;                           // m, a target this far from its last spot: new patience
const PATIENCE = 12;                          // s, carrying is slow: longer than the football player before backing up
const EVERY = 2, TWITCH = 0.25, KICK = 0.4;   // idle: every EVERY s, two steps forth and back, TWITCH s each, at beta KICK
const SNOUT = 0.12, TIGHT = 0.35;             // m, root to mouth of the small robots; their turning circle
const BIG = 0.1, SNAP = 0.1;                 // a robot BIG m longer is too tall for the ball: a ball on the ground within SNAP m jumps up
const AHEAD = 0.065;                          // m past the front corner: where a ball from under the body goes
const GRIP = 0.5;                            // s, the touch sensor flickers: still holding

export function createDog() {
  let steer, unstick, jaw, edge, extra;              // the mouth's geom; how much longer than the small robots
  let model = null, last = 0, phase, spot, resting, touched, idle, fetches = 0;
  const forget = () => { phase = spot = null; resting = false; idle = null; touched = -Infinity; unstick?.(); };

  /** A new model: finds its mouth and sizes the dog's distances after it. */
  function measure({ model: m, data, rootBody }) {
    for (let g = 0; g < m.ngeom; g++) {
      let i = m.name_geomadr[g], name = '';
      while (m.names[i]) name += String.fromCharCode(m.names[i++]);
      if (name === 'mouth_contact') jaw = 3 * g;
    }
    const p = 3 * rootBody;
    edge = Math.hypot(data.geom_xpos[jaw] - data.xpos[p], data.geom_xpos[jaw + 1] - data.xpos[p + 1]);
    extra = Math.max(0, edge - SNOUT);
    ({ steer, reset: unstick } = createSteer({ turning: true, patience: PATIENCE, tight: TIGHT + extra }));
  }

  /**
   * Call at the control rate. human: {x, y, holding}. Works the mouth and returns {alpha, beta, state},
   * with state one of 'heel', 'seek', 'carry', 'wait' or 'recover'.
   */
  function update(sim, human) {
    const { model: m, data, rootBody } = sim, { time } = data;
    if (m !== model || time < last) { model = m; fetches = 0; measure(sim); forget(); }         // new game, robot or reset
    last = time;

    // the mouth: the last actuator and sensor, off while the human has the ball
    data.ctrl[m.nu - 1] = human.holding ? 0 : 1;
    if (!human.holding && data.sensordata[m.nsensordata - 1] > 0) touched = time;
    else if (human.holding) {
      if (time - touched < GRIP && !human.recalled) fetches++;                                       // taken from the mouth
      touched = -Infinity;
    }
    const mine = time - touched < GRIP;

    // easy mode, after apets-ariel: a ball right below a high mouth jumps up to it
    const q = m.nq - 7, [mx, my, mz] = [0, 1, 2].map(k => data.geom_xpos[jaw + k]);
    if (!mine && !human.holding && extra > BIG && data.qpos[q + 2] < SNAP && Math.hypot(data.qpos[q] - mx, data.qpos[q + 1] - my) < SNAP) {
      data.qpos[q + 2] = mz;
      data.qvel.set([0, 0, 0], m.nv - 6);
    }

    const now = human.holding ? 'heel' : mine ? 'carry' : 'seek';
    if (now !== phase) { phase = now; spot = null; resting = now === 'heel'; unstick(); }

    const p = 3 * rootBody, r = 9 * rootBody;
    const me = { x: data.xpos[p], y: data.xpos[p + 1], yaw: Math.atan2(data.xmat[r + 3], data.xmat[r]) };
    // magic too: a ball under a small body (a square on its corner) comes out in front of the mouth
    if (!human.holding && extra <= BIG && data.qpos[q + 2] < SNAP) {
      const c = Math.cos(me.yaw), s = Math.sin(me.yaw), dx = data.qpos[q] - me.x, dy = data.qpos[q + 1] - me.y;
      if (dx * c + dy * s + Math.abs(dy * c - dx * s) < edge - 0.01) {
        data.qpos.set([me.x + (edge + AHEAD) * c, me.y + (edge + AHEAD) * s, 0.05], q);
        data.qvel.set([0, 0, 0], m.nv - 6);
      }
    }
    const target = now === 'seek' ? [data.qpos[q], data.qpos[q + 1]] : [human.x, human.y];

    if (now !== 'seek') {
      const distance = Math.hypot(target[0] - me.x, target[1] - me.y);
      const [near, far] = (now === 'heel' ? [HEEL, FAR] : [STOP, AGAIN]).map(v => v + extra);
      resting = distance < (resting ? far : near);
      if (resting) {
        unstick(); spot = null;
        // impatient: twitches on the spot, back and forth so as not to drift
        idle ??= time;
        const t = (time - idle) % EVERY - (EVERY - 4 * TWITCH);
        const beta = t < 0 ? 0 : Math.floor(t / TWITCH) % 2 ? -KICK : KICK;
        return { alpha: 0, beta, state: now === 'heel' ? 'heel' : 'wait', idle: true };
      }
    }
    idle = null;

    if (!spot || Math.hypot(target[0] - spot[0], target[1] - spot[1]) > MOVED) { spot = target; unstick(); }
    const { alpha, beta } = steer(time, me, target, now === 'seek');
    return { alpha, beta, state: beta < 0 ? 'recover' : now };
  }
  return { update, get fetches() { return fetches; } };
}
