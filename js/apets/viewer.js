import { loadMujoco, loadSim } from '../mujoco/mj.js';
import { createView } from '../mujoco/view3d.js';
import { createCurves, laneColorCss } from './curves.js';

/**
 * The only module that touches the page. Elements are found inside `root` by data-role:
 * canvas3d, curves (optional), robot, alpha, beta, alphaOut, betaOut, pause, reset, readout (optional),
 * plus any `button[data-a][data-b]` as presets.
 * Options: robotsUrl (or data-robots on root), robot, ctrlHz, lanes, curves:false, and view3d's options.
 */
export async function mountRobotViewer(root, opts = {}) {
  const q = role => root.querySelector(`[data-role="${role}"]`);
  const base = new URL(opts.robotsUrl ?? root.dataset.robots, location.href);
  const mujoco = await loadMujoco();
  const view = createView(q('canvas3d'), { ...opts, readout: q('readout') });

  const curves = q('curves') && opts.curves !== false ? createCurves(q('curves')) : null;   // no lanes argument

  let sim = null, token = 0, a = 0, b = 1, visible = true, paused = false;
  let command = opts.command ?? (() => ({ alpha: a, beta: b }));   // default: the sliders
  const dispatch = s => command(s);                                // survives robot switches

  // --- controls
  const alphaEl = q('alpha'), betaEl = q('beta'), pauseBtn = q('pause');
  let setControls = () => {}, resetControls = () => {};
  if (alphaEl && betaEl) {
    const fmt = v => (v >= 0 ? '+' : '') + v.toFixed(2);
    const presetBtns = [...root.querySelectorAll('button[data-a][data-b]')];
    const sync = () => {
      a = parseFloat(alphaEl.value); b = parseFloat(betaEl.value);
      q('alphaOut').textContent = fmt(a); q('betaOut').textContent = fmt(b);
      presetBtns.forEach(btn => btn.classList.toggle('active',
                                                     Math.abs(btn.dataset.a - a) < 1e-6 && Math.abs(btn.dataset.b - b) < 1e-6));
    };
    setControls = (al, be) => { alphaEl.value = al; betaEl.value = be; sync(); };
    resetControls = () => setControls(alphaEl.defaultValue, betaEl.defaultValue);   // the HTML value="" attributes
    alphaEl.addEventListener('input', sync); betaEl.addEventListener('input', sync);
    root.querySelectorAll('button[data-a][data-b]').forEach(btn =>
    btn.addEventListener('click', () => setControls(btn.dataset.a, btn.dataset.b)));
    resetControls();
  }

  const setPaused = p => {
    paused = p;
    if (pauseBtn) { pauseBtn.textContent = p ? '▶ Play' : '⏸ Pause'; pauseBtn.setAttribute('aria-pressed', String(p)); }
  };
  pauseBtn?.addEventListener('click', () => setPaused(!paused));
  setPaused(matchMedia('(prefers-reduced-motion: reduce)').matches);

  q('reset')?.addEventListener('click', () => {
    resetControls();                                          // α = 0, β = 1, as set in the HTML
    if (!sim) return;
    sim.reset(); curves?.setLanes(sim.cpg.laneInfo());
  });

  // --- robots
  async function load(name) {
    const mine = ++token;
    const next = await loadSim(mujoco, base, name, { ...opts, command: dispatch });
    if (mine !== token) return next.dispose();                   // a newer selection superseded this one
    sim?.dispose(); sim = next; view.setSim(sim);
    const info = sim.cpg.laneInfo();
    curves?.setLanes(info);
    if (note) note.textContent = describe(name);
  }
  const names = (await (await fetch(new URL('/papers/assets/hierarchical-cpg/robots/index.json', base), { cache: 'no-cache' })).json()).sort();
  const select = q('robot');
  const note = q('note');
  const notes = root.dataset.notes ? JSON.parse(root.dataset.notes) : [];
  const describe = name => notes.find(([prefix]) => name.startsWith(prefix))?.[1] ?? '';
  select.replaceChildren(...names.map(n => new Option(n, n)));
  select.value = opts.robot ?? names[Math.floor(Math.random() * names.length)];  select.addEventListener('change', () => load(select.value));
  await load(select.value);

  // --- loop
  const io = new IntersectionObserver(es => { visible = es[0].isIntersecting; }); io.observe(q('canvas3d'));
  let last = performance.now(), raf;
  const frame = now => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, 0.05); last = now;
    if (!visible || !sim) return;
    if (!paused) { const lanes = sim.advance(dt); if (lanes) curves?.push(sim.data.time, lanes.L, lanes.R); }
    view.update(dt); curves?.draw();
  };
  raf = requestAnimationFrame(frame);

  return {
    setCommand(f) { command = f; },
    dispose() { cancelAnimationFrame(raf); io.disconnect(); view.dispose(); curves?.dispose(); sim?.dispose(); },
  };
}
