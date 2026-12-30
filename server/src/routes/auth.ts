import { randomInt } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import { audit, one, pool, tx } from '../db.js';
import { api, mobile, text } from '../lib/api.js';
import { COOKIE, hmac, publicUser, safeEqual, sessionUser, startSession } from '../lib/auth.js';
import { ApiError } from '../lib/errors.js';
import { endSessionSockets } from '../lib/live.js';
import { getSms } from '../lib/sms.js';

export const { router, add } = api('/api/auth');
const TAG = 'Login';
const OTP_MINUTES = 5, OTP_ATTEMPTS = 5;
const handler = (_req: any, _res: any, next: any) => next(new ApiError(429, 'TOO_MANY_REQUESTS'));
const ipLimit = rateLimit({ windowMs: 15 * 60_000, limit: config.AUTH_RATE_MAX, standardHeaders: 'draft-8', legacyHeaders: false, handler });
const staffLimit = rateLimit({
  windowMs: 15 * 60_000, limit: 10, standardHeaders: false, legacyHeaders: false, handler, skipSuccessfulRequests: true,
  keyGenerator: req => `${ipKeyGenerator(req.ip ?? '')}|${String(req.body?.staffId ?? '').trim().toUpperCase().slice(0, 40)}`,
});
// Used when the staff ID does not exist, so both cases take the same time.
const dummyHash = hash('no such person');

add('get', '/me', { tag: TAG, summary: 'Who is logged in. Also returns the CSRF token.' }, async ({ req }) => {
  const u = await sessionUser(req.headers.cookie);
  return { user: u ? publicUser(u) : null, csrfToken: u?.csrf_token ?? null, demoMode: config.DEMO_MODE };
});

add('post', '/otp/request', {
  tag: TAG, summary: 'Organiser or public: ask for a 6-digit code', limit: ipLimit,
  body: z.object({ name: text(80, 2), mobile, consent: z.literal(true), role: z.enum(['organiser', 'public']).default('organiser') }),
}, async ({ body }) => {
  const sms = getSms();
  const recent = await one(pool, `SELECT count(*)::int AS n FROM otp_codes WHERE mobile=$1 AND created_at > now() - interval '15 minutes'`, [body.mobile]);
  if (recent!.n >= 5) throw new ApiError(429, 'TOO_MANY_REQUESTS');
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await tx(async db => {
    await db.query('UPDATE otp_codes SET used_at=now() WHERE mobile=$1 AND used_at IS NULL', [body.mobile]);
    await db.query(`INSERT INTO otp_codes(mobile, name, code_hash, expires_at, role) VALUES ($1,$2,$3, now() + make_interval(mins => $4),$5)`, [body.mobile, body.name, hmac(`${body.mobile}:${code}`), OTP_MINUTES, body.role]);
  });
  await sms.sendCode(body.mobile, code);
  return { expiresInSeconds: OTP_MINUTES * 60, ...(config.DEMO_MODE ? { demoCode: code } : {}) };
});

add('post', '/otp/verify', {
  tag: TAG, summary: 'Organiser or public: log in with the code. A new number creates an account of the kind the code was asked for.', limit: ipLimit,
  body: z.object({ mobile, code: z.string().regex(/^\d{6}$/) }),
}, async ({ body, res }) => {
  // Counting the attempt first means parallel guesses cannot pass the limit.
  const otp = await one(pool, `UPDATE otp_codes SET attempts = attempts + 1 WHERE id = (SELECT id FROM otp_codes WHERE mobile=$1 ORDER BY id DESC LIMIT 1)
    AND used_at IS NULL AND expires_at > now() AND attempts < $2 RETURNING *`, [body.mobile, OTP_ATTEMPTS]);
  if (!otp) throw new ApiError(401, 'CODE_EXPIRED');
  if (!safeEqual(otp.code_hash, hmac(`${body.mobile}:${body.code}`))) throw new ApiError(401, 'CODE_WRONG');
  const user = await tx(async db => {
    if (!await one(db, 'UPDATE otp_codes SET used_at=now() WHERE id=$1 AND used_at IS NULL RETURNING id', [otp.id])) throw new ApiError(401, 'CODE_EXPIRED');
    const created = await one(db, `INSERT INTO users(role, name, mobile, consent_at) VALUES ($3,$1,$2,now()) ON CONFLICT (mobile) DO NOTHING RETURNING *`, [otp.name, body.mobile, otp.role]);
    if (created) { await audit(db, created.id, 'account_created', 'user', created.id, null, { role: otp.role }); return created; }
    // One number registers once. The person has proved that the number is theirs, so it is safe to say how it is registered.
    const known = await one(db, 'SELECT role FROM users WHERE mobile=$1', [body.mobile]);
    if (known && known.role !== otp.role) throw new ApiError(409, known.role === 'public' ? 'REGISTERED_PUBLIC' : 'REGISTERED_ORGANISER');
    return (await one(db, `UPDATE users SET consent_at = now() WHERE mobile=$1 AND active AND role=$2 RETURNING *`, [body.mobile, otp.role]));
  });
  if (!user) throw new ApiError(403, 'ACCOUNT_DISABLED');
  return { user: publicUser(user as any), csrfToken: await startSession(res, user) };
});

add('post', '/staff/login', {
  tag: TAG, summary: 'Police and administrator login', limit: (req, res, next) => ipLimit(req, res, e => e ? next(e) : staffLimit(req, res, next)),
  body: z.object({ staffId: text(40), password: z.string().min(1).max(200) }),
}, async ({ body, res }) => {
  const user = await one(pool, `SELECT u.*, p.name AS station_name, p.name_kn AS station_name_kn FROM users u LEFT JOIN police_stations p ON p.id=u.station_id WHERE upper(u.staff_id)=upper($1) AND u.active AND u.role NOT IN ('organiser','public')`, [body.staffId]);
  const ok = await verify(user?.password_hash ?? await dummyHash, body.password);
  if (!user || !ok) throw new ApiError(401, 'INVALID_CREDENTIALS');
  await audit(pool, user.id, 'login', 'user', user.id, null, null);
  return { user: publicUser(user as any), csrfToken: await startSession(res, user) };
});

add('post', '/tour-done', { tag: TAG, summary: 'The person skipped or finished the website tour. It no longer starts by itself for them.', roles: 'any' }, async ({ user }) => {
  await pool.query('UPDATE users SET tour_done_at=coalesce(tour_done_at, now()) WHERE id=$1', [user.id]);
});

add('post', '/logout', { tag: TAG, summary: 'End the session on the server', roles: 'any' }, async ({ user, res }) => {
  await pool.query('DELETE FROM sessions WHERE id=$1', [user.session_id]);
  endSessionSockets(user.session_id);
  res.clearCookie(COOKIE, { path: '/' });
});
