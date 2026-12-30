import { z } from 'zod';
import { type Db, many, pool } from '../db.js';

export const permissionKeys = ['decide_applications', 'review_routes', 'manage_inspections', 'manage_complaints', 'manage_incidents', 'view_reports'] as const;
export type Permission = (typeof permissionKeys)[number];

export const settingsSchema = z.object({
  festival_year: z.number().int().min(2020).max(2100),
  festival_start: z.iso.date(),
  festival_end: z.iso.date(),
  nearby_radius_m: z.number().int().min(50).max(5000),
  overlap_warn_m: z.number().int().min(10).max(1000),
  density_medium_from: z.number().positive().max(20),
  density_high_from: z.number().positive().max(20),
  // What police officers may do. Senior officers always have all of these.
  officer_permissions: z.object(Object.fromEntries(permissionKeys.map(k => [k, z.boolean()])) as Record<Permission, z.ZodBoolean>),
});
export type Settings = z.infer<typeof settingsSchema>;

export const defaultSettings: Settings = {
  festival_year: 2027, festival_start: '2027-09-04', festival_end: '2027-09-14',
  nearby_radius_m: 500, overlap_warn_m: 100, density_medium_from: 2, density_high_from: 4,
  officer_permissions: { decide_applications: true, review_routes: true, manage_inspections: true, manage_complaints: true, manage_incidents: true, view_reports: false },
};

export async function getSettings(db: Db = pool): Promise<Settings> {
  const rows = await many(db, 'SELECT key, value FROM settings');
  return { ...defaultSettings, ...Object.fromEntries(rows.map(r => [r.key, r.value])) } as Settings;
}

/** Estimate only. It must never approve or reject anything. */
export function crowdEstimate(crowd: number | null, space: number | null, s: Settings) {
  if (!crowd || !space || crowd <= 0 || space <= 0) return null;
  const density = crowd / space;
  return { density: Math.round(density * 100) / 100, level: density >= s.density_high_from ? 'high' : density >= s.density_medium_from ? 'medium' : 'low', estimate: true };
}
