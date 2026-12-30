import { loadMujoco, loadSim } from '../mujoco/mj.js';
import { createView } from '../mujoco/view3d.js';
import { createCurves, laneColorCss } from './curves.js';

/**
 * The only module that touches the page. Elements are found inside `root` by data-role:
 * canvas3d, curves (optional), robot, alpha, beta, alphaOut, betaOut, pause, reset, readout (optional),
 * plus any `button[data-a][data-b]` as presets.
 * Options: robotsUrl (or data-robots on root), robot, robots (restrict the list), store (localStorage key), 
 * ctrlHz, lanes, curves:false, and view3d's options.
 * fps: a number, or { mobile, desktop }. 0 = uncapped. Default { mobile: 30, desktop: 60 }.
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

  // --- target frame rate
  const isMobile = matchMedia('(pointer: coarse)').matches;
  const fpsOpt = typeof opts.fps === 'number'
  ? opts.fps
  : { mobile: 30, desktop: 60, ...opts.fps }[isMobile ? 'mobile' : 'desktop'];
  const targetFps = fpsOpt > 0 ? fpsOpt : 0;                        // 0 = every animation frame
  const interval = targetFps ? 1000 / targetFps : 0;                // ms
  const maxDt = Math.max(0.05, 1.5 * interval / 1000);              // s, must exceed one interval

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
    if (win) win = newWindow();                               // sim time and steps jumped back
  });

    // --- debug stats (nothing is measured while hidden)
    const statsEl = q('stats'), dbgBtn = q('debug');
    let win = null;
    // time: sum of the intervals between processed frames, so off-screen gaps are never counted
    const newWindow = () => ({ time: 0, frames: 0, rafs: 0, steps: sim?.steps ?? 0, simT: sim?.data.time ?? 0,
      adv: 0, upd: 0, sync: 0, rend: 0, plot: 0, worst: 0 });
    dbgBtn?.addEventListener('click', () => {
      const on = statsEl.hidden; statsEl.hidden = !on;
      dbgBtn.setAttribute('aria-pressed', String(on)); win = on ? newWindow() : null;
    });

    function report() {
      const wall = win.time / 1000, n = win.frames, ms = v => (v / n).toFixed(1);
      const budget = interval ? ` / ${interval.toFixed(1)}` : '';
      statsEl.textContent =
      `fps ${(n / wall).toFixed(1)} (target ${targetFps || 'uncapped'}) · rAF ${(win.rafs / wall).toFixed(0)} Hz\n` +
      `frame ${(win.time / n).toFixed(1)} ms (worst ${win.worst.toFixed(0)}) · busy ${ms(win.adv + win.upd + win.plot)}${budget} ms\n` +
      `tps ${((sim.steps - win.steps) / wall).toFixed(0)} · real-time ×${((sim.data.time - win.simT) / wall).toFixed(2)}\n` +
      `physics ${ms(win.adv)} · scene ${ms(win.upd)} (sync ${ms(win.sync)}, render ${ms(win.rend)}) · plot ${ms(win.plot)} ms`;
      win = newWindow();
    }

    // --- robots
    async function load(name) {
      const mine = ++token;
      const noteP = note
      ? fetch(new URL(`${name}/details`, base), { cache: 'no-cache' }).then(r => r.ok ? r.text() : '').catch(() => '')
      : Promise.resolve('');
      const [next, text] = await Promise.all([loadSim(mujoco, base, name, { ...opts, command: dispatch }), noteP]);
      if (mine !== token) return next.dispose();
      sim?.dispose(); sim = next; view.setSim(sim);
      const info = sim.cpg.laneInfo(); curves?.setLanes(info);
      if (note) note.textContent = text.trim();
      if (win) win = newWindow();                       // only if you kept the debug stats
    }
    const names = (await (await fetch(new URL('/assets/apets/robots/index.json', base), { cache: 'no-cache' })).json()).sort()
      .filter(n => !opts.robots || opts.robots.includes(n));
    const select = q('robot');
    const note = q('note');
    select.replaceChildren(...names.map(n => new Option(n, n)));

    const STORE = opts.store ?? 'apets.robot';
    const pick = list => list[Math.floor(Math.random() * list.length)];
    const choose = name => {
      select.value = name;
      try { localStorage.setItem(STORE, name); } catch {}      // storage can be blocked
      return load(name);
    };

    select.addEventListener('change', () => choose(select.value));
    q('random')?.addEventListener('click', () => {
      const others = names.filter(n => n !== select.value);    // never re-pick the current one
      if (others.length) choose(pick(others));
    });

    let saved = null;
    try { saved = localStorage.getItem(STORE); } catch {}
    await choose(names.includes(saved) ? saved : opts.robot ?? pick(names));

    let dbg = { name: null, t: 0, yaw: 0 };
    function debugYaw(sim) {
      const R = sim.data.xmat, o = 9 * sim.rootBody, t = sim.data.time;
      const yaw = Math.atan2(R[o + 3], R[o]);                                   // body +x projected on the ground
      if (dbg.name !== sim.name || t < dbg.t) { dbg = { name: sim.name, t, yaw }; return; }   // new robot or reset
      if (t - dbg.t < 2) return;                                                // one report per 2 s of sim time
      let d = yaw - dbg.yaw; d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));  // unwrap
      const { cpg } = sim, n = cpg.n; let asym = 0;
      for (let i = 0; i < n / 2; i++) asym = Math.max(asym, Math.abs(cpg.s[i] - cpg.s[n - 1 - i]));
      console.log(`${sim.name} t=${t.toFixed(1)} mean yaw ${(d / (t - dbg.t)).toFixed(3)} rad/s (+ = left) | α=${cpg.alpha} β=${cpg.beta} | CPG asymmetry ${asym.toExponential(1)}`);
      dbg.t = t; dbg.yaw = yaw;
    }

    // --- loop
    // last = previous *processed* frame (null = restart timing), due = when the next one should run
    let last = null, due = 0, raf;
    const restart = () => { last = null; };
    const io = new IntersectionObserver(es => { visible = es[0].isIntersecting; }); io.observe(q('canvas3d'));
    document.addEventListener('visibilitychange', restart);

    const frame = now => {
      raf = requestAnimationFrame(frame);
      if (!visible || !sim) return restart();
      if (last === null) {                        // first frame, or back from being hidden
        last = now; due = now + interval;
        if (win) win = newWindow();
        return;
      }
      if (win) win.rafs++;
      if (now < due - 2) return;                  // too early (2 ms tolerance for timestamp jitter)
      due += interval;                            // fixed schedule: no drift on 90 or 144 Hz screens
      if (now > due) due = now + interval;        // fell behind: don't try to catch up

      const raw = now - last, dt = Math.min(raw / 1000, maxDt); last = now;
      const t0 = performance.now();
      if (!paused) {
        const lanes = sim.advance(dt);
        if (lanes) curves?.push(sim.data.time, lanes.L, lanes.R);
        // debugYaw(sim);
      }
      const t1 = performance.now();
      view.update(dt);
      const t2 = performance.now();
      curves?.draw();
      if (win) {
        const t3 = performance.now();
        win.frames++; win.time += raw; win.adv += t1 - t0; win.upd += t2 - t1; win.plot += t3 - t2;
        win.sync += view.timings.sync; win.rend += view.timings.render; win.worst = Math.max(win.worst, raw);
        if (win.time >= 500) report();
      }
    };
    raf = requestAnimationFrame(frame);

    return {
      setCommand(f) { command = f; },
      setCamera: view.setCamera,
      orbitCamera: view.orbit,
      lookFrom: view.lookFrom,
      project: view.project,
      paint: view.paint,
      get sim() { return sim; },
      reload() { return load(select.value); },          // recompiles the current robot, e.g. after opts.edit changed
      dispose() {
        cancelAnimationFrame(raf); io.disconnect(); document.removeEventListener('visibilitychange', restart);
        view.dispose(); curves?.dispose(); sim?.dispose();
      },
    };
}
