// Extra parts of the robot: a cyclopean eye and the mouth (future adhesion and touch), after add_mouth in
// apets-ariel (fetch/dynamics/base.py). The core is a cube turned by 45 degrees: its front is a vertical edge.

// Box across the front edge (at x = edge), of half width w, sticking out by p. Returns "pos" and "size".
const onEdge = (edge, w, p, z, h) => `pos="${edge + (p - w) / 2} 0 ${z}" size="${(p + w) / 2} ${w} ${h}"`;

// Nested ellipsoids: the iris and pupil only show where they poke through the white, hence look like discs.
// The white keeps the name "eye": the first person camera sits just in front of it.
function eye(edge, z, ghost) {
  const ball = (name, x, y, dz, size, rgba) =>
    `<geom name="${name}" type="ellipsoid" pos="${edge + x} ${y} ${z + dz}" size="${size}" rgba="${rgba}" ${ghost}/>`;
  return [
    ball('eye', -0.006, 0, 0, '0.014 0.022 0.015', '0.95 0.95 0.95 1'),
    ball('iris', 0, 0, 0, '0.009 0.012 0.012', '0.02 0.18 0.55 1'),
    ball('pupil', 0, 0, 0, '0.0102 0.007 0.007', '0.005 0.005 0.005 1'),
    ball('glint', 0.0095, 0.003, 0.003, '0.0016 0.0016 0.0016', '1 1 1 1'),
  ].join('\n');
}

// Visual only: a short barrel lying on top of the core, muzzle forward.
function cannon(edge, top, ghost) {
  const tube = (name, x, half, r, rgba) =>
    `<geom name="${name}" type="cylinder" pos="${x} 0 ${top + 0.018}" zaxis="1 0 0" size="${r} ${half}" rgba="${rgba}" ${ghost}/>`;
  return [
    tube('cannon', edge / 2, edge / 2, 0.016, '0.25 0.27 0.3 1'),
    tube('cannon_muzzle', edge - 0.004, 0.006, 0.02, '0.9 0.45 0.05 1'),
    tube('cannon_bore', edge + 0.0018, 0.0005, 0.011, '0.02 0.02 0.02 1'),
  ].join('\n');
}

// The mouth only collides with geoms of conaffinity bit 2 (the ball): it cannot stick to the floor.
// Its gap reports (and the adhesion pulls) contacts up to 5 cm away: the gait lifts the core a lot.

/** Adds the eye, the cannon and the mouth to a robot MJCF. No joints nor actuators: the CPG is unaffected. */
export function addParts(xml) {
  const core = xml.match(/<geom name="[^"]*_core" size="([\d.]+)/);
  const at = xml.search(/<body name="[^"]*_core"/);
  if (!core || at < 0) throw new Error('addParts: no core in this robot');
  const c = Number(core[1]), edge = Math.SQRT2 * c;         // core half size; the root is at height c at rest
  const H = 0.025;                                          // mouth half height (top at the ball's centre)
  const ghost = 'contype="0" conaffinity="0" mass="0"';     // visual only

  const parts = `
    ${eye(edge, c / 2, ghost)}
    ${cannon(edge, c, ghost)}
    <body name="mouth">
      <geom name="mouth_visual" type="box" ${onEdge(edge, 0.02, 0.004, H - c, H)} rgba="0.1 0.1 0.1 1" ${ghost}/>
      <geom name="mouth_contact" type="box" ${onEdge(edge, 0.02, 0.012, H - c, H)} group="3" mass="0.001"
            contype="2" conaffinity="0" gap="0.05"/>
    </body>
  `;
  return xml.slice(0, at) + parts + xml.slice(at);
}
