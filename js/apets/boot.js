import { mountRobotViewer } from './viewer.js';

document.querySelectorAll('[data-robot-viewer]').forEach(el => mountRobotViewer(el).catch(console.error));
