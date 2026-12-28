import { mountRobotViewer } from './viewer.js';

// One entry per mode: (sim) => {alpha, beta}, polled at the control rate.
// alpha: -1 (left) .. 1 (right); beta: -1 (reverse) .. 1 (forward).
const MODES = {
  walk: () => ({ alpha: 0, beta: 1 }),
};

const root = document.querySelector('[data-fetch-demo]');
const mode = root.querySelector('[data-role="mode"]');

mountRobotViewer(root, {
  robots: ['elb-6', 'spider'],
  robot: 'spider',
  store: 'fetch.robot',                       // separate from the paper page's choice
  command: sim => MODES[mode.value](sim),
}).catch(console.error);
