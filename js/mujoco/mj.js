import loadMujocoModule from '@mujoco/mujoco';
import { parseNpy, SymABCpg } from '../apets/abcpg.js';

let mujocoPromise, uid = 0;

/** One WASM instance, shared by every viewer on the page. */
export function loadMujoco() {
  return mujocoPromise ??= loadMujocoModule().then(m => { try { m.FS.mkdir('/working'); } catch {} return m; });
}
// Fetches the meshes named in an MJCF, relative to the XML's URL and its meshdir.
async function fetchMeshes(xmlText, xmlUrl, get) {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  let dir = doc.querySelector('compiler[meshdir]')?.getAttribute('meshdir') ?? '';
  if (dir && !dir.endsWith('/')) dir += '/';

  const files = new Set([...doc.querySelectorAll('asset > mesh[file]')].map(m => m.getAttribute('file')));
  return Promise.all([...files].map(async file => {
    const url = new URL(dir + file, xmlUrl);
    return { url, bytes: new Uint8Array(await get(url, 'arrayBuffer')) };
  }));
}

// Mirrors the site's paths in the virtual FS so that meshdir resolves unchanged.
// Synchronous on purpose: concurrent loads cannot delete each other's files.
function compileModel(mujoco, xmlText, xmlUrl, meshes) {
  const written = [];
  const write = (url, content) => {
    const path = '/working' + url.pathname;
    mujoco.FS.mkdirTree(path.slice(0, path.lastIndexOf('/')));
    mujoco.FS.writeFile(path, content);
    written.push(path);
    return path;
  };
  try {
    meshes.forEach(m => write(m.url, m.bytes));
    // unique name: several viewers may load at once
    return mujoco.MjModel.mj_loadXML(write(new URL(`robot_${uid++}.xml`, xmlUrl), xmlText));
  } finally {
    written.forEach(path => mujoco.FS.unlink(path));     // the compiled model keeps its own copy
  }
}

export async function loadSim(mujoco, base, name,
                              { ctrlHz = 20, xml = 'mj_spec.xml', weights = 'weights.npy', command = () => ({ alpha: 0, beta: 1 }), edit = xml => xml,
                                step = () => {} } = {}) {
  const get = async (url, kind) => {
    const r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`${r.status} ${r.url}`);
    return r[kind]();
  };
  const xmlUrl = new URL(`${name}/${xml}`, base);
  const [xmlText, npy] = await Promise.all([get(xmlUrl, 'text'), get(new URL(`${name}/${weights}`, base), 'arrayBuffer')]);
  const meshes = await fetchMeshes(xmlText, xmlUrl, get);

  const model = compileModel(mujoco, edit(xmlText), xmlUrl, meshes);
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
        step(sim);                                  // before every physics step
        mujoco.mj_step(model, data); acc -= stepSize; ran = true;
      }
      return ran ? lanes : null;
    },
    get steps() { return count; },

    dispose() { data.delete(); model.delete(); },
  };

  return sim;
}
