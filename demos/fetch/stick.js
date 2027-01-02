// Touch joystick. onMove(x, y): each in -1 .. 1 (right, up).
// The knob stays where it is left, unless spring() says that letting go centres it.
// The returned function puts it back in the centre.
const DEAD = 0.2;     // per axis: eases driving straight, or turning without speeding up
const FULL = 0.7;     // of the travel, so that the diagonals also reach full speed and full turn

export function mountStick(pad, onMove, spring = () => false) {
  const knob = pad.firstElementChild;
  let finger = null;

  const axis = v => Math.sign(v) * Math.max(0, Math.min(1, Math.abs(v) / FULL) - DEAD) / (1 - DEAD);
  function move(e) {
    if (e.pointerId !== finger) return;
    const box = pad.getBoundingClientRect(), R = (box.width - knob.offsetWidth) / 2;
    const x = (e.clientX - box.left - box.width / 2) / R, y = (box.top + box.height / 2 - e.clientY) / R;
    const k = R / Math.max(1, Math.hypot(x, y));                  // the knob stays in the disc
    knob.style.translate = `${x * k}px ${-y * k}px`;
    onMove(axis(x), axis(y));
  }
  pad.addEventListener('pointerdown', e => {
    if (finger !== null) return;
    e.preventDefault();
    finger = e.pointerId;
    pad.setPointerCapture(finger);
    move(e);
  });
  pad.addEventListener('pointermove', move);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    pad.addEventListener(type, e => {
      if (e.pointerId !== finger) return;
      finger = null;
      if (!spring()) return;
      knob.style.translate = '';
      onMove(0, 0);
    });
  return () => { finger = null; knob.style.translate = ''; };
}
