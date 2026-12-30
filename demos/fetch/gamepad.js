// Gamepad, standard (Xbox) layout: LT / RT reverse / forward, left stick turns, right stick orbits the camera,
// A fires, X toggles auto, Select cycles the camera. Driving is "hold": letting go stops.
const DEAD = 0.15, ORBIT = [2.5, 1.5];                 // stick dead zone; rad/s around, up and down

const axis = v => Math.sign(v) * Math.max(0, Math.abs(v) - DEAD) / (1 - DEAD);

export function watchGamepad({ drive, stop, fire, nextCamera, toggleAuto, orbit }) {
  let driving = false, last = performance.now(), held = {};
  function poll(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const pads = [...(navigator.getGamepads?.() ?? [])].filter(Boolean);
    const pad = pads.find(p => p.mapping === 'standard') ?? pads[0];
    const value = i => pad?.buttons[i]?.value ?? 0;
    const pressed = i => {                             // once per press
      const down = !!pad?.buttons[i]?.pressed, first = down && !held[i];
      held[i] = down;
      return first;
    };
    const beta = value(7) - value(6), turn = axis(pad?.axes[0] ?? 0);
    if (Math.abs(beta) > 0.05 || turn) { driving = true; drive(beta, turn); }
    else if (driving) { driving = false; stop(); }     // only then: leaves keyboard and touch alone
    if (pressed(0)) fire();
    if (pressed(2)) toggleAuto();
    if (pressed(8)) nextCamera();
    const x = axis(pad?.axes[2] ?? 0), y = axis(pad?.axes[3] ?? 0);
    if (x || y) orbit(x * ORBIT[0] * dt, y * ORBIT[1] * dt);
    requestAnimationFrame(poll);
  }
  requestAnimationFrame(poll);
}
