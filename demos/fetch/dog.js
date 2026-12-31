// The dog of the fetch mode: always automatic, from the global positions (no vision). It fetches the thrown ball,
// brings it to the human and waits there until they take it, and follows them while they hold it.
import { createSteer } from './auto.js';

const STOP = 0.55, AGAIN = 0.8;              // m from the human: stops with the ball, starts again
const HEEL = 1, FAR = 1.5;                   // m from the human: the same, while they hold the ball
const MOVED = 0.3;                           // m, a target this far from its last spot: new patience
const PATIENCE = 12;                          // s, carrying is slow: longer than the football player before backing up
const EVERY = 3, TWITCH = 0.25, KICK = 0.4;   // idle: every EVERY s, a step forth and back, TWITCH s each, at beta KICK
const GRIP = 0.5;                            // s, the touch sensor flickers: still holding

export function createDog() {
  const { steer, reset: unstick } = createSteer({ turning: true, patience: PATIENCE });
  let model = null, last = 0, phase, spot, resting, touched, idle, fetches = 0;
  const forget = () => { phase = spot = null; resting = false; idle = null; touched = -Infinity; unstick(); };

  /**
   * Call at the control rate. human: {x, y, holding}. Works the mouth and returns {alpha, beta, state},
   * with state one of 'heel', 'seek', 'carry', 'wait' or 'recover'.
   */
  function update(sim, human) {
    const { model: m, data, rootBody } = sim, { time } = data;
    if (m !== model || time < last) { model = m; fetches = 0; forget(); }         // new game, robot or reset
    last = time;

    // the mouth: the last actuator and sensor, off while the human has the ball
    data.ctrl[m.nu - 1] = human.holding ? 0 : 1;
    if (!human.holding && data.sensordata[m.nsensordata - 1] > 0) touched = time;
    else if (human.holding) {
      if (time - touched < GRIP && !human.recalled) fetches++;                                       // taken from the mouth
      touched = -Infinity;
    }
    const mine = time - touched < GRIP;

    const now = human.holding ? 'heel' : mine ? 'carry' : 'seek';
    if (now !== phase) { phase = now; spot = null; resting = now === 'heel'; unstick(); }

    const p = 3 * rootBody, r = 9 * rootBody, q = m.nq - 7;
    const me = { x: data.xpos[p], y: data.xpos[p + 1], yaw: Math.atan2(data.xmat[r + 3], data.xmat[r]) };
    const target = now === 'seek' ? [data.qpos[q], data.qpos[q + 1]] : [human.x, human.y];

    if (now !== 'seek') {
      const distance = Math.hypot(target[0] - me.x, target[1] - me.y);
      const [near, far] = now === 'heel' ? [HEEL, FAR] : [STOP, AGAIN];
      resting = distance < (resting ? far : near);
      if (resting) {
        unstick(); spot = null;
        // impatient: twitches on the spot, back and forth so as not to drift
        idle ??= time;
        const t = (time - idle) % EVERY - (EVERY - 2 * TWITCH);
        return { alpha: 0, beta: t < 0 ? 0 : t < TWITCH ? KICK : -KICK, state: now === 'heel' ? 'heel' : 'wait' };
      }
    }
    idle = null;

    if (!spot || Math.hypot(target[0] - spot[0], target[1] - spot[1]) > MOVED) { spot = target; unstick(); }
    const { alpha, beta } = steer(time, me, target, now === 'seek');
    return { alpha, beta, state: beta < 0 ? 'recover' : now };
  }
  return { update, get fetches() { return fetches; } };
}
