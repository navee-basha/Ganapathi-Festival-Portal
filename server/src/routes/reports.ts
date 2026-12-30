import writeXlsx from 'write-excel-file/node';
import { z } from 'zod';
import { many, one, pool } from '../db.js';
import { api } from '../lib/api.js';
import type { User } from '../lib/auth.js';
import { forbidden } from '../lib/errors.js';
import { tablePdf } from '../lib/pdf.js';
import { getSettings } from '../lib/settings.js';

export const { router, add } = api('/api/reports');
const TAG = 'Reports';
const query = z.object({ year: z.coerce.number().int().min(2000).max(2100).optional(), station: z.coerce.number().int().optional() });
const guard = { roles: ['officer', 'senior'] as ['officer', 'senior'], perm: 'view_reports' as const, query };

async function build(user: User, q: z.infer<typeof query>) {
  if (user.role === 'officer' && q.station && q.station !== user.station_id) throw forbidden();
  const year = q.year ?? (await getSettings()).festival_year, station = user.role === 'officer' ? user.station_id : q.station ?? null;
  const p = [year, station];
  const f = (a: string) => `${a}.festival_year=$1 AND ($2::int IS NULL OR ${a}.station_id=$2)`;
  const [totals, by_station, by_pandal, by_festival] = await Promise.all([
    one(pool, `SELECT (SELECT json_build_object('total',count(*),'approved',count(*) FILTER (WHERE status='approved'),'pending',count(*) FILTER (WHERE status='pending'),'changes_needed',count(*) FILTER (WHERE status='changes_needed'),'rejected',count(*) FILTER (WHERE status='rejected')) FROM applications a WHERE ${f('a')} AND status<>'draft') AS applications,
      (SELECT json_build_object('total',count(*),'cancelled',count(p.cancelled_at)) FROM permits p JOIN applications a ON a.id=p.application_id WHERE ${f('a')}) AS permits,
      (SELECT json_build_object('total',count(*),'passed',count(*) FILTER (WHERE status='passed'),'open',count(*) FILTER (WHERE status IN ('in_progress','changes_needed','proof_submitted'))) FROM inspections n WHERE ${f('n')}) AS inspections,
      (SELECT json_build_object('total',count(*),'closed',count(*) FILTER (WHERE status='closed'),'median_minutes',(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM closed_at-created_at)/60) FILTER (WHERE closed_at IS NOT NULL))::int) FROM complaints c WHERE ${f('c')}) AS complaints,
      (SELECT json_build_object('total',count(*),'open',count(*) FILTER (WHERE status='open')) FROM incidents i WHERE ${f('i')}) AS incidents,
      (SELECT json_build_object('total',count(*),'approved',count(*) FILTER (WHERE status='approved')) FROM procession_routes r WHERE ${f('r')} AND status<>'draft') AS routes`, p),
    many(pool, `SELECT s.id, s.name, s.name_kn, (SELECT count(*)::int FROM applications a WHERE a.station_id=s.id AND a.festival_year=$1 AND a.status<>'draft') AS pandals, (SELECT count(*)::int FROM applications a WHERE a.station_id=s.id AND a.festival_year=$1 AND a.status='approved') AS approved, (SELECT count(*)::int FROM applications a WHERE a.station_id=s.id AND a.festival_year=$1 AND a.status IN ('pending','changes_needed')) AS waiting,
      (SELECT count(*)::int FROM complaints c WHERE c.station_id=s.id AND c.festival_year=$1) AS complaints, (SELECT count(*)::int FROM complaints c WHERE c.station_id=s.id AND c.festival_year=$1 AND c.status='closed') AS complaints_closed, (SELECT count(*)::int FROM inspections n WHERE n.station_id=s.id AND n.festival_year=$1) AS inspections, (SELECT count(*)::int FROM incidents i WHERE i.station_id=s.id AND i.festival_year=$1) AS incidents
      FROM police_stations s WHERE $2::int IS NULL OR s.id=$2 ORDER BY s.id`, p),
    many(pool, `SELECT a.id, a.application_no, a.pandal_name, w.name AS ward_name, w.name_kn AS ward_name_kn, s.name AS station_name, s.name_kn AS station_name_kn, a.status, p.permit_no, (p.cancelled_at IS NOT NULL) AS permit_cancelled, (SELECT status FROM inspections n WHERE n.application_id=a.id ORDER BY id DESC LIMIT 1) AS inspection, (SELECT status FROM procession_routes r WHERE r.application_id=a.id AND r.status<>'draft') AS route
      FROM applications a JOIN wards w ON w.no=a.ward_no JOIN police_stations s ON s.id=a.station_id LEFT JOIN permits p ON p.application_id=a.id WHERE ${f('a')} AND a.status<>'draft' ORDER BY a.application_no`, p),
    many(pool, `SELECT y.year, (SELECT count(*)::int FROM applications a WHERE a.festival_year=y.year AND a.status<>'draft' AND ($1::int IS NULL OR a.station_id=$1)) AS pandals, (SELECT count(*)::int FROM applications a WHERE a.festival_year=y.year AND a.status='approved' AND ($1::int IS NULL OR a.station_id=$1)) AS approved, (SELECT count(*)::int FROM complaints c WHERE c.festival_year=y.year AND ($1::int IS NULL OR c.station_id=$1)) AS complaints, (SELECT count(*)::int FROM incidents i WHERE i.festival_year=y.year AND ($1::int IS NULL OR i.station_id=$1)) AS incidents
      FROM (SELECT DISTINCT festival_year AS year FROM applications UNION SELECT DISTINCT festival_year FROM complaints) y ORDER BY y.year DESC`, [station]),
  ]);
  return { year, station, totals: totals!, by_station, by_pandal, by_festival };
}
type Report = Awaited<ReturnType<typeof build>>;
const label = (s: string | null) => s ? s.replace('_', ' ').replace(/^./, c => c.toUpperCase()) : '-';
const summaryRows = ({ totals: t }: Report): (string | number)[][] => [
  ['Applications', t.applications.total], ['Approved', t.applications.approved], ['Pending', t.applications.pending], ['Changes needed', t.applications.changes_needed], ['Rejected', t.applications.rejected],
  ['Permits issued', t.permits.total], ['Permits cancelled', t.permits.cancelled], ['Inspections', t.inspections.total], ['Inspections passed', t.inspections.passed], ['Complaints', t.complaints.total], ['Complaints closed', t.complaints.closed], ['Incidents', t.incidents.total], ['Routes approved', t.routes.approved]];
const stationHead = ['Station', 'Pandals', 'Approved', 'Waiting', 'Complaints', 'Closed', 'Inspections', 'Incidents'];
const stationRows = (r: Report) => r.by_station.map(s => [s.name, s.pandals, s.approved, s.waiting, s.complaints, s.complaints_closed, s.inspections, s.incidents]);
const pandalHead = ['Application ID', 'Pandal', 'Ward', 'Station', 'Status', 'Permit', 'Inspection', 'Route'];
const pandalRows = (r: Report) => r.by_pandal.map(a => [a.application_no, a.pandal_name, a.ward_name, a.station_name, label(a.status), a.permit_no ? a.permit_no + (a.permit_cancelled ? ' (cancelled)' : '') : '-', label(a.inspection), label(a.route)]);
const festivalHead = ['Year', 'Pandals', 'Approved', 'Complaints', 'Incidents'];
const festivalRows = (r: Report) => r.by_festival.map(y => [y.year, y.pandals, y.approved, y.complaints, y.incidents]);

add('get', '/summary', { tag: TAG, summary: 'Totals by pandal, station and festival', ...guard }, async ({ user, query }) => build(user, query));
add('get', '/export.pdf', { tag: TAG, summary: 'Download as PDF', ...guard, produces: 'application/pdf' }, async ({ user, query, res }) => {
  const r = await build(user, query);
  const pdf = await tablePdf(`Ganeshotsava ${r.year} - Report`, `Created ${new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kolkata' })} IST. Calculated from the database. Prototype data.`, [
    { title: 'Totals', head: ['Measure', 'Total'], widths: [350, 165], rows: summaryRows(r) },
    { title: 'By station', head: stationHead, widths: [145, 50, 55, 50, 60, 45, 60, 50], rows: stationRows(r) },
    { title: 'By festival', head: festivalHead, widths: [103, 103, 103, 103, 103], rows: festivalRows(r) },
    { title: 'By pandal', head: pandalHead, size: 7.5, widths: [66, 138, 66, 59, 62, 62, 62], rows: pandalRows(r).map(x => x.filter((_, i) => i !== 5).map(c => String(c).replace(/ Police Station$/, ''))) },
  ].map(s => s.title === 'By pandal' ? { ...s, head: s.head.filter((_, i) => i !== 5) } : s));
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="report-${r.year}.pdf"`, 'Cache-Control': 'private, no-store' }).end(pdf);
});
add('get', '/export.xlsx', { tag: TAG, summary: 'Download as Excel', ...guard, produces: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }, async ({ user, query, res }) => {
  const r = await build(user, query);
  const sheet = (name: string, head: string[], rows: (string | number)[][], widths: number[]) => ({
    sheet: name, columns: widths.map(width => ({ width })),
    data: [head.map(value => ({ value, fontWeight: 'bold' as const })), ...rows.map(x => x.map(value => typeof value === 'number' ? { value, type: Number } : { value: value ?? '', type: String }))],
  });
  const buf = await toBuffer([sheet('Totals', ['Measure', 'Total'], summaryRows(r), [26, 10]), sheet('Stations', stationHead, stationRows(r), [28, 10, 10, 10, 12, 10, 12, 10]), sheet('Festivals', festivalHead, festivalRows(r), [10, 10, 10, 12, 10]), sheet('Pandals', pandalHead, pandalRows(r), [18, 34, 18, 26, 16, 18, 16, 16])]);
  res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="report-${r.year}.xlsx"`, 'Cache-Control': 'private, no-store' }).end(buf);
});
const toBuffer = async (sheets: any[]): Promise<Buffer> => (writeXlsx as any)(sheets).toBuffer();
