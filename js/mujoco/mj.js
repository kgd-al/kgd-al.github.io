import loadMujocoModule from '@mujoco/mujoco';
import { parseNpy, SymABCpg } from '../apets/abcpg.js';

let mujocoPromise, uid = 0;

/** One WASM instance, shared by every viewer on the page. */
export function loadMujoco() {
  return mujocoPromise ??= loadMujocoModule().then(m => { try { m.FS.mkdir('/working'); } catch {} return m; });
}

/**
 * Loads <base>/<name>/{mj_spec.xml, weights.npy}. Owns model, data and controller.
 * No DOM, no Three.js: reusable anywhere.
 */
export async function loadSim(mujoco, base, name,
                              { ctrlHz = 20, xml = 'mj_spec.xml', weights = 'weights.npy', command = () => ({ alpha: 0, beta: 1 }) } = {}) {
  const get = async (file, kind) => {
    const r = await fetch(new URL(`${name}/${file}`, base), { cache: 'no-cache' });
    if (!r.ok) throw new Error(`${r.status} ${r.url}`);
    return r[kind]();
  };
  const [xmlText, npy] = await Promise.all([get(xml, 'text'), get(weights, 'arrayBuffer')]);

  const path = `/working/robot_${uid++}.xml`;            // unique: several viewers may load at once
  mujoco.FS.writeFile(path, xmlText);
  const model = mujoco.MjModel.mj_loadXML(path);
  const data = new mujoco.MjData(model);
  mujoco.mj_forward(model, data);

  model.opt.cone = 1;          // elliptic
  model.opt.impratio = 10;

  const cpg = new SymABCpg(model, data, parseNpy(npy));
  const stepSize = model.opt.timestep;
  const every = Math.max(1, Math.round(1 / (ctrlHz * stepSize)));
  let acc = 0, count = 0, total = 0, lanes = null;

  const sim = {
    name, model, data, cpg, rootBody: model.jnt_bodyid[0], command,

    reset() {
      mujoco.mj_resetData(model, data); mujoco.mj_forward(model, data);
      cpg.reset(data.time); acc = count = total = 0; lanes = null;
    },

    /** Advances physics by dt seconds. Returns the latest {L, R} lanes if any step ran, else null. */
    advance(dt) {
      acc += dt; let ran = false;
      total++;
      while (acc >= stepSize) {
        if (count++ % every === 0) {
          const { alpha, beta } = sim.command(sim);        // polled at the control rate only
          cpg.alpha = alpha; cpg.beta = beta; cpg.step(data.time);
          cpg.apply(data.ctrl);
          lanes = cpg.lanes();
        }
        mujoco.mj_step(model, data); acc -= stepSize; ran = true;
      }
      return ran ? lanes : null;
    },
    get steps() { return total; },

    dispose() { data.delete(); model.delete(); try { mujoco.FS.unlink(path); } catch {} },
  };

  return sim;
}
