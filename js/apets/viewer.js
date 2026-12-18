import { loadMujoco, loadSim } from '../mujoco/mj.js';
import { createView } from '../mujoco/view3d.js';
import { createCurves } from './curves.js';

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
  const curves = q('curves') && opts.curves !== false ? createCurves(q('curves'), opts.lanes) : null;

  let sim = null, token = 0, a = 0, b = 1, visible = true, paused = false;

  // --- controls
  const alphaEl = q('alpha'), betaEl = q('beta'), pauseBtn = q('pause');
  const fmt = v => (v >= 0 ? '+' : '') + v.toFixed(2);
  const sync = () => {
    a = parseFloat(alphaEl.value); b = parseFloat(betaEl.value);
    q('alphaOut').textContent = fmt(a); q('betaOut').textContent = fmt(b);
  };
  alphaEl.addEventListener('input', sync); betaEl.addEventListener('input', sync);
  root.querySelectorAll('button[data-a][data-b]').forEach(btn =>
    btn.addEventListener('click', () => { alphaEl.value = btn.dataset.a; betaEl.value = btn.dataset.b; sync(); }));
  const setPaused = p => { paused = p; pauseBtn.textContent = p ? '▶ Play' : '⏸ Pause'; };
  pauseBtn.addEventListener('click', () => setPaused(!paused));
  q('reset').addEventListener('click', () => { sim?.reset(); curves?.clear(); });
  setPaused(matchMedia('(prefers-reduced-motion: reduce)').matches); sync();

  // --- robots
  async function load(name) {
    const mine = ++token;
    const next = await loadSim(mujoco, base, name, opts);        // the previous robot keeps running meanwhile
    if (mine !== token) return next.dispose();                   // a newer selection superseded this one
    sim?.dispose(); sim = next; view.setSim(sim); curves?.clear();
  }
  const names = (await (await fetch(new URL('/papers/assets/hierarchical-cpg/robots/index.json', base), { cache: 'no-cache' })).json()).sort();
  const select = q('robot');
  select.replaceChildren(...names.map(n => new Option(n, n)));
  select.value = opts.robot ?? names[0];
  select.addEventListener('change', () => load(select.value));
  await load(select.value);

  // --- loop
  const io = new IntersectionObserver(es => { visible = es[0].isIntersecting; }); io.observe(q('canvas3d'));
  let last = performance.now(), raf;
  const frame = now => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, 0.05); last = now;
    if (!visible || !sim) return;
    if (!paused) { const lanes = sim.advance(dt, a, b); if (lanes) curves?.push(sim.data.time, lanes.L, lanes.R); }
    view.update(dt); curves?.draw();
  };
  raf = requestAnimationFrame(frame);

  return { dispose() { cancelAnimationFrame(raf); io.disconnect(); view.dispose(); curves?.dispose(); sim?.dispose(); } };
}
