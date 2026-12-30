import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';

const fonts = join(dirname(createRequire(import.meta.url).resolve('@fontsource/noto-sans-kannada/package.json')), 'files');
const KN = join(fonts, 'noto-sans-kannada-kannada-400-normal.woff2');
const BLUE = '#0B57D0', INK = '#212226', GREY = '#5F6368', LINE = '#DADCE0';
type Doc = InstanceType<typeof PDFDocument>;

const finish = (doc: Doc) => new Promise<Buffer>((ok, fail) => { const c: Buffer[] = []; doc.on('data', b => c.push(b)); doc.on('end', () => ok(Buffer.concat(c))); doc.on('error', fail); doc.end(); });

/** Writes text that can mix English and Kannada, choosing a font for each part. */
function write(doc: Doc, s: string, x: number, y: number, o: { size?: number; bold?: boolean; color?: string; width: number; lines?: number }) {
  const size = o.size ?? 10;
  const latin = o.bold ? 'Helvetica-Bold' : 'Helvetica';
  const clean = s.replace(/→/g, '->').replace(/[–—]/g, '-').replace(/[·•]/g, '-').replace(/×/g, 'x');
  doc.fillColor(o.color ?? INK).fontSize(size);
  const words = clean.split(/(\s+)/);
  let cx = x, cy = y, line = 1;
  for (const w of words) {
    if (!w) continue;
    doc.font(/[\u0C80-\u0CFF]/.test(w) ? 'Kannada' : latin);
    const wide = doc.widthOfString(w);
    if (cx + wide > x + o.width && cx > x && w.trim()) { if (line++ >= (o.lines ?? 6)) return cy + size * 1.35; cx = x; cy += size * 1.35; }
    if (cx === x && !w.trim()) continue;
    doc.text(w, cx, cy, { lineBreak: false });
    cx += wide;
  }
  return cy + size * 1.35;
}
const newDoc = (o: PDFKit.PDFDocumentOptions) => { const d = new PDFDocument({ size: 'A4', margin: 40, ...o }); d.registerFont('Kannada', KN); return d; };
const day = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const stamp = (d: string | Date) => new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });

export async function permitPdf(p: Record<string, any>) {
  const doc = newDoc({ info: { Title: `Permit ${p.permit_no}` } });
  doc.roundedRect(30, 30, 535, 600, 10).lineWidth(2).stroke(BLUE);
  doc.rect(37, 37, 521, 586).lineWidth(0.5).stroke(LINE);
  write(doc, 'SHIVAMOGGA CITY CORPORATION & DISTRICT POLICE', 60, 62, { size: 9, bold: true, color: BLUE, width: 470 });
  write(doc, 'Ganeshotsava Pandal Permission Certificate', 60, 80, { size: 20, bold: true, width: 470 });
  write(doc, 'ಗಣೇಶೋತ್ಸವ ಪೆಂಡಾಲ್ ಅನುಮತಿ ಪ್ರಮಾಣಪತ್ರ', 60, 108, { size: 13, color: GREY, width: 470 });
  doc.moveTo(60, 145).lineTo(535, 145).lineWidth(0.5).stroke(LINE);
  const field = (label: string, value: string, x: number, y: number, width: number, size = 12) => { write(doc, label, x, y, { size: 8, color: GREY, width }); return write(doc, value, x, y + 13, { size, width }); };
  field('Permit Number', p.permit_no, 60, 160, 150); field('Application ID', p.application_no, 215, 160, 150);
  if (p.samiti_name === p.pandal_name) field('Pandal / Mandali', p.pandal_name, 60, 202, 300, 14);
  else { field('Pandal', p.pandal_name, 60, 202, 300, 14); field('Organising Samiti', p.samiti_name, 60, 252, 300); }
  field('Approved Pandal Site', `${p.address}, Ward ${p.ward_no} - ${p.ward_name} (${p.length_ft} ft x ${p.width_ft} ft)`, 60, 300, 300);
  field('Valid Dates', `${day(p.valid_from)} - ${day(p.valid_to)}`, 60, 370, 160); field('Timings', `${p.open_time} - ${p.close_time}`, 230, 370, 130);
  field('Immersion Schedule', p.immersion_at ? `${stamp(p.immersion_at)} - ${p.immersion_name}` : '-', 60, 412, 300);
  doc.roundedRect(385, 160, 150, 185, 8).lineWidth(0.5).stroke(LINE);
  doc.image(await QRCode.toBuffer(p.url, { width: 520, margin: 2, errorCorrectionLevel: 'M' }), 395, 168, { width: 130 });
  write(doc, 'Scan for field verification', 404, 308, { size: 9, width: 130 }); write(doc, p.permit_no, 414, 323, { size: 9, color: GREY, width: 130 });
  doc.moveTo(60, 470).lineTo(535, 470).lineWidth(0.5).stroke(LINE);
  write(doc, 'Mandatory Display & Safety Conditions', 60, 485, { size: 10, bold: true, width: 470 });
  write(doc, 'Display this certificate at the pandal entrance. Audio output must remain within 55 dB(A) between 06:00 and 22:00. Eco-friendly clay idol and fire extinguisher required on site.', 60, 502, { color: GREY, width: 470 });
  write(doc, `${p.station_name}   |   Issued: ${stamp(p.issued_at)}`, 60, 560, { size: 9, width: 470 });
  write(doc, 'Hackathon prototype. Not an official government document.', 60, 590, { size: 8, color: GREY, width: 470 });
  return finish(doc);
}

export async function tablePdf(title: string, subtitle: string, sections: { title: string; head: string[]; widths: number[]; size?: number; rows: (string | number)[][] }[]) {
  const doc = newDoc({ info: { Title: title } });
  let y = write(doc, title, 40, 40, { size: 18, bold: true, width: 515 });
  y = write(doc, subtitle, 40, y + 4, { size: 9, color: GREY, width: 515 }) + 14;
  const row = (cells: (string | number)[], widths: number[], bold = false, size = 9) => {
    if (y > 780) { doc.addPage(); y = 40; }
    let x = 40;
    if (bold) doc.rect(40, y - 4, 515, 18).fill('#F8F9FC');
    cells.forEach((c, i) => { write(doc, String(c), x + 4, y, { size, bold, width: widths[i] - 6, lines: 1 }); x += widths[i]; });
    y += 18;
    doc.moveTo(40, y - 5).lineTo(555, y - 5).lineWidth(0.4).stroke(LINE);
  };
  for (const s of sections) {
    if (y > 720) { doc.addPage(); y = 40; }
    y = write(doc, s.title, 40, y, { size: 12, bold: true, color: BLUE, width: 515 }) + 6;
    row(s.head, s.widths, true, s.size);
    s.rows.forEach(r => row(r, s.widths, false, s.size));
    y += 16;
  }
  return finish(doc);
}
