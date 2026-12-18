const DEFAULT_LANES = [
  { name: 'F swing', css: '--c1' }, { name: 'F lift', css: '--c2' },
  { name: 'B swing', css: '--c3' }, { name: 'B lift', css: '--c4' },
];

/** Scrolling motor-command plot. push(t, L, R) with one value per lane in [-1, 1]; draw() once per frame. */
export function createCurves(canvas, lanes = DEFAULT_LANES, { seconds = 4 } = {}) {
  const ctx = canvas.getContext('2d');
  let cache = {}, CH = 190, now = 0, hist = [];
  const css = n => (cache[n] ??= getComputedStyle(document.documentElement).getPropertyValue(n).trim());
  const mq = matchMedia('(prefers-color-scheme: dark)'), onScheme = () => { cache = {}; };
  mq.addEventListener('change', onScheme);

  function resize() {
    const dpr = window.devicePixelRatio || 1, cw = canvas.clientWidth;
    CH = window.innerWidth < 560 ? 150 : 190;
    canvas.style.height = CH + 'px';
    canvas.width = Math.round(cw * dpr); canvas.height = Math.round(CH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize); resize();

  function push(t, L, R) {
    if (t < now) hist.length = 0;                      // time went backwards: sim was reset
    now = t; hist.push({ t, L, R });
    while (hist.length && hist[0].t < now - seconds) hist.shift();
  }

  function draw() {
    const W = canvas.clientWidth, H = CH, muted = css('--muted'), border = css('--border');
    ctx.clearRect(0, 0, W, H);
    const lane = H / lanes.length, padL = W < 420 ? 50 : 62;
    ctx.font = '11px system-ui, sans-serif'; ctx.textBaseline = 'middle';
    lanes.forEach((m, i) => {
      const y0 = i * lane + lane / 2, amp = lane * 0.4;
      ctx.strokeStyle = border; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(padL, y0); ctx.lineTo(W, y0); ctx.stroke();
      ctx.fillStyle = css(m.css); ctx.textAlign = 'left'; ctx.fillText(m.name, 6, y0);
      const line = (key, dash, lw) => {
        ctx.strokeStyle = css(m.css); ctx.lineWidth = lw; ctx.setLineDash(dash); ctx.beginPath();
        hist.forEach((p, k) => {
          const x = padL + (W - padL) * (1 - (now - p.t) / seconds), y = y0 - p[key][i] * amp;
          k ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        });
        ctx.stroke(); ctx.setLineDash([]);
      };
      line('L', [], 2.8); line('R', [5, 4], 1.6);      // left solid, right dashed
    });
    ctx.strokeStyle = border; ctx.beginPath(); ctx.moveTo(W - 1, 0); ctx.lineTo(W - 1, H); ctx.stroke();
    ctx.fillStyle = muted; ctx.textAlign = 'right'; ctx.textBaseline = 'top'; ctx.fillText('now →', W - 6, 2);
  }

  return {
    push, draw, clear() { hist.length = 0; now = 0; },
    dispose() { window.removeEventListener('resize', resize); mq.removeEventListener('change', onScheme); },
  };
}
