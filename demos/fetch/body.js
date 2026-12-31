// Extra parts of the robot: a cyclopean eye and the mouth (future adhesion and touch), after add_mouth in
// apets-ariel (fetch/dynamics/base.py). The core is a cube turned by 45 degrees: its front is a vertical edge.

// Box across the front edge (at x = edge), of half width w, sticking out by p. Returns "pos" and "size".
const onEdge = (edge, w, p, z, h) => `pos="${edge + (p - w) / 2} 0 ${z}" size="${(p + w) / 2} ${w} ${h}"`;

// Nested ellipsoids: the iris and pupil only show where they poke through the white, hence look like discs.
// The white keeps the name "eye": the first person camera sits just in front of it.
function eye(edge, z, ghost, k = 1) {
  const ball = (name, x, y, dz, size, rgba) => `<geom name="${name}" type="ellipsoid" rgba="${rgba}" ${ghost}
    pos="${edge + k * x} ${k * y} ${z + k * dz}" size="${size.split(' ').map(v => k * v).join(' ')}"/>`;
  return [
    ball('eye', -0.006, 0, 0, '0.014 0.022 0.015', '0.95 0.95 0.95 1'),
    ball('iris', 0, 0, 0, '0.009 0.012 0.012', '0.02 0.18 0.55 1'),
    ball('pupil', 0, 0, 0, '0.0102 0.007 0.007', '0.005 0.005 0.005 1'),
    ball('glint', 0.0095, 0.003, 0.003, '0.0016 0.0016 0.0016', '1 1 1 1'),
  ].join('\n');
}

// The mouth only collides with geoms of conaffinity bit 2 (the ball): it cannot stick to the floor.
// Its gap reports (and the adhesion pulls) contacts up to 5 cm away: the gait lifts the core a lot.

const mouth = (edge, z, H, ghost) => `
    <body name="mouth">
      <geom name="mouth_visual" type="box" ${onEdge(edge, 0.02, 0.004, z, H)} rgba="0.1 0.1 0.1 1" ${ghost}/>
      <geom name="mouth_contact" type="box" ${onEdge(edge, 0.02, 0.012, z, H)} group="3" mass="0"
            contype="2" conaffinity="0" gap="0.05"/>
    </body>`;

const led = (x, z, ghost, k = 1) => `
    <geom name="led_base" type="cylinder" pos="${x} 0 ${z + 0.004 * k}" size="${0.015 * k} ${0.004 * k}" rgba="0.1 0.1 0.1 1" ${ghost}/>
    <geom name="led" type="sphere" pos="${x} 0 ${z + 0.01 * k}" size="${0.012 * k}" rgba="0.95 0.95 0.95 1" ${ghost}/>`;

// The Unitree Go1 is no cube: head at the front of a long trunk, standing far above the ball (see dog.js).
// Its parts go inside the core body, which is not at the height of the root.
const GO1 = { edge: 0.276, eye: 0.036, mouth: -0.045, led: [0.12, 0.057] };

/** Adds the eye and the mouth to a robot MJCF. No joints nor actuators: the CPG is unaffected. */
export function addParts(xml) {
  const ghost = 'contype="0" conaffinity="0" mass="0"';     // visual only
  const go1 = xml.match(/<body name="apet1_core" childclass="apet1_go1"[^>]*>/);
  if (go1) {
    const at = go1.index + go1[0].length, { edge, led: [x, z] } = GO1;
    return xml.slice(0, at) + eye(edge, GO1.eye, ghost, 1.6) + led(x, z, ghost, 1.6) + mouth(edge, GO1.mouth, 0.025, ghost)
      + xml.slice(at);
  }
  const core = xml.match(/<geom name="[^"]*_core" size="([\d.]+)/);
  const at = xml.search(/<body name="[^"]*_core"/);
  if (!core || at < 0) throw new Error('addParts: no core in this robot');
  const c = Number(core[1]), edge = Math.SQRT2 * c;         // core half size; the root is at height c at rest
  const H = 0.025;                                          // mouth half height (top at the ball's centre)

  const parts = `
    ${eye(edge, c / 2, ghost)}
    ${led(edge / 2, c, ghost)}${mouth(edge, H - c, H, ghost)}
  `;
  return xml.slice(0, at) + parts + xml.slice(at);
}
