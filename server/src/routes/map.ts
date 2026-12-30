import { z } from 'zod';
import { latlng, many, path, point, pool } from '../db.js';
import { api, lat, lng } from '../lib/api.js';
import { encodeDigipin } from '../lib/digipin.js';
import { isApplicant } from '../lib/scope.js';
import { getSettings, crowdEstimate } from '../lib/settings.js';

export const { router, add } = api('/api/map');
const TAG = 'Map';
add('get', '/reference', { tag: TAG, summary: 'Wards, stations, immersion points, festival dates and limits for the forms' }, async () => {
  const [s, wards, stations, points] = await Promise.all([
    getSettings(),
    many(pool, `SELECT w.no, w.name, w.name_kn, w.station_id, p.name AS station_name, p.name_kn AS station_name_kn, ${latlng('w.center')} FROM wards w JOIN police_stations p ON p.id=w.station_id ORDER BY w.no`),
    many(pool, `SELECT id, name, name_kn, ${latlng('location')} FROM police_stations WHERE active ORDER BY id`),
    many(pool, `SELECT id, name, name_kn, ${latlng('location')} FROM immersion_points WHERE active ORDER BY id`),
  ]);
  const { officer_permissions, ...settings } = s;
  return { settings, wards, stations, immersion_points: points };
});
add('get', '/crowd-estimate', { tag: TAG, summary: 'Crowd density estimate. Never used for a decision.', query: z.object({ crowd: z.coerce.number().int().positive(), space: z.coerce.number().positive() }) }, async ({ query }) => crowdEstimate(query.crowd, query.space, await getSettings()));

add('get', '/nearby', { tag: TAG, summary: 'Schools, hospitals and religious places within the set distance. Police also see all pandals; organisers only their own, and whether any other is too close.', roles: ['organiser', 'public', 'officer', 'senior'], query: z.object({ lat, lng, exclude: z.coerce.number().int().default(0) }) }, async ({ user, query: q }) => {
  const s = await getSettings(), here = point(1, 2);
  const [places, found] = await Promise.all([
    many(pool, `SELECT id, kind, name, name_kn, ${latlng('location')}, ST_Distance(location, ${here})::int AS distance_m FROM important_places WHERE kind<>'busy_point' AND ST_DWithin(location, ${here}, $3) ORDER BY distance_m LIMIT 50`, [q.lng, q.lat, s.nearby_radius_m]),
    many(pool, `SELECT id, organiser_id=$6 AS mine, pandal_name AS name, status, ${latlng('location')}, ST_Distance(location, ${here})::int AS distance_m FROM applications WHERE festival_year=$4 AND status IN ('pending','approved') AND id<>$5 AND ST_DWithin(location, ${here}, $3) ORDER BY distance_m`, [q.lng, q.lat, s.nearby_radius_m, s.festival_year, q.exclude, user.id]),
  ]);
  // Applicants never get the name, place or status of someone else's pandal.
  const pandals = found.filter(p => !isApplicant(user) || p.mine).slice(0, 50).map(({ mine, ...p }) => p);
  const other_close = isApplicant(user) && found.some(p => !p.mine && p.distance_m <= s.overlap_warn_m);
  return { radius_m: s.nearby_radius_m, other_close, places, pandals, digipin: encodeDigipin(q.lat, q.lng), overlap_m: s.overlap_warn_m, overlaps: pandals.filter(p => p.distance_m <= s.overlap_warn_m) };
});
add('get', '/busy-points', { tag: TAG, summary: 'Police busy points', roles: ['organiser', 'public', 'officer', 'senior'] }, async () => ({ items: await many(pool, `SELECT id, name, name_kn, ${latlng('location')} FROM important_places WHERE kind='busy_point' ORDER BY id`) }));

add('get', '/live', { tag: TAG, summary: 'Police live map for your station, or all stations for senior officers', roles: ['officer', 'senior'] }, async ({ user }) => {
  const s = await getSettings();
  const mine = user.role === 'officer', p = mine ? [s.festival_year, user.station_id] : [s.festival_year], st = (c: string) => mine ? `AND ${c}=$2` : '';
  const [applications, complaints, incidents, processions, wards, slots, restrictions] = await Promise.all([
    many(pool, `SELECT a.id, a.application_no, a.pandal_name, a.status, a.ward_no, a.expected_crowd, a.open_space_sqm, ${latlng('a.location')} FROM applications a WHERE a.festival_year=$1 AND a.status<>'draft' ${st('a.station_id')}`, p),
    many(pool, `SELECT c.id, c.complaint_no, c.category, c.status, ${latlng('c.location')} FROM complaints c WHERE c.festival_year=$1 AND c.status<>'closed' ${st('c.station_id')}`, p),
    many(pool, `SELECT n.id, n.incident_no, n.title, n.kind, n.severity, ${latlng('n.location')} FROM incidents n WHERE n.festival_year=$1 AND n.status='open' ${mine ? 'AND (n.station_id=$2 OR $2=ANY(n.alert_station_ids))' : ''}`, p),
    many(pool, `SELECT r.id, r.status, r.progress, r.progress_note, r.progress_at, a.pandal_name, ${latlng('r.progress_location', 'progress_location')}, ${path('r.path')} FROM procession_routes r JOIN applications a ON a.id=r.application_id WHERE r.festival_year=$1 AND r.status='approved' ${st('r.station_id')}`, p),
    many(pool, `SELECT w.no, w.name, w.name_kn, count(*)::int AS pandals, count(*) FILTER (WHERE a.status='pending')::int AS pending, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM inspections n WHERE n.application_id=a.id AND n.status IN ('in_progress','changes_needed','proof_submitted')))::int AS inspections_open FROM applications a JOIN wards w ON w.no=a.ward_no WHERE a.festival_year=$1 AND a.status<>'draft' ${st('a.station_id')} GROUP BY w.no ORDER BY pandals DESC, w.no LIMIT 3`, p),
    many(pool, `SELECT coalesce(sum(b.n),0)::int AS booked, coalesce(sum(b.capacity),0)::int AS capacity FROM (SELECT count(*) AS n, max(i.capacity_per_slot) AS capacity FROM applications a JOIN immersion_points i ON i.id=a.immersion_point_id WHERE a.festival_year=$1 AND a.status IN ('pending','changes_needed','approved') GROUP BY i.id, a.immersion_at) b`, [s.festival_year]),
    many(pool, `SELECT z.id, z.name, z.name_kn, z.reason, ${path('z.area', 'area')} FROM road_restrictions z WHERE z.active ORDER BY z.id`),
  ]);
  return { applications: applications.map(({ expected_crowd, open_space_sqm, ...a }) => ({ ...a, crowd: crowdEstimate(expected_crowd, open_space_sqm, s) })), complaints, incidents, processions, wards, slots: slots[0], restrictions };
});

add('get', '/dashboard', { tag: TAG, summary: 'Police: totals for the dashboard, for your station or all stations', roles: ['officer', 'senior'] }, async ({ user }) => {
  const p = [(await getSettings()).festival_year, user.role === 'officer' ? user.station_id : null], f = (a: string) => `${a}.festival_year=$1 AND ($2::int IS NULL OR ${a}.station_id=$2)`;
  const [totals, by_station] = await Promise.all([
    many(pool, `SELECT
      (SELECT json_build_object('total',count(*),'approved',count(*) FILTER (WHERE status='approved'),'pending',count(*) FILTER (WHERE status='pending'),'changes_needed',count(*) FILTER (WHERE status='changes_needed'),'rejected',count(*) FILTER (WHERE status='rejected'),'unverified',count(*) FILTER (WHERE status='pending' AND NOT EXISTS (SELECT 1 FROM location_verifications v WHERE v.application_id=a.id AND v.cancelled_at IS NULL))) FROM applications a WHERE ${f('a')} AND status<>'draft') AS applications,
      (SELECT json_build_object('total',count(*),'open',count(*) FILTER (WHERE status IN ('in_progress','changes_needed','proof_submitted'))) FROM inspections n WHERE ${f('n')}) AS inspections,
      (SELECT json_build_object('total',count(*),'moving',count(*) FILTER (WHERE status='approved' AND progress IN ('moving','halted')),'blocked',count(*) FILTER (WHERE status IN ('pending','approved') AND progress<>'completed' AND EXISTS (SELECT 1 FROM road_restrictions z WHERE z.active AND ST_Intersects(z.area, r.path)))) FROM procession_routes r WHERE ${f('r')} AND status<>'draft') AS routes,
      (SELECT json_build_object('total',count(*),'closed',count(*) FILTER (WHERE status='closed'),'urgent',count(*) FILTER (WHERE status<>'closed' AND priority='high')) FROM complaints c WHERE ${f('c')}) AS complaints,
      (SELECT count(*)::int FROM incidents i WHERE ${f('i')} AND status='open') AS incidents_open`, p),
    many(pool, `SELECT s.id, s.name, s.name_kn, (SELECT count(*)::int FROM applications a WHERE a.station_id=s.id AND a.festival_year=$1 AND a.status<>'draft') AS pandals, (SELECT count(*)::int FROM applications a WHERE a.station_id=s.id AND a.festival_year=$1 AND a.status='pending') AS pending, (SELECT count(*)::int FROM complaints c WHERE c.station_id=s.id AND c.festival_year=$1 AND c.status<>'closed') AS complaints_open, (SELECT count(*)::int FROM incidents i WHERE i.station_id=s.id AND i.festival_year=$1 AND i.status='open') AS incidents_open FROM police_stations s WHERE $2::int IS NULL OR s.id=$2 ORDER BY s.id`, p),
  ]);
  return { ...totals[0], by_station };
});
