const fallback = (i, n) => `hsl(${Math.round(360 * i / n)} 60% 50%)`;

/** CSS colour for lane i: the page's --c<i+1> variable if it defines one, else a generated hue. */
export const laneColorCss = (i, n) => `var(--c${i + 1}, ${fallback(i, n)})`;

/**
 * Scrolling motor-command plot, one lane per mirrored hinge pair, identified by colour only.
 * setLanes(info) on every robot change (only info.length is used); push(t, L, R) with one value per lane in [-1, 1];
 * draw() once per frame.
 */
export function createCurves(canvas, { seconds = 4 } = {}) {
  const ctx = canvas.getContext('2d');
  let count = 0, cache = {}, CH = 190, now = 0, hist = [];
  const css = n => (cache[n] ??= getComputedStyle(document.documentElement).getPropertyValue(n).trim());
  const color = i => css('--c' + (i + 1)) || fallback(i, count);
  const mq = matchMedia('(prefers-color-scheme: dark)'), onScheme = () => { cache = {}; };
  mq.addEventListener('change', onScheme);

  function resize() {
    const dpr = window.devicePixelRatio || 1, cw = canvas.clientWidth;
    CH = Math.max(window.innerWidth < 560 ? 150 : 190, 36 * count);   // grows with the lane count
    canvas.style.height = CH + 'px';
    canvas.width = Math.round(cw * dpr); canvas.height = Math.round(CH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);

  function setLanes(info) { count = info.length; hist.length = 0; now = 0; resize(); }

  function push(t, L, R) {
    if (t < now) hist.length = 0;                      // time went backwards: sim was reset
    now = t; hist.push({ t, L, R });
    while (hist.length && hist[0].t < now - seconds) hist.shift();
  }

  function draw() {
    if (!count) return;
    const W = canvas.clientWidth, H = CH, muted = css('--muted'), border = css('--border');
    ctx.clearRect(0, 0, W, H);
    const lane = H / count, padL = 6;
    ctx.font = '11px system-ui, sans-serif';
    for (let i = 0; i < count; i++) {
      const y0 = i * lane + lane / 2, amp = lane * 0.4, col = color(i);
      ctx.strokeStyle = border; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(padL, y0); ctx.lineTo(W, y0); ctx.stroke();
      const line = (key, dash, lw) => {
        ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.setLineDash(dash); ctx.beginPath();
        hist.forEach((p, k) => {
          const x = padL + (W - padL) * (1 - (now - p.t) / seconds), y = y0 - p[key][i] * amp;
          k ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        });
        ctx.stroke(); ctx.setLineDash([]);
      };
      line('L', [], 2.8); line('R', [5, 4], 1.6);      // left solid, right dashed
    }
    ctx.strokeStyle = border; ctx.beginPath(); ctx.moveTo(W - 1, 0); ctx.lineTo(W - 1, H); ctx.stroke();
    ctx.fillStyle = muted; ctx.textAlign = 'right'; ctx.textBaseline = 'top'; ctx.fillText('now →', W - 6, 2);
  }

  return {
    setLanes, push, draw,
    dispose() { window.removeEventListener('resize', resize); mq.removeEventListener('change', onScheme); },
  };
}
