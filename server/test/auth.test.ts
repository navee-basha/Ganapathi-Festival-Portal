import { beforeAll, expect, test } from 'vitest';
import request from 'supertest';
import { Client, PASSWORD, app, one, pool, prepare } from './help.js';
beforeAll(prepare);
const ask = (mobile: string) => new Client().post('/api/auth/otp/request', { name: 'New Person', mobile, consent: true });

test('organiser needs name, valid mobile and consent', async () => {
  const c = new Client();
  expect((await c.post('/api/auth/otp/request', { name: 'A B', mobile: '12345', consent: true })).body.error.fields.mobile).toBe('MOBILE');
  await c.post('/api/auth/otp/request', { name: 'A B', mobile: '9000011111', consent: false }).expect(400);
});
test('a new number creates an account and a known number logs in', async () => {
  const a = await new Client().organiser('+91 90000 11112'), b = await new Client().organiser('9000011112', 'Other Name');
  expect(b.user.id).toBe(a.user.id); expect(b.user.name).toBe('Test Organiser'); expect(a.user.role).toBe('organiser');
});
test('a number registers only once, as organiser or as public', async () => {
  const mine = await new Client().organiser('9000011119', 'Public Person', 'public');
  const c = new Client(), code = (await c.post('/api/auth/otp/request', { name: 'Same Number', mobile: '9000011119', consent: true, role: 'organiser' }).expect(200)).body.demoCode;
  expect((await c.post('/api/auth/otp/verify', { mobile: '9000011119', code }).expect(409)).body.error.code).toBe('REGISTERED_PUBLIC');
  expect((await new Client().organiser('9000011119', 'Public Person', 'public')).user.id).toBe(mine.user.id);
  expect((await one(pool, `SELECT count(*)::int AS n FROM users WHERE mobile='9000011119'`))!.n).toBe(1);
});
test('code is stored hashed and works once', async () => {
  const code = (await ask('9000011113')).body.demoCode;
  expect((await one(pool, `SELECT code_hash FROM otp_codes WHERE mobile='9000011113'`))!.code_hash).not.toContain(code);
  await new Client().post('/api/auth/otp/verify', { mobile: '9000011113', code }).expect(200);
  expect((await new Client().post('/api/auth/otp/verify', { mobile: '9000011113', code }).expect(401)).body.error.code).toBe('CODE_EXPIRED');
});
test('five wrong attempts, even in parallel, block the correct code', async () => {
  const code = (await ask('9000011114')).body.demoCode, wrong = code === '000000' ? '111111' : '000000';
  const r = await Promise.all(Array.from({ length: 8 }, () => new Client().post('/api/auth/otp/verify', { mobile: '9000011114', code: wrong })));
  expect(r.filter(x => x.body.error.code === 'CODE_WRONG')).toHaveLength(5);
  await new Client().post('/api/auth/otp/verify', { mobile: '9000011114', code }).expect(401);
});
test('code expires after 5 minutes', async () => {
  const code = (await ask('9000011115')).body.demoCode;
  const r = await one(pool, `SELECT extract(epoch FROM expires_at-created_at)::int AS s FROM otp_codes WHERE mobile='9000011115'`);
  expect(r!.s).toBe(300);
  await pool.query(`UPDATE otp_codes SET expires_at=now()-interval '1 second' WHERE mobile='9000011115'`);
  await new Client().post('/api/auth/otp/verify', { mobile: '9000011115', code }).expect(401);
});
test('staff login: Argon2 hash, same answer for wrong ID and wrong password', async () => {
  expect((await one(pool, `SELECT password_hash FROM users WHERE staff_id='OFF-A'`))!.password_hash).toMatch(/^\$argon2id/);
  const a = await new Client().post('/api/auth/staff/login', { staffId: 'OFF-A', password: 'no' }), b = await new Client().post('/api/auth/staff/login', { staffId: 'NOBODY', password: 'no' });
  expect([a.status, a.body]).toEqual([b.status, b.body]); expect(a.status).toBe(401);
  expect((await new Client().staff('off-a')).user.role).toBe('officer');
});
test('cookie is HttpOnly and SameSite; logout ends the session on the server', async () => {
  const r = await request(app).post('/api/auth/staff/login').send({ staffId: 'SEN-1', password: PASSWORD });
  const cookie = r.headers['set-cookie'][0];
  expect(cookie).toMatch(/HttpOnly/); expect(cookie).toMatch(/SameSite=Lax/);
  const raw = cookie.split(';')[0];
  await request(app).get('/api/applications').set('Cookie', raw).expect(200);
  await request(app).post('/api/auth/logout').set('Cookie', raw).set('X-CSRF-Token', r.body.csrfToken).expect(200);
  await request(app).get('/api/applications').set('Cookie', raw).expect(401);
});
test('the tour is remembered for one login ID only, on every device', async () => {
  const c = await new Client().organiser('9000011177'), other = await new Client().organiser('9000011178'); expect(c.user.tourDone).toBe(false);
  await c.post('/api/auth/tour-done').expect(200); await c.post('/api/auth/tour-done').expect(200); expect((await c.get('/api/auth/me')).body.user.tourDone).toBe(true);
  expect((await new Client().organiser('9000011177')).user.tourDone).toBe(true); expect((await other.get('/api/auth/me')).body.user.tourDone).toBe(false); await new Client().post('/api/auth/tour-done').expect(401);
});
test('changes need the CSRF token and a known origin', async () => {
  const c = await new Client().organiser('9000011116'); const good = c.csrf;
  c.csrf = 'wrong'; expect((await c.post('/api/applications').expect(403)).body.error.code).toBe('CSRF');
  c.csrf = good; expect((await c.post('/api/applications').set('Origin', 'https://evil.example').expect(403)).body.error.code).toBe('BAD_ORIGIN');
});
test('codes for one number are limited', async () => {
  for (let i = 0; i < 5; i++) await ask('9000011117').expect(200);
  await ask('9000011117').expect(429);
});
test('repeated wrong staff passwords are limited', async () => {
  let last = 0; for (let i = 0; i < 11; i++) last = (await new Client().post('/api/auth/staff/login', { staffId: 'OFF-B', password: 'x' })).status;
  expect(last).toBe(429);
});
