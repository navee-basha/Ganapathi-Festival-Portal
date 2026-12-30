import { type Db, type Row, audit, many } from '../db.js';
import { encodeDigipin } from './digipin.js';

/** Each office reviews its own letter. The name is also the role of its staff. The value starts the letter number. */
export const offices = { municipal: 'MUN', electricity: 'ELE', fire: 'FIR' } as const;
export type Office = keyof typeof offices;
export const officeNames = Object.keys(offices) as Office[];

/** Details shown to the offices. Changing one of them makes a sent letter out of date. */
export const letterFields = ['samiti_name', 'pandal_name', 'ward_no', 'address', 'length_ft', 'width_ft', 'idol_height_ft', 'start_date', 'end_date', 'open_time', 'close_time', 'expected_crowd', 'open_space_sqm', 'loudspeaker', 'location'] as const;

/** The letter text is filled from this. Needs a row with the ward names and the organiser name. */
export const letterContent = (a: Row): Row => ({
  ...Object.fromEntries(letterFields.map(k => [k, a[k] ?? null])), organiser_name: a.organiser_name, ward_name: a.ward_name, ward_name_kn: a.ward_name_kn,
  digipin: a.location ? encodeDigipin(a.location.lat, a.location.lng) : null,
});
/** The newest letter for each office. */
export const latestLetters = async (db: Db, applicationId: number): Promise<Partial<Record<Office, Row>>> =>
  Object.fromEntries((await many(db, `SELECT DISTINCT ON (office) office, id, letter_no, status, content, remarks, sent_at, decided_at FROM office_letters WHERE application_id=$1 ORDER BY office, id DESC`, [applicationId])).map(l => [l.office, l]));

/** Call this inside the transaction that changes the application. */
export async function withdrawLetters(db: Db, applicationId: number, userId: number) {
  const l = await many(db, `UPDATE office_letters SET status='withdrawn' WHERE application_id=$1 AND status IN ('pending','approved') RETURNING letter_no`, [applicationId]);
  if (l.length) await audit(db, userId, 'letter_withdrawn', 'application', applicationId, { letter_no: l.map(x => x.letter_no).join(', ') }, null);
}
