import { randomUUID } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import { hash } from '@node-rs/argon2';
import PDFDocument from 'pdfkit';
import { audit, latlng, many, nextNumber, one, point, pool, toWkt, tx, type Db } from './db.js';
import { token } from './lib/auth.js';
import { defaultSettings } from './lib/settings.js';
import { type Office, letterContent, officeNames, offices } from './lib/letter.js';
import { storage } from './lib/storage.js';
import { checklist } from './routes/inspections.js';
import { suggest, trackingCode, trackingHash, urgency } from './routes/complaints.js';

/** All people, pandals, places, numbers and documents here are fictional. Positions are approximate. */
export const demoOrganiserMobile = '9000000001';
type P = [number, number];
const stations: [string, string, string, P][] = [
  ['JYN', 'Jayanagar Police Station', 'ಜಯನಗರ ಪೊಲೀಸ್ ಠಾಣೆ', [13.9312, 75.5662]], ['KOT', 'Kote Police Station', 'ಕೋಟೆ ಪೊಲೀಸ್ ಠಾಣೆ', [13.9246, 75.5742]],
  ['VNB', 'Vinobanagar Police Station', 'ವಿನೋಬನಗರ ಪೊಲೀಸ್ ಠಾಣೆ', [13.9422, 75.5558]], ['TNG', 'Tunga Nagar Police Station', 'ತುಂಗಾ ನಗರ ಪೊಲೀಸ್ ಠಾಣೆ', [13.9238, 75.5468]], ['DDP', 'Doddapete Police Station', 'ದೊಡ್ಡಪೇಟೆ ಪೊಲೀಸ್ ಠಾಣೆ', [13.9358, 75.5775]],
];
const wards: [number, string, string, number, P][] = [
  [14, 'Durgigudi', 'ದುರ್ಗಿಗುಡಿ', 0, [13.9299, 75.5681]], [11, 'Tilak Nagar', 'ತಿಲಕ್ ನಗರ', 0, [13.9338, 75.5651]], [8, 'Vidyanagar', 'ವಿದ್ಯಾನಗರ', 1, [13.9152, 75.5772]], [5, 'Gandhi Bazaar', 'ಗಾಂಧಿ ಬಜಾರ್', 1, [13.9268, 75.5728]],
  [22, 'Vinobanagar', 'ವಿನೋಬನಗರ', 2, [13.9415, 75.5570]], [24, 'Rajendra Nagar', 'ರಾಜೇಂದ್ರ ನಗರ', 2, [13.9368, 75.5598]], [17, 'Gopala', 'ಗೋಪಾಳ', 3, [13.9222, 75.5480]], [19, 'Kuvempu Nagar', 'ಕುವೆಂಪು ನಗರ', 3, [13.9180, 75.5560]],
  [3, 'Doddapete', 'ದೊಡ್ಡಪೇಟೆ', 4, [13.9345, 75.5760]], [2, 'Bapuji Nagar', 'ಬಾಪೂಜಿ ನಗರ', 4, [13.9390, 75.5740]],
];
const points: [string, string, P, number][] = [['Tunga River Ghat', 'ತುಂಗಾ ನದಿ ಘಾಟ್', [13.9272, 75.5801], 4], ['Bhadra Canal Point', 'ಭದ್ರಾ ಕಾಲುವೆ ಸ್ಥಳ', [13.9462, 75.5715], 3], ['Gopala Tank', 'ಗೋಪಾಳ ಕೆರೆ', [13.9195, 75.5445], 2], ['Vidyanagar Mobile Tank', 'ವಿದ್ಯಾನಗರ ಸಂಚಾರಿ ತೊಟ್ಟಿ', [13.9138, 75.5795], 2]];
const places: [string, string, string, P][] = [
  ['hospital', 'Demo District Hospital', 'ಡೆಮೊ ಜಿಲ್ಲಾ ಆಸ್ಪತ್ರೆ', [13.9320, 75.5697]], ['hospital', 'Demo Vidyanagar Clinic', 'ಡೆಮೊ ವಿದ್ಯಾನಗರ ಚಿಕಿತ್ಸಾಲಯ', [13.9170, 75.5758]], ['hospital', 'Demo Vinobanagar Hospital', 'ಡೆಮೊ ವಿನೋಬನಗರ ಆಸ್ಪತ್ರೆ', [13.9400, 75.5585]],
  ['school', 'Demo Durgigudi School', 'ಡೆಮೊ ದುರ್ಗಿಗುಡಿ ಶಾಲೆ', [13.9288, 75.5668]], ['school', 'Demo Gopala School', 'ಡೆಮೊ ಗೋಪಾಳ ಶಾಲೆ', [13.9235, 75.5497]], ['school', 'Demo Doddapete School', 'ಡೆಮೊ ದೊಡ್ಡಪೇಟೆ ಶಾಲೆ', [13.9362, 75.5750]], ['school', 'Demo Vidyanagar School', 'ಡೆಮೊ ವಿದ್ಯಾನಗರ ಶಾಲೆ', [13.9140, 75.5760]],
  ['religious', 'Demo Durgigudi Temple', 'ಡೆಮೊ ದುರ್ಗಿಗುಡಿ ದೇವಸ್ಥಾನ', [13.9307, 75.5690]], ['religious', 'Demo Church', 'ಡೆಮೊ ಚರ್ಚ್', [13.9282, 75.5710]], ['religious', 'Demo Mosque', 'ಡೆಮೊ ಮಸೀದಿ', [13.9335, 75.5745]], ['religious', 'Demo Vinobanagar Temple', 'ಡೆಮೊ ವಿನೋಬನಗರ ದೇವಸ್ಥಾನ', [13.9428, 75.5562]],
  ['busy_point', 'Gandhi Bazaar Junction', 'ಗಾಂಧಿ ಬಜಾರ್ ಜಂಕ್ಷನ್', [13.9276, 75.5735]], ['busy_point', 'Shivappa Nayaka Circle', 'ಶಿವಪ್ಪ ನಾಯಕ ವೃತ್ತ', [13.9284, 75.5712]], ['busy_point', 'Main Bus Stand', 'ಮುಖ್ಯ ಬಸ್ ನಿಲ್ದಾಣ', [13.9318, 75.5722]], ['busy_point', 'Vinobanagar Circle', 'ವಿನೋಬನಗರ ವೃತ್ತ', [13.9405, 75.5592]],
];
const people = ['Ramesh Demo', 'Savitha Sample', 'Kiran Demo', 'Lakshmi Sample', 'Manjunath Demo', 'Geetha Sample', 'Prakash Demo', 'Asha Sample', 'Naveen Demo', 'Roopa Sample', 'Suresh Demo', 'Kavya Sample'];
const spots = ['Main Circle', '2nd Cross', 'Park Road', 'Market Street', 'School Road', 'Temple Street'];
const reports: [string, string][] = [
  ['Loud speaker playing long after 10 pm', 'Speaker volume was lowered'], ['Road blocked by barricades, ambulance cannot pass', 'The lane was opened'], ['Loose electric wire hanging near the stage', 'The wire was taped and raised'], ['Pandal is being built without permission', 'The organisers were told to apply'],
  ['Procession went off its route', 'The procession was brought back to its route'], ['Too much crowd near the exit', 'A second exit was opened'], ['Garbage left near the pandal', 'The area was cleaned'], ['Street light is not working here', 'Passed to the city corporation'],
];

/** A small picture used as sample evidence. */
function samplePng(seed: number) {
  const w = 480, h = 320, raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = y * (w * 3 + 1) + 1 + x * 3, tent = y > 110 && y < 270 && Math.abs(x - 240) < 60 + (y - 110) * 0.7;
    const c = tent ? (Math.floor(x / 24) % 2 ? [11, 87, 208] : [255, 255, 255]) : y > 250 ? [200, 204, 210] : [211 - (seed % 5) * 6, 227, 253];
    raw[o] = c[0]; raw[o + 1] = c[1]; raw[o + 2] = c[2];
  }
  const chunk = (type: string, data: Buffer) => { const b = Buffer.concat([Buffer.from(type), data]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(data.length); c.writeUInt32BE(crc32(b)); return Buffer.concat([l, b, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const samplePdf = (title: string) => new Promise<Buffer>(ok => { const d = new PDFDocument(), c: Buffer[] = []; d.on('data', b => c.push(b)); d.on('end', () => ok(Buffer.concat(c))); d.fontSize(20).text('SAMPLE DOCUMENT').moveDown().fontSize(13).text(title).moveDown().text('Fictional. Made for the prototype. Contains no real person.'); d.end(); });
const save = async (data: Buffer, ext: string) => { const key = `${randomUUID()}.${ext}`; await storage.put(key, data); return key; };
const near = ([a, b]: P, i: number): P => [a + (((i * 37) % 21) - 10) * 0.00028, b + (((i * 53) % 21) - 10) * 0.00028];
const ist = (date: string, time: string) => `${date}T${time}:00+05:30`;

/** Basic data without accounts or records. Also used by the tests. */
export async function seedReference(db: Db) {
  for (const [k, v] of Object.entries(defaultSettings)) await db.query('INSERT INTO settings(key, value) VALUES ($1,$2)', [k, JSON.stringify(v)]);
  const stationIds: number[] = [], pointIds: number[] = [];
  for (const [i, [code, name, kn, p]] of stations.entries()) stationIds.push((await one(db, `INSERT INTO police_stations(code, name, name_kn, phone, location) VALUES ($1,$2,$3,$4,${point(5, 6)}) RETURNING id`, [code, name, kn, `08182-00000${i + 1}`, p[1], p[0]]))!.id);
  for (const [no, name, kn, s, p] of wards) await db.query(`INSERT INTO wards(no, name, name_kn, station_id, center) VALUES ($1,$2,$3,$4,${point(5, 6)})`, [no, name, kn, stationIds[s], p[1], p[0]]);
  for (const [name, kn, p, cap] of points) pointIds.push((await one(db, `INSERT INTO immersion_points(name, name_kn, location, capacity_per_slot) VALUES ($1,$2,${point(3, 4)},$5) RETURNING id`, [name, kn, p[1], p[0], cap]))!.id);
  for (const [kind, name, kn, p] of places) await db.query(`INSERT INTO important_places(kind, name, name_kn, location) VALUES ($1,$2,$3,${point(4, 5)})`, [kind, name, kn, p[1], p[0]]);
  return { stationIds, pointIds };
}

const officeStaff = { municipal: ['SMG-MUNICIPAL-01', 'Demo Municipal Officer'], electricity: ['SMG-ELECTRIC-01', 'Demo Electricity Officer'], fire: ['SMG-FIRE-01', 'Demo Fire Officer'] } as const;
const addOffice = async (db: Db, office: Office, password: string) => (await one(db, 'INSERT INTO users(role, name, staff_id, password_hash) VALUES ($1,$2,$3,$4) RETURNING id', [office, officeStaff[office][1], officeStaff[office][0], await hash(password)]))!.id as number;

export async function seed() {
  if (await one(pool, 'SELECT 1 FROM users LIMIT 1')) {
    // Databases made before the offices were added get their accounts here.
    for (const o of officeNames) if (!await one(pool, 'SELECT 1 FROM users WHERE role=$1 OR staff_id=$2', [o, officeStaff[o][0]])) { const password = token(9); await addOffice(pool, o, password); console.log(`Office account added. The password is shown once:\n  ${officeStaff[o][0]} ${password}`); }
    console.log('Sample data already exists. Nothing was changed. Forgot a password? Run: npm run reset-password -w server -- STAFF-ID'); return; }
  const passwords = { 'SMG-OFFICER-01': token(9), 'SMG-SENIOR-01': token(9), 'SMG-ADMIN-01': token(9), 'SMG-MUNICIPAL-01': token(9), 'SMG-ELECTRIC-01': token(9), 'SMG-FIRE-01': token(9) };
  const photos = await Promise.all([0, 1, 2, 3, 4].map(i => save(samplePng(i), 'png')));
  const titles = { organiser_id: 'Organiser identity (sample)' };
  await tx(async db => {
    const { stationIds, pointIds } = await seedReference(db);
    const year = defaultSettings.festival_year;
    const staff = async (role: string, name: string, id: keyof typeof passwords, station: number | null) => (await one(db, 'INSERT INTO users(role, name, staff_id, password_hash, station_id) VALUES ($1,$2,$3,$4,$5) RETURNING id', [role, name, id, await hash(passwords[id]), station]))!.id as number;
    const officer = await staff('officer', 'Demo Officer', 'SMG-OFFICER-01', stationIds[0]), senior = await staff('senior', 'Demo Senior Officer', 'SMG-SENIOR-01', null);
    await staff('admin', 'Demo Administrator', 'SMG-ADMIN-01', null);
    const officers = {} as Record<Office, number>; for (const o of officeNames) officers[o] = await addOffice(db, o, passwords[officeStaff[o][0]]);
    const organisers: number[] = [];
    // One organiser for each of the 48 applications
    for (const [i, name] of Array.from({ length: 48 }, (_, n) => people[n % people.length] + (n < people.length ? '' : ` ${1 + Math.floor(n / people.length)}`)).entries()) organisers.push((await one(db, `INSERT INTO users(role, name, mobile, consent_at) VALUES ('organiser',$1,$2,now()) RETURNING id`, [name, String(9000000001 + i)]))!.id);

    // 28 approved, 12 pending, 5 changes needed, 3 rejected, spread over all wards
    const plan = [...Array(28).fill('approved'), ...Array(12).fill('pending'), ...Array(5).fill('changes_needed'), ...Array(3).fill('rejected')] as string[];
    const order = plan.map((_, i) => plan[(i * 31) % 48]);
    const used = new Map<string, number>();
    const approved: { id: number; station: number; at: P; no: string; end: string; slot: string; point: number; by: number; owner: number }[] = [];
    for (let i = 0; i < 48; i++) {
      const status = order[i], [wno, wname, , sIndex, center] = wards[i % 10], station = stationIds[sIndex], by = sIndex === 0 ? officer : senior, owner = organisers[i], at = near(center, i);
      const end = `2027-09-${String([6, 8, 10, 12, 14][i % 5]).padStart(2, '0')}`;
      let slot = '', pt = 0;
      for (let k = 0; !slot; k++) { const pi = (i + k) % 4, time = `${15 + (Math.floor((i + k) / 4) % 7)}:00`, key = `${pi}|${end}|${time}`; if ((used.get(key) ?? 0) < points[pi][3]) { used.set(key, (used.get(key) ?? 0) + 1); slot = time; pt = pi; } }
      const no = await nextNumber(db, 'SMG', year), decided = status !== 'pending', days = 40 - (i % 38);
      const remarks = { changes_needed: 'Please move the pandal so that the emergency exit stays clear.', rejected: 'The place blocks the only road for ambulances.' }[status] ?? null;
      const a = (await one(db, `INSERT INTO applications(application_no, festival_year, organiser_id, station_id, ward_no, status, step, samiti_name, pandal_name, address, length_ft, width_ft, idol_height_ft, start_date, end_date, open_time, close_time, expected_crowd, open_space_sqm, location, immersion_point_id, immersion_at, remarks, submitted_at, decided_at, decided_by, created_at)
        VALUES ($1,$2,$3,$4,$5,$6,4,$7,$8,$9,$10,$11,$12,'2027-09-04',$13,'06:00','22:00',$14,$15,${point(16, 17)},$18,$19,$20, now()-make_interval(days=>$21), CASE WHEN $22 THEN now()-make_interval(days=>$21-1) END, $23, now()-make_interval(days=>$21+1)) RETURNING id`,
        [no, year, owner, station, wno, status, `${wname} Demo Seva Samiti ${1 + Math.floor(i / 10)}`, `${wname} ${spots[(i + Math.floor(i / 10)) % 6]} Pandal`, `Near ${spots[i % 6]}, ${wname}, Shivamogga`, 18 + (i % 4) * 4, 14 + (i % 3) * 4, 4 + (i % 5), end, 150 + (i * 97) % 900, 120 + (i * 61) % 300, at[1], at[0], pointIds[pt], ist(end, slot), remarks, days, decided, decided ? by : null]))!.id as number;
      await audit(db, owner, 'submitted', 'application', a, { status: 'draft' }, { status: 'pending', application_no: no });
      for (const [kind, title] of Object.entries(titles)) await db.query(`INSERT INTO application_documents(application_id, kind, storage_key, original_name, mime, size_bytes, uploaded_by) VALUES ($1,$2,$3,$4,'application/pdf',$5,$6)`, [a, kind, ...await (async () => { const f = await samplePdf(title); return [await save(f, 'pdf'), `${kind}.pdf`, f.length]; })(), owner]);
      const full = (await one(db, `SELECT a.*, to_char(a.open_time,'HH24:MI') AS open_time, to_char(a.close_time,'HH24:MI') AS close_time, ${latlng('a.location')}, w.name AS ward_name, w.name_kn AS ward_name_kn, u.name AS organiser_name FROM applications a JOIN wards w ON w.no=a.ward_no JOIN users u ON u.id=a.organiser_id WHERE a.id=$1`, [a]))!;
      for (const o of officeNames) await db.query(`INSERT INTO office_letters(application_id, office, letter_no, status, content, sent_at, decided_at, decided_by) VALUES ($1,$2,$3,'approved',$4,now()-make_interval(days=>$5+2),now()-make_interval(days=>$5+1),$6)`, [a, o, await nextNumber(db, offices[o], year), JSON.stringify(letterContent(full)), days, officers[o]]);
      if (status === 'approved' || (status === 'pending' && i % 3 === 0)) {
        await db.query(`INSERT INTO location_verifications(application_id, officer_id, location, position_source, accuracy_m, distance_m, photo_key, photo_mime, note) VALUES ($1,$2,${point(3, 4)},'gps',6,0,$5,'image/png','Sample visit')`, [a, by, at[1], at[0], photos[i % 5]]);
        await audit(db, by, 'location_verified', 'application', a, null, { source: 'gps', distance_m: 0 });
      }
      if (decided) await audit(db, by, status, 'application', a, { status: 'pending' }, { status, remarks });
      if (status === 'approved') {
        await db.query(`INSERT INTO permits(permit_no, application_id, festival_year, token, valid_from, valid_to, issued_by, issued_at) VALUES ($1,$2,$3,$4,'2027-09-04',$5,$6,now()-make_interval(days=>$7))`, [await nextNumber(db, 'PMT', year), a, year, token(), end, by, days - 1]);
        approved.push({ id: a, station, at, no, end, slot, point: pt, by, owner });
      }
    }

    // Inspections for 20 approved pandals
    for (const [i, a] of approved.slice(0, 20).entries()) {
      const status = i < 13 ? 'passed' : i < 16 ? 'changes_needed' : i < 18 ? 'proof_submitted' : 'in_progress';
      const n = (await one(db, `INSERT INTO inspections(application_id, festival_year, station_id, officer_id, status, notes, photo_key, photo_mime, location, inspected_at, decided_at, decided_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,CASE WHEN $11 THEN NULL ELSE ${point(9, 10)} END,CASE WHEN $11 THEN NULL ELSE now()-interval '5 days' END,CASE WHEN $5='passed' THEN now()-interval '5 days' END,CASE WHEN $5='passed' THEN $4::int END) RETURNING id`,
        [a.id, year, a.station, a.by, status, status === 'in_progress' ? null : 'Sample inspection note', status === 'in_progress' ? null : photos[i % 5], status === 'in_progress' ? null : 'image/png', a.at[1], a.at[0], status === 'in_progress']))!.id;
      for (const [c, items] of Object.entries(checklist)) for (const k of items) await db.query('INSERT INTO inspection_items(inspection_id, checklist, item_key, ok) VALUES ($1,$2,$3,$4)', [n, c, k, status !== 'in_progress' && !(status !== 'passed' && k === 'extinguisher')]);
      if (status === 'changes_needed' || status === 'proof_submitted') await db.query(`INSERT INTO corrective_actions(inspection_id, description, deadline, status, proof_key, proof_mime, proof_note, proof_at) VALUES ($1,'Fix a fire extinguisher near the main stage and send a photo.',now()+interval '7 days',$2,$3,$4,$5,CASE WHEN $3::text IS NULL THEN NULL ELSE now()-interval '1 day' END)`, [n, status === 'proof_submitted' ? 'proof_submitted' : 'open', status === 'proof_submitted' ? photos[2] : null, status === 'proof_submitted' ? 'image/png' : null, status === 'proof_submitted' ? 'Extinguisher fixed' : null]);
      await audit(db, a.by, status === 'in_progress' ? 'inspection_started' : status, 'inspection', n, null, { status });
    }
    // Routes for 12 approved pandals
    for (const [i, a] of approved.slice(8, 20).entries()) {
      const status = i < 8 ? 'approved' : i < 11 ? 'pending' : 'changes_needed', end = points[a.point][2], mid: P = [(a.at[0] + end[0]) / 2 + 0.0008, (a.at[1] + end[1]) / 2], h = Number(a.slot.slice(0, 2));
      const r = (await one(db, `INSERT INTO procession_routes(application_id, festival_year, station_id, status, path, start_at, remarks, submitted_at, decided_at, decided_by) VALUES ($1,$2,$3,$4,$5::geography,$6,$7,now()-interval '3 days',CASE WHEN $4='pending' THEN NULL ELSE now()-interval '2 days' END,CASE WHEN $4='pending' THEN NULL ELSE $8::int END) RETURNING id`, [a.id, year, a.station, status, toWkt([a.at, mid, end]), ist(a.end, `${h - 2}:00`), status === 'changes_needed' ? 'Please avoid the main bus stand.' : null, a.by]))!.id;
      await db.query(`INSERT INTO route_stops(route_id, seq, name, location, arrive_at, halt_minutes) VALUES ($1,1,'Aarti halt',${point(2, 3)},$4,15)`, [r, mid[1], mid[0], ist(a.end, `${h - 1}:00`)]);
      await audit(db, a.by, status === 'pending' ? 'submitted' : status, 'route', r, null, { status });
    }
    // 62 complaints
    for (let i = 0; i < 62; i++) {
      const [text, fix] = reports[(i * 5) % 8], [wno, , , s, center] = wards[(i * 3) % 10], at = near(center, i + 7), station = stationIds[s], status = i < 42 ? 'closed' : i < 48 ? 'in_progress' : i < 53 && s === 0 ? 'assigned' : 'new', cat = suggest(text), by = s === 0 ? officer : senior;
      const no = await nextNumber(db, 'CMP', year), mins = 60 * (62 - i) * 9, took = 18 + (i * 13) % 90;
      const c = (await one(db, `INSERT INTO complaints(complaint_no, tracking_hash, festival_year, category, suggested_category, description, landmark, ward_no, location, station_id, assigned_to, status, created_at, closed_at, photo_key, photo_mime, priority) VALUES ($1,$2,$3,$4,$4,$5,$6,$7,${point(8, 9)},$10,$11,$12,now()-make_interval(mins=>$13),CASE WHEN $12='closed' THEN now()-make_interval(mins=>$13-$14) END,$15,$16,$17) RETURNING id`,
        [no, trackingHash(no, trackingCode()), year, cat, text, `Near ${spots[i % 6]}`, wno, at[1], at[0], station, status !== 'new' && s === 0 ? officer : null, status, mins, took, i % 4 ? null : photos[i % 5], i % 4 ? null : 'image/png', urgency(text, cat)]))!.id;
      await db.query(`INSERT INTO complaint_updates(complaint_id, status, is_public, created_at) VALUES ($1,'new',true,now()-make_interval(mins=>$2))`, [c, mins]);
      if (status !== 'new') await db.query(`INSERT INTO complaint_updates(complaint_id, user_id, status, message, is_public, created_at) VALUES ($1,$2,$3,$4,true,now()-make_interval(mins=>$5))`, [c, by, status, status === 'closed' ? fix : null, mins - took]);
      if (status === 'closed') await audit(db, by, 'closed', 'complaint', c, { status: 'in_progress' }, { status, message: fix });
    }
    // Incidents
    for (const [i, [kind, sev, title, s, st]] of ([['electrical', 'medium', 'Transformer sparks near market', 1, 'open'], ['medical', 'low', 'Visitor felt faint, first aid given', 0, 'closed'], ['crowd', 'high', 'Heavy crowd at ghat entrance', 4, 'open']] as [string, string, string, number, string][]).entries()) {
      const at = near(stations[s][3], i + 3), no = await nextNumber(db, 'INC', year);
      const n = await one(db, `INSERT INTO incidents(incident_no, festival_year, kind, severity, title, location, station_id, alert_station_ids, status, created_by, closed_at) VALUES ($1,$2,$3,$4,$5,${point(6, 7)},$8,$9,$10,$11,CASE WHEN $10='closed' THEN now() END) RETURNING id`, [no, year, kind, sev, title, at[1], at[0], stationIds[s], i === 2 ? [stationIds[0]] : [], st, senior]);
      await audit(db, senior, 'incident_recorded', 'incident', n!.id, null, { incident_no: no });
    }
  });
  const n = (await many(pool, 'SELECT status, count(*) AS n FROM applications GROUP BY 1 ORDER BY 2 DESC')).map(r => `${r.n} ${r.status}`).join(', ');
  console.log(`\nSample data ready: ${n}, 62 complaints.\n\nDEMO ACCOUNTS. Passwords are shown only once. Save them now.\n`);
  console.log(`  Organiser        mobile ${demoOrganiserMobile} (the code appears on screen in demo mode)`);
  for (const [id, pw] of Object.entries(passwords)) console.log(`  ${id.padEnd(16)} ${pw}`);
  console.log('');
}
