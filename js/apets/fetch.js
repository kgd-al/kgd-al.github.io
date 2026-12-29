import { mountRobotViewer } from './viewer.js';
import { addFootball, createReferee } from './football.js';

const root = document.querySelector('[data-fetch-demo]');
const mode = root.querySelector('[data-role="mode"]');
const score = root.querySelector('[data-role="score"]');
const referee = createReferee();

// Arrow keys, football mode only.
const held = new Set();
addEventListener('keydown', e => {
  if (mode.value !== 'football' || !e.key.startsWith('Arrow')) return;
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  e.preventDefault();                         // no page scroll, no <select> change
  held.add(e.key);
});
addEventListener('keyup', e => held.delete(e.key));
addEventListener('blur', () => held.clear());  // a keyup can be lost with the focus
const axis = (neg, pos) => held.has(pos) - held.has(neg);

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
      const alpha = axis('ArrowLeft', 'ArrowRight');
      const drive = axis('ArrowDown', 'ArrowUp');
      // Left/right alone: turn with full beta.
      return { alpha, beta: drive || Math.abs(alpha) };
    },
  },
};

mountRobotViewer(root, {
  robots: ['elb-6', 'spider'],
  robot: 'spider',
  store: 'fetch.robot',                       // separate from the paper page's choice
  edit: xml => MODES[mode.value].world(xml),
  command: sim => MODES[mode.value].command(sim),
}).then(viewer => mode.addEventListener('change', () => {
  score.textContent = '';
  held.clear();
  viewer.reload();
})).catch(console.error);
