import { type InputHTMLAttributes, type ReactNode, useEffect, useRef, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { type Row, call, homeOf, useAction, useAuth, useGet, useLang } from './lib';
import { desks, noticeWords, officeNames, roleWords, statusWords } from './words';

export const Icon = ({ n, className = '' }: { n: string; className?: string }) => <span className={`icon ${className}`} aria-hidden="true">{n}</span>;
const tones: Record<string, [string, string]> = {
  approved: ['bg-success-container text-on-success-container', 'check_circle'], pending: ['bg-warning-container text-on-warning-container', 'schedule'], changes_needed: ['bg-warning-container text-on-warning-container', 'edit_note'], rejected: ['bg-error-container text-on-error-container', 'cancel'], draft: ['bg-surface-container-high text-on-surface', 'edit_document'],
};
const alias: Record<string, string> = { passed: 'approved', closed: 'approved', valid: 'approved', accepted: 'approved', completed: 'approved', low: 'approved', new: 'pending', assigned: 'pending', in_progress: 'pending', proof_submitted: 'pending', medium: 'pending', halted: 'pending', open: 'changes_needed', moving: 'approved', expired: 'changes_needed', returned: 'changes_needed', compliant: 'approved', action_required: 'changes_needed', not_inspected: 'draft', non_compliant: 'rejected', busy: 'pending', failed: 'rejected', cancelled: 'rejected', high: 'rejected', not_started: 'draft' };
export function Badge({ s, children }: { s: string; children?: ReactNode }) {
  const { L } = useLang(), [cls, icon] = tones[alias[s] ?? s] ?? tones.draft;
  return <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-label text-label-sm whitespace-nowrap ${cls}`}><Icon n={icon} className="!text-[14px]" />{children ?? L(...(statusWords[s] ?? [s, s]))}</span>;
}
export const Fail = ({ e }: { e: unknown }) => { const { fail } = useLang(); return e ? <Note tone="error">{fail(e)}</Note> : null; };
export const Note = ({ tone = 'success', children }: { tone?: 'success' | 'error' | 'warning' | 'info'; children: ReactNode }) => {
  const c = { success: 'bg-success-container text-on-success-container', error: 'bg-error-container text-on-error-container', warning: 'bg-warning-container text-on-warning-container', info: 'bg-tertiary-container text-on-tertiary-container' }[tone];
  return <div role={tone === 'error' ? 'alert' : 'status'} className={`p-gutter-md rounded-lg flex items-start gap-gutter-sm font-body text-body-md ${c}`}><Icon n={{ success: 'check_circle', error: 'error', warning: 'warning', info: 'info' }[tone]} /><div className="min-w-0 break-words">{children}</div></div>;
};
export const Loading = ({ e }: { e?: unknown }) => { const { L } = useLang(); return e ? <Fail e={e} /> : <p role="status" className="muted p-gutter-md">{L('Loading…', 'ಲೋಡ್ ಆಗುತ್ತಿದೆ…')}</p>; };
export const Empty = ({ children }: { children: ReactNode }) => <p className="muted p-gutter-lg text-center">{children}</p>;

export function Field({ label, error, hint, children, className = '' }: { label: string; error?: string; hint?: string; children: ReactNode; className?: string }) {
  return <label className={`flex flex-col gap-gutter-xs ${className}`}><span className="font-label text-label-md text-on-surface">{label}</span>{children}{hint && <span className="small">{hint}</span>}{error && <span role="alert" className="font-label text-label-sm text-error">{error}</span>}</label>;
}
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={`input ${p.className ?? ''}`} />;
export function Select({ value, onChange, options, ...p }: { value: string; onChange: (v: string) => void; options: [string, string][]; disabled?: boolean; required?: boolean; 'aria-label'?: string }) {
  return <select {...p} className="input pr-9" value={value} onChange={e => onChange(e.target.value)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;
}
export function FilePick({ label, file, onPick, onMany, photo, disabled }: { label: string; file?: File | null; onPick?: (f: File) => void; onMany?: (f: File[]) => void; photo?: boolean; disabled?: boolean }) {
  return <label className={`w-full px-3 py-2.5 rounded border border-dashed border-outline bg-surface-container-low text-primary font-label text-label-md inline-flex items-center justify-center gap-2 hover:bg-surface-container focus-within:ring-2 focus-within:ring-primary ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
    <Icon n={photo ? 'add_a_photo' : 'upload_file'} className="!text-title-md" /><span className="truncate">{file ? file.name : label}</span>
    <input type="file" aria-label={label} disabled={disabled} multiple={!!onMany} className="sr-only" accept={photo ? 'image/jpeg,image/png' : 'image/jpeg,image/png,application/pdf'} onChange={e => { const f = [...(e.target.files ?? [])]; if (f.length) { onMany?.(f); onPick?.(f[0]); } e.target.value = ''; }} />
  </label>;
}
export const Photo = ({ src, alt }: { src: string; alt: string }) => <a href={src} target="_blank" rel="noreferrer" className="block"><img src={src} alt={alt} loading="lazy" className="w-full max-h-64 object-cover rounded border border-outline-variant" /></a>;
export const Stat = ({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) => <article className="p-gutter-md card flex flex-col gap-1 h-full"><span className="small">{label}</span><span className="font-headline text-headline-md tabular-nums">{value}</span>{sub && <span className="small">{sub}</span>}</article>;
export const Pair = ({ k, children, className = '' }: { k: string; children: ReactNode; className?: string }) => <div className={`flex flex-col gap-gutter-xs min-w-0 ${className}`}><dt className="small">{k}</dt><dd className="font-body text-body-md break-words">{children}</dd></div>;
export function Pager({ d, page, setPage }: { d: Row; page: number; setPage: (n: number) => void }) {
  const { L } = useLang();
  if (d.pages <= 1) return null;
  return <nav aria-label={L('Pages', 'ಪುಟಗಳು')} className="flex items-center justify-between gap-gutter-md p-gutter-md"><button className="btn btn-outline btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>{L('Back', 'ಹಿಂದೆ')}</button><span className="small">{page} / {d.pages} · {d.total}</span><button className="btn btn-outline btn-sm" disabled={page >= d.pages} onClick={() => setPage(page + 1)}>{L('Next', 'ಮುಂದೆ')}</button></nav>;
}
export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return <div className="overflow-x-auto"><table className="w-full text-left border-collapse"><thead><tr className="bg-surface-container-low border-y border-outline-variant">{head.map((h, i) => <th key={i} className="px-gutter-md lg:px-gutter-lg py-3 font-label text-label-md text-on-surface-variant whitespace-nowrap">{h}</th>)}</tr></thead><tbody className="divide-y divide-outline-variant">{children}</tbody></table></div>;
}
export const Td = ({ children, mono, className = '' }: { children?: ReactNode; mono?: boolean; className?: string }) => <td className={`px-gutter-md lg:px-gutter-lg py-3.5 ${mono ? 'font-mono text-mono-md whitespace-nowrap' : 'font-body text-body-md'} ${className}`}>{children}</td>;
export const Banner = ({ eyebrow, title, text, img, alt }: { eyebrow: string; title: string; text: string; img: string; alt: string }) =>
  <section className="rounded-xl bg-surface-container-low border border-outline-variant p-gutter-lg md:p-gutter-xl grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-center">
    <div className="lg:col-span-8 flex flex-col gap-gutter-sm"><span className="font-label text-label-md text-primary uppercase tracking-wider">{eyebrow}</span><h1 className="font-headline text-headline-lg-mobile md:text-headline-lg text-balance">{title}</h1><p className="font-body text-body-md md:text-body-lg text-on-surface-variant max-w-prose text-pretty">{text}</p></div>
    <div className="hidden lg:flex lg:col-span-4 justify-center"><img src={`/images/${img}.webp`} alt={alt} className="w-44 h-44 object-contain rounded-lg bg-surface-container-lowest border border-outline-variant p-2" /></div>
  </section>;

/** Tells the tour (Tour.tsx) to start. */
export const TOUR_EVENT = 'start-tour';
export function Strip() {
  const { lang, setLang, L } = useLang();
  const b = (l: 'en' | 'kn', t: string) => <button type="button" lang={l} aria-pressed={lang === l} onClick={() => setLang(l)} className={`font-label text-label-sm py-1 ${lang === l ? 'text-primary font-semibold' : 'text-on-surface-variant hover:text-on-surface'}`}>{t}</button>;
  return <div className="no-print bg-surface-container-low border-b border-outline-variant"><div className="max-w-[1440px] mx-auto px-gutter-md md:px-page-margin py-0.5 flex items-center justify-end gap-gutter-md"><button type="button" data-tour="help" onClick={() => window.dispatchEvent(new Event(TOUR_EVENT))} className="inline-flex items-center gap-1 py-1 font-label text-label-sm text-primary hover:underline"><Icon n="help" className="!text-[16px]" />{L('Show me around', 'ಪರಿಚಯ ತೋರಿಸಿ')}</button><div data-tour="language" className="flex items-center gap-2" role="group" aria-label="Language / ಭಾಷೆ">{b('en', 'English')}<span className="text-outline-variant" aria-hidden="true">|</span>{b('kn', 'ಕನ್ನಡ')}</div></div></div>;
}
export const Footer = () => { const { L } = useLang(); return <footer className="no-print border-t border-outline-variant"><div className="max-w-7xl mx-auto px-gutter-md md:px-page-margin py-gutter-md flex flex-wrap items-center justify-between gap-gutter-sm"><a href="tel:112" className="font-label text-label-md">{L('In an emergency, call 112', 'ತುರ್ತು ಸಂದರ್ಭದಲ್ಲಿ 112 ಗೆ ಕರೆ ಮಾಡಿ')}</a><span className="small">{L('Hackathon design. Not an official government website.', 'ಹ್ಯಾಕಥಾನ್ ವಿನ್ಯಾಸ. ಇದು ಅಧಿಕೃತ ಸರ್ಕಾರಿ ತಾಣವಲ್ಲ.')}</span></div></footer>; };
export const useApplyLink = () => { const { user } = useAuth(); return user?.role === 'organiser' || user?.role === 'public' ? '/apply/details' : '/login?next=/apply/details'; };

export function LogoutButton({ className }: { className: string }) {
  const { logout } = useAuth(), { L } = useLang(), a = useAction();
  return <button type="button" className={className} disabled={a.busy} onClick={() => a.run(logout)}><Icon n="logout" className="!text-title-md" />{L('Log out', 'ಲಾಗ್ ಔಟ್')}</button>;
}
export function Bell() {
  const { L, stamp } = useLang(), { user } = useAuth(), nav = useNavigate();
  const { data, reload } = useGet(user ? '/notifications?limit=15' : null, ['notification']);
  const [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!open) return; const f = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false); }; document.addEventListener('mousedown', f); document.addEventListener('keydown', f); return () => { document.removeEventListener('mousedown', f); document.removeEventListener('keydown', f); }; }, [open]);
  const toggle = async () => { setOpen(!open); if (!open && data?.unread) { await call('POST', '/notifications/read').catch(() => {}); reload(); } };
  return <div className="relative" ref={box} data-tour="bell">
    <button type="button" onClick={toggle} aria-expanded={open} aria-label={L(`Notifications, ${data?.unread ?? 0} new`, `ಸೂಚನೆಗಳು, ${data?.unread ?? 0} ಹೊಸದು`)} className="relative p-2 rounded-full hover:bg-surface-container"><Icon n="notifications" />{!!data?.unread && <span className="absolute top-0 right-0 min-w-5 h-5 px-1 rounded-full bg-error text-white text-[11px] grid place-items-center">{data.unread}</span>}</button>
    {open && <div className="absolute right-0 mt-1 w-[min(340px,calc(100vw-32px))] max-h-96 overflow-auto card z-50 shadow-lg"><h2 className="font-title text-title-md p-gutter-md border-b border-outline-variant">{L('Notifications', 'ಸೂಚನೆಗಳು')}</h2>
      {!data?.items.length ? <Empty>{L('Nothing yet', 'ಇನ್ನೂ ಏನೂ ಇಲ್ಲ')}</Empty> : data.items.map((n: Row) => <button key={n.id} type="button" onClick={() => { setOpen(false); if (n.link) nav(n.link); }} className="w-full text-left px-gutter-md py-3 border-b border-outline-variant hover:bg-surface-container-low"><span className="block font-body text-body-md">{L(...(noticeWords[n.type] ?? [n.type, n.type])).replace(/\{(\w+)\}/g, (_, k) => n.params[k] ?? '')}</span><span className="small">{stamp(n.created_at)}</span></button>)}</div>}
  </div>;
}

type NavItem = [string, string, string?];
function Header({ title, sub, home, items, right }: { title: string; sub: string; home: string; items: NavItem[]; right: ReactNode }) {
  const [open, setOpen] = useState(false), { L } = useLang();
  const link = (cls: (a: boolean) => string) => items.map(([to, t]) => <NavLink key={to} to={to} end={to === '/' || to === '/organiser'} onClick={() => setOpen(false)} className={({ isActive }) => cls(isActive)}>{t}</NavLink>);
  return <header className="no-print sticky top-0 z-40 border-b border-outline-variant bg-surface-container-lowest">
    <div className="max-w-7xl mx-auto px-gutter-md md:px-page-margin py-3 flex items-center justify-between gap-gutter-md">
      <Link to={home} className="flex items-center gap-gutter-sm min-w-0"><Icon n="temple_hindu" className="text-primary" /><span className="flex flex-col min-w-0"><span className="font-title text-title-md truncate">{title}</span><span className="small truncate">{sub}</span></span></Link>
      <div className="flex items-center gap-gutter-sm lg:gap-gutter-lg shrink-0"><nav aria-label={L('Main menu', 'ಮುಖ್ಯ ಪಟ್ಟಿ')} className="hidden lg:flex items-center gap-gutter-lg">{link(a => `font-label text-label-lg pb-0.5 border-b-2 ${a ? 'text-primary border-primary' : 'text-on-surface-variant border-transparent hover:text-on-surface'}`)}</nav>{right}
        <button type="button" data-tour="menu" className="lg:hidden p-2 rounded-full hover:bg-surface-container" aria-expanded={open} aria-label={L('Menu', 'ಪಟ್ಟಿ')} onClick={() => setOpen(!open)}><Icon n={open ? 'close' : 'menu'} /></button></div>
    </div>
    {open && <nav className="lg:hidden border-t border-outline-variant p-gutter-sm flex flex-col">{link(a => `px-3 py-3 rounded font-label text-label-lg ${a ? 'bg-primary text-on-primary' : ''}`)}</nav>}
  </header>;
}
export function PublicPage({ children, wide }: { children: ReactNode; wide?: boolean }) {
  const { L } = useLang(), { user } = useAuth();
  const items: NavItem[] = [['/', L('Home', 'ಮುಖಪುಟ')], ['/report', L('Report a problem', 'ಸಮಸ್ಯೆ ತಿಳಿಸಿ')], ['/track', L('Track status', 'ಸ್ಥಿತಿ ನೋಡಿ')], ['/check-permit', L('Check a permit', 'ಅನುಮತಿ ಪರಿಶೀಲಿಸಿ')]];
  return <div className="min-h-screen flex flex-col"><Strip />
    <Header home="/" title={L('Ganapathi Festival Portal', 'ಗಣಪತಿ ಹಬ್ಬದ ಪೋರ್ಟಲ್')} sub={L('Shivamogga District', 'ಶಿವಮೊಗ್ಗ ಜಿಲ್ಲೆ')} items={items} right={user ? <><Link to={homeOf(user)} className="btn btn-primary btn-sm">{L('My page', 'ನನ್ನ ಪುಟ')}</Link>{user.role === 'public' && <LogoutButton className="btn btn-outline btn-sm !hidden sm:!inline-flex" />}</> : <Link to="/login" className="btn btn-primary btn-sm">{L('Log in', 'ಲಾಗಿನ್')}</Link>} />
    <main className={`flex-1 w-full mx-auto flex flex-col ${wide ? '' : 'max-w-5xl px-gutter-md md:px-page-margin py-gutter-lg md:py-gutter-xl gap-gutter-lg md:gap-gutter-xl'}`}>{children}</main><Footer /></div>;
}
export function OrganiserPage({ children }: { children: ReactNode }) {
  const { L } = useLang(), { user } = useAuth();
  const open = user?.role === 'public';
  const items: NavItem[] = [...(open ? [['/public', L('My reports', 'ನನ್ನ ದೂರುಗಳು')] as NavItem] : []), ['/organiser', L('My pandal', 'ನನ್ನ ಪೆಂಡಾಲ್')], ['/apply/details', L('Application', 'ಅರ್ಜಿ')], ['/organiser/route', L('Procession route', 'ಮೆರವಣಿಗೆ ಮಾರ್ಗ')], ['/organiser/safety', L('Safety', 'ಸುರಕ್ಷತೆ')]];
  return <div className="min-h-screen flex flex-col"><Strip /><Header home={open ? '/public' : '/organiser'} title={open ? L('Public Portal — Shivamogga', 'ಸಾರ್ವಜನಿಕ ಪೋರ್ಟಲ್ — ಶಿವಮೊಗ್ಗ') : L('Organiser Portal — Shivamogga', 'ಆಯೋಜಕರ ಪೋರ್ಟಲ್ — ಶಿವಮೊಗ್ಗ')} sub={user?.name ?? ''} items={items} right={<><Bell /><LogoutButton className="btn btn-outline btn-sm !hidden sm:!inline-flex" /></>} />
    <main className="flex-1 max-w-7xl w-full mx-auto px-gutter-md md:px-page-margin py-gutter-lg flex flex-col gap-gutter-lg">{children}<LogoutButton className="btn btn-outline btn-sm sm:!hidden self-start" /></main><Footer /></div>;
}
export function StaffPage({ title, sub, right, children }: { title: string; sub?: string; right?: ReactNode; children: ReactNode }) {
  const { L, N } = useLang(), { user } = useAuth(), [open, setOpen] = useState(false), admin = user?.role === 'admin', office = officeNames.find(o => o === user?.role);
  const items: NavItem[] = admin
    ? [['/admin/users', L('Users', 'ಬಳಕೆದಾರರು'), 'group'], ['/admin/stations', L('Stations', 'ಠಾಣೆಗಳು'), 'local_police'], ['/admin/routes', L('Procession routes', 'ಮೆರವಣಿಗೆ ಮಾರ್ಗಗಳು'), 'route'], ['/admin/permissions', L('Permissions', 'ಅನುಮತಿಗಳು'), 'admin_panel_settings'], ['/admin/settings', L('Settings', 'ಸೆಟ್ಟಿಂಗ್‌ಗಳು'), 'settings'], ['/admin/history', L('History', 'ಇತಿಹಾಸ'), 'history']]
    : office ? [['/office/letters', L(...desks[office].queue), office === 'municipal' ? 'fact_check' : desks[office].icon], ['/office/map', L('Pandal Map', 'ಪೆಂಡಾಲ್ ನಕ್ಷೆ'), 'map']]
    : [['/police/dashboard', L('Dashboard', 'ಡ್ಯಾಶ್‌ಬೋರ್ಡ್'), 'dashboard'], ['/police/map', L('Live map', 'ನೇರ ನಕ್ಷೆ'), 'map'], ['/police/applications', L('Applications', 'ಅರ್ಜಿಗಳು'), 'assignment'], ['/police/verification', L('Site verification', 'ಸ್ಥಳ ಪರಿಶೀಲನೆ'), 'where_to_vote'], ['/police/routes', L('Routes and immersion', 'ಮಾರ್ಗ ಮತ್ತು ವಿಸರ್ಜನೆ'), 'route'], ['/police/immersion', L('Immersion bookings', 'ವಿಸರ್ಜನಾ ಬುಕಿಂಗ್'), 'water'], ['/police/inspections', L('Inspections', 'ತಪಾಸಣೆಗಳು'), 'fact_check'], ['/police/compliance', L('Safety status', 'ಸುರಕ್ಷತಾ ಸ್ಥಿತಿ'), 'verified_user'], ['/police/complaints', L('Complaints', 'ದೂರುಗಳು'), 'campaign'], ['/police/incidents', L('Incidents and alerts', 'ಘಟನೆ ಮತ್ತು ಎಚ್ಚರಿಕೆ'), 'warning'], ['/police/notices', L('Notices', 'ಸೂಚನೆಗಳು'), 'notifications'], ['/police/reports', L('Reports', 'ವರದಿಗಳು'), 'analytics']];
  return <div className="min-h-screen flex flex-col"><Strip /><div className="flex-1 flex flex-col lg:flex-row">
    <aside className="no-print lg:w-[213px] shrink-0 bg-surface-container-low border-b lg:border-b-0 lg:border-r border-outline-variant p-gutter-sm lg:p-gutter-md flex flex-col justify-between gap-gutter-lg lg:sticky lg:top-0 lg:h-screen">
      <div className="flex flex-col lg:gap-gutter-lg"><div className="flex items-center gap-gutter-sm px-2 lg:pt-2"><img src={office ? `/images/office-${office}.webp` : '/images/modak.webp'} alt="" className="w-10 h-10 object-contain rounded bg-surface-container-lowest border border-outline-variant" /><div className="flex flex-col min-w-0 flex-1"><span className="font-title text-title-md">{admin ? L('Administration', 'ಆಡಳಿತ') : office ? L(...desks[office].name) : L('District Police', 'ಜಿಲ್ಲಾ ಪೊಲೀಸ್')}</span><span className="small">{office ? L(...desks[office].desk) : admin || user?.role === 'senior' ? L(...roleWords[user!.role]) : N({ name: user?.stationName, name_kn: user?.stationNameKn })}</span></div>
        <span className="lg:hidden"><Bell /></span><button type="button" data-tour="menu" className="lg:hidden p-2" aria-expanded={open} aria-label={L('Menu', 'ಪಟ್ಟಿ')} onClick={() => setOpen(!open)}><Icon n={open ? 'close' : 'menu'} /></button></div>
        <nav aria-label={L('Staff menu', 'ಸಿಬ್ಬಂದಿ ಪಟ್ಟಿ')} className={`${open ? 'flex' : 'hidden'} lg:flex flex-col gap-1 mt-2 lg:mt-0`}>{items.map(([to, t, icon]) => <NavLink key={to} to={to} onClick={() => setOpen(false)} className={({ isActive }) => `px-3 py-2.5 lg:py-2 rounded-lg font-label text-label-md inline-flex items-center gap-2.5 ${isActive ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:bg-surface-container'}`}><Icon n={icon!} className="!text-title-md" />{t}</NavLink>)}</nav></div>
      <LogoutButton className={`${open ? 'inline-flex' : 'hidden'} lg:inline-flex px-3 py-2 rounded-lg border border-outline-variant bg-surface-container-lowest font-label text-label-md items-center gap-2 hover:bg-surface-container`} />
    </aside>
    <main className="flex-1 min-w-0 p-gutter-md lg:p-gutter-xl flex flex-col gap-gutter-lg"><header className="flex flex-wrap items-center justify-between gap-gutter-md"><div className="flex flex-col gap-1 min-w-0"><h1 className="font-headline text-[22px] leading-8 lg:text-headline-md break-words">{title}</h1>{sub && <span className="muted">{sub}</span>}</div><div className="flex items-center gap-gutter-sm flex-wrap">{right}<span className="hidden lg:block"><Bell /></span></div></header>{children}</main>
  </div></div>;
}
