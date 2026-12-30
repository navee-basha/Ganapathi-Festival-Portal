/** Suggests a way around closed areas. It uses straight lines, so an officer must compare it with the real roads. */
type P = [number, number]; // [lat, lng]
type M = { x: number; y: number };
const GAP = 40; // metres kept between the new line and a closed area

const cross = (a: M, b: M, c: M) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const between = (a: M, b: M, p: M) => Math.min(a.x, b.x) <= p.x && p.x <= Math.max(a.x, b.x) && Math.min(a.y, b.y) <= p.y && p.y <= Math.max(a.y, b.y);
function meet(a: M, b: M, c: M, d: M) {
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  if (d1 * d2 < 0 && d3 * d4 < 0) return true;
  return (d1 === 0 && between(c, d, a)) || (d2 === 0 && between(c, d, b)) || (d3 === 0 && between(a, b, c)) || (d4 === 0 && between(a, b, d));
}
function inside(p: M, ring: M[]) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if ((ring[i].y > p.y) !== (ring[j].y > p.y) && p.x < (ring[j].x - ring[i].x) * (p.y - ring[i].y) / (ring[j].y - ring[i].y) + ring[i].x) hit = !hit;
  return hit;
}
const blocked = (a: M, b: M, rings: M[][]) => rings.some(r => inside(a, r) || inside(b, r) || r.some((p, i) => meet(a, b, p, r[(i + 1) % r.length])));
function hull(points: M[]) {
  const s = [...points].sort((a, b) => a.x - b.x || a.y - b.y), half = (list: M[]) => { const h: M[] = []; for (const p of list) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
  return [...half(s), ...half(s.reverse())];
}
/** Shortest line from a to b through the corners, without touching a closed area. */
function shortest(a: M, b: M, corners: M[], rings: M[][]): M[] | null {
  const nodes = [a, b, ...corners], cost = nodes.map(() => Infinity), from = nodes.map(() => -1), done = nodes.map(() => false); cost[0] = 0;
  for (;;) {
    let n = -1; for (let i = 0; i < nodes.length; i++) if (!done[i] && cost[i] < Infinity && (n < 0 || cost[i] < cost[n])) n = i;
    if (n < 0) return null;
    if (n === 1) { const way: M[] = []; for (let i = 1; i >= 0; i = from[i]) way.unshift(nodes[i]); return way; }
    done[n] = true;
    for (let i = 0; i < nodes.length; i++) { const c = cost[n] + Math.hypot(nodes[i].x - nodes[n].x, nodes[i].y - nodes[n].y); if (!done[i] && c < cost[i] && !blocked(nodes[n], nodes[i], rings)) { cost[i] = c; from[i] = n; } }
  }
}
/** Returns a new line with the same start and end, or null when there is no way around (for example, the pandal is inside a closed area). */
export function detour(path: P[], areas: P[][]): P[] | null {
  const [lat0, lng0] = path[0], kx = 111_320 * Math.cos(lat0 * Math.PI / 180), ky = 110_574;
  const to = ([lat, lng]: P): M => ({ x: (lng - lng0) * kx, y: (lat - lat0) * ky }), back = (m: M): P => [Number((lat0 + m.y / ky).toFixed(6)), Number((lng0 + m.x / kx).toFixed(6))];
  const rings = areas.map(r => r.map(to)), line = path.map(to), first = line[0], last = line[line.length - 1];
  if (rings.some(r => inside(first, r) || inside(last, r))) return null;
  const corners = rings.flatMap(r => { const h = hull(r), c = { x: h.reduce((s, p) => s + p.x, 0) / h.length, y: h.reduce((s, p) => s + p.y, 0) / h.length }; return h.map(p => { const d = Math.hypot(p.x - c.x, p.y - c.y) || 1; return { x: p.x + GAP * (p.x - c.x) / d, y: p.y + GAP * (p.y - c.y) / d }; }); }).filter(p => !rings.some(r => inside(p, r)));
  const keep = line.map((m, i) => ({ m, i })).filter(({ m }) => !rings.some(r => inside(m, r))), result: P[] = [path[0]];
  for (let k = 1; k < keep.length; k++) {
    const way = shortest(keep[k - 1].m, keep[k].m, corners, rings);
    if (!way) return null;
    for (const m of way.slice(1, -1)) result.push(back(m));
    result.push(path[keep[k].i]);
  }
  return result;
}
