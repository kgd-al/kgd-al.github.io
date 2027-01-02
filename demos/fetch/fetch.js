import { mountRobotViewer } from '../../js/apets/viewer.js';
import { addFootball, createReferee } from './football.js';
import { addParts } from './body.js';
import { mountStick } from './stick.js';
import { watchGamepad } from './gamepad.js';
import { createAuto } from './auto.js';
import { addLawn } from './lawn.js';
import { createHuman } from './human.js';
import { createDog } from './dog.js';

const root = document.querySelector('[data-fetch-demo]');
const mode = root.querySelector('[data-role="mode"]');
const score = root.querySelector('[data-role="score"]');
const hud = root.querySelector('[data-role="hud"]');
const stopButton = root.querySelector('[data-role="stop"]');
const fire = root.querySelector('[data-role="fire"]');
const referee = createReferee();
const goal = root.querySelector('[data-role="goal"]');
let goals = 0;
const auto = createAuto();
const dog = createDog();
const prompt = root.querySelector('[data-role="prompt"]');
const autoButton = root.querySelector('[data-role="auto"]');
let autoOn = false, eyeColour = null, idling = false;
const EYE = { manual: [0.95, 0.95, 0.95], seek: [1, 0.8, 0], lost: [0.9, 0.05, 0.05], carry: [0.1, 0.8, 0.2], recover: [0.1, 0.3, 1] };
EYE.wait = EYE.carry;
EYE.heel = EYE.manual;
const tally = root.querySelector('[data-role="goals"]');
const clock = root.querySelector('[data-role="clock"]');
const end = root.querySelector('[data-role="end"]');
const again = root.querySelector('[data-role="again"]');
const final = root.querySelector('[data-role="final"]');
const pointer = root.querySelector('[data-role="ball-arrow"]');
const duration = root.querySelector('[data-role="time"]');
const durationLabel = root.querySelector('[data-role="time-label"]');
let ended = 0;                            // ms, when the end screen appeared

// --- scoreboard and end screen
const format = seconds => {
  const s = Math.ceil(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
function board(n) {
  const time = format(referee.left);
  if (tally.textContent !== String(n)) tally.textContent = n;
  if (clock.textContent !== time) clock.textContent = time;
  clock.classList.toggle('low', referee.left <= 10);
  if (!referee.over || !end.hidden) return;
  stop();
  unpress();
  final.textContent = `${n} goal${n === 1 ? '' : 's'}`;
  end.hidden = false;
  ended = performance.now();
  again.focus({ preventScroll: true });
}

function newGame() {
  auto.reset();
  referee.restart(Number(duration.value));
  goals = 0;
  end.hidden = true;
  score.hidden = mode.value === 'walk';
  durationLabel.hidden = clock.parentElement.hidden = mode.value !== 'football';
  tally.parentElement.title = mode.value === 'fetch' ? 'Fetches' : 'Goals';
  prompt.classList.remove('asking');
  eyeColour = null;
  idling = false;
  tally.textContent = '0';
  clock.textContent = format(referee.left);
  clock.classList.remove('low');
}

// --- offscreen ball: an arrow on the edge of the stage, pointing its way
function point(viewer) {
  const sim = viewer.sim;
  const ball = sim && (mode.value === 'fetch' ? human.ball(sim)
    : mode.value === 'football' && !referee.over && referee.ball(sim));
  const p = ball && viewer.project(...ball);
  pointer.hidden = !p || p.visible;
  if (pointer.hidden) return;
  const { clientWidth: w, clientHeight: h } = stage;
  const k = 1 / Math.max(Math.abs(p.x) / w, Math.abs(p.y) / h, 1e-9);   // out to the edge
  pointer.style.left = `${50 + 45 * k * p.x / w}%`;
  pointer.style.top = `${Math.max(16, 50 - 45 * k * p.y / h)}%`;
  pointer.style.setProperty('--angle', `${Math.atan2(-p.y, p.x)}rad`);
}

function cheer() {
  goal.classList.remove('show');
  void goal.offsetWidth;                 // reflow: restarts the animation
  goal.classList.add('show');
}
goal.addEventListener('animationend', () => goal.classList.remove('show'));

// --- meters: requested (wide arc) under actual (narrow arc). value: -1 .. 1, from the top
function setArc(name, kind, value) {
  const arc = hud.querySelector(`[data-role="${name}"] .${kind}`);
  const v = Math.max(-1, Math.min(1, value)) * 100;
  arc.style.strokeDasharray = `${Math.abs(v)} 400`;
  arc.style.strokeDashoffset = -(100 + Math.min(v, 0));
  if (kind === 'real' && name === 'linear') arc.classList.toggle('reverse', v < 0);
}

// --- requested speeds, cumulative in steps of 10% (integers avoid float drift): -10 .. 10
const drive = { linear: 0, turn: 0 };
const KEYS = { ArrowUp: ['linear', 1], ArrowDown: ['linear', -1], ArrowRight: ['turn', 1], ArrowLeft: ['turn', -1] };

function setDrive(name, steps) {
  drive[name] = referee.over ? 0 : Math.max(-10, Math.min(10, steps));
  setArc(name, 'asked', drive[name] / 10);
}
const stop = () => { setDrive('linear', 0); setDrive('turn', 0); centreStick(); };

// touch: the joystick sets the requested speeds directly, in the same steps of 10%
const stick = root.querySelector('[data-role="stick"]');
const centreStick = mountStick(stick, (x, y) => {
  if (mode.value === 'fetch') return human.walk(y, -x);      // the drag on the view turns
  setAuto(false);
  setDrive('turn', Math.round(10 * x));
  setDrive('linear', Math.round(10 * y));
}, () => mode.value === 'fetch');                            // walking stops with the finger

// the on-screen button or gauge arrow of each key, lit while the key is down
const arrow = name => hud.querySelector(`[data-key="${name}"]`);
const BUTTONS = { ' ': stopButton, f: fire, enter: fire };
// WASD by position (ZQSD on AZERTY) does the same as the arrows
const WASD = { KeyW: 'ArrowUp', KeyA: 'ArrowLeft', KeyS: 'ArrowDown', KeyD: 'ArrowRight' };
const keyOf = e => WASD[e.code] ?? e.key;
for (const name in KEYS) BUTTONS[name.toLowerCase()] = arrow(name);
const press = (e, down) => BUTTONS[keyOf(e).toLowerCase()]?.classList.toggle('pressed', down);
const unpress = () => Object.values(BUTTONS).forEach(b => b.classList.remove('pressed'));

const driving = e => mode.value === 'football' && (keyOf(e) in KEYS || e.code === 'KeyE' || [' ', 'f', 'enter'].includes(e.key.toLowerCase()))
  && !(e.altKey || e.ctrlKey || e.metaKey)
  && !(e.target === again && !e.repeat && [' ', 'Enter'].includes(e.key))    // presses the button
  && !(e.key === 'Enter' && e.target !== document.body && !root.contains(e.target));    // links elsewhere on the page
const stepDrive = key => { const [name, step] = KEYS[key]; setDrive(name, drive[name] + step); };
addEventListener('keydown', e => {
  if (!driving(e)) return;
  e.preventDefault();                     // no page scroll, <select> change or button click
  press(e, true);
  setAuto(false);                         // any driving input takes over, from the current speeds
  if (e.key === ' ') return stop();
  if (e.code === 'KeyE') return referee.release();
  if (keyOf(e) in KEYS) return stepDrive(keyOf(e));       // auto-repeat counts: one step per keydown
  if (!e.repeat) referee.fire();
});
addEventListener('keyup', e => {
  press(e, false);                        // even with a modifier down, so that nothing stays lit
  if (driving(e)) e.preventDefault();
});
addEventListener('blur', unpress);        // the keyup goes elsewhere
root.querySelector('[data-role="reset"]').addEventListener('click', () => { newGame(); stop(); });
root.querySelector('[data-role="robot"]').addEventListener('change', () => { newGame(); stop(); });
again.addEventListener('click', () => root.querySelector('[data-role="reset"]').click());
const takeOver = action => () => { setAuto(false); action(); };
stopButton.addEventListener('click', takeOver(stop));
fire.addEventListener('click', takeOver(() => referee.fire()));
// a second finger (the first one on the joystick) may not produce a click
fire.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') takeOver(() => referee.fire())(); });

// --- auto player: drives through the same requested speeds, which stay as they are when the user takes over
function setAuto(on) {
  if (on === autoOn) return;
  autoOn = on;
  autoButton.setAttribute('aria-pressed', String(on));
  auto.reset();
  if (on) centreStick();
  describe();
}
autoButton.addEventListener('click', () => { setAuto(!autoOn); autoButton.blur(); });    // keys stay with the robot

function autoDrive(sim) {
  if (referee.over) return 'manual';
  let a = { alpha: 0, beta: 0, state: 'seek' };
  if (referee.cheering) auto.reset();
  else {
    const p = 3 * sim.rootBody, r = 9 * sim.rootBody, { xpos, xmat, time } = sim.data;
    a = auto.step({ time, x: xpos[p], y: xpos[p + 1], yaw: Math.atan2(xmat[r + 3], xmat[r]),
      ball: referee.ball(sim), holding: referee.holding });
    if (a.shoot) referee.fire();
  }
  setDrive('turn', Math.round(-10 * a.alpha));
  setDrive('linear', Math.round(10 * a.beta));
  // red: the ball is out of the +-45 degrees the steering can follow
  return a.state === 'seek' && Math.abs(a.alpha) >= 1 ? 'lost' : a.state;
}

addEventListener('keydown', e => {
  if (e.code !== 'KeyQ' || mode.value !== 'football' || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.target !== document.body && !root.contains(e.target)) return;
  e.preventDefault();
  if (!e.repeat) setAuto(!autoOn);
});

// --- actual speeds, from the motion of the root body
const TAU = 2;                            // s of sim time, smooths out the gait
const FULL = { linear: 0.165, turn: 0.4 };    // m/s, rad/s: full scale, about the top speeds of the robots
let last = null, speed;

function measure(sim) {
  const { xpos, xmat, time } = sim.data, p = 3 * sim.rootBody, r = 9 * sim.rootBody;
  const now = { sim, time, x: xpos[p], y: xpos[p + 1], yaw: Math.atan2(xmat[r + 3], xmat[r]) };
  const dt = last ? now.time - last.time : 0;
  if (!last || last.sim !== sim || dt < 0) {                  // new robot or reset
    speed = { linear: 0, turn: 0 };
  } else if (dt > 0) {
    let dyaw = now.yaw - last.yaw;
    dyaw -= 2 * Math.PI * Math.round(dyaw / (2 * Math.PI));   // unwrap
    const forward = ((now.x - last.x) * Math.cos(last.yaw) + (now.y - last.y) * Math.sin(last.yaw)) / dt;
    const right = -dyaw / dt;                                 // positive = right, like drive.turn
    const k = 1 - Math.exp(-dt / TAU);
    speed.linear += k * (forward - speed.linear);
    speed.turn += k * (right - speed.turn);
  }
  last = now;
  for (const name in FULL) setArc(name, 'real', speed[name] / FULL[name]);
}

// --- fullscreen: the whole stage, so that the overlays come along
const stage = root.querySelector('[data-role="stage"]');
const full = root.querySelector('[data-role="full"]');
full.hidden = !stage.requestFullscreen;      // e.g. iPhone Safari
full.addEventListener('click', () => {
  (document.fullscreenElement ? document.exitFullscreen() : stage.requestFullscreen()).catch(console.error);
});

// --- camera: combobox, button in the view, or Tab to cycle (Shift+Tab still moves the focus). Cached like the mode.
const camera = root.querySelector('[data-role="camera"]');
function nextCamera() {
  if (mode.value === 'fetch') return;       // the human's eyes only
  camera.selectedIndex = (camera.selectedIndex + 1) % camera.length;
  camera.dispatchEvent(new Event('change'));
}
try {
  const saved = localStorage.getItem('fetch.camera');
  if ([...camera.options].some(o => o.value === saved)) camera.value = saved;
} catch { /* storage unavailable */ }
camera.addEventListener('change', () => {
  try { localStorage.setItem('fetch.camera', camera.value); } catch { /* storage unavailable */ }
});
const cameraButton = root.querySelector('[data-role="next-camera"]');
cameraButton.addEventListener('click', () => { nextCamera(); cameraButton.blur(); });
addEventListener('keydown', e => {
  if (mode.value === 'fetch' || e.key !== 'Tab' || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.target !== document.body && !root.contains(e.target)) return;    // leave the rest of the page alone
  e.preventDefault();
  if (!e.repeat) nextCamera();
});

// --- the human of fetch mode: keys (by position, so that WASD also works on AZERTY), drag to look
const human = createHuman(root);
const recall = root.querySelector('[data-role="recall"]');
recall.addEventListener('click', () => { human.recall(); recall.blur(); });    // Space stays the throw
const cameraLabel = camera.closest('label');
// the same as Space, held to charge a throw
const hand = root.querySelector('[data-role="throw"]');
const act = down => { hand.classList.toggle('pressed', down); human.key('Space', down, false); };
hand.addEventListener('pointerdown', e => {
  e.preventDefault();
  hand.setPointerCapture(e.pointerId);
  act(true);
});
for (const type of ['pointerup', 'lostpointercapture'])
  hand.addEventListener(type, () => { if (hand.classList.contains('pressed')) act(false); });
hand.addEventListener('pointercancel', () => { hand.classList.remove('pressed'); human.release(); });   // no throw
// lit while Space is down
for (const type of ['keydown', 'keyup'])
  addEventListener(type, e => { if (e.code === 'Space') hand.classList.toggle('pressed', type === 'keydown' && mode.value === 'fetch' && !hand.disabled); });
addEventListener('blur', () => hand.classList.remove('pressed'));
addEventListener('keydown', e => {
  if (mode.value !== 'fetch' || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.target !== document.body && !root.contains(e.target)) return;
  if (!human.key(e.code, true, e.repeat)) return;
  e.preventDefault();                     // no page scroll, <select> change or button click
});
addEventListener('keyup', e => {
  if (mode.value === 'fetch' && human.key(e.code, false) && (e.target === document.body || root.contains(e.target))) e.preventDefault();
});
addEventListener('blur', human.release);

// --- duration of a game, cached too. Changing it starts a new game.
try {
  const saved = localStorage.getItem('fetch.time');
  if ([...duration.options].some(o => o.value === saved)) duration.value = saved;
} catch { /* storage unavailable */ }
duration.addEventListener('change', () => {
  try { localStorage.setItem('fetch.time', duration.value); } catch { /* storage unavailable */ }
  duration.blur();                        // give the arrow keys back to the robot
  root.querySelector('[data-role="reset"]').click();
});

// --- texts under the selectors. The task's depends on the mode, the robot's on its morphology.
const ROBOTS = {
  'elb-6': 'Evolved body: its shape and its controller were optimised together.',
  spider: 'Fixed body: a predefined spider shape, only the controller was optimised.',
  unitree_go1: 'Fixed body: the Unitree Go1, a commercial robot dog, only the controller was optimised. Cannot reverse. If it gets stuck, the only way out is to reset.',
};
const TASKS = {
  walk: 'Autonomous: the robot walks straight ahead on its own. Just watch.',
  fetch: 'You are the human: throw the ball and your robot brings it back, then waits for you to take it. If the ball gets lost, magic it back. See the controls below.',
  football: 'Manual: you choose speed and steering, the controller moves the legs. Grab the ball and score as many goals as you can: the clock only runs while you move.',
  auto: 'Autonomous: a simple program chooses speed and steering from the positions of the robot and the ball (no vision). Eye and diode: yellow tracking the ball, red ball far off to the side, green carrying, blue backing up.',
};
const robot = root.querySelector('[data-role="robot"]');
const help = root.querySelector('[data-role="help"]');
function describe() {
  root.querySelector('[data-role="robot-text"]').textContent = ROBOTS[robot.value] ?? '';
  root.querySelector('[data-role="mode-text"]').textContent = TASKS[autoOn && mode.value === 'football' ? 'auto' : mode.value] ?? '';
  for (const item of help.querySelectorAll('[data-football]')) item.hidden = mode.value !== 'football';
  for (const item of help.querySelectorAll('[data-fetch]')) item.hidden = mode.value !== 'fetch';
  for (const item of help.querySelectorAll('[data-view]')) item.hidden = mode.value === 'fetch';
}
robot.addEventListener('change', describe);
mode.addEventListener('change', describe);

// the gamepad's controls only show once the browser sees one, i.e. after a button press
function padHelp() {
  const pad = [...(navigator.getGamepads?.() ?? [])].some(Boolean);
  help.querySelector('[data-role="pad-help"]').hidden = !pad;
  help.querySelector('[data-role="pad-hint"]').hidden = pad;
}
addEventListener('gamepadconnected', padHelp);
addEventListener('gamepaddisconnected', padHelp);
padHelp();

// One entry per mode. world: edits the robot's MJCF at load time.
// command: (sim) => {alpha, beta}, polled at the control rate.
// alpha: -1 (right) .. 1 (left); beta: -1 (reverse) .. 1 (forward).
const MODES = {
  walk: {
    world: xml => xml,
    command: () => ({ alpha: 0, beta: 1 }),
  },
  fetch: {
    world: addLawn,
    command: sim => {
      if (sim.model.nmocap !== 1) return { alpha: 0, beta: 0 };      // the lawn is not loaded yet
      const { alpha, beta, state, idle = false } = dog.update(sim, human.state);
      idling = idle;
      if (tally.textContent !== String(dog.fetches)) tally.textContent = dog.fetches;
      prompt.classList.toggle('asking', state === 'wait');
      eyeColour = state;
      return { alpha, beta };
    },
  },
  football: {
    world: addFootball,
    command: sim => {
      const n = referee.update(sim, drive.linear !== 0);
      if (n > goals) cheer();
      goals = n;
      board(n);
      fire.disabled = !referee.holding;                   // lit while the robot has the ball
      measure(sim);
      eyeColour = autoOn ? autoDrive(sim) : 'manual';
      if (referee.over) return { alpha: 0, beta: 0 };
      return { alpha: -drive.turn / 10, beta: drive.linear / 10 };
    },
  },
};

// Remember the mode; restored before the viewer first reads it.
try {
  const saved = localStorage.getItem('fetch.mode');
  if (Object.hasOwn(MODES, saved)) mode.value = saved;
} catch { /* storage unavailable */ }
describe();
newGame();
function layout() {
  const fetching = mode.value === 'fetch';
  hud.hidden = autoButton.hidden = mode.value !== 'football';
  stick.hidden = mode.value === 'walk';
  stick.setAttribute('aria-label', fetching ? 'Joystick: drag to walk' : 'Joystick: drag to drive');
  hand.hidden = !fetching;
  cameraLabel.hidden = cameraButton.hidden = fetching;
  recall.hidden = !fetching;
  human.show(fetching);
}
layout();
// The Go1 is too tall to play football.
function restrict() {
  const go1 = robot.querySelector('option[value="unitree_go1"]');
  if (!go1) return false;
  go1.textContent = 'go1';
  go1.disabled = mode.value === 'football';
  if (!go1.disabled || robot.value !== go1.value) return false;
  robot.value = 'spider';
  describe();
  return true;
}
mode.addEventListener('change', () => {
  restrict();                               // before the viewer reloads
  newGame();
  stop();
  unpress();
  setAuto(false);
  layout();
  try { localStorage.setItem('fetch.mode', mode.value); } catch { /* storage unavailable */ }
});

mountRobotViewer(root, {
  robots: ['elb-6', 'spider', 'unitree_go1'],
  robot: 'spider',
  store: 'fetch.robot',                       // separate from the paper page's choice
  arrows: false,                              // the gauges replace them (3D arrows)
  edit: xml => MODES[mode.value].world(addParts(xml)),
  command: sim => MODES[mode.value].command(sim),
  step: sim => { if (mode.value === 'fetch') human.step(sim); },
}).then(viewer => {
  if (restrict()) robot.dispatchEvent(new Event('change'));
  describe();                             // the robot list is filled by now
  const aim = () => viewer.setCamera(mode.value === 'fetch' ? 'free' : camera.value);
  human.attach(viewer);
  aim();
  mode.addEventListener('change', aim);
  camera.addEventListener('change', () => viewer.setCamera(camera.value));
  watchGamepad({
    drive: (beta, turn) => {
      if (mode.value !== 'football') return;
      setAuto(false);
      setDrive('linear', Math.round(10 * beta));
      setDrive('turn', Math.round(10 * turn));
    },
    stop,
    fire: () => {
      if (mode.value !== 'football') return;
      if (!referee.over) takeOver(() => referee.fire())();
      else if (performance.now() - ended > 1000) again.click();    // not by a late shot
    },
    nextCamera,
    toggleAuto: () => { if (mode.value === 'football') setAuto(!autoOn); },
    orbit: viewer.orbitCamera,
    onFoot: () => mode.value === 'fetch',
    walk: human.walk,
    action: down => human.key('Space', down, false),
    recall: human.recall,
    gaze: human.gaze,
  });
  mode.addEventListener('change', () => viewer.reload());
  const track = () => { point(viewer); let colour = EYE[mode.value !== 'walk' && eyeColour || 'manual'];
    if (mode.value === 'fetch' && idling) colour = performance.now() % 400 < 200 ? EYE.manual : EYE.carry;    // flicker
    viewer.paint('eye', colour);
    viewer.paint('led', colour, true); requestAnimationFrame(track); };
  track();
}).catch(console.error);
