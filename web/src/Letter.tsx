import type { Row } from './lib';
import { useLang } from './lib';
import type { Office } from './words';

const date = (v?: string | null) => { if (!v) return '________'; const d = new Date(v.length === 10 ? v + 'T12:00:00+05:30' : v); return new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(d).replaceAll('/', '-'); };
const conditions = [
  'ಸಾರ್ವಜನಿಕರ ಸುರಕ್ಷತೆ ಮತ್ತು ಶಾಂತಿಯನ್ನು ಕಾಪಾಡಲು ಅಗತ್ಯ ಕ್ರಮಗಳನ್ನು ಕೈಗೊಳ್ಳಬೇಕು.',
  'ಪಂಡಾಲಿನಲ್ಲಿ ಅಗ್ನಿಶಾಮಕ ಉಪಕರಣಗಳನ್ನು ಹೊಂದಿರಬೇಕು ಹಾಗೂ ವಿದ್ಯುತ್ ಸಂಪರ್ಕವನ್ನು ಸುರಕ್ಷಿತವಾಗಿ ಬಳಸಬೇಕು.',
  'ಪಂಡಾಲಿನ ನಿರ್ಮಾಣದ ವೇಳೆ ಸಂಬಂಧಿಸಿದ ಎಲ್ಲಾ ನಿಯಮಗಳನ್ನು ಪಾಲಿಸಬೇಕು.',
  'ಯಾವುದೇ ಅವಘಡ ಸಂಭವಿಸಿದಲ್ಲಿ ಆಯೋಜಕರು ಸಂಪೂರ್ಣ ಹೊಣೆಗಾರರಾಗಿರುತ್ತಾರೆ.',
  'ಈ ಅನುಮತಿಯನ್ನು ಉಲ್ಲಂಘಿಸಿದಲ್ಲಿ ಸೂಕ್ತ ಕಾನೂನು ಕ್ರಮ ಕೈಗೊಳ್ಳಲಾಗುವುದು.',
];
const powerConditions = [
  'ಬಳಸುವ ವಿದ್ಯುತ್ ಲೋಡ್ ಅಂದಾಜನ್ನು ಪೂರ್ವಭಾವಿಯಾಗಿ ತಿಳಿಸಬೇಕು ಮತ್ತು ಅನುಮೋದನೆ ಪಡೆಯಬೇಕು.',
  'ಎಲ್ಲಾ ವಿದ್ಯುತ್ ಅಳವಡಿಕೆಗಳನ್ನು ಮಾನದಂಡಗಳ ಪ್ರಕಾರ ಅರ್ಹ ವಿದ್ಯುತ್ ತಂತ್ರಜ್ಞರಿಂದ ಮಾತ್ರ ಮಾಡಿಸಬೇಕು.',
  'ವಿದ್ಯುತ್ ವೈರಿಂಗ್, ಅರ್ಥಿಂಗ್ ಹಾಗೂ ವಿದ್ಯುತ್ ಫಲಕಗಳ ಸುರಕ್ಷತೆಯನ್ನು ಕಡ್ಡಾಯವಾಗಿ ಖಚಿತಪಡಿಸಬೇಕು.',
  'ವಿದ್ಯುತ್ ಸುರಕ್ಷತಾ ನಿಯಮಗಳನ್ನು ಕಟ್ಟುನಿಟ್ಟಾಗಿ ಪಾಲಿಸಬೇಕು.',
  'ಯಾವುದೇ ಅವಘಡ ಸಂಭವಿಸಿದಲ್ಲಿ MESCOM ಅನ್ನು ತಕ್ಷಣ ಸಂಪರ್ಕಿಸಬೇಕು.',
];
const permission = 'ಗಣಪತಿ ಉತ್ಸವದ ಅಂಗವಾಗಿ ಆಯೋಜಿಸಲಿರುವ ಪಂಡಾಲಿಗೆ ಅನುಮತಿ ನೀಡುವ ಬಗ್ಗೆ.';
/** What differs between the letters. left and right are the lines beside the logo. The first line is the name. */
type Head = { left: string[]; right: string[]; logo: string; no: string; subject: string; to: string; sign: string; signPlace: string; conditions: string[] };
const heads: Record<Office, Head> = {
  municipal: { left: ['ಶಿವಮೊಗ್ಗ ನಗರ ಪಾಲಿಕೆ', 'ಶಿವಮೊಗ್ಗ – 577201', 'ಕರ್ನಾಟಕ'], right: ['ಮಹಾನಗರ ಪಾಲಿಕೆಯ ಕಚೇರಿ', 'ಆಡಳಿತ ಭವನ, ಶಿವಮೊಗ್ಗ'], logo: 'municipal-seal', no: 'ಜಿ.ಕಾ/ಆ/', subject: permission, to: 'ಮಹಾನಗರ ಪಾಲಿಕೆ ಆಯುಕ್ತರು', sign: 'ಮಹಾನಗರ ಪಾಲಿಕೆ ಆಯುಕ್ತರು', signPlace: 'ಶಿವಮೊಗ್ಗ ನಗರ ಪಾಲಿಕೆ', conditions },
  electricity: { left: ['ಮಂಗಳೂರು ವಿದ್ಯುತ್ ಸರಬರಾಜು ಕಂಪನಿ ನಿಯಮಿತ', 'ಶಿವಮೊಗ್ಗ ವಿಭಾಗ'], right: ['ಮೆಸ್ಕಾಂ ಕಾರ್ಯಾಲಯ', 'ಶಿವಮೊಗ್ಗ – 577201'], logo: 'mescom-logo', no: 'ಬಿ.ಕಾ/ಅ/', subject: 'ಗಣಪತಿ ಉತ್ಸವದ ಅಂಗವಾಗಿ ಆಯೋಜಿಸಲಿರುವ ಪಂಡಾಲಿಗೆ ವಿದ್ಯುತ್ ಸಂಪರ್ಕ ಹಾಗೂ ವಿದ್ಯುತ್ ಸುರಕ್ಷತಾ ಅನುಮತಿ ಕುರಿತು.', to: 'ಮೆಸ್ಕಾಂ ಕಾರ್ಯಾಲಯ', sign: 'ಮೆಸ್ಕಾಂ ಕಾರ್ಯಾಲಯ', signPlace: 'ಶಿವಮೊಗ್ಗ ವಿಭಾಗ', conditions: powerConditions },
  fire: { left: ['ಅಗ್ನಿಶಾಮಕ ಮತ್ತು ತುರ್ತು ಸೇವೆಗಳ ಇಲಾಖೆ', 'ಶಿವಮೊಗ್ಗ ಜಿಲ್ಲೆ', 'ಕರ್ನಾಟಕ ಸರ್ಕಾರ'], right: ['ಜಿಲ್ಲಾ ಅಗ್ನಿಶಾಮಕ ಅಧಿಕಾರಿ ಕಚೇರಿ', 'ಶಿವಮೊಗ್ಗ – 577201'], logo: 'fire-emblem', no: 'ಜಿ.ಕಾ/ಅಗ್ನಿ/', subject: permission, to: 'ಜಿಲ್ಲಾ ಅಗ್ನಿಶಾಮಕ ಅಧಿಕಾರಿ', sign: 'ಜಿಲ್ಲಾ ಅಗ್ನಿಶಾಮಕ ಅಧಿಕಾರಿ', signPlace: 'ಶಿವಮೊಗ್ಗ ಜಿಲ್ಲೆ', conditions },
};
const marks: Record<string, [string, string]> = { approved: ['ಅನುಮೋದಿಸಲಾಗಿದೆ', 'text-on-success-container'], rejected: ['ತಿರಸ್ಕರಿಸಲಾಗಿದೆ', 'text-error'] };

/** The letter to one office. It is always in Kannada. Until it is approved it is clearly marked as a draft. */
export function Letter({ office, c, letter }: { office: Office; c: Row; letter?: Row | null }) {
  const { L } = useLang(), h = heads[office], [mark, tone] = marks[letter?.status] ?? ['ಕರಡು – ಅನುಮೋದನೆ ಬಾಕಿ', 'text-on-surface-variant'];
  const Fill = ({ children }: { children?: string | null }) => <strong className="font-semibold">{children || '________'}</strong>;
  const place = [c.address, c.ward_no && `ವಾರ್ಡ್ ${c.ward_no} – ${c.ward_name_kn}`].filter(Boolean).join(', ');
  return <article lang="kn" aria-label={L('Letter', 'ಪತ್ರ')} data-testid="letter" className="relative overflow-hidden bg-white text-black border border-outline-variant rounded p-gutter-md md:p-gutter-xl font-body text-body-md leading-7 flex flex-col gap-gutter-md">
    <span aria-hidden="true" className={`absolute inset-0 grid place-items-center pointer-events-none select-none ${tone}`}><span className="-rotate-[24deg] text-[26px] md:text-[48px] font-bold opacity-[.13] whitespace-nowrap">{mark}</span></span>
    <header className="grid grid-cols-[1fr_auto_1fr] items-center gap-gutter-sm md:gap-gutter-lg text-center pb-gutter-md border-b-[3px] border-[#1f4d9c]">
      <div>{h.left.map((t, i) => <p key={t} className={i ? '' : 'font-bold text-[#123a80] text-[14px] md:text-[19px]'}>{t}</p>)}</div>
      <img src={`/images/${h.logo}.webp`} alt="" className="w-20 h-20 md:w-36 md:h-36 object-contain" />
      <div>{h.right.map((t, i) => <p key={t} className={i ? '' : 'font-semibold text-[#123a80] text-[14px] md:text-[18px]'}>{t}</p>)}</div>
    </header>
    <div className="flex flex-wrap justify-between gap-gutter-sm"><span>ಸಂಖ್ಯೆ: {h.no}<Fill>{letter?.letter_no}</Fill></span><span>ದಿನಾಂಕ: <Fill>{date(letter?.decided_at ?? letter?.sent_at ?? new Date().toISOString())}</Fill></span></div>
    <dl className="grid grid-cols-[auto_1fr] gap-x-gutter-lg gap-y-gutter-sm md:px-gutter-xl"><dt className="font-bold">ವಿಷಯ:</dt><dd>{h.subject}</dd><dt className="font-bold">ಉಲ್ಲೇಖ:</dt><dd>ಅರ್ಜಿದಾರರಿಂದ ಸಲ್ಲಿಸಲಾದ ಅರ್ಜಿ ದಿನಾಂಕ: <Fill>{date(letter?.sent_at ?? new Date().toISOString())}</Fill> ಮತ್ತು ಸಂಬಂಧಿತ ಇಲಾಖೆಯ ವರದಿ.</dd></dl>
    <p aria-hidden="true" className="text-center font-bold">***</p>
    {office === 'electricity' ?
      <p className="indent-10 text-justify">ಮೇಲಿನ ವಿಷಯಕ್ಕೆ ಸಂಬಂಧಿಸಿದಂತೆ, ಶಿವಮೊಗ್ಗ ನಗರ ವ್ಯಾಪ್ತಿಯಲ್ಲಿ ಗಣೇಶೋತ್ಸವವನ್ನು ಆಯೋಜಿಸುವ <Fill>{c.samiti_name}</Fill> ಗಣಪತಿ ಮಂಡಳಿಯ <Fill>{c.organiser_name}</Fill> ಅವರಿಗೆ, <Fill>{place}</Fill> ಸ್ಥಳದಲ್ಲಿರುವ {c.pandal_name !== c.samiti_name && <><Fill>{c.pandal_name}</Fill> </>}ಪಂಡಾಲಿಗೆ <Fill>{date(c.start_date)}</Fill> ರಿಂದ <Fill>{date(c.end_date)}</Fill> ರವರೆಗೆ ವಿದ್ಯುತ್ ಸಂಪರ್ಕ ನೀಡಲು, ಕೆಳಕಂಡ ಷರತ್ತುಗಳೊಂದಿಗೆ ಅನುಮತಿ ನೀಡಲಾಗುತ್ತದೆ.</p> : <>
      <p className="indent-10 text-justify">ಮೇಲಿನ ವಿಷಯಕ್ಕೆ ಸಂಬಂಧಿಸಿದಂತೆ, ಶಿವಮೊಗ್ಗ ನಗರ ವ್ಯಾಪ್ತಿಯಲ್ಲಿ ಗಣೇಶೋತ್ಸವವನ್ನು ಸಂತೋಷದಿಂದ ಆಚರಿಸಲು ಉದ್ದೇಶಿಸಿರುವ <Fill>{c.organiser_name}</Fill> ಅವರು ಸಲ್ಲಿಸಿರುವ ಪ್ರಸ್ತಾವನೆಯನ್ನು ಪರಿಶೀಲಿಸಿ, ಸಂಬಂಧಿತ ದಾಖಲೆಗಳನ್ನು ಪರಿಶೀಲಿಸಿ, ಸ್ಥಳ ಪರಿಶೀಲನೆ ನಡೆಸಿ ವರದಿ ನೀಡಲಾಗಿದೆ.</p>
      <p className="indent-10 text-justify">ಸಲ್ಲಿಕೆಯ ವರದಿ ಹಾಗೂ ನಿಯಮಾನುಸಾರವಾಗಿ, ಸಾರ್ವಜನಿಕರ ಸುರಕ್ಷತೆ, ಶಾಂತಿ ಮತ್ತು ಸುವ್ಯವಸ್ಥೆಯನ್ನು ದೃಷ್ಟಿಯಲ್ಲಿ ಇಟ್ಟುಕೊಂಡು, ಶಿವಮೊಗ್ಗ ನಗರದಲ್ಲಿರುವ <Fill>{place}</Fill> ಸ್ಥಳದಲ್ಲಿ <Fill>{c.samiti_name}</Fill> ಗಣಪತಿ ಮಂಡಳಿಗೆ {c.pandal_name !== c.samiti_name && <><Fill>{c.pandal_name}</Fill> </>}ಪಂಡಾಲು ನಿರ್ಮಿಸಲು <Fill>{date(c.start_date)}</Fill> ರಿಂದ <Fill>{date(c.end_date)}</Fill> ರವರೆಗೆ ಅನುಮತಿ ನೀಡಲಾಗುತ್ತದೆ. ಈ ಅನುಮತಿಯನ್ನು ಕೆಳಕಂಡ ಷರತ್ತುಗಳೊಂದಿಗೆ ನೀಡಲಾಗಿದೆ.</p></>}
    <ol className="list-decimal pl-10 flex flex-col gap-1">{h.conditions.map(t => <li key={t} className="pl-2">{t}</li>)}</ol>
    <p className="indent-10">ಮೇಲಿನ ಷರತ್ತುಗಳನ್ನು ಕಟ್ಟುನಿಟ್ಟಾಗಿ ಪಾಲಿಸುವುದು ಅನಿವಾರ್ಯವಾಗಿದೆ.</p>
    <footer className="mt-gutter-lg pb-gutter-md border-b-[3px] border-[#1f4d9c] flex flex-wrap items-end justify-between gap-gutter-lg"><div><p>ಇವರಿಗೆ,</p><p className="font-semibold">{h.to}</p><p>ಶಿವಮೊಗ್ಗ.</p></div>
      <div className="text-center min-w-56"><p className="min-h-7 text-[13px]">{letter?.status === 'approved' && `ಆನ್‌ಲೈನ್ ಮೂಲಕ ಅನುಮೋದಿಸಲಾಗಿದೆ: ${date(letter.decided_at)}`}</p><div className="border-t border-black pt-1"><p className="font-bold">{h.sign}</p><p>{h.signPlace}</p></div></div></footer>
  </article>;
}
