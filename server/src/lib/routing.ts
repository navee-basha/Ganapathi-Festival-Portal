/** Finds several possible roads from a pandal to an immersion place. Only the two positions are sent to the road-map service. */
import { config } from '../config.js';
import { ApiError } from './errors.js';

type P = [number, number]; // [lat, lng]
export interface Option { key: string; path: P[]; length_m: number; roads: string[] }
const MAX = 5, KEEP_MS = 3600_000;

const metres = (a: P, b: P) => Math.hypot((a[0] - b[0]) * 110_574, (a[1] - b[1]) * 111_320 * Math.cos(a[0] * Math.PI / 180));
const lengthOf = (p: P[]) => p.slice(1).reduce((n, x, i) => n + metres(p[i], x), 0);
/** Points about every 20 m along a line. */
function sample(p: P[]): P[] {
  const out: P[] = [p[0]];
  for (let i = 1; i < p.length; i++) { const n = Math.max(1, Math.ceil(metres(p[i - 1], p[i]) / 20)); for (let k = 1; k <= n; k++) out.push([p[i - 1][0] + (p[i][0] - p[i - 1][0]) * k / n, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * k / n]); }
  return out;
}
const close = (a: P, list: P[], m: number) => list.some(b => metres(a, b) <= m);
/** How much of line a runs along line b, from 0 to 1. */
const shared = (a: P[], b: P[]) => { const s = sample(a), t = sample(b); return s.filter(x => close(x, t, 30)).length / s.length; };
/** True when a line uses the same road twice. */
function doubles(p: P[]) { const s = sample(p), gap = 8; let n = 0; s.forEach((x, i) => { if (i > gap && close(x, s.slice(0, i - gap), 12)) n++; }); return n / s.length > 0.08; }
/** Removes the part where a line goes into a side road only to touch the point in the middle and comes back. */
function trim(p: P[], via: P): P[] {
  let at = 0; p.forEach((x, i) => { if (metres(x, via) < metres(p[at], via)) at = i; });
  let a = at, b = at;
  while (a > 0 && b < p.length - 1 && metres(p[a - 1], p[b + 1]) < 5) { a--; b++; }
  return [...p.slice(0, a + 1), ...p.slice(b + 1)];
}

let last: Promise<unknown> = Promise.resolve();
/** One request at a time. The free public server allows one each second. */
function ask(points: P[], alternatives: boolean): Promise<any | null> {
  const run = async () => {
    const url = `${config.ROUTING_URL}/route/v1/driving/${points.map(p => `${p[1].toFixed(6)},${p[0].toFixed(6)}`).join(';')}?alternatives=${alternatives ? 3 : 'false'}&overview=full&geometries=geojson&steps=true`;
    try { const r = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'procession-route-finder' } }); const d: any = await r.json(); return d?.code === 'Ok' && Array.isArray(d.routes) ? d : null; }
    catch { return null; }
    finally { if (config.ROUTING_URL.includes('router.project-osrm.org')) await new Promise(r => setTimeout(r, 1000)); }
  };
  const next = last.then(run); last = next; return next;
}
const flip = (c: [number, number]): P => [Number(c[1].toFixed(6)), Number(c[0].toFixed(6))];

async function find(from: P, to: P): Promise<Option[]> {
  const found: { path: P[]; roads: string[]; length: number }[] = [];
  const add = (route: any, via?: P) => {
    let road: P[] = route.geometry.coordinates.map(flip);
    if (via) road = trim(road, via);
    const path = [from, ...road, to].filter((p, i, all) => !i || metres(p, all[i - 1]) > 0.5), length = lengthOf(path);
    if (path.length < 2) return;
    const best = Math.min(...found.map(f => f.length));
    // Leaves out long ways round, roads used twice, and lines that are almost the same as one already found.
    if (found.length && (length > best * 2 + 300 || (via && doubles(road)) || found.some(f => shared(path, f.path) > 0.8))) return;
    const names = new Map<string, number>();
    for (const s of route.legs.flatMap((l: any) => l.steps)) { const g: any[] = s.geometry?.coordinates ?? [], mid = g[Math.floor(g.length / 2)]; if (s.name && mid && close(flip(mid), road, 15)) names.set(s.name, (names.get(s.name) ?? 0) + s.distance); }
    found.push({ path, length, roads: [...names].sort((a, b) => b[1] - a[1]).slice(0, 3).map(n => n[0]) });
  };
  const direct = await ask([from, to], true);
  if (!direct) throw new ApiError(503, 'ROUTES_UNAVAILABLE');
  direct.routes.forEach((r: any) => add(r));
  // The service often gives only one way, so also ask for ways through points on both sides of the straight line.
  const far = metres(from, to), ky = 110_574, kx = 111_320 * Math.cos(from[0] * Math.PI / 180), dx = (to[1] - from[1]) * kx, dy = (to[0] - from[0]) * ky;
  for (const side of far < 50 ? [] : [0.25, -0.25, 0.5, -0.5]) {
    if (found.length >= MAX) break;
    const off = Math.sign(side) * Math.min(1500, Math.max(200, Math.abs(side) * far)), via: P = [(from[0] + to[0]) / 2 + (dx / far) * off / ky, (from[1] + to[1]) / 2 - (dy / far) * off / kx];
    const d = await ask([from, via, to], false);
    if (d?.routes[0]) add(d.routes[0], flip(d.waypoints[1].location));
  }
  return found.sort((a, b) => a.length - b.length).slice(0, MAX).map(f => ({ key: f.path.map(p => p.join()).join(';'), path: f.path, length_m: Math.round(f.length), roads: f.roads }))
    .map(o => ({ ...o, key: hash(o.key) }));
}
const hash = (s: string) => { let h = 5381n; for (const c of s) h = (h * 33n + BigInt(c.charCodeAt(0))) & 0xffffffffffffn; return h.toString(16); };

const cache = new Map<string, { at: number; list: Promise<Option[]> }>();
export function routeOptions(from: P, to: P): Promise<Option[]> {
  const key = [...from, ...to].join(), old = cache.get(key);
  if (old && Date.now() - old.at < KEEP_MS) return old.list;
  const list = find(from, to); cache.set(key, { at: Date.now(), list });
  list.catch(() => cache.delete(key));
  if (cache.size > 200) cache.delete(cache.keys().next().value!);
  return list;
}
