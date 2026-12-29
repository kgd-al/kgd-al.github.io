// Extra parts of the robot: a cyclopean eye and the mouth (future adhesion and touch), after add_mouth in
// apets-ariel (fetch/dynamics/base.py). The core is a cube turned by 45 degrees: its front is a vertical edge.

// Box across the front edge (at x = edge), of half width w, sticking out by p. Returns "pos" and "size".
const onEdge = (edge, w, p, z, h) => `pos="${edge + (p - w) / 2} 0 ${z}" size="${(p + w) / 2} ${w} ${h}"`;

/** Adds the eye and the mouth to a robot MJCF. No joints nor actuators: the CPG is unaffected. */
export function addParts(xml) {
  const core = xml.match(/<geom name="[^"]*_core" size="([\d.]+)/);
  const at = xml.search(/<body name="[^"]*_core"/);
  if (!core || at < 0) throw new Error('addParts: no core in this robot');
  const c = Number(core[1]), edge = Math.SQRT2 * c;         // core half size; the root is at height c at rest
  const H = 0.02;                                           // mouth half height, bottom flush with the core's
  const ghost = 'contype="0" conaffinity="0" mass="0"';     // visual only

  const parts = `
    <geom name="eye" type="box" ${onEdge(edge, 0.015, 0.008, c / 2, 0.015)} rgba="0.95 0.95 0.95 1" ${ghost}/>
    <body name="mouth">
      <geom name="mouth_visual" type="box" ${onEdge(edge, 0.02, 0.004, H - c, H)} rgba="0.1 0.1 0.1 1" ${ghost}/>
      <geom name="mouth_contact" type="box" ${onEdge(edge, 0.02, 0.012, H - c, H)} group="3" mass="0.001"/>
    </body>
  `;
  return xml.slice(0, at) + parts + xml.slice(at);
}
