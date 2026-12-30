import { createServer } from 'node:http';
import { beforeAll, expect, test } from 'vitest';
import request from 'supertest';
import { io } from 'socket.io-client';
import { config } from '../src/config.js';
import { roads } from './roads.mjs';
import { startLive } from '../src/lib/live.js';
import { Client, PNG, app, approved, place, points, pool, prepare, sent, slot, stations, verifyPlace } from './help.js';
let o: Client, o2: Client, a: Client, b: Client, senior: Client, admin: Client;
beforeAll(async () => { await prepare(); o = await new Client().organiser('9000033331'); o2 = await new Client().organiser('9000033332'); a = await new Client().staff('OFF-A'); b = await new Client().staff('OFF-B'); senior = await new Client().staff('SEN-1'); admin = await new Client().staff('ADM-1'); });
const soon = () => new Date(Date.now() + 86400_000).toISOString();
const ghat: [number, number] = [13.9272, 75.5801], start: [number, number] = [place.lat, place.lng];

test('route: draw, submit, change, approve, alternative and progress', async () => {
  const x = await approved(o, a);
  const body = { path: [start, [13.928, 75.574], ghat], start_at: slot('15:00'), stops: [{ name: 'Aarti halt', lat: 13.928, lng: 75.574, arrive_at: slot('16:00'), halt_minutes: 15 }] };
  await o2.put(`/api/routes/for-application/${x.id}`, body).expect(404);
  expect((await o.put(`/api/routes/for-application/${x.id}`, { ...body, path: [start, [13.95, 75.6]] }).expect(400)).body.error.code).toBe('ROUTE_ENDS');
  expect((await o.put(`/api/routes/for-application/${x.id}`, { ...body, start_at: slot('18:00') }).expect(400)).body.error.code).toBe('ROUTE_TIMES');
  const id = (await o.put(`/api/routes/for-application/${x.id}`, body).expect(200)).body.id;
  await a.get(`/api/routes/${id}`).expect(404);
  await o.post(`/api/routes/${id}/submit`).expect(200);
  await o.put(`/api/routes/for-application/${x.id}`, body).expect(409);
  await b.get(`/api/routes/${id}`).expect(404);
  expect((await a.get(`/api/routes/${id}`).expect(200)).body.busy_points.length).toBeGreaterThan(0);
  await a.post(`/api/routes/${id}/decision`, { decision: 'request_changes' }).expect(400);
  await a.post(`/api/routes/${id}/decision`, { decision: 'request_changes', remarks: 'Start earlier' }).expect(200);
  await o.put(`/api/routes/for-application/${x.id}`, { ...body, immersion: { point_id: points[0], at: slot('18:00') } }).expect(200);
  await o.post(`/api/routes/${id}/submit`).expect(200);
  await a.put(`/api/routes/${id}/alternative`, { path: [start, [13.931, 75.575], ghat], note: 'Use if it rains' }).expect(200);
  await a.post(`/api/routes/${id}/progress`, { progress: 'moving' }).expect(409);
  await a.post(`/api/routes/${id}/decision`, { decision: 'approve' }).expect(200);
  await a.post(`/api/routes/${id}/progress`, { progress: 'moving', lat: 13.929, lng: 75.57 }).expect(200);
  const live = (await a.get('/api/map/live')).body.processions.find((p: any) => p.id === id);
  expect(live.progress).toBe('moving'); expect(live.progress_location.lat).toBeCloseTo(13.929);
  expect((await b.get('/api/map/live')).body.processions).toHaveLength(0);
});
test('the organiser changes the immersion after sending: police are told and the route waits for them again', async () => {
  const x = await approved(o, a, { immersion: { point_id: points[0], at: slot('16:00', '09') } }), url = `/api/applications/${x.id}/immersion`, ghat14 = (await a.get('/api/immersion-points')).body.items.find((p: any) => p.id === points[0]).location;
  const rid = (await o.put(`/api/routes/for-application/${x.id}`, { path: [start, [ghat14.lat, ghat14.lng]], start_at: slot('14:00', '09'), stops: [{ name: 'Circle', lat: start[0], lng: start[1], arrive_at: slot('15:00', '09') }] }).expect(200)).body.id;
  await o.post(`/api/routes/${rid}/submit`).expect(200); await a.post(`/api/routes/${rid}/decision`, { decision: 'approve' }).expect(200);
  const to = { point_id: points[0], at: slot('17:00', '10') }, told = async (c: Client) => (await c.get('/api/notifications')).body.items.filter((n: any) => n.type === 'immersion_changed' && n.params.no === x.no);
  await o2.post(url, to).expect(404); await a.post(url, to).expect(403); await o.post(url, { ...to, at: slot('17:07', '10') }).expect(400); await o.post(url, { ...to, at: '2027-12-01T17:00:00+05:30' }).expect(400); expect(await told(a)).toHaveLength(0);
  expect((await o.post(url, to).expect(200)).body.changed).toBe(true); expect((await o.post(url, to).expect(200)).body.changed).toBe(false); // sent twice, told once
  const n = await told(a); expect(n).toHaveLength(1); expect(n[0]).toMatchObject({ link: `/police/applications/${x.id}`, params: { old: '09-09-2027 16:00', new: '10-09-2027 17:00' } }); expect(await told(b)).toHaveLength(0);
  expect(new Date((await a.get(`/api/applications/${x.id}`)).body.immersion_at).getTime()).toBe(new Date(to.at).getTime()); expect((await a.get(`/api/applications/${x.id}`)).body.status).toBe('approved');
  const r = (await a.get(`/api/routes/${rid}`).expect(200)).body; expect(r.status).toBe('pending'); expect([r.start_at, r.stops[0].arrive_at].map(t => new Date(t).getTime())).toEqual([slot('15:00', '10'), slot('16:00', '10')].map(t => new Date(t).getTime()));
  await o.post(url, { point_id: points[1], at: slot('16:00', '09') }).expect(200); expect((await o.get(`/api/routes/${rid}`)).body.status).toBe('draft'); // another place needs another road
  await pool.query(`UPDATE procession_routes SET progress='moving' WHERE id=$1`, [rid]); expect((await o.post(url, to).expect(409)).body.error.code).toBe('ROUTE_STARTED');
});
test('a route cannot be approved before the pandal', async () => {
  const x = await sent(o, { immersion: { point_id: points[0], at: slot('19:00') } });
  expect((await o.put(`/api/routes/for-application/${x.id}`, { path: [start, ghat], start_at: slot('15:00'), stops: [] }).expect(409)).body.error.code).toBe('PANDAL_NOT_APPROVED');
});
test('police see the possible roads and approve the pandal together with one', async () => {
  const stub = await roads(0); config.ROUTING_URL = stub.url;
  try {
    const x = await sent(o, { immersion: { point_id: points[1], at: slot('19:00') } }), at = `/api/routes/choices/${x.id}`, decide = `/api/applications/${x.id}/decision`;
    await o.get(at).expect(403); await b.get(at).expect(404);
    const list = (await a.get(at).expect(200)).body.options; expect(list.length).toBeGreaterThan(2);
    const route = { key: list[1].key, start_at: slot('17:00') }, status = async () => (await a.get(`/api/applications/${x.id}`)).body;
    // Before the approval a route cannot be saved, and a refused decision leaves nothing behind
    expect((await a.post(at, route).expect(409)).body.error.code).toBe('PANDAL_NOT_APPROVED');
    expect((await a.post(decide, { decision: 'approve', route }).expect(409)).body.error.code).toBe('LOCATION_NOT_VERIFIED');
    await verifyPlace(a, x.id).expect(201);
    await a.post(decide, { decision: 'reject', remarks: 'Too close', route }).expect(400); await b.post(decide, { decision: 'approve', route }).expect(404);
    expect((await a.post(decide, { decision: 'approve', route: { ...route, key: 'made-up' } }).expect(409)).body.error.code).toBe('ROUTE_OPTIONS_CHANGED');
    expect((await a.post(decide, { decision: 'approve', route: { ...route, start_at: slot('20:00') } }).expect(400)).body.error.code).toBe('ROUTE_TIMES');
    expect(await status()).toMatchObject({ status: 'pending', permit_id: null, route: null });
    const out = (await a.post(decide, { decision: 'approve', route }).expect(200)).body; expect(out.status).toBe('approved'); expect(out.permit_id).toBeTruthy();
    expect((await o.get(`/api/routes/${out.route_id}`).expect(200)).body).toMatchObject({ status: 'approved', path: list[1].path });
    expect((await o.get('/api/notifications')).body.items.slice(0, 2).map((n: any) => n.type).sort()).toEqual(['application_approved', 'route_chosen']);
  } finally { stub.close(); }
});
test('police or admin choose one of several possible roads', async () => {
  const stub = await roads(0); config.ROUTING_URL = stub.url;
  try {
    const x = await approved(o, a, { immersion: { point_id: points[0], at: slot('20:00') } }), at = `/api/routes/choices/${x.id}`;
    for (const who of [o, o2]) await who.get(at).expect(403);
    await b.get(at).expect(404); await b.post(at, { key: 'x', start_at: slot('18:00') }).expect(404);
    expect((await a.get('/api/routes/choices?limit=100').expect(200)).body.items.map((r: any) => r.application_id)).toContain(x.id);
    expect((await b.get('/api/routes/choices?limit=100').expect(200)).body.items.map((r: any) => r.application_id)).not.toContain(x.id);
    const list = (await a.get(at).expect(200)).body; expect(list.organiser_id).toBeUndefined(); expect(list.options.length).toBeGreaterThan(2);
    for (const p of list.options) { expect(p.path[0]).toEqual(start); expect(p.path.at(-1)[0]).toBeCloseTo(list.immersion_location.lat, 5); expect(p.chosen).toBe(false); }
    expect(new Set(list.options.map((p: any) => p.key)).size).toBe(list.options.length);
    expect((await a.post(at, { key: 'made-up', start_at: slot('18:00') }).expect(409)).body.error.code).toBe('ROUTE_OPTIONS_CHANGED');
    expect((await a.post(at, { key: list.options[1].key, start_at: slot('21:00') }).expect(400)).body.error.code).toBe('ROUTE_TIMES');
    const id = (await a.post(at, { key: list.options[1].key, start_at: slot('18:00'), note: 'Wide road' }).expect(200)).body.route_id;
    expect((await o.get(`/api/routes/${id}`).expect(200)).body).toMatchObject({ status: 'approved', remarks: 'Wide road', path: list.options[1].path });
    expect((await o.get('/api/notifications')).body.items[0]).toMatchObject({ type: 'route_chosen', link: `/organiser/route?application=${x.id}` });
    expect((await a.get(at)).body.options.map((p: any) => p.chosen)).toEqual(list.options.map((_: any, i: number) => i === 1));
    // Clicking again changes nothing and sends no second notice
    const told = async () => (await o.get('/api/notifications?limit=50')).body.items.filter((n: any) => n.type === 'route_chosen').length, before = await told();
    expect((await a.post(at, { key: list.options[1].key, start_at: slot('18:00') }).expect(200)).body.route_id).toBe(id); expect(await told()).toBe(before);
    // The admin may change it until the procession starts
    expect((await admin.post(at, { key: list.options[0].key, start_at: slot('17:30') }).expect(200)).body.route_id).toBe(id);
    expect((await a.get('/api/notifications')).body.items[0].type).toBe('route_chosen');
    await a.post(`/api/routes/${id}/progress`, { progress: 'moving' }).expect(200);
    expect((await admin.post(at, { key: list.options[1].key, start_at: slot('17:30') }).expect(409)).body.error.code).toBe('ROUTE_STARTED');
  } finally { stub.close(); }
  // Service not answering: a clear message, and it works again later
  config.ROUTING_URL = 'http://127.0.0.1:9'; const y = await approved(o, a, { location: { lat: 13.931, lng: 75.569 }, immersion: { point_id: points[0], at: slot('16:00') } });
  expect((await a.get(`/api/routes/choices/${y.id}`).expect(503)).body.error.code).toBe('ROUTES_UNAVAILABLE');
});
test('immersion points: only senior officers, never below bookings', async () => {
  const p = { name: 'New Tank', name_kn: 'ಹೊಸ ಕೆರೆ', lat: 13.92, lng: 75.55, capacity_per_slot: 1, slot_minutes: 60, open_time: '15:00', close_time: '18:00' };
  await a.post('/api/immersion-points', p).expect(403);
  const id = (await senior.post('/api/immersion-points', p).expect(201)).body.id;
  await sent(o, { immersion: { point_id: id, at: slot('15:00') } });
  expect((await request(app).get(`/api/immersion-points/${id}/slots?date=2027-09-10`)).body.items.map((s: any) => s.booked)).toEqual([1, 0, 0]);
  await senior.put(`/api/immersion-points/${id}`, { ...p, active: false }).expect(409);
  await senior.put(`/api/immersion-points/${id}`, { ...p, capacity_per_slot: 5 }).expect(200);
});
test('inspection: position needed, photo optional, repair proof, final decision', async () => {
  const x = await approved(o, a, { immersion: { point_id: points[1], at: slot('15:00') } });
  const id = (await a.post('/api/inspections', { application_id: x.id }).expect(201)).body.id, url = `/api/inspections/${id}`;
  await o.get(url).expect(404); await b.get(url).expect(404);
  expect((await a.post(`${url}/result`, { result: 'pass' }).expect(409)).body.error.code).toBe('INSPECTION_POSITION_REQUIRED');
  // Only the position is needed. A photo can be added later, and saving again without one keeps it.
  await a.post(`${url}/photo`, {}).expect(400); await a.post(`${url}/photo`, place).expect(201); expect((await a.get(url)).body).toMatchObject({ has_photo: false, location: place }); await a.get(`/api/documents/evidence/inspection/${id}`).expect(404);
  await a.file(`${url}/photo`, 'photo', PNG, place).expect(201); await a.post(`${url}/photo`, place).expect(201); expect((await a.get(url)).body.has_photo).toBe(true);
  expect((await a.post(`${url}/result`, { result: 'pass' }).expect(409)).body.error.code).toBe('INSPECTION_ITEMS_OPEN');
  await a.post(`${url}/result`, { result: 'changes', description: 'Fix extinguisher', deadline: '2020-01-01T00:00:00Z' }).expect(400);
  await a.post(`${url}/result`, { result: 'changes', description: 'Fix extinguisher', deadline: soon() }).expect(200);
  await a.post(`${url}/final`, { decision: 'accept' }).expect(409);
  await o2.file(`${url}/proof`, 'photo', PNG).expect(404);
  await o.file(`${url}/proof`, 'photo', PNG, { note: 'Fixed' }).expect(201);
  await a.post(`${url}/final`, { decision: 'return', note: 'Not clear', deadline: soon() }).expect(200);
  await o.file(`${url}/proof`, 'photo', PNG).expect(201);
  await a.post(`${url}/final`, { decision: 'accept' }).expect(200);
  const d = (await o.get(url).expect(200)).body; expect(d.status).toBe('passed'); expect(d.actions.map((c: any) => c.status)).toEqual(['returned', 'accepted']);
});
test('complaint: report, route to nearest station, assign, close, track privately', async () => {
  const bare = await request(app).post('/api/complaints').send({ description: 'Loud speaker near temple' }).expect(400);
  expect(bare.body.error.fields.location).toBe('REQUIRED');
  const r = (await request(app).post('/api/complaints').field({ description: 'Loose electric wire near stage', lat: '13.9311', lng: '75.5663', mobile: '9876543210' }).attach('photo', PNG, 'a.png').expect(201)).body;
  const c = (await a.get('/api/complaints')).body.items.find((i: any) => i.complaint_no === r.complaint_no);
  expect([c.category, c.station_id, c.has_photo]).toEqual(['electrical', stations[0], true]);
  await b.get(`/api/complaints/${c.id}`).expect(404); await b.get(`/api/documents/evidence/complaint/${c.id}`).expect(404); await o.get(`/api/documents/evidence/complaint/${c.id}`).expect(403);
  await a.patch(`/api/complaints/${c.id}`, { assigned_to: b.user.id }).expect(400);
  await a.patch(`/api/complaints/${c.id}`, { assigned_to: a.user.id, category: 'noise' }).expect(200);
  await a.patch(`/api/complaints/${c.id}`, { message: 'PRIVATE police note' }).expect(200);
  await a.patch(`/api/complaints/${c.id}`, { status: 'closed' }).expect(400);
  await a.patch(`/api/complaints/${c.id}`, { status: 'closed', message: 'Wire made safe' }).expect(200);
  await a.patch(`/api/complaints/${c.id}`, { message: 'late' }).expect(409);
  await request(app).post('/api/complaints/track').send({ no: r.complaint_no, code: 'WRONGCODE1' }).expect(404);
  const t = await request(app).post('/api/complaints/track').send({ no: r.complaint_no, code: r.tracking_code.toLowerCase() }).expect(200);
  expect(t.body.status).toBe('closed'); expect(t.text).toContain('Wire made safe'); expect(t.text).not.toMatch(/PRIVATE|9876543210|Test OFF|photo/);
});
test('keyword suggestion works in English and Kannada', async () => {
  for (const [text, category] of [['DJ music is loud', 'noise'], ['ವಿದ್ಯುತ್ ತಂತಿ ಬಿದ್ದಿದೆ', 'electrical'], ['road is blocked', 'traffic'], ['hello', 'other']]) expect((await request(app).post('/api/complaints/suggest').send({ text })).body.category).toBe(category);
});
test('live connection: login needed, alerts reach only the chosen stations, logout disconnects', async () => {
  const server = createServer(app); const live = startLive(server); await new Promise<void>(r => server.listen(0, r));
  const url = `http://localhost:${(server.address() as any).port}`;
  const cookie = async (id: string) => { const r = await request(app).post('/api/auth/staff/login').send({ staffId: id, password: 'correct horse battery' }); return { c: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken }; };
  const open = (c?: string) => io(url, { transports: ['websocket'], reconnection: false, extraHeaders: c ? { Cookie: c } : {} });
  const none = open(); expect(await new Promise(r => none.on('connect_error', e => r(e.message)))).toBe('LOGIN_REQUIRED');
  const [ca, cb] = [await cookie('OFF-A'), await cookie('OFF-B')], sa = open(ca.c), sb = open(cb.c), seen: string[] = [];
  await Promise.all([sa, sb].map(s => new Promise<void>(r => s.on('connect', () => r()))));
  sb.on('notification', n => seen.push('b:' + n.type)); const got = new Promise<any>(r => sa.on('notification', r));
  await senior.post('/api/incidents', { kind: 'fire', severity: 'high', title: 'Small fire', ...place, station_id: stations[2], alert_station_ids: [stations[0]] }).expect(201);
  expect((await got).type).toBe('incident_alert'); await new Promise(r => setTimeout(r, 200)); expect(seen).toEqual([]);
  const gone = new Promise(r => sa.on('disconnect', r));
  await request(app).post('/api/auth/logout').set('Cookie', ca.c).set('X-CSRF-Token', ca.csrf).expect(200); await gone;
  sb.close(); await live.close();
});
test('incidents: update and close with station limits', async () => {
  const id = (await a.post('/api/incidents', { kind: 'medical', severity: 'low', title: 'First aid', ...place, alert_station_ids: [stations[1]] }).expect(201)).body.id;
  await b.post(`/api/incidents/${id}/updates`, { note: 'We can help' }).expect(200); await b.post(`/api/incidents/${id}/updates`, { note: 'Close', close: true }).expect(403);
  await a.post(`/api/incidents/${id}/updates`, { note: 'Finished', close: true }).expect(200); await a.post(`/api/incidents/${id}/updates`, { note: 'More' }).expect(409);
});
test('nearby uses the distance set by the administrator', async () => {
  const near = async () => (await o.get(`/api/map/nearby?lat=${place.lat}&lng=${place.lng}`).expect(200)).body;
  const first = await near(); expect(first.radius_m).toBe(500); expect(first.places.length).toBeGreaterThan(1); expect(first.places.every((p: any) => p.distance_m <= 500)).toBe(true);
  const s = (await admin.get('/api/admin/settings')).body;
  await admin.put('/api/admin/settings', { ...s, nearby_radius_m: 100 }).expect(200); expect((await near()).places.length).toBeLessThan(first.places.length);
  await admin.put('/api/admin/settings', { ...s, density_medium_from: 5 }).expect(400); await admin.put('/api/admin/settings', s).expect(200);
});
test('reports match the database; officers need permission; downloads are real files', async () => {
  const before = (await senior.get('/api/reports/summary').expect(200)).body.totals;
  await sent(o2, { immersion: { point_id: points[1], at: slot('17:00') } });
  const r = (await senior.get('/api/reports/summary')).body; expect(r.totals.applications.total).toBe(before.applications.total + 1);
  expect(r.by_pandal).toHaveLength(r.totals.applications.total); expect(r.by_station.reduce((n: number, s: any) => n + s.pandals, 0)).toBe(r.totals.applications.total);
  await a.get('/api/reports/summary').expect(403);
  const s = (await admin.get('/api/admin/settings')).body; await admin.put('/api/admin/settings', { ...s, officer_permissions: { ...s.officer_permissions, view_reports: true, manage_incidents: false } }).expect(200);
  expect((await a.get('/api/reports/summary').expect(200)).body.by_station).toHaveLength(1); await a.get(`/api/reports/summary?station=${stations[1]}`).expect(403); await a.get('/api/incidents').expect(403);
  const bin = (u: string) => senior.get(u).buffer(true).parse((x, cb) => { const c: Buffer[] = []; x.on('data', d => c.push(d)); x.on('end', () => cb(null, Buffer.concat(c))); }).expect(200);
  expect((await bin('/api/reports/export.pdf')).body.subarray(0, 4).toString()).toBe('%PDF'); expect((await bin('/api/reports/export.xlsx')).body.subarray(0, 2).toString()).toBe('PK');
});
test('administration: create, move, disable and reset staff', async () => {
  const u = (await admin.post('/api/admin/users', { name: 'New Officer', role: 'officer', station_id: stations[0], staff_id: 'NEW-1' }).expect(201)).body;
  await admin.post('/api/admin/users', { name: 'Copy', role: 'senior', staff_id: 'new-1' }).expect(409); await admin.post('/api/admin/users', { name: 'No Station', role: 'officer', staff_id: 'NEW-2' }).expect(400);
  const c = await new Client().staff('NEW-1', u.password); await c.get('/api/applications').expect(200);
  await admin.put(`/api/admin/users/${u.id}`, { name: 'New Officer', role: 'officer', station_id: stations[1], active: true }).expect(200); await c.get('/api/applications').expect(401);
  const pw = (await admin.post(`/api/admin/users/${u.id}/reset-password`).expect(200)).body.password; await new Client().post('/api/auth/staff/login', { staffId: 'NEW-1', password: u.password }).expect(401); await new Client().staff('NEW-1', pw);
  await admin.patch(`/api/admin/users/${u.id}/active`, { active: false }).expect(200); await new Client().post('/api/auth/staff/login', { staffId: 'NEW-1', password: pw }).expect(401);
  await admin.patch(`/api/admin/users/${admin.user.id}/active`, { active: false }).expect(409);
  expect((await admin.get('/api/admin/audit')).body.items.length).toBeGreaterThan(3); expect(JSON.stringify((await admin.get('/api/admin/audit?limit=100')).body)).not.toContain(pw);
});
test('OpenAPI lists all groups', async () => {
  const d = (await request(app).get('/api/docs/openapi.json').expect(200)).body;
  for (const g of ['auth', 'applications', 'documents', 'permits', 'verify', 'routes', 'immersion-points', 'inspections', 'complaints', 'incidents', 'notifications', 'map', 'reports', 'admin']) expect(Object.keys(d.paths).some(p => p.startsWith(`/api/${g}`))).toBe(true);
  await request(app).get('/api/docs').expect(200); await request(app).get('/api/docs/ui/swagger-ui-bundle.js').expect(200); await request(app).get('/api/unknown').expect(404);
});

test('public login: own reports only, and organisers have none', async () => {
  const org = await new Client().organiser('9333300009', 'Asha'), me = await new Client().organiser('9333300001', 'Asha Public', 'public'), other = await new Client().organiser('9333300002', 'Other', 'public');
  expect(org.user.role).toBe('organiser'); expect(me.user).toMatchObject({ role: 'public', name: 'Asha Public' }); expect(me.user.id).not.toBe(org.user.id);
  expect((await new Client().organiser('9333300001', 'Ignored', 'public')).user.id).toBe(me.user.id);
  await new Client().post('/api/auth/otp/request', { name: 'Bad', mobile: '9333300003', consent: true, role: 'admin' }).expect(400);
  const r = (await me.post('/api/complaints', { description: 'Garbage beside the pandal', lat: 13.9311, lng: 75.5663 }).expect(201)).body;
  const mine = (await me.get('/api/complaints/mine').expect(200)).body; expect(mine.total).toBe(1); expect(mine.items[0]).toMatchObject({ complaint_no: r.complaint_no, status: 'new' }); expect(mine.items[0].updates).toHaveLength(1);
  expect((await other.get('/api/complaints/mine').expect(200)).body.total).toBe(0); await org.get('/api/complaints/mine').expect(403); await new Client().get('/api/complaints/mine').expect(401);
  for (const u of ['/api/complaints', '/api/map/live', '/api/admin/users', '/api/letters', `/api/complaints/${mine.items[0].id}`]) await me.get(u).expect(403);
  const police = await new Client().staff('SEN-1'); expect((await police.get(`/api/complaints/${mine.items[0].id}`).expect(200)).body).toMatchObject({ reporter_name: 'Asha Public', mobile: '9333300001' });
  await police.patch(`/api/complaints/${mine.items[0].id}`, { message: 'PRIVATE note' }).expect(200); expect(JSON.stringify((await me.get('/api/complaints/mine')).body)).not.toContain('PRIVATE');
});
