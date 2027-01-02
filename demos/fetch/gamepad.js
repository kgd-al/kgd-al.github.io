// Gamepad, standard (Xbox) layout: LT / RT reverse / forward, left stick turns, right stick orbits the camera,
// A fires, X toggles auto, Select cycles the camera. Driving is "hold": letting go stops.
// On foot (fetch mode): left stick walks, right stick looks around, hold A to throw, Y recalls the ball.
const DEAD = 0.15, ORBIT = [2.5, 1.5];                 // stick dead zone; rad/s around, up and down

const axis = v => Math.sign(v) * Math.max(0, Math.abs(v) - DEAD) / (1 - DEAD);

export function watchGamepad({ drive, stop, fire, nextCamera, toggleAuto, orbit, onFoot, walk, action, recall, gaze }) {
  let driving = false, walking = false, acting = false, last = performance.now(), held = {};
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
    const x = axis(pad?.axes[2] ?? 0), y = axis(pad?.axes[3] ?? 0);
    const foot = onFoot();
    const a = foot && !!pad?.buttons[0]?.pressed;
    if (a !== acting) { acting = a; action(a); }
    const side = axis(pad?.axes[0] ?? 0), ahead = -axis(pad?.axes[1] ?? 0);
    if (foot && (side || ahead)) { walking = true; walk(ahead, -side); }
    else if (walking) { walking = false; walk(0, 0); }  // only then: leaves touch alone
    const beta = value(7) - value(6), turn = side;
    if (!foot && (Math.abs(beta) > 0.05 || turn)) { driving = true; drive(beta, turn); }
    else if (driving) { driving = false; stop(); }     // only then: leaves keyboard and touch alone
    const first = [0, 2, 3, 8].map(pressed);           // A, X, Y, Select
    if (foot) {
      if (first[2]) recall();
      if (x || y) gaze(-x * ORBIT[0] * dt, -y * ORBIT[1] * dt);
    } else {
      if (first[0]) fire();
      if (first[1]) toggleAuto();
      if (x || y) orbit(x * ORBIT[0] * dt, y * ORBIT[1] * dt);
    }
    if (first[3]) nextCamera();
    requestAnimationFrame(poll);
  }
  requestAnimationFrame(poll);
}
