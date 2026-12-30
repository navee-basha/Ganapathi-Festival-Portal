import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { config } from '../config.js';
import { type Db, many } from '../db.js';
import { sessionUser } from './auth.js';

let io: Server | undefined;

/** Every connection must have a valid session. Rooms follow the person's role and station. */
export function startLive(server: HttpServer) {
  io = new Server(server, { cors: { origin: config.origins, credentials: true }, allowRequest: (req, cb) => cb(null, !req.headers.origin || config.origins.includes(req.headers.origin)) });
  io.use(async (socket, next) => {
    try {
      const user = await sessionUser(socket.request.headers.cookie);
      if (!user) return next(new Error('LOGIN_REQUIRED'));
      socket.data.user = user;
      next();
    } catch { next(new Error('SERVER_ERROR')); }
  });
  io.on('connection', socket => {
    const u = socket.data.user;
    socket.join([`user:${u.id}`, `session:${u.session_id}`]);
    if (u.role === 'officer') socket.join(`station:${u.station_id}`);
    if (u.role === 'senior') socket.join('all-stations');
    const timer = setTimeout(() => socket.disconnect(true), Math.min(new Date(u.expires_at).getTime() - Date.now(), 2 ** 31 - 1));
    socket.on('disconnect', () => clearTimeout(timer));
  });
  return io;
}
export const endSessionSockets = (sessionId: number) => io?.in(`session:${sessionId}`).disconnectSockets(true);
export const endUserSockets = (userId: number) => io?.in(`user:${userId}`).disconnectSockets(true);

/** Tells police screens of one station, and all senior officers, that something changed. No personal data is sent. */
export function changed(kind: 'application' | 'complaint' | 'incident' | 'route' | 'inspection', id: number, stationId: number | null) {
  io?.to([`station:${stationId}`, 'all-stations']).emit('changed', { kind, id });
}

/** Saves notifications. Send the live signal with the returned function after the transaction is committed. */
export async function notify(db: Db, userIds: number[], type: string, params: Record<string, unknown>, link: string) {
  const ids = [...new Set(userIds)];
  if (ids.length) await db.query(`INSERT INTO notifications(user_id, type, params, link) SELECT unnest($1::int[]), $2, $3, $4`, [ids, type, JSON.stringify(params), link]);
  return () => { for (const id of ids) io?.to(`user:${id}`).emit('notification', { type, params, link }); };
}
export async function stationStaff(db: Db, stationIds: number[]) {
  return (await many(db, `SELECT id FROM users WHERE active AND ((role='officer' AND station_id = ANY($1::int[])) OR role='senior')`, [stationIds])).map(r => r.id as number);
}
