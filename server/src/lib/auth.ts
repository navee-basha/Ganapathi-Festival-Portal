import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Response } from 'express';
import { config } from '../config.js';
import { type Row, one, pool } from '../db.js';

export type Role = 'organiser' | 'public' | 'officer' | 'senior' | 'admin' | 'municipal' | 'electricity' | 'fire';
export interface User { id: number; role: Role; name: string; station_id: number | null; session_id: number; csrf_token: string; expires_at: Date; staff_id: string | null; mobile: string | null; station_name: string | null; station_name_kn: string | null; tour_done_at: Date | null }

export const COOKIE = 'gfp_session';
export const token = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
export const hmac = (v: string) => createHmac('sha256', config.APP_SECRET).update(v).digest('hex');
export const safeEqual = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function readCookie(header: string | undefined): string | undefined {
  return header?.split(';').map(s => s.trim()).find(s => s.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
}

export async function sessionUser(cookieHeader: string | undefined): Promise<User | undefined> {
  const raw = readCookie(cookieHeader);
  if (!raw) return undefined;
  return await one(pool, `SELECT u.id, u.role, u.name, u.station_id, u.staff_id, u.mobile, u.tour_done_at, s.id AS session_id, s.csrf_token, s.expires_at, p.name AS station_name, p.name_kn AS station_name_kn
    FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN police_stations p ON p.id = u.station_id
    WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active`, [sha256(raw)]) as User | undefined;
}

export async function startSession(res: Response, user: Row) {
  const raw = token(), csrf = token(24);
  await pool.query(`INSERT INTO sessions(token_hash, csrf_token, user_id, expires_at) VALUES ($1,$2,$3, now() + make_interval(hours => $4))`, [sha256(raw), csrf, user.id, config.SESSION_HOURS]);
  res.cookie(COOKIE, raw, { httpOnly: true, sameSite: 'lax', secure: config.COOKIE_SECURE, path: '/', maxAge: config.SESSION_HOURS * 3600_000 });
  return csrf;
}
export const publicUser = (u: Pick<User, 'id' | 'role' | 'name' | 'station_id' | 'staff_id'> & Partial<User>) =>
  ({ id: u.id, role: u.role, name: u.name, staffId: u.staff_id, stationId: u.station_id, stationName: u.station_name ?? null, stationNameKn: u.station_name_kn ?? null, tourDone: !!u.tour_done_at });
