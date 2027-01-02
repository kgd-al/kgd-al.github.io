// Port of SymmetricalABCPG (apets-ariel: controllers/cpg.py + ABCpg.py)

function parseNpy(buf) {                         // minimal .npy reader: 1-D, little-endian f4/f8
  const u8 = new Uint8Array(buf), v = new DataView(buf);
  if (u8[0] !== 0x93 || String.fromCharCode(...u8.subarray(1, 6)) !== "NUMPY") throw new Error("not an .npy file");
  const major = u8[6], start = major === 1 ? 10 : 12;
  const hlen = major === 1 ? v.getUint16(8, true) : v.getUint32(8, true);
  const header = new TextDecoder().decode(u8.subarray(start, start + hlen));
  const descr = /'descr':\s*'([^']+)'/.exec(header)[1];
  const T = { "<f8": Float64Array, "<f4": Float32Array }[descr];
  if (!T) throw new Error("unsupported dtype " + descr);
  return Array.from(new T(buf.slice(start + hlen)));
}

// Not in apets-ariel: the Go1 has no vertical hinge, so beta < 0 alone still walks forward. These factors on its
// thighs and calves (knees) do reverse it. Found by trial and error in simulation.
const GO1_BACK = { thigh: 0.5, calf: -1 };

class SymABCpg {
  constructor(model, data, weights, { alpha = 0, beta = 1, scalingPower = 1 } = {}) {
    const hinges = [];                                  // joint actuators only, not e.g. adhesion
    for (let a = 0; a < model.nu; a++) if (model.actuator_trntype[a] === 0) hinges.push(a);   // mjTRN_JOINT
    const n = this.n = hinges.length, N = this.N = 2 * n, n_ = n / 2;
    if (n % 2) throw new Error(`needs an even number of hinges, got ${n}`);
    const expected = n_ + n_ * (n_ - 1);
    if (weights.length !== expected) throw new Error(`need ${expected} weights for ${n} hinges, got ${weights.length}`);
    this.alpha = alpha; this.beta = beta; this.power = scalingPower;

    // hinge description (needs mj_forward to have run). Positions relative to the root body.
    const root = model.jnt_bodyid[0];
    const o = [0, 1, 2].map(k => data.xpos[3 * root + k]);
    const J = [];
    const dec = new TextDecoder(), names = model.names;
    const nameAt = adr => { let e = adr; while (names[e] !== 0) e++; return dec.decode(names.subarray(adr, e)); };
    for (const a of hinges) {
      const j = model.actuator_trnid[2 * a];
      const pos = [0, 1, 2].map(k => data.xanchor[3 * j + k]);
      const ax = [0, 1, 2].map(k => data.xaxis[3 * j + k]);
      J.push({
        act: a, pos,
        name: nameAt(model.name_actuatoradr[a]),
        side: Math.sign(Math.round(pos[1] * 1e6) / 1e6),
        vertical: Math.abs(ax[0]) < 1e-5 && Math.abs(ax[1]) < 1e-5 && Math.abs(ax[2] - 1) < 1e-5,
        range: model.actuator_ctrlrange[2 * a + 1],                       // assumption: see notes
      });
    }
    // sort_by_pos (numpy rounds half-to-even, Math.round half-up: irrelevant away from exact ties)
    const r3 = v => Math.round(v * 1000) / 1000;
    const key = p => (p[1] < 0 ? [p[1], p[0], p[2]] : [p[1], -p[0], -p[2]]).map(r3);
    J.sort((a, b) => { const ka = key(a.pos), kb = key(b.pos);
      for (let k = 0; k < 3; k++) if (ka[k] !== kb[k]) return ka[k] - kb[k]; return 0; });
    this.joints = J;

    // set_weights (same loops, same overwrite order)
    const A = this.A = new Float64Array(N * N), set = (r, c, w) => { A[r * N + c] = w; };
    for (let i = 0; i < n_; i++) {
      const w = weights[i];
      set(i, n + i, +w); set(n - i - 1, 2 * n - i - 1, +w);
      set(n + i, i, -w); set(2 * n - i - 1, n - i - 1, -w);
    }
    let k = n_;
    for (let i = 0; i < n - 1; i++) for (let j = i + 1; j < n - i - 1; j++) {
      const w = weights[k++];
      set(i, j, +w); set(j, i, -w);
      if (j < n - i - 1) { set(n - j - 1, n - i - 1, -w); set(n - i - 1, n - j - 1, +w); }
    }

    this.s = new Float64Array(N);
    this._k1 = new Float64Array(N); this._k2 = new Float64Array(N);
    this._k3 = new Float64Array(N); this._k4 = new Float64Array(N); this._tmp = new Float64Array(N);
    this.sig = new Float64Array(n);                                       // behavioural signal per sorted hinge
    this.reset(data.time);
  }

  reset(t = 0) {
    for (let i = 0; i < this.n; i++) { this.s[i] = Math.SQRT1_2; this.s[this.n + i] = -Math.SQRT1_2; }
    this.t = t;
  }

  _mv(x, out) {
    const { A, N } = this;
    for (let r = 0; r < N; r++) { let acc = 0; const row = r * N; for (let c = 0; c < N; c++) acc += A[row + c] * x[c]; out[r] = acc; }
  }

  step(t) {                                                               // __call__: RK4 over the elapsed sim time, then clip
    const dt = t - this.t; this.t = t;
    if (!(dt > 0)) return;
    const { s, N, _k1: k1, _k2: k2, _k3: k3, _k4: k4, _tmp: tmp } = this;
    this._mv(s, k1);
    for (let i = 0; i < N; i++) tmp[i] = s[i] + dt / 2 * k1[i];
    this._mv(tmp, k2);
    for (let i = 0; i < N; i++) tmp[i] = s[i] + dt / 2 * k2[i];
    this._mv(tmp, k3);
    for (let i = 0; i < N; i++) tmp[i] = s[i] + dt * k3[i];
    this._mv(tmp, k4);
    for (let i = 0; i < N; i++) s[i] = Math.max(-1, Math.min(1, s[i] + dt / 6 * (k1[i] + 2 * (k2[i] + k3[i]) + k4[i])));
  }

  apply(ctrl) {                                                           // _set_actuators_states (ABCpg + Symmetrical)
    const { n, alpha, beta, power } = this;
    const lateral = (1 - Math.abs(alpha)) ** power, glob = Math.abs(beta) ** power, forward = Math.sign(beta);
    for (let i = 0; i < n; i++) {
      const J = this.joints[i];
      let k = glob;
      if (alpha * J.side * forward > 0) k *= lateral;
      if (J.vertical && beta < 0) k *= -1;
      this.sig[i] = k * this.s[i];
      ctrl[J.act] = this.sig[i] * J.range * (i >= n / 2 ? -1 : 1);       // second half (y > 0) is mirrored
    }
  }

  laneInfo() {   // one lane per pair; the right-side joint names it, e.g. "apet1_C-H-B-H-servo" -> "CHBH"
    return this.joints.slice(0, this.n / 2).map(J => ({
      name: J.name.split('_').pop().split('-').slice(0, -1).join('') || J.name,
                                                      vertical: J.vertical,
    }));
  }

  lanes() {      // lane k = pair (k, n-1-k): right side is the first half, left side the mirrored second half
    const { n, sig } = this, m = n / 2;
    return { R: Array.from(sig.subarray(0, m)), L: Array.from(sig.subarray(m)).reverse() };
  }
}

export { parseNpy, SymABCpg };
