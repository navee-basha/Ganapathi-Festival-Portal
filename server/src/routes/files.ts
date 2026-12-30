import { one, pool, type Row } from '../db.js';
import { api } from '../lib/api.js';
import type { User } from '../lib/auth.js';
import { forbidden, notFound } from '../lib/errors.js';
import { canSee, isApplicant } from '../lib/scope.js';
import { sendFile } from '../lib/storage.js';

export const { router, add } = api('/api/documents');
const TAG = 'Documents';
const roles = ['organiser', 'public', 'officer', 'senior'] as const;

add('get', '/:id', { tag: TAG, summary: 'Open an application document', roles: [...roles], produces: 'application/octet-stream' }, async ({ user, id, res }) => {
  const d = await one(pool, 'SELECT d.storage_key, d.mime, a.station_id, a.organiser_id, a.status FROM application_documents d JOIN applications a ON a.id=d.application_id WHERE d.id=$1', [id]);
  if (!d || !canSee(user, d as any)) throw notFound();
  await sendFile(res, d.storage_key, d.mime);
});
const evidence: Record<string, string> = {
  verification: 'SELECT v.photo_key AS k, v.photo_mime AS m, a.station_id, a.organiser_id FROM location_verifications v JOIN applications a ON a.id=v.application_id WHERE v.id=$1',
  inspection: 'SELECT n.photo_key AS k, n.photo_mime AS m, a.station_id, a.organiser_id FROM inspections n JOIN applications a ON a.id=n.application_id WHERE n.id=$1',
  proof: 'SELECT c.proof_key AS k, c.proof_mime AS m, a.station_id, a.organiser_id FROM corrective_actions c JOIN inspections n ON n.id=c.inspection_id JOIN applications a ON a.id=n.application_id WHERE c.id=$1',
  complaint: 'SELECT photo_key AS k, photo_mime AS m, station_id FROM complaints WHERE id=$1',
};
add('get', '/evidence/:kind/:id', { tag: TAG, summary: 'Open a photo: verification, inspection, proof or complaint', roles: [...roles], produces: 'image/*' }, async ({ req, user, id, res }) => {
  const kind = String(req.params.kind);
  if (!Object.hasOwn(evidence, kind)) throw notFound();
  if (kind === 'complaint' && isApplicant(user as User)) throw forbidden();
  const d: Row | undefined = await one(pool, evidence[kind], [id]);
  if (!d || !canSee(user, d as any)) throw notFound();
  await sendFile(res, d.k, d.m);
});
