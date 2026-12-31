// Football pitch and ball, after add_walls / add_ball in apets-ariel (fetch/dynamics/base.py). Metres.
const HX = 2.5, HY = 2;                     // half length, half width of the pitch
const GOAL_HW = 0.35, GOAL_DEPTH = 0.3;     // half width and depth of the goal (at +x)
const H = 0.12, T = 0.03;                   // wall half height, half thickness
const R = 0.05;                             // ball radius
const GRIP = 0.5;                             // N, adhesion of the mouth: more flicks the light ball away
const RELEASE = 1;                          // s, minimal time before grabbing again
const CHEER = 2;                            // s, the ball stays in the net after a goal
const SHOT = 2, LIFT = 0.5;                 // m/s, shot: forward and upward speed of the ball

export const box = (name, pos, size, rgba, extra = '') =>
  `<geom name="${name}" type="box" pos="${pos.join(' ')}" size="${size.join(' ')}" rgba="${rgba}" ${extra}/>`;

function pitch() {
  const wall = '1 1 1 0.35', slope = '0.8 0.8 0.8 1', net = '1 0.8 0.2 0.35';
  const g = [], q = Math.PI / 4;
  // wall along x or y, with a 45 degree slope in front of it so that the ball never gets stuck
  const side = (name, cx, cy, half, alongX, inward) => {
    const size = alongX ? [half, T, H] : [T, half, H];
    g.push(box(`wall_${name}`, [cx, cy, H], size, wall));
    const d = 2 * T * inward;
    g.push(box(`slope_${name}`, alongX ? [cx, cy + d, 0.02] : [cx + d, cy, 0.02],
               alongX ? [half, T, 0.04] : [T, half, 0.04], slope,
               `euler="${alongX ? `${q * inward} 0 0` : `0 ${-q * inward} 0`}"`));
  };
  side('left', 0, HY + T, HX, true, -1);
  side('right', 0, -HY - T, HX, true, 1);
  side('back', -HX - T, 0, HY, false, 1);
  const seg = (HY - GOAL_HW) / 2;                                   // the two pieces beside the goal
  side('front_l', HX + T, GOAL_HW + seg, seg, false, -1);
  side('front_r', HX + T, -GOAL_HW - seg, seg, false, -1);
  // cage
  const cx = HX + GOAL_DEPTH / 2;
  g.push(box('cage_back', [HX + GOAL_DEPTH + T, 0, H], [T, GOAL_HW + 2 * T, H], net));
  g.push(box('cage_l', [cx, GOAL_HW + T, H], [GOAL_DEPTH / 2, T, H], net));
  g.push(box('cage_r', [cx, -GOAL_HW - T, H], [GOAL_DEPTH / 2, T, H], net));
  return g.join('\n');
}

// Grass and markings, visual only (the physics floor is unchanged). view3d hides its own ground for "pitch_*" geoms.
function turf() {
  const g = [], W = 0.012;                                    // W: half line width
  const flat = (x, y, z, hx, hy, rgba, angle = 0) => g.push(box(`pitch_${g.length}`, [x, y, z], [hx, hy, 0.0005],
    rgba, `euler="0 0 ${angle}" contype="0" conaffinity="0" mass="0"`));
  const line = (x, y, hx, hy, angle) => flat(x, y, 0.0015, hx, hy, '0.8 0.8 0.8 1', angle);
  const rect = (x0, x1, hy) => {
    const x = (x0 + x1) / 2, hx = Math.abs(x1 - x0) / 2;
    line(x0, 0, W, hy + W); line(x1, 0, W, hy + W); line(x, hy, hx, W); line(x, -hy, hx, W);
  };
  const N = 10, len = 2 * (HX + 2 * T) / N;                   // mowing stripes, up to the outside of the walls
  for (let i = 0; i < N; i++)
    flat((i - (N - 1) / 2) * len, 0, 0, len / 2, HY + 2 * T, i % 2 ? '0.08 0.3 0.06 1' : '0.11 0.38 0.08 1');
  flat(HX + 2 * T + GOAL_DEPTH / 2, 0, 0, GOAL_DEPTH / 2, GOAL_HW + 2 * T, '0.08 0.3 0.06 1');   // goal floor
  const bx = HX - 0.12, by = HY - 0.12;                       // inside the slopes
  rect(-bx, bx, by);
  line(0, 0, W, by);                                          // halfway line
  for (const s of [-1, 1]) { rect(s * bx, s * (bx - 0.65), 0.85); rect(s * bx, s * (bx - 0.25), 0.5); }
  const R0 = 0.45, K = 32;                                    // centre circle and spot
  for (let i = 0; i < K; i++) {
    const a = 2 * Math.PI * i / K;
    line(R0 * Math.cos(a), R0 * Math.sin(a), W, R0 * Math.PI / K + W / 4, a);
  }
  line(0, 0, 2 * W, 2 * W);
  return g.join('\n');
}

/** Adds a scenery, the ball and the mouth to a robot MJCF. The ball goes last: the robot's free joint must stay first. */
export function addBall(xml, scenery) {
  const ball = `<body name="ball" pos="0.6 0 0.4">
    <freejoint name="ball"/>
    <geom name="ball" type="sphere" size="${R}" mass="0.0005" rgba="1 1 1 1" condim="6" conaffinity="3" friction="1 0.005 0.002"
          priority="1" solref="0.004 1" solimp="0.99 0.999 0.001"/>
  </body>`;
  // the mouth's sucker and touch sensor: both appended last, as the referee expects
  const mouth = `<actuator><adhesion name="mouth_sucker" body="mouth" ctrlrange="0 1" gain="${GRIP}"/></actuator>
    <sensor><contact name="mouth_touch" body1="mouth" body2="ball" data="found" num="1"/></sensor>`;
  const i = xml.lastIndexOf('</worldbody>');
  const out = `${xml.slice(0, i)}${scenery}\n${ball}\n${xml.slice(i)}`;
  const j = out.lastIndexOf('</mujoco>');
  return `${out.slice(0, j)}${mouth}\n${out.slice(j)}`;
}

export const addFootball = xml => addBall(xml, `${turf()}\n${pitch()}`);

/**
 * Drops the ball, counts goals and works the mouth: it grabs the ball on touch, until release() or fire().
 * fire() shoots a held ball straight ahead.
 * A game lasts duration s of sim time, counted only while driving.
 * Call update(sim, driving) at the control rate; returns the score.
 */
export function createReferee(random = Math.random) {
  let duration = 120, score = 0, left = duration, last = Infinity, model = null, holding = false, asked = null, released = null, scored = null;
  const drop = ({ model: m, data }) => {
    const q = m.nq - 7, v = m.nv - 6;                              // the ball's free joint is the last one
    const pos = [0.3 + 0.7 * random(), (random() - 0.5) * 1.2, 0.4, 1, 0, 0, 0];
    pos.forEach((x, k) => { data.qpos[q + k] = x; });
    for (let k = 0; k < 6; k++) data.qvel[v + k] = 0;
  };
  // a shot overrides the velocity of the ball (of its free joint: linear in the world frame, angular in its own)
  function shoot({ model: m, data, rootBody }) {
    const r = 9 * rootBody, x = data.xmat[r], y = data.xmat[r + 3], n = Math.hypot(x, y) || 1;
    const v = m.nv - 6;
    [SHOT * x / n, SHOT * y / n, LIFT, 0, 0, 0].forEach((s, k) => { data.qvel[v + k] = s; });
  }
  function suck(sim) {
    const { model: m, data } = sim;
    const touch = data.sensordata[m.nsensordata - 1] > 0;
    if (asked && holding) {
      released = data.time;
      if (asked === 'fire') shoot(sim);
    }
    asked = null;
    // after a release, grab again only once the ball has been let go of
    if (released !== null && !touch && data.time - released > RELEASE) released = null;
    holding = touch && released === null;
    data.ctrl[m.nu - 1] = released === null ? 1 : 0;           // always on: a flickering touch must not let go
  }
  const reset = () => { score = 0; left = duration; asked = null; released = null; scored = null; };
  return {
    get over() { return left <= 0; },
    get left() { return left; },
    get cheering() { return scored !== null; },        // ball in the net
    // new game, started by the next update
    restart(seconds = duration) { duration = seconds; model = null; reset(); },
    ball(sim) {
      const q = sim.model.nq - 7;
      return sim.model === model ? [...sim.data.qpos.slice(q, q + 3)] : null;
    },
    get holding() { return holding; },
    release() { asked = 'drop'; },
    fire() { if (left > 0) asked = 'fire'; },
    update(sim, driving) {
      const { data } = sim;
      if (sim.model !== model || data.time < last) { model = sim.model; reset(); drop(sim); }   // new game, robot or reset
      else if (left <= 0) { /* game over: nothing counts */ }
      else if (scored !== null) {
        if (data.time - scored > CHEER) { scored = null; drop(sim); }
      } else {
        const q = sim.model.nq - 7, x = data.qpos[q], y = data.qpos[q + 1], z = data.qpos[q + 2];
        if (x > HX + R && Math.abs(y) < GOAL_HW && z < 4 * H) { score++; scored = data.time; }
        else if (Math.abs(x) > HX + GOAL_DEPTH + 0.2 || Math.abs(y) > HY + 0.2) drop(sim);      // out of bounds
      }
      if (driving && data.time > last) left = Math.max(0, left - (data.time - last));
      suck(sim);
      last = data.time;
      return score;
    },
  };
}
