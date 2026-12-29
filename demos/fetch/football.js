// Football pitch and ball, after add_walls / add_ball in apets-ariel (fetch/dynamics/base.py). Metres.
const HX = 2.5, HY = 2;                     // half length, half width of the pitch
const GOAL_HW = 0.35, GOAL_DEPTH = 0.3;     // half width and depth of the goal (at +x)
const H = 0.12, T = 0.03;                   // wall half height, half thickness
const R = 0.05;                             // ball radius

const box = (name, pos, size, rgba, extra = '') =>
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

/** Adds the pitch and ball to a robot MJCF. The ball goes last: the robot's free joint must stay first. */
export function addFootball(xml) {
  const ball = `<body name="ball" pos="0.6 0 0.4">
    <freejoint name="ball"/>
    <geom name="ball" type="sphere" size="${R}" mass="0.02" rgba="1 1 1 1" condim="6" friction="1 0.005 0.002"/>
  </body>`;
  const i = xml.lastIndexOf('</worldbody>');
  return `${xml.slice(0, i)}${pitch()}\n${ball}\n${xml.slice(i)}`;
}

/** Drops the ball and counts goals. Call update(sim) at the control rate; returns the score. */
export function createReferee(random = Math.random) {
  let score = 0, last = Infinity, model = null;
  const drop = ({ model: m, data }) => {
    const q = m.nq - 7, v = m.nv - 6;                              // the ball's free joint is the last one
    const pos = [0.3 + 0.7 * random(), (random() - 0.5) * 1.2, 0.4, 1, 0, 0, 0];
    pos.forEach((x, k) => { data.qpos[q + k] = x; });
    for (let k = 0; k < 6; k++) data.qvel[v + k] = 0;
  };
  return {
    update(sim) {
      const { data } = sim;
      if (sim.model !== model || data.time < last) { model = sim.model; score = 0; drop(sim); }   // new robot or reset
      else {
        const q = sim.model.nq - 7, x = data.qpos[q], y = data.qpos[q + 1], z = data.qpos[q + 2];
        if (x > HX + R && Math.abs(y) < GOAL_HW && z < 2 * H) { score++; drop(sim); }
        else if (Math.abs(x) > HX + GOAL_DEPTH + 0.2 || Math.abs(y) > HY + 0.2) drop(sim);      // out of bounds
      }
      last = data.time;
      return score;
    },
  };
}
