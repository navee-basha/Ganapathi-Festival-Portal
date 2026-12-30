import { hash } from '@node-rs/argon2';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { migrate, one, pool, tx } from '../src/db.js';
import { seedReference } from '../src/seed.js';

export const app = createApp();
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
export const PDF = Buffer.from('%PDF-1.4\n%sample');
export const PASSWORD = 'correct horse battery';
export let stations: number[] = [], points: number[] = [];

export async function prepare() {
  await migrate();
  const h = await hash(PASSWORD);
  await tx(async db => {
    const r = await seedReference(db); stations = r.stationIds; points = r.pointIds;
    for (const [role, id, st] of [['officer', 'OFF-A', 0], ['officer', 'OFF-B', 1], ['senior', 'SEN-1', null], ['admin', 'ADM-1', null], ['municipal', 'MUN-1', null], ['electricity', 'ELE-1', null], ['fire', 'FIR-1', null]] as const)
      await db.query('INSERT INTO users(role,name,staff_id,password_hash,station_id) VALUES ($1,$2,$3,$4,$5)', [role, `Test ${id}`, id, h, st === null ? null : stations[st]]);
  });
}
export class Client {
  agent = request.agent(app); csrf = ''; user: any;
  private go(m: 'get' | 'post' | 'put' | 'patch' | 'delete', url: string) { return this.agent[m](url).set('X-CSRF-Token', this.csrf); }
  get(url: string) { return this.go('get', url); }
  post(url: string, body: any = {}) { return this.go('post', url).send(body); }
  put(url: string, body: any) { return this.go('put', url).send(body); }
  patch(url: string, body: any) { return this.go('patch', url).send(body); }
  delete(url: string) { return this.go('delete', url); }
  file(url: string, field: string, data: Buffer, fields: Record<string, any> = {}, name = 'photo.png') {
    const r = this.go('post', url).attach(field, data, name);
    for (const [k, v] of Object.entries(fields)) r.field(k, String(v));
    return r;
  }
  async organiser(mobile: string, name = 'Test Organiser', role?: 'public') {
    const a = await this.post('/api/auth/otp/request', { name, mobile, consent: true, role }).expect(200);
    const b = await this.post('/api/auth/otp/verify', { mobile, code: a.body.demoCode }).expect(200);
    this.csrf = b.body.csrfToken; this.user = b.body.user; return this;
  }
  async staff(staffId: string, password = PASSWORD) {
    const r = await this.post('/api/auth/staff/login', { staffId, password }).expect(200);
    this.csrf = r.body.csrfToken; this.user = r.body.user; return this;
  }
}
export const place = { lat: 13.9299, lng: 75.5681 };
export const slot = (time = '17:00', day = '10') => `2027-09-${day}T${time}:00+05:30`;
export const form = (over: any = {}) => ({ samiti_name: 'Test Samiti', pandal_name: 'Test Pandal', ward_no: 14, address: 'Near Main Circle', length_ft: 20, width_ft: 16, idol_height_ft: 6, start_date: '2027-09-04', end_date: '2027-09-10', open_time: '06:00', close_time: '22:00', expected_crowd: 400, open_space_sqm: 200, location: place, immersion: { point_id: points[0], at: slot() }, ...over });
export const offices = { municipal: 'MUN-1', electricity: 'ELE-1', fire: 'FIR-1' } as const;
const staff: Partial<Record<keyof typeof offices, Promise<Client>>> = {};
export const officer = (k: keyof typeof offices) => staff[k] ??= new Client().staff(offices[k]);
/** Sends the letters and approves each one as its own office. */
export async function approveLetters(o: Client, id: number, only = Object.keys(offices) as (keyof typeof offices)[]) {
  for (const k of only) await o.post(`/api/applications/${id}/letters/${k}`).expect(200);
  const letters = (await o.get(`/api/applications/${id}`).expect(200)).body.letters;
  for (const k of only) if (letters[k].status === 'pending') await (await officer(k)).post(`/api/letters/${letters[k].id}/decision`, { decision: 'approve' }).expect(200);
}
/** Each person has one application. Tests that use the same person again first hand the older ones to someone else. */
export async function start(o: Client) {
  await pool.query(`INSERT INTO users(role,name,mobile) VALUES ('organiser','Older Records','9000099999') ON CONFLICT DO NOTHING`);
  await pool.query(`UPDATE applications SET organiser_id=(SELECT id FROM users WHERE mobile='9000099999') WHERE organiser_id=$1`, [o.user.id]);
  return (await o.post('/api/applications').expect(201)).body.id as number;
}
export async function draft(o: Client, over: any = {}) {
  const id = await start(o);
  await o.patch(`/api/applications/${id}`, form(over)).expect(200);
  await o.file(`/api/applications/${id}/documents`, 'file', PDF, { kind: 'organiser_id' }, 'x.pdf').expect(201);
  await approveLetters(o, id);
  return id as number;
}
export async function sent(o: Client, over: any = {}) { const id = await draft(o, over); const r = await o.post(`/api/applications/${id}/submit`).expect(200); return { id, no: r.body.application_no as string }; }
export const verifyPlace = (p: Client, id: number) => p.file(`/api/applications/${id}/verify`, 'photo', PNG, { ...place, source: 'gps', accuracy: 5 });
export async function approved(o: Client, p: Client, over: any = {}) { const a = await sent(o, over); await verifyPlace(p, a.id).expect(201); const r = await p.post(`/api/applications/${a.id}/decision`, { decision: 'approve' }).expect(200); return { ...a, permit: r.body.permit_id as number }; }
export { one, pool };
