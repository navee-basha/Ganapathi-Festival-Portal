import { beforeAll, expect, test } from 'vitest';
import request from 'supertest';
import { detour } from '../src/lib/detour.js';
import { decodeDigipin, encodeDigipin } from '../src/lib/digipin.js';
import { Client, PDF, PNG, app, approveLetters, approved, form, officer, place, points, pool, prepare, sent, slot, stations, start as begin } from './help.js';
let o: Client, o2: Client, a: Client, b: Client, senior: Client, admin: Client;
beforeAll(async () => { await prepare(); await pool.query('UPDATE road_restrictions SET active=false'); o = await new Client().organiser('9000044441'); o2 = await new Client().organiser('9000044442'); a = await new Client().staff('OFF-A'); b = await new Client().staff('OFF-B'); senior = await new Client().staff('SEN-1'); admin = await new Client().staff('ADM-1'); });
const start: [number, number] = [place.lat, place.lng], ghat: [number, number] = [13.9272, 75.5801];
const box: [number, number][] = [[13.9275, 75.573], [13.9275, 75.575], [13.9297, 75.575], [13.9297, 75.573]];

test('DIGIPIN matches the published example and goes both ways', () => {
  expect(encodeDigipin(28.622788, 77.213033)).toBe('39J-49L-L8T4');
  const c = decodeDigipin('39J49LL8T4')!; expect(encodeDigipin(c.lat, c.lng)).toBe('39J-49L-L8T4'); expect(Math.abs(c.lat - 28.622788)).toBeLessThan(0.0001);
  expect(encodeDigipin(51, 0)).toBeNull(); expect(decodeDigipin('SMG-2027-0001')).toBeNull();
});
test('detour keeps both ends, goes around, and gives up when an end is closed', () => {
  const d = detour([start, ghat], [box])!; expect(d[0]).toEqual(start); expect(d.at(-1)).toEqual(ghat); expect(d.length).toBeGreaterThan(2);
  expect(detour([[13.928, 75.574], ghat], [box])).toBeNull();
  expect(detour([start, [13.9285, 75.574], ghat], [box])!.some(p => p[0] === 13.9285 && p[1] === 75.574)).toBe(false);
});
test('restriction: conflict is found, people are told, the detour is used, and it clears when turned off', async () => {
  const x = await approved(o, a), id = (await o.put(`/api/routes/for-application/${x.id}`, { path: [start, ghat], start_at: slot('15:00'), stops: [] }).expect(200)).body.id;
  await o.post(`/api/routes/${id}/submit`).expect(200);
  expect((await a.get(`/api/routes/${id}`)).body).toMatchObject({ conflicts: [], suggested_path: null, conflict_count: 0 });
  expect((await a.post(`/api/routes/${id}/detour`, { use: 'suggested' }).expect(409)).body.error.code).toBe('NO_DETOUR');
  const zone = { name: 'Test closed road', reason: 'Road work', area: box };
  await a.post('/api/restrictions', zone).expect(403); await o.post('/api/restrictions', zone).expect(403);
  expect((await senior.post('/api/restrictions', { ...zone, area: [box[0], box[2], box[1], box[3]] }).expect(400)).body.error.code).toBe('AREA_INVALID');
  const z = (await senior.post('/api/restrictions', zone).expect(201)).body; expect(z.routes).toBe(1);
  expect((await o.get('/api/notifications')).body.items[0].type).toBe('route_blocked'); expect((await a.get('/api/notifications')).body.items[0].type).toBe('route_blocked');
  const r = (await a.get(`/api/routes/${id}`)).body; expect(r.conflicts.map((c: any) => c.name)).toEqual(['Test closed road']); expect(r.suggested_path.length).toBeGreaterThan(2);
  expect((await a.get('/api/map/live')).body.restrictions).toHaveLength(1); expect((await a.get('/api/map/dashboard')).body.routes.blocked).toBe(1);
  await a.patch(`/api/restrictions/${z.id}`, { active: false }).expect(200); expect((await a.get(`/api/routes/${id}`)).body.conflicts).toEqual([]);
  expect((await a.patch(`/api/restrictions/${z.id}`, { active: true }).expect(200)).body.routes).toBe(1);
  await o.post(`/api/routes/${id}/detour`, { use: 'suggested' }).expect(409); await b.post(`/api/routes/${id}/detour`, { use: 'suggested' }).expect(404);
  await a.post(`/api/routes/${id}/detour`, { use: 'suggested' }).expect(200);
  const after = (await a.get(`/api/routes/${id}`)).body; expect(after.conflicts).toEqual([]); expect(after.path[0]).toEqual(start); expect(after.path.at(-1)).toEqual(ghat); expect(after.status).toBe('pending');
  await a.post(`/api/routes/${id}/decision`, { decision: 'approve' }).expect(200);
  await a.put(`/api/routes/${id}/alternative`, { path: [start, [13.934, 75.575], ghat], note: 'Wide road' }).expect(200); await a.post(`/api/routes/${id}/detour`, { use: 'alternative' }).expect(200);
  const alt = (await a.get(`/api/routes/${id}`)).body; expect(alt.path[1]).toEqual([13.934, 75.575]); expect(alt.alternative_path).toBeNull();
  expect(alt.progress_pct).toBe(0); await a.post(`/api/routes/${id}/progress`, { progress: 'moving', lat: 13.934, lng: 75.575 }).expect(200);
  const pct = (await a.get(`/api/routes/${id}`)).body.progress_pct; expect(pct).toBeGreaterThan(30); expect(pct).toBeLessThan(70);
  await a.post(`/api/routes/${id}/progress`, { progress: 'completed' }).expect(200); expect((await a.get(`/api/routes/${id}`)).body.progress_pct).toBe(100);
  await a.post(`/api/routes/${id}/detour`, { use: 'suggested' }).expect(409);
});
test('office letters: filled from the form, reviewed, sent again after a rejection, withdrawn after a change', async () => {
  const m = await officer('municipal'), id = await begin(o), url = `/api/applications/${id}`, letter = async () => (await o.get(url).expect(200)).body.letters.municipal;
  expect((await o.post(`${url}/letters/municipal`).expect(422)).body.error.fields).toHaveProperty('pandal_name');
  await o.patch(url, form({ pandal_name: 'Letter Pandal', loudspeaker: true, immersion: { point_id: points[1], at: slot('15:00') } })).expect(200);
  await o.file(`${url}/documents`, 'file', PDF, { kind: 'organiser_id' }, 'x.pdf').expect(201);
  for (const kind of ['land_permission', 'site_plan', 'electrical', 'fire', 'other']) await o.file(`${url}/documents`, 'file', PDF, { kind }, 'x.pdf').expect(400);
  await o2.post(`${url}/letters/municipal`).expect(404);
  // Many clicks make one letter
  const r = await Promise.all(Array.from({ length: 4 }, () => o.post(`${url}/letters/municipal`))); expect(r.map(x => x.status)).toEqual([200, 200, 200, 200]); expect(new Set(r.map(x => x.body.letter_no)).size).toBe(1);
  const first = await letter(); expect(first).toMatchObject({ status: 'pending', content: { pandal_name: 'Letter Pandal', organiser_name: o.user.name, ward_name: 'Durgigudi', address: 'Near Main Circle', start_date: '2027-09-04', expected_crowd: 400 } });
  expect((await m.get('/api/notifications')).body.items[0]).toMatchObject({ type: 'letter_new', params: { no: first.letter_no } });
  expect((await m.get('/api/letters?status=pending&q=Letter Pandal').expect(200)).body.items.map((x: any) => x.id)).toEqual([first.id]);
  expect((await o.post(`${url}/submit`).expect(422)).body.error.fields).toEqual({ municipal_letter: 'REQUIRED', electricity_letter: 'REQUIRED', fire_letter: 'REQUIRED' }); await o.post(`${url}/letters/police`).expect(404);
  // Only the municipal office can review, and it sees nothing of the police
  for (const p of [o, a]) { await p.get(`/api/letters/${first.id}`).expect(403); await p.post(`/api/letters/${first.id}/decision`, { decision: 'approve' }).expect(403); }
  await m.get('/api/applications').expect(403); await m.get(url).expect(403); await m.get('/api/complaints').expect(403);
  // The office adds a photo of the site before it decides
  const photo = `/api/letters/${first.id}/site-photo`; const mescom = await new Client().staff('ELE-1'); await m.get(photo).expect(404); await m.file(photo, 'photo', PDF, {}, 'a.pdf').expect(415); await m.post(photo).expect(400); await o.file(photo, 'photo', PNG).expect(403); await mescom.file(photo, 'photo', PNG).expect(404);
  await m.file(photo, 'photo', PNG).expect(201); expect((await m.get(photo).expect(200)).headers['content-type']).toContain('image/png'); await mescom.get(photo).expect(404); await o.get(photo).expect(403); expect((await m.get(`/api/letters/${first.id}`)).body.site_photo_by_name).toBe('Test MUN-1');
  const decide = `/api/letters/${first.id}/decision`; expect((await m.post(decide, { decision: 'reject' }).expect(400)).body.error.fields.remarks).toBe('REMARKS_REQUIRED');
  await m.post(decide, { decision: 'reject', remarks: 'Road is too narrow' }).expect(200); await m.post(decide, { decision: 'approve' }).expect(409);
  expect(await letter()).toMatchObject({ status: 'rejected', remarks: 'Road is too narrow' }); expect((await o.get('/api/notifications')).body.items[0]).toMatchObject({ type: 'municipal_letter_rejected', link: `/apply/documents?id=${id}&office=municipal` });
  await m.file(photo, 'photo', PNG).expect(409); // locked after the decision
  const board = (await m.get('/api/letters?status=rejected').expect(200)).body; expect(board.counts.rejected).toBe(1); expect(board.items[0]).toMatchObject({ id: first.id, remarks: 'Road is too narrow', content: { length_ft: 20 } });
  expect((await m.get('/api/letters/map').expect(200)).body.items.find((x: any) => x.id === first.id)).toMatchObject({ status: 'rejected', location: place }); await o.get('/api/letters/map').expect(403);
  // Each office only sees and decides its own letter
  await o.post(`${url}/letters/fire`).expect(200); const fire = await officer('fire'), power = await officer('electricity'), f = (await fire.get('/api/letters').expect(200)).body.items[0]; expect(f.letter_no).toMatch(/^FIR-2027-/);
  for (const p of [m, power]) { await p.get(`/api/letters/${f.id}`).expect(404); await p.post(`/api/letters/${f.id}/decision`, { decision: 'approve' }).expect(404); } expect((await power.get('/api/letters?q=Letter Pandal')).body.total).toBe(0);
  await approveLetters(o, id, ['municipal', 'fire']); expect((await o.post(`${url}/submit`).expect(422)).body.error.fields).toEqual({ electricity_letter: 'REQUIRED' });
  // Send again, get approval. Saving the same details keeps it, a real change withdraws it
  await approveLetters(o, id); const second = await letter(); expect(second.status).toBe('approved'); expect(second.letter_no).not.toBe(first.letter_no);
  await o.patch(url, form({ pandal_name: 'Letter Pandal', loudspeaker: true, immersion: { point_id: points[1], at: slot('15:00') } })).expect(200); expect((await letter()).status).toBe('approved');
  await o.patch(url, { address: 'Another street' }).expect(200); expect((await letter()).status).toBe('withdrawn'); await o.post(`${url}/submit`).expect(422);
  await approveLetters(o, id); expect((await letter()).content.address).toBe('Another street'); await o.post(`${url}/submit`).expect(200); await o.post(`${url}/letters/municipal`).expect(409);
  expect(Object.values((await a.get(url).expect(200)).body.letters).map((x: any) => x.status)).toEqual(['approved', 'approved', 'approved']);
});
test('overlap warning, tracking by DIGIPIN and the verification list', async () => {
  const at = { lat: 13.9391, lng: 75.5741 }, first = await sent(o, { location: at, immersion: { point_id: points[1], at: slot('16:00') } });
  expect((await a.get('/api/notifications')).body.items[0].type).toBe('application_submitted');
  await sent(o2, { location: { lat: 13.9394, lng: 75.5741 }, immersion: { point_id: points[1], at: slot('17:00') } });
  const n = (await a.get('/api/notifications')).body.items[0]; expect(n.type).toBe('application_overlap'); expect(n.params.other).toBe(first.no); expect(n.params.m).toBeGreaterThan(20); expect(n.params.m).toBeLessThan(50);
  const near = (await o.get(`/api/map/nearby?lat=${at.lat}&lng=${at.lng}&exclude=${first.id}`)).body; expect(near.overlaps).toEqual([]); expect(near.other_close).toBe(true); expect(near.digipin).toBe(encodeDigipin(at.lat, at.lng));
  // Someone else only learns that another pandal is close, never which one. Police see it.
  const url = `/api/map/nearby?lat=${at.lat}&lng=${at.lng}`, stranger = await new Client().organiser('9000077001'), other = (await stranger.get(url)).body;
  expect(other).toMatchObject({ pandals: [], overlaps: [], other_close: true }); expect(JSON.stringify(other)).not.toContain(first.no); expect((await stranger.get('/api/applications')).body.items).toEqual([]);
  expect((await a.get(url)).body.pandals.map((x: any) => x.id)).toContain(first.id);
  const t = await request(app).get('/api/applications/track').query({ no: near.digipin }).expect(200); expect(t.body.application_no).toBe(first.no); expect(t.text).not.toMatch(/lat|Test Organiser/);
  await request(app).get('/api/applications/track').query({ no: 'FFF-FFF-FFFF' }).expect(404);
  const has = async (q: string) => (await a.get(`/api/applications?status=pending&limit=100&${q}`).expect(200)).body.items.some((i: any) => i.id === first.id);
  expect(await has('verified=false')).toBe(true); await a.file(`/api/applications/${first.id}/verify`, 'photo', PNG, { ...at, source: 'gps' }).expect(201); expect(await has('verified=false')).toBe(false); expect(await has('verified=true')).toBe(true);
});
test('compliance follows the latest inspection', async () => {
  const x = await approved(o, a, { immersion: { point_id: points[2], at: slot('15:00') } }), row = async () => (await a.get('/api/inspections/compliance?limit=100').expect(200)).body.items.find((i: any) => i.application_id === x.id);
  expect((await row()).state).toBe('not_inspected'); await o.get('/api/inspections/compliance').expect(403);
  const id = (await a.post('/api/inspections', { application_id: x.id }).expect(201)).body.id, url = `/api/inspections/${id}`;
  await a.patch(url, { items: [{ key: 'mcb_earthing', ok: true }, { key: 'insulated_cables', ok: true }] }).expect(200); expect((await a.get(url)).body.score).toBe(25);
  await a.file(`${url}/photo`, 'photo', PNG, place).expect(201); await a.post(`${url}/result`, { result: 'changes', description: 'Fix extinguisher', deadline: new Date(Date.now() + 3600_000).toISOString() }).expect(200);
  expect(await row()).toMatchObject({ state: 'action_required', score: 25, repair: 'Fix extinguisher', overdue: false });
  await pool.query(`UPDATE corrective_actions SET deadline=now()-interval '1 hour' WHERE inspection_id=$1`, [id]); const all = (await a.get('/api/inspections/compliance')).body; expect(all.overdue).toBe(1); expect(all.items[0].application_id).toBe(x.id);
  expect(Object.values(all.totals).reduce((s: number, n: any) => s + n, 0)).toBe(all.total); expect((await b.get('/api/inspections/compliance')).body.total).toBe(0);
});
test('immersion load shows full times and only own names', async () => {
  const p = { name: 'Small Tank', name_kn: 'ಸಣ್ಣ ಕೆರೆ', lat: 13.92, lng: 75.55, capacity_per_slot: 1, slot_minutes: 60, open_time: '15:00', close_time: '20:00' }, id = (await senior.post('/api/immersion-points', p).expect(201)).body.id;
  const load = async (c: Client) => (await c.get('/api/immersion-points/load?date=2027-09-10').expect(200)).body.items.find((i: any) => i.id === id);
  expect((await load(a)).state).toBe('open'); await sent(o, { immersion: { point_id: id, at: slot('15:00') } });
  expect(await load(a)).toMatchObject({ state: 'busy', booked: 1, capacity: 5 }); expect((await load(a)).pandals).toHaveLength(1); expect((await load(b)).pandals).toHaveLength(0); expect((await load(b)).booked).toBe(1); await o.get('/api/immersion-points/load?date=2027-09-10').expect(403);
});
test('complaint priority is guessed and can be corrected; a unit can be sent to an incident', async () => {
  for (const [text, priority] of [['Road blocked, ambulance cannot pass', 'high'], ['ಬೆಂಕಿ ಹತ್ತಿದೆ', 'high'], ['Loud DJ music', 'medium'], ['Garbage left here', 'low']]) expect((await request(app).post('/api/complaints/suggest').send({ text })).body.priority).toBe(priority);
  await request(app).post('/api/complaints').send({ description: 'Loose electric wire', ward_no: 14 }).expect(201);
  const c = (await a.get('/api/complaints?priority=high').expect(200)).body.items[0]; expect(c.priority).toBe('high'); await a.patch(`/api/complaints/${c.id}`, { priority: 'low' }).expect(200); expect((await a.get(`/api/complaints/${c.id}`)).body).toMatchObject({ priority: 'low', status: 'new' });
  const id = (await a.post('/api/incidents', { kind: 'crowd', severity: 'high', title: 'Crowd', ...place, alert_station_ids: [stations[1]] }).expect(201)).body.id;
  await b.post(`/api/incidents/${id}/dispatch`, { unit: 'Unit 2' }).expect(403); await a.post(`/api/incidents/${id}/dispatch`, { unit: 'Unit 1' }).expect(200);
  const n = (await b.get('/api/incidents')).body.items.find((i: any) => i.id === id); expect(n.dispatched_unit).toBe('Unit 1'); expect(n.dispatched_at).toBeTruthy();
  await a.post(`/api/incidents/${id}/updates`, { note: 'Finished', close: true }).expect(200); await a.post(`/api/incidents/${id}/dispatch`, { unit: 'Unit 3' }).expect(409);
});
test('settings hold the overlap distance; dashboard is only for police', async () => {
  const s = (await admin.get('/api/admin/settings')).body; expect(s.overlap_warn_m).toBe(100); await admin.put('/api/admin/settings', { ...s, overlap_warn_m: 5 }).expect(400);
  await o.get('/api/map/dashboard').expect(403); const d = (await senior.get('/api/map/dashboard').expect(200)).body; expect(d.by_station).toHaveLength(5); expect((await a.get('/api/map/dashboard')).body.by_station).toHaveLength(1); expect(d.applications.total).toBe(d.by_station.reduce((n: number, x: any) => n + x.pandals, 0));
});
