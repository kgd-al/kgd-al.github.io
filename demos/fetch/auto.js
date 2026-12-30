// Auto player: a small state machine choosing alpha and beta from the global positions of the robot and the ball
// (no vision), after sm_fetcher.py in apets-ariel. It seeks the ball, carries it in front of the goal, shoots,
// and backs up when it gets nowhere.
const GOAL = [2.5, 0], WAYPOINT = [1.6, 0];    // middle of the goal line; spot to line up from
const AIM = 0.25;                              // m, shoot if heading this close to the middle of the goal
const RANGE = 2;                               // m, longest shot, to the goal line
const FULL_TURN = Math.PI / 4;                 // rad, error giving |alpha| = 1
const TIGHT = 0.35;                            // m, too close to turn towards a target off to the side
const PATIENCE = 6, PROGRESS = 0.1;            // s without getting PROGRESS m closer: stuck
const BACK_TURN = 0.3;                         // share of the steering kept in reverse: turning barely backs up
const BACK = 1.5;                              // s of reverse

const wrap = a => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

/**
 * step({time, x, y, yaw, ball: [x, y], holding}) returns {alpha, beta, shoot, state},
 * with state one of 'seek', 'carry' or 'recover'.
 */
export function createAuto() {
  let phase, best, since, back, lined;
  const reset = () => { phase = null; best = Infinity; since = 0; back = 0; lined = false; };
  reset();

  function step({ time, x, y, yaw, ball, holding }) {
    const now = holding ? 'carry' : 'seek';
    if (now !== phase) { reset(); phase = now; since = time; }

    let target = ball;
    if (holding) {
      // where the ball would cross the goal line if shot now
      const cross = ball[1] + (GOAL[0] - ball[0]) * Math.tan(yaw);
      if (Math.cos(yaw) > 0 && Math.abs(cross) < AIM && GOAL[0] - ball[0] < RANGE)
        return { alpha: 0, beta: 1, shoot: true, state: 'carry' };
      // line up from the waypoint first, unless already past it and in front of the goal
      lined ||= Math.hypot(WAYPOINT[0] - x, WAYPOINT[1] - y) < 0.3 || (x > 1.2 && Math.abs(y) < 0.3);
      target = lined ? GOAL : WAYPOINT;
    }

    const distance = Math.hypot(target[0] - x, target[1] - y);
    const error = wrap(Math.atan2(target[1] - y, target[0] - x) - yaw);      // positive = to the left
    const alpha = Math.max(-1, Math.min(1, error / FULL_TURN));

    if (distance < best - PROGRESS) { best = distance; since = time; }
    const inside = !holding && distance < TIGHT && Math.abs(error) > Math.PI / 3;   // inside the turning circle
    if (back <= time && (inside || time - since > PATIENCE)) { back = time + BACK; lined = false; best = Infinity; }
    if (back > time) {
      since = time;
      // reversing turns the same way: keep steering towards the target
      return { alpha: BACK_TURN * alpha, beta: -1, shoot: false, state: 'recover' };
    }
    return { alpha, beta: 1, shoot: false, state: now };
  }
  return { step, reset };
}
