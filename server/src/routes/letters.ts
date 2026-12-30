import { z } from 'zod';
import { audit, many, one, pool, tx } from '../db.js';
import { api, pageOf, paging } from '../lib/api.js';
import { conflict, notFound } from '../lib/errors.js';
import { officeNames } from '../lib/letter.js';
import { changed, notify } from '../lib/live.js';
import { saveUpload, sendFile } from '../lib/storage.js';

export const { router, add } = api('/api/letters');
const TAG = 'Office letters', roles = officeNames; // staff only see letters to their own office

add('get', '/', { tag: TAG, summary: 'Letters sent by organisers', roles, query: z.object({ ...paging, status: z.enum(['pending', 'approved', 'rejected']).optional(), q: z.string().trim().max(80).optional() }) }, async ({ user, query: q }) => {
  const params: unknown[] = [user.role], where = [`l.office=$1`, `l.status<>'withdrawn'`];
  if (q.status) { params.push(q.status); where.push(`l.status=$${params.length}`); }
  if (q.q) { params.push(`%${q.q.replace(/[\\%_]/g, '\\$&')}%`); where.push(`(l.letter_no ILIKE $${params.length} OR l.content->>'pandal_name' ILIKE $${params.length} OR l.content->>'organiser_name' ILIKE $${params.length} OR l.content->>'samiti_name' ILIKE $${params.length})`); }
  params.push(q.limit, (q.page - 1) * q.limit);
  const counts = await one(pool, `SELECT count(*) FILTER (WHERE status='pending')::int AS pending, count(*) FILTER (WHERE status='approved')::int AS approved, count(*) FILTER (WHERE status='rejected')::int AS rejected, count(*) FILTER (WHERE status='pending' AND sent_at < now()-interval '2 days')::int AS waiting FROM office_letters WHERE office=$1`, [user.role]);
  const list = pageOf(await many(pool, `SELECT l.id, l.letter_no, l.status, l.sent_at, l.decided_at, l.remarks, l.site_photo_at, l.content, l.content->>'pandal_name' AS pandal_name, l.content->>'organiser_name' AS organiser_name, (l.content->>'ward_no')::int AS ward_no, l.content->>'ward_name' AS ward_name, l.content->>'ward_name_kn' AS ward_name_kn, count(*) OVER() AS total_count
    FROM office_letters l WHERE ${where.join(' AND ')} ORDER BY (l.status='pending') DESC, CASE WHEN l.status='pending' THEN l.id END, l.id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params), q);
  return { ...list, counts };
});
add('get', '/map', { tag: TAG, summary: 'Places of all pandals with a letter to this office', roles }, async ({ user }) => ({
  items: await many(pool, `SELECT id, letter_no, status, content->>'pandal_name' AS pandal_name, content->'location' AS location FROM office_letters WHERE office=$1 AND status<>'withdrawn' ORDER BY id DESC LIMIT 1000`, [user.role]),
}));
add('get', '/:id', { tag: TAG, summary: 'One letter with the details of the pandal', roles }, async ({ user, id }) => {
  const l = await one(pool, `SELECT l.id, l.letter_no, l.status, l.content, l.remarks, l.sent_at, l.decided_at, u.name AS decided_by_name, l.site_photo_at, p.name AS site_photo_by_name FROM office_letters l LEFT JOIN users u ON u.id=l.decided_by LEFT JOIN users p ON p.id=l.site_photo_by WHERE l.id=$1 AND l.office=$2`, [id, user.role]);
  if (!l) throw notFound();
  return l;
});
add('get', '/:id/site-photo', { tag: TAG, summary: 'Open the site photo of the office', roles, produces: 'image/*' }, async ({ user, id, res }) => {
  const l = await one(pool, 'SELECT site_photo_key, site_photo_mime FROM office_letters WHERE id=$1 AND office=$2', [id, user.role]);
  if (!l?.site_photo_key) throw notFound();
  await sendFile(res, l.site_photo_key, l.site_photo_mime);
});
add('post', '/:id/site-photo', { tag: TAG, summary: 'Add or replace the photo of the checked site (JPG or PNG, up to 5 MB). Only before the decision.', roles, file: 'photo', status: 201 }, async ({ req, user, id }) => {
  const check = async (db: Parameters<typeof one>[0], lock = '') => {
    const l = await one(db, `SELECT application_id, letter_no, status FROM office_letters WHERE id=$1 AND office=$2 ${lock}`, [id, user.role]);
    if (!l) throw notFound();
    if (l.status !== 'pending') throw conflict('NOT_PENDING');
    return l;
  };
  await check(pool); // before anything is stored
  const f = await saveUpload(req.file, { photo: true });
  return tx(async db => {
    const l = await check(db, 'FOR UPDATE');
    const r = await one(db, 'UPDATE office_letters SET site_photo_key=$2, site_photo_mime=$3, site_photo_at=now(), site_photo_by=$4 WHERE id=$1 RETURNING site_photo_at', [id, f.key, f.mime, user.id]);
    await audit(db, user.id, `${user.role}_site_photo_added`, 'application', l.application_id, null, { letter_no: l.letter_no });
    return r!;
  });
});
add('post', '/:id/decision', {
  tag: TAG, summary: 'Approve or reject a letter', roles,
  body: z.object({ decision: z.enum(['approve', 'reject']), remarks: z.string().trim().max(1000).default('') }).refine(b => b.decision === 'approve' || b.remarks.length >= 3, { path: ['remarks'], message: 'REMARKS_REQUIRED' }),
}, async ({ user, id, body }) => {
  const out = await tx(async db => {
    const found = await one(db, 'SELECT application_id FROM office_letters WHERE id=$1 AND office=$2', [id, user.role]);
    if (!found) throw notFound();
    // Same lock order as the organiser's changes: first the application, then the letter.
    const a = (await one(db, 'SELECT id, organiser_id, station_id, status FROM applications WHERE id=$1 FOR UPDATE', [found.application_id]))!;
    const l = (await one(db, 'SELECT letter_no, status, content FROM office_letters WHERE id=$1 FOR UPDATE', [id]))!;
    if (l.status !== 'pending') throw conflict('NOT_PENDING');
    const status = body.decision === 'approve' ? 'approved' : 'rejected';
    await db.query('UPDATE office_letters SET status=$2, remarks=$3, decided_at=now(), decided_by=$4 WHERE id=$1', [id, status, body.remarks || null, user.id]);
    await audit(db, user.id, `${user.role}_letter_${status}`, 'application', a.id, { letter_no: l.letter_no, status: 'pending' }, { status, remarks: body.remarks || null });
    return { status, a, send: await notify(db, [a.organiser_id], `${user.role}_letter_${status}`, { no: l.letter_no, pandal: l.content.pandal_name }, `/apply/documents?id=${a.id}&office=${user.role}`) };
  });
  out.send(); if (out.a.status !== 'draft') changed('application', out.a.id, out.a.station_id);
  return { status: out.status };
});
