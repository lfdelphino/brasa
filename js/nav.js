// Navigation: wall geometry, a coarse walkability grid and A* with path smoothing.

export function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Closest point on the polygon outline to (x, y).
function closestOnPoly(x, y, poly) {
  let best = Infinity, bx = 0, by = 0, nx = 0, ny = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const ax = poly[j][0], ay = poly[j][1], ex = poly[i][0] - ax, ey = poly[i][1] - ay;
    const len2 = ex * ex + ey * ey || 1;
    let t = ((x - ax) * ex + (y - ay) * ey) / len2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = ax + ex * t, py = ay + ey * t, d = (x - px) ** 2 + (y - py) ** 2;
    if (d < best) { best = d; bx = px; by = py; }
  }
  return { x: bx, y: by, d: Math.sqrt(best) };
}

export function prepWalls(walls) {
  return walls.map((p) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of p) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    return { p, x0, y0, x1, y1 };
  });
}

// Distance from a point to the nearest wall (negative when inside one).
export function wallDist(W, x, y, maxD = 200) {
  let best = maxD;
  for (const w of W) {
    if (x < w.x0 - best || x > w.x1 + best || y < w.y0 - best || y > w.y1 + best) continue;
    if (pointInPoly(x, y, w.p)) return -closestOnPoly(x, y, w.p).d;
    const c = closestOnPoly(x, y, w.p);
    if (c.d < best) best = c.d;
  }
  return best;
}

// Push a circle out of every wall it overlaps. Returns true if it moved.
export function pushOut(W, u, size) {
  let moved = false;
  for (const w of W) {
    if (u.x < w.x0 - u.r || u.x > w.x1 + u.r || u.y < w.y0 - u.r || u.y > w.y1 + u.r) continue;
    const inside = pointInPoly(u.x, u.y, w.p);
    const c = closestOnPoly(u.x, u.y, w.p);
    if (inside) {
      const dx = c.x - u.x, dy = c.y - u.y, d = Math.hypot(dx, dy) || 1;
      u.x = c.x + (dx / d) * (u.r + 1); u.y = c.y + (dy / d) * (u.r + 1); moved = true;
    } else if (c.d < u.r) {
      const dx = u.x - c.x, dy = u.y - c.y, d = c.d || 1;
      u.x = c.x + (dx / d) * (u.r + 0.5); u.y = c.y + (dy / d) * (u.r + 0.5); moved = true;
    }
  }
  const m = u.r + 2;
  if (u.x < m) { u.x = m; moved = true; } if (u.x > size - m) { u.x = size - m; moved = true; }
  if (u.y < m) { u.y = m; moved = true; } if (u.y > size - m) { u.y = size - m; moved = true; }
  return moved;
}

export class Nav {
  constructor(W, size, cell, inflate) {
    this.W = W; this.size = size; this.cell = cell; this.inflate = inflate;
    this.n = Math.ceil(size / cell);
    const n = this.n;
    this.block = new Uint8Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * cell, y = (j + 0.5) * cell;
      if (x < inflate || y < inflate || x > size - inflate || y > size - inflate || wallDist(W, x, y, inflate + 1) < inflate) this.block[j * n + i] = 1;
    }
    this.g = new Float32Array(n * n); this.from = new Int32Array(n * n); this.seen = new Uint32Array(n * n); this.stamp = 0;
    this.closed = new Uint32Array(n * n);
  }
  // Block the cells a structure covers, so paths go around it instead of into it.
  blockCircle(x, y, r) {
    const n = this.n, cell = this.cell, rr = r + this.inflate;
    const i0 = Math.max(0, Math.floor((x - rr) / cell)), i1 = Math.min(n - 1, Math.floor((x + rr) / cell));
    const j0 = Math.max(0, Math.floor((y - rr) / cell)), j1 = Math.min(n - 1, Math.floor((y + rr) / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (Math.hypot((i + 0.5) * cell - x, (j + 0.5) * cell - y) < rr) this.block[j * n + i] = 1;
    }
  }
  // Block free cells that cannot be reached from (x, y), e.g. pockets between walls.
  prune(x, y) {
    const n = this.n, seen = new Uint8Array(n * n);
    const s = this.cellOf(x, y), stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const c = stack.pop(), i = c % n, j = (c / n) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const a = i + di, b = j + dj;
        if ((!di && !dj) || a < 0 || b < 0 || a >= n || b >= n) continue;
        const k = b * n + a;
        if (seen[k] || this.block[k]) continue;
        seen[k] = 1; stack.push(k);
      }
    }
    let pruned = 0;
    for (let k = 0; k < n * n; k++) if (!this.block[k] && !seen[k]) { this.block[k] = 1; pruned++; }
    return pruned;
  }
  cellOf(x, y) {
    const n = this.n;
    const i = Math.max(0, Math.min(n - 1, Math.floor(x / this.cell))), j = Math.max(0, Math.min(n - 1, Math.floor(y / this.cell)));
    return j * n + i;
  }
  free(x, y) { return !this.block[this.cellOf(x, y)]; }
  nearestFree(x, y) {
    const n = this.n, c0 = this.cellOf(x, y);
    if (!this.block[c0]) return { x, y };
    const ci = c0 % n, cj = (c0 / n) | 0;
    for (let rad = 1; rad < 20; rad++) {
      let best = null, bd = Infinity;
      for (let dj = -rad; dj <= rad; dj++) for (let di = -rad; di <= rad; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== rad) continue;
        const i = ci + di, j = cj + dj;
        if (i < 0 || j < 0 || i >= n || j >= n || this.block[j * n + i]) continue;
        const px = (i + 0.5) * this.cell, py = (j + 0.5) * this.cell, d = (px - x) ** 2 + (py - y) ** 2;
        if (d < bd) { bd = d; best = { x: px, y: py }; }
      }
      if (best) return best;
    }
    return { x, y };
  }
  // True if the straight segment stays on walkable cells.
  clear(ax, ay, bx, by) {
    const d = Math.hypot(bx - ax, by - ay), steps = Math.ceil(d / (this.cell * 0.35));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      if (this.block[this.cellOf(ax + (bx - ax) * t, ay + (by - ay) * t)]) return false;
    }
    return true;
  }
  // A* from (ax,ay) to (bx,by). Returns a list of {x,y} waypoints (smoothed), excluding the start.
  path(ax, ay, bx, by) {
    if (this.clear(ax, ay, bx, by)) return [{ x: bx, y: by }];
    const n = this.n, cell = this.cell;
    let s = this.cellOf(ax, ay);
    if (this.block[s]) { const f = this.nearestFree(ax, ay); s = this.cellOf(f.x, f.y); }
    let goal = { x: bx, y: by };
    let g = this.cellOf(bx, by);
    if (this.block[g]) { goal = this.nearestFree(bx, by); g = this.cellOf(goal.x, goal.y); }
    const stamp = ++this.stamp;
    const G = this.g, F = this.from, seen = this.seen, closed = this.closed;
    const heap = [], fs = [];
    const gi = g % n, gj = (g / n) | 0;
    const h = (c) => { const di = Math.abs((c % n) - gi), dj = Math.abs(((c / n) | 0) - gj); return (di + dj + (1.4142 - 2) * Math.min(di, dj)); };
    const push = (c, f) => {
      heap.push(c); fs.push(f);
      let k = heap.length - 1;
      while (k > 0) { const p = (k - 1) >> 1; if (fs[p] <= fs[k]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; [fs[p], fs[k]] = [fs[k], fs[p]]; k = p; }
    };
    const pop = () => {
      const top = heap[0], lc = heap.pop(), lf = fs.pop();
      if (heap.length) {
        heap[0] = lc; fs[0] = lf; let k = 0;
        for (;;) {
          const l = 2 * k + 1, r = l + 1; let m = k;
          if (l < heap.length && fs[l] < fs[m]) m = l;
          if (r < heap.length && fs[r] < fs[m]) m = r;
          if (m === k) break;
          [heap[m], heap[k]] = [heap[k], heap[m]]; [fs[m], fs[k]] = [fs[k], fs[m]]; k = m;
        }
      }
      return top;
    };
    seen[s] = stamp; G[s] = 0; F[s] = -1; push(s, h(s));
    let found = false, iter = 0, bestC = s, bestH = h(s);
    while (heap.length && iter++ < 40000) {
      const c = pop();
      if (closed[c] === stamp) continue;
      closed[c] = stamp;
      if (c === g) { found = true; break; }
      const hc = h(c); if (hc < bestH) { bestH = hc; bestC = c; }
      const ci = c % n, cj = (c / n) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const i = ci + di, j = cj + dj;
        if (i < 0 || j < 0 || i >= n || j >= n) continue;
        const nc = j * n + i;
        if (this.block[nc]) continue;
        if (di && dj && (this.block[cj * n + i] || this.block[j * n + ci])) continue;
        const ng = G[c] + (di && dj ? 1.4142 : 1);
        if (seen[nc] !== stamp || ng < G[nc]) { seen[nc] = stamp; G[nc] = ng; F[nc] = c; push(nc, ng + h(nc)); }
      }
    }
    let end = found ? g : bestC;
    const cells = [];
    for (let c = end; c !== -1 && c !== s; c = F[c]) cells.push(c);
    cells.reverse();
    const pts = cells.map((c) => ({ x: ((c % n) + 0.5) * cell, y: (((c / n) | 0) + 0.5) * cell }));
    if (found) pts.push(goal); else if (!pts.length) return [];
    // String pulling.
    const out = []; let cx = ax, cy = ay, k = 0;
    while (k < pts.length) {
      let far = k;
      for (let m = pts.length - 1; m > k; m--) if (this.clear(cx, cy, pts[m].x, pts[m].y)) { far = m; break; }
      out.push(pts[far]); cx = pts[far].x; cy = pts[far].y; k = far + 1;
    }
    return out;
  }
}
