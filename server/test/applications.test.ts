import { beforeAll, expect, test } from 'vitest';
import request from 'supertest';
import { Client, PDF, PNG, app, approveLetters, approved, draft, one, place, points, pool, prepare, sent, slot, start, verifyPlace } from './help.js';
let o1: Client, o2: Client, a: Client, b: Client, senior: Client, admin: Client;
beforeAll(async () => { await prepare(); o1 = await new Client().organiser('9000022221'); o2 = await new Client().organiser('9000022222'); a = await new Client().staff('OFF-A'); b = await new Client().staff('OFF-B'); senior = await new Client().staff('SEN-1'); admin = await new Client().staff('ADM-1'); });

test('sending an incomplete draft lists what is missing', async () => {
  const id = (await o1.post('/api/applications')).body.id;
  const r = await o1.post(`/api/applications/${id}/submit`).expect(422);
  expect(Object.keys(r.body.error.fields)).toEqual(expect.arrayContaining(['pandal_name', 'location', 'organiser_id', 'municipal_letter', 'electricity_letter', 'fire_letter', 'immersion_at']));
});
test('approval is blocked until the place is verified; then permit, QR, PDF and cancel work', async () => {
  const { id, no } = await sent(o1); expect(no).toMatch(/^SMG-2027-\d{4}$/);
  await o1.patch(`/api/applications/${id}`, { address: 'Somewhere else' }).expect(409);
  expect((await a.post(`/api/applications/${id}/decision`, { decision: 'approve' }).expect(409)).body.error.code).toBe('LOCATION_NOT_VERIFIED');
  await a.file(`/api/applications/${id}/verify`, 'photo', PDF, { lat: 1, lng: 1, source: 'gps' }).expect(415);
  // The photo is optional, the position is not
  await a.post(`/api/applications/${id}/verify`, { source: 'gps' }).expect(400);
  const seen = (await a.post(`/api/applications/${id}/verify`, { ...place, source: 'gps' }).expect(201)).body; await a.get(`/api/documents/evidence/verification/${seen.id}`).expect(404);
  expect((await a.get(`/api/applications/${id}`)).body.verifications.find((x: any) => !x.cancelled_at)).toMatchObject({ id: seen.id, has_photo: false });
  const permit = (await a.post(`/api/applications/${id}/decision`, { decision: 'approve' }).expect(200)).body.permit_id;
  const p = (await o1.get(`/api/permits/${permit}`).expect(200)).body, token = p.url.split('/verify/')[1];
  expect(token.length).toBeGreaterThan(40); expect(p.qr).toMatch(/^data:image\/png/);
  const v = (await request(app).get(`/api/verify/${token}`).expect(200)).body;
  expect(v.state).toBe('valid');
  expect(Object.keys(v.permit).sort()).toEqual(['address', 'close_time', 'open_time', 'pandal_name', 'permit_no', 'valid_from', 'valid_to', 'ward_name', 'ward_name_kn', 'ward_no']);
  expect((await request(app).get('/api/verify/unknown')).body.state).toBe('not_found');
  const pdf = await o1.get(`/api/permits/${permit}/pdf`).buffer(true).parse((r, cb) => { const c: Buffer[] = []; r.on('data', d => c.push(d)); r.on('end', () => cb(null, Buffer.concat(c))); }).expect(200);
  expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
  expect((await o1.get('/api/notifications')).body.items[0].type).toBe('application_approved');
  await a.post(`/api/permits/${permit}/cancel`, { reason: 'Unsafe' }).expect(403);
  await senior.post(`/api/permits/${permit}/cancel`, { reason: '' }).expect(400);
  await senior.post(`/api/permits/${permit}/cancel`, { reason: 'Unsafe' }).expect(200);
  expect((await request(app).get(`/api/verify/${token}`)).body.state).toBe('cancelled');
});
test('expired permits show as expired', async () => {
  const x = await approved(o1, a, { immersion: { point_id: points[0], at: slot('15:00') } });
  await pool.query(`UPDATE permits SET valid_from='2020-01-01', valid_to='2020-01-02' WHERE id=$1`, [x.permit]);
  const no = (await o1.get(`/api/permits/${x.permit}`)).body.permit_no;
  expect((await request(app).get('/api/permits/check').query({ no })).body.state).toBe('expired');
});
test('changes and rejection need remarks; moving or resending cancels verification', async () => {
  const { id } = await sent(o1, { immersion: { point_id: points[0], at: slot('18:00') } });
  await verifyPlace(a, id).expect(201);
  for (const decision of ['reject', 'request_changes']) expect((await a.post(`/api/applications/${id}/decision`, { decision }).expect(400)).body.error.fields.remarks).toBe('REMARKS_REQUIRED');
  await a.post(`/api/applications/${id}/decision`, { decision: 'request_changes', remarks: 'Move it' }).expect(200);
  await o1.patch(`/api/applications/${id}`, { location: { lat: 13.931, lng: 75.569 } }).expect(200);
  expect((await o1.get(`/api/applications/${id}`)).body.verifications[0].cancel_reason).toBe('location_changed');
  expect((await o1.post(`/api/applications/${id}/submit`).expect(422)).body.error.fields).toEqual({ municipal_letter: 'REQUIRED', electricity_letter: 'REQUIRED', fire_letter: 'REQUIRED' }); await approveLetters(o1, id); // the place changed
  await o1.post(`/api/applications/${id}/submit`).expect(200);
  await verifyPlace(a, id).expect(201);
  await a.post(`/api/applications/${id}/decision`, { decision: 'request_changes', remarks: 'Again' }).expect(200);
  await o1.post(`/api/applications/${id}/submit`).expect(200);
  expect((await a.post(`/api/applications/${id}/decision`, { decision: 'approve' }).expect(409)).body.error.code).toBe('LOCATION_NOT_VERIFIED');
  await a.post(`/api/applications/${id}/decision`, { decision: 'reject', remarks: 'No space' }).expect(200);
  await o1.patch(`/api/applications/${id}`, { address: 'New address' }).expect(409);
  const log = (await a.get(`/api/applications/${id}`)).body.history.map((h: any) => h.action);
  expect(log).toEqual(expect.arrayContaining(['submitted', 'location_verified', 'changes_needed', 'verification_cancelled', 'rejected']));
});
test('people cannot open records or pages that are not theirs', async () => {
  const { id } = await sent(o1, { immersion: { point_id: points[0], at: slot('19:00') } });
  const doc = (await o1.get(`/api/applications/${id}`)).body.documents[0].id;
  await o2.get(`/api/applications/${id}`).expect(404); await o2.patch(`/api/applications/${id}`, { address: 'Hacked address' }).expect(404); await o2.get(`/api/documents/${doc}`).expect(404);
  await b.get(`/api/applications/${id}`).expect(404); await b.get(`/api/documents/${doc}`).expect(404); await verifyPlace(b, id).expect(404);
  await a.get(`/api/documents/${doc}`).expect(200); await senior.get(`/api/applications/${id}`).expect(200);
  for (const u of ['/api/map/live', '/api/complaints', '/api/incidents', '/api/reports/summary', '/api/admin/users']) { await o1.get(u).expect(403); await request(app).get(u).expect(401); }
  await o1.post(`/api/applications/${id}/decision`, { decision: 'approve' }).expect(403);
  await admin.post(`/api/applications/${id}/decision`, { decision: 'approve' }).expect(403); await admin.get(`/api/applications/${id}`).expect(403);
  await a.get('/api/admin/users').expect(403); await senior.get('/api/admin/settings').expect(403);
  expect((await o2.get('/api/applications')).body.total).toBe(0);
});
test('uploads: real type is checked, size is limited', async () => {
  const id = await draft(o2);
  const up = (d: Buffer, n: string) => o2.file(`/api/applications/${id}/documents`, 'file', d, { kind: 'organiser_id' }, n);
  await up(Buffer.from('<html>evil</html>'), 'photo.png').expect(415);
  await up(Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]), 'big.png').expect(413);
  const ok = await up(PNG, '../../evil.exe').expect(201);
  expect(ok.body.mime).toBe('image/png');
  expect((await one(pool, 'SELECT storage_key FROM application_documents WHERE id=$1', [ok.body.id]))!.storage_key).toMatch(/^[a-f0-9-]{36}\.png$/);
});
test('zero or negative space, bad dates and unknown wards are rejected', async () => {
  const id = await start(o2);
  for (const bad of [{ open_space_sqm: 0 }, { open_space_sqm: -5 }, { ward_no: 999 }, { start_date: '2027-09-10', end_date: '2027-09-05' }, { end_date: '2028-01-01' }, { location: { lat: 200, lng: 1 } }]) await o2.patch(`/api/applications/${id}`, bad).expect(400);
  for (const [crowd, level] of [[199, 'low'], [200, 'medium'], [399, 'medium'], [400, 'high']]) expect((await request(app).get('/api/map/crowd-estimate').query({ crowd, space: 100 })).body.level).toBe(level);
  await request(app).get('/api/map/crowd-estimate').query({ crowd: 10, space: 0 }).expect(400);
});
test('numbers stay unique and slots never go over capacity when people send together', async () => {
  const at = slot('16:00', '09'), team = await Promise.all(Array.from({ length: 6 }, (_, i) => new Client().organiser(`900002230${i}`)));
  const ids = await Promise.all(team.map(t => draft(t, { immersion: { point_id: points[2], at } }))); // capacity 2
  const r = await Promise.all(team.map((t, i) => t.post(`/api/applications/${ids[i]}/submit`)));
  expect(r.filter(x => x.status === 200)).toHaveLength(2); expect(r.filter(x => x.body.error?.code === 'SLOT_FULL')).toHaveLength(4);
  const more = await Promise.all(team.map(async (t, i) => { if (r[i].status === 200) return r[i]; await t.patch(`/api/applications/${ids[i]}`, { immersion: { point_id: points[0], at: slot('16:00', '09') } }).expect(200); return t.post(`/api/applications/${ids[i]}/submit`).expect(200); }));
  expect(new Set(more.map(x => x.body.application_no)).size).toBe(6);
});
test('sending the same application many times sends it once', async () => {
  const o = await new Client().organiser('9000022240');
  const starts = await Promise.all(Array.from({ length: 5 }, () => o.post('/api/applications'))); expect(new Set(starts.map(x => x.body.id)).size).toBe(1);
  const id = await draft(o, { immersion: { point_id: points[0], at: slot('18:00', '08') } });
  const r = await Promise.all(Array.from({ length: 5 }, () => o.post(`/api/applications/${id}/submit`))); expect(r.map(x => x.status)).toEqual([200, 200, 200, 200, 200]);
  const again = await o.post(`/api/applications/${id}/submit`).expect(200); expect(new Set([...r, again].map(x => x.body.application_no)).size).toBe(1);
  expect((await one(pool, 'SELECT count(*)::int AS n FROM applications WHERE organiser_id=$1', [o.user.id]))!.n).toBe(1);
  expect((await one(pool, `SELECT count(*)::int AS n FROM audit_logs WHERE entity='application' AND entity_id=$1 AND action='submitted'`, [id]))!.n).toBe(1);
  expect((await one(pool, `SELECT max(n)::int AS n FROM (SELECT count(*) AS n FROM notifications WHERE link=$1 GROUP BY user_id) x`, [`/police/applications/${id}`]))!.n).toBe(1);
});
test('two officers deciding together create one permit', async () => {
  const { id } = await sent(o1, { immersion: { point_id: points[1], at: slot('15:00', '09') } }); await verifyPlace(a, id).expect(201);
  const r = await Promise.all([a, senior, a].map(p => p.post(`/api/applications/${id}/decision`, { decision: 'approve' })));
  expect(r.map(x => x.status).sort()).toEqual([200, 409, 409]);
});
test('public tracking shows no names, numbers or police notes', async () => {
  const { id, no } = await sent(o1, { immersion: { point_id: points[1], at: slot('16:00', '09') } });
  await a.post(`/api/applications/${id}/decision`, { decision: 'request_changes', remarks: 'SECRET NOTE' }).expect(200);
  const r = await request(app).get('/api/applications/track').query({ no }).expect(200);
  expect(r.body.status).toBe('changes_needed'); expect(r.text).not.toMatch(/SECRET|Organiser|90000|Samiti/);
});
test('history cannot be changed', async () => { await expect(pool.query('DELETE FROM audit_logs')).rejects.toThrow(/append-only/); await expect(pool.query(`UPDATE audit_logs SET action='x'`)).rejects.toThrow(/append-only/); });

test('a person from the public can do everything an organiser can, with their own records only', async () => {
  const me = await new Client().organiser('9333311111', 'Public Applicant', 'public');
  const mine = await sent(me, { pandal_name: 'Public Pandal' }); expect(mine.no).toMatch(/^SMG-/);
  expect((await me.get('/api/applications').expect(200)).body.items.map((x: any) => x.id)).toEqual([mine.id]); expect((await me.get(`/api/applications/${mine.id}`).expect(200)).body.letters.fire.status).toBe('approved');
  for (const u of ['/api/routes', '/api/inspections', '/api/permits', '/api/restrictions', '/api/map/busy-points']) await me.get(u).expect(200);
  for (const p of [o2, o1]) { expect((await p.get('/api/applications')).body.items.some((x: any) => x.id === mine.id)).toBe(false); await p.get(`/api/applications/${mine.id}`).expect(404); }
  const theirs = await start(o1); await me.get(`/api/applications/${theirs}`).expect(404); await me.patch(`/api/applications/${theirs}`, { step: 1 }).expect(404);
  await me.post(`/api/applications/${mine.id}/decision`, { decision: 'approve' }).expect(403); await me.get('/api/reports/summary').expect(403);
});
test('one person has one application, and drafts from before the rule cannot be sent beside it', async () => {
  const o = await new Client().organiser('9333322221'), { id } = await sent(o, { immersion: { point_id: points[0], at: slot('20:00', '09') } });
  const again = async () => (await o.post('/api/applications').expect(409)).body.error.code;
  expect(await again()).toBe('ONE_APPLICATION');
  await a.post(`/api/applications/${id}/decision`, { decision: 'request_changes', remarks: 'Move it' }).expect(200); expect(await again()).toBe('ONE_APPLICATION');
  const old = (await one(pool, `INSERT INTO applications(organiser_id, festival_year) VALUES ($1,2027) RETURNING id`, [o.user.id]))!.id;
  for (const url of ['submit', 'letters/fire']) expect((await o.post(`/api/applications/${old}/${url}`).expect(409)).body.error.code).toBe('ONE_APPLICATION');
  await o.post(`/api/applications/${id}/submit`).expect(200); // the one they have can still be corrected and sent again
  // A saved draft also counts, and requests at the same time do not get around it
  const p = await new Client().organiser('9333322222'), first = (await p.post('/api/applications').expect(201)).body.id; await p.patch(`/api/applications/${first}`, { pandal_name: 'Only One' }).expect(200);
  expect((await Promise.all([1, 2, 3].map(() => p.post('/api/applications')))).map(r => r.status)).toEqual([409, 409, 409]); expect((await p.get('/api/applications')).body.total).toBe(1);
});
test('police keep the pandal size or ask for another one', async () => {
  const { id } = await sent(o2), decide = `/api/applications/${id}/decision`, size = { length_ft: 18, width_ft: 14 };
  await a.post(decide, { decision: 'approve', size }).expect(400); await a.post(decide, { decision: 'request_changes', size: { length_ft: 0, width_ft: 14 } }).expect(400);
  expect((await a.post(decide, { decision: 'request_changes', size: { length_ft: 20, width_ft: 16 } }).expect(400)).body.error.code).toBe('SIZE_SAME');
  await a.post(decide, { decision: 'request_changes', size }).expect(200); // no remarks needed
  const mine = async () => (await o2.get(`/api/applications/${id}`)).body;
  expect(await mine()).toMatchObject({ status: 'changes_needed', length_ft: 20, asked_length_ft: 18, asked_width_ft: 14 }); expect((await o2.get('/api/notifications')).body.items[0]).toMatchObject({ type: 'size_asked', params: { length: 18, width: 14 } });
  await o2.post(`/api/applications/${id}/immersion`, { point_id: points[0], at: slot('18:00') }).expect(409); // the form is open, so it is changed there
  await o2.patch(`/api/applications/${id}`, size).expect(200); await o2.post(`/api/applications/${id}/submit`).expect(422); // the offices approved the old size
  await approveLetters(o2, id); await o2.post(`/api/applications/${id}/submit`).expect(200); expect(await mine()).toMatchObject({ status: 'pending', length_ft: 18, width_ft: 14, asked_length_ft: null });
  // The size is fine: approve as before
  await verifyPlace(a, id).expect(201); await a.post(decide, { decision: 'approve' }).expect(200); expect(await mine()).toMatchObject({ status: 'approved', length_ft: 18, width_ft: 14 });
});
