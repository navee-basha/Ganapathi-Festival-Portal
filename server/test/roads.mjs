// A small stand-in for the road-map service (OSRM), so tests do not need the internet. Roads are straight between the points.
import { createServer } from 'node:http';
export async function roads(port) {
  const s = createServer((req, res) => {
    const points = req.url.split('/driving/')[1].split('?')[0].split(';').map(p => p.split(',').map(Number));
    const legs = points.slice(1).map((p, i) => ({ steps: [{ name: `Test Road ${i + 1}`, distance: 100, geometry: { coordinates: [points[i], p] } }] }));
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ code: 'Ok', waypoints: points.map(location => ({ location })), routes: [{ geometry: { coordinates: points }, legs }] }));
  });
  await new Promise(done => s.listen(port, '127.0.0.1', done));
  return { url: `http://127.0.0.1:${s.address().port}`, close: () => s.close() };
}
