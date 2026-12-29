import { mountRobotViewer } from '../../js/apets/viewer.js';
import { addFootball, createReferee } from './football.js';

const root = document.querySelector('[data-fetch-demo]');
const mode = root.querySelector('[data-role="mode"]');
const score = root.querySelector('[data-role="score"]');
const hud = root.querySelector('[data-role="hud"]');
const referee = createReferee();

// --- meters. value: -1 .. 1, the arc grows from the top
function showGauge(name, value, text) {
  const gauge = hud.querySelector(`[data-role="${name}"]`);
  const v = Math.max(-1, Math.min(1, value)) * 100;
  const arc = gauge.querySelector('.value');
  arc.style.strokeDasharray = `${Math.abs(v)} 400`;
  arc.style.strokeDashoffset = -(100 + Math.min(v, 0));
  gauge.querySelector('.needle').style.transform = `rotate(${v * 0.9}deg)`;
  gauge.querySelector('output').textContent = text;
  gauge.classList.toggle('reverse', name.endsWith('linear') && v < 0);
}

// --- requested speeds, cumulative in steps of 10% (integers avoid float drift): -10 .. 10
const drive = { linear: 0, turn: 0 };
const KEYS = { ArrowUp: ['linear', 1], ArrowDown: ['linear', -1], ArrowRight: ['turn', 1], ArrowLeft: ['turn', -1] };

function setDrive(name, steps) {
  drive[name] = Math.max(-10, Math.min(10, steps));
  showGauge(`asked-${name}`, drive[name] / 10, `${drive[name] * 10}%`);
}
const stop = () => { setDrive('linear', 0); setDrive('turn', 0); };

const driving = e => mode.value === 'football' && (e.key in KEYS || e.key === ' ')
  && !(e.altKey || e.ctrlKey || e.metaKey);
addEventListener('keydown', e => {
  if (!driving(e)) return;
  e.preventDefault();                     // no page scroll, <select> change or button click
  if (e.key === ' ') return stop();
  const [name, step] = KEYS[e.key];       // auto-repeat counts: one step per keydown
  setDrive(name, drive[name] + step);
});
addEventListener('keyup', e => { if (driving(e)) e.preventDefault(); });
root.querySelector('[data-role="reset"]').addEventListener('click', stop);

// --- actual speeds, from the motion of the root body
const TAU = 0.75;                         // s of sim time, smooths out the gait
const MIN_SCALE = { linear: 0.1, turn: 30 };                // m/s, deg/s
let last = null, speed, scale;

function showActual() {
  for (const [name, unit, digits] of [['linear', 'm/s', 2], ['turn', '°/s', 0]]) {
    while (Math.abs(speed[name]) > scale[name]) scale[name] *= 2;     // auto-range
    showGauge(`real-${name}`, speed[name] / scale[name], `${speed[name].toFixed(digits)} ${unit}`);
    hud.querySelector(`[data-role="real-${name}"] small`).textContent = `full scale ${scale[name]} ${unit}`;
  }
}

function measure(sim) {
  const { xpos, xmat, time } = sim.data, p = 3 * sim.rootBody, r = 9 * sim.rootBody;
  const now = { sim, time, x: xpos[p], y: xpos[p + 1], yaw: Math.atan2(xmat[r + 3], xmat[r]) };
  const dt = last ? now.time - last.time : 0;
  if (!last || last.sim !== sim || dt < 0) {                  // new robot or reset
    speed = { linear: 0, turn: 0 };
    scale = { ...MIN_SCALE };
  } else if (dt > 0) {
    let dyaw = now.yaw - last.yaw;
    dyaw -= 2 * Math.PI * Math.round(dyaw / (2 * Math.PI));   // unwrap
    const forward = ((now.x - last.x) * Math.cos(last.yaw) + (now.y - last.y) * Math.sin(last.yaw)) / dt;
    const right = -dyaw / dt * 180 / Math.PI;                 // positive = right, like alpha
    const k = 1 - Math.exp(-dt / TAU);
    speed.linear += k * (forward - speed.linear);
    speed.turn += k * (right - speed.turn);
  }
  last = now;
  showActual();
}

// One entry per mode. world: edits the robot's MJCF at load time.
// command: (sim) => {alpha, beta}, polled at the control rate.
// alpha: -1 (left) .. 1 (right); beta: -1 (reverse) .. 1 (forward).
const MODES = {
  walk: {
    world: xml => xml,
    command: () => ({ alpha: 0, beta: 1 }),
  },
  football: {
    world: addFootball,
    command: sim => {
      const text = `Goals: ${referee.update(sim)}`;
      if (score.textContent !== text) score.textContent = text;
      measure(sim);
      return { alpha: drive.turn / 10, beta: drive.linear / 10 };
    },
  },
};

// Remember the mode; restored before the viewer first reads it.
try {
  const saved = localStorage.getItem('fetch.mode');
  if (Object.hasOwn(MODES, saved)) mode.value = saved;
} catch { /* storage unavailable */ }
hud.hidden = mode.value !== 'football';
mode.addEventListener('change', () => {
  stop();
  hud.hidden = mode.value !== 'football';
  try { localStorage.setItem('fetch.mode', mode.value); } catch { /* storage unavailable */ }
});

mountRobotViewer(root, {
  robots: ['elb-6', 'spider'],
  robot: 'spider',
  store: 'fetch.robot',                       // separate from the paper page's choice
  edit: xml => MODES[mode.value].world(xml),
  command: sim => MODES[mode.value].command(sim),
}).then(viewer => mode.addEventListener('change', () => {
  score.textContent = '';
  viewer.reload();
})).catch(console.error);
