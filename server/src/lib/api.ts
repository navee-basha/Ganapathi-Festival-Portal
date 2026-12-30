import { type NextFunction, type Request, type Response, Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { config } from '../config.js';
import { type Role, type User, safeEqual, sessionUser } from './auth.js';
import { ApiError, forbidden, notFound } from './errors.js';
import { type Permission, getSettings } from './settings.js';

export const MAX_FILE = 5 * 1024 * 1024;
const uploader = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE, files: 1, fields: 40, fieldSize: 64 * 1024 } });

type Schema = z.ZodType | undefined;
type Out<S> = S extends z.ZodType ? z.infer<S> : undefined;
export interface Options<B extends Schema, Q extends Schema, R> {
  tag: string; summary: string;
  /** Leave out for public routes. 'any' means any logged-in person. */
  roles?: R; perm?: Permission;
  body?: B; query?: Q; file?: string; status?: number; limit?: (req: Request, res: Response, next: NextFunction) => void;
  /** Response media type for files. */
  produces?: string;
}
export interface Ctx<B extends Schema, Q extends Schema, R> { req: Request; res: Response; user: R extends undefined ? undefined : User; body: Out<B>; query: Out<Q>; id: number }
export const docs: { method: string; path: string; o: Options<any, any, any> }[] = [];

function parse(schema: z.ZodType, value: unknown) {
  const r = schema.safeParse(value ?? {});
  if (r.success) return r.data;
  const fields: Record<string, string> = {};
  for (const i of r.error.issues) fields[i.path.join('.') || '_'] ??= i.code === 'custom' ? i.message : i.code.toUpperCase();
  throw new ApiError(400, 'VALIDATION', 'Some details are missing or not correct', fields);
}

/** One place where every route gets its login, role, CSRF, upload and input checks, and its documentation. */
export function api(base: string) {
  const router = Router();
  const add = <B extends Schema = undefined, Q extends Schema = undefined, const R extends Role[] | 'any' | undefined = undefined>(
    method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string, o: Options<B, Q, R>, handler: (c: Ctx<B, Q, R>) => Promise<unknown>) => {
    docs.push({ method, path: base + path, o });
    const chain: any[] = [];
    if (o.limit) chain.push(o.limit);
    chain.push(async (req: Request, res: Response, next: NextFunction) => {
      if (method !== 'get') {
        const origin = req.get('origin');
        if (origin && !config.origins.includes(origin)) throw new ApiError(403, 'BAD_ORIGIN');
      }
      if (o.roles) {
        const user = await sessionUser(req.headers.cookie);
        if (!user) throw new ApiError(401, 'LOGIN_REQUIRED');
        if (o.roles !== 'any' && !(o.roles as Role[]).includes(user.role)) throw forbidden();
        if (method !== 'get' && !safeEqual(req.get('x-csrf-token') ?? '', user.csrf_token)) throw new ApiError(403, 'CSRF');
        if (o.perm && user.role === 'officer' && !(await getSettings()).officer_permissions[o.perm]) throw forbidden();
        res.locals.user = user;
      }
      next();
    });
    if (o.file) chain.push(uploader.single(o.file));
    chain.push(async (req: Request, res: Response) => {
      const id = req.params.id === undefined ? 0 : Number(req.params.id);
      if (!Number.isSafeInteger(id) || id < 0 || id > 2147483647) throw notFound();
      const result = await handler({
        req, res, id, user: res.locals.user,
        body: (o.body ? parse(o.body, req.body) : undefined) as Out<B>, query: (o.query ? parse(o.query, req.query) : undefined) as Out<Q>,
      });
      if (!res.headersSent && !res.writableEnded && !o.produces) res.status(o.status ?? 200).json(result ?? { ok: true });
    });
    router[method](path, ...chain);
  };
  return { router, add };
}

// Shared input shapes
export const text = (max: number, min = 1) => z.string().trim().min(min).max(max);
export const lat = z.coerce.number().min(-90).max(90);
export const lng = z.coerce.number().min(-180).max(180);
export const line = z.array(z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)])).min(2).max(500)
  .refine(p => p.some(x => x[0] !== p[0][0] || x[1] !== p[0][1]), 'LINE_TOO_SHORT');
export const mobile = z.string().transform(v => v.replace(/[\s-]/g, '').replace(/^(\+91|91(?=\d{10}$)|0(?=\d{10}$))/, '')).refine(v => /^[6-9]\d{9}$/.test(v), 'MOBILE');
export const paging = { page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20) };
export const pageOf = (rows: Record<string, any>[], q: { page: number; limit: number }) => {
  const total = rows.length ? Number(rows[0].total_count) : 0;
  return { items: rows.map(({ total_count, ...r }) => r), page: q.page, limit: q.limit, total, pages: Math.ceil(total / q.limit) };
};

export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  if (res.headersSent) return res.destroy();
  let e: ApiError;
  if (err instanceof ApiError) e = err;
  else if (err instanceof multer.MulterError) e = err.code === 'LIMIT_FILE_SIZE' ? new ApiError(413, 'FILE_TOO_LARGE') : new ApiError(400, 'VALIDATION');
  else if (err?.type === 'entity.parse.failed') e = new ApiError(400, 'VALIDATION', 'Invalid JSON');
  else if (err?.type === 'entity.too.large') e = new ApiError(413, 'FILE_TOO_LARGE');
  else {
    // Only the message: database details can contain personal data.
    console.error('Unexpected error:', err?.code ?? '', String(err?.message ?? err).slice(0, 300));
    e = new ApiError(500, 'SERVER_ERROR', 'Something went wrong');
  }
  res.status(e.status).json({ error: { code: e.code, message: e.message, ...(e.fields ? { fields: e.fields } : {}) } });
}
