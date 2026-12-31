// Fenced lawn of the fetch mode, with the ball and a floating hand (a mocap body, placed by human.js). Metres.
import { addBall, box } from './football.js';

export const HX = 4, HY = 3;                 // half length, half width of the lawn
const H = 0.125, T = 0.03;                   // fence half height, half thickness
const ghost = 'contype="0" conaffinity="0" mass="0"';

function lawn() {
  const g = [], wood = '0.55 0.36 0.18 1';
  // grass stripes and posts, visual only. view3d hides its own ground for "pitch_*" geoms.
  const visual = (pos, size, rgba) => g.push(box(`pitch_${g.length}`, pos, size, rgba, ghost));
  const N = 12, len = 2 * (HX + 2 * T) / N;
  for (let i = 0; i < N; i++)
    visual([(i - (N - 1) / 2) * len, 0, 0], [len / 2, HY + 2 * T, 0.0005], i % 2 ? '0.08 0.3 0.06 1' : '0.11 0.38 0.08 1');
  for (let x = -HX; x <= HX; x++) for (const y of [-HY - T, HY + T]) visual([x, y, 0.16], [0.035, 0.035, 0.16], wood);
  for (let y = 1 - HY; y < HY; y++) for (const x of [-HX - T, HX + T]) visual([x, y, 0.16], [0.035, 0.035, 0.16], wood);
  // fence, with a 45 degree slope in front of it so that the ball never gets stuck
  const side = (name, cx, cy, alongX, inward) => {
    const half = alongX ? HX : HY, d = 2 * T * inward, q = Math.PI / 4 * inward;
    g.push(box(`wall_${name}`, [cx, cy, H], alongX ? [half, T, H] : [T, half, H], '0.7 0.5 0.3 0.45'));
    g.push(box(`slope_${name}`, alongX ? [cx, cy + d, 0.02] : [cx + d, cy, 0.02], alongX ? [half, T, 0.04] : [T, half, 0.04],
               wood, `euler="${alongX ? `${q} 0 0` : `0 ${-q} 0`}"`));
  };
  side('left', 0, HY + T, true, -1);
  side('right', 0, -HY - T, true, 1);
  side('back', -HX - T, 0, false, 1);
  side('front', HX + T, 0, false, -1);
  return g.join('\n');
}

// In its own frame: x forward, y left, z up, the palm at the origin.
function hand() {
  const skin = 'rgba="0.87 0.65 0.5 1"';
  const limb = (name, from, to, r) =>
    `<geom name="${name}" type="capsule" fromto="${from} ${to}" size="${r}" ${skin} ${ghost}/>`;
  return `<body name="hand" mocap="true" pos="-1 0 0.6">
    <geom name="palm" type="ellipsoid" size="0.042 0.035 0.012" ${skin} ${ghost}/>
    ${[-0.024, -0.008, 0.008, 0.024].map((y, i) => limb(`finger_${i}`, `0.025 ${y} 0`, `0.075 ${1.2 * y} 0.02`, 0.008)).join('\n')}
    ${limb('thumb', '0 -0.025 0', '0.035 -0.055 0.022', 0.009)}
    ${limb('arm', '-0.04 0 -0.004', '-0.25 -0.05 -0.07', 0.022)}
  </body>`;
}

export const addLawn = xml => addBall(xml, `${lawn()}\n${hand()}`);
