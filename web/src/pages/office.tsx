import { type FormEvent, useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { type Row, call, formData, homeOf, post, useAction, useAuth, useGet, useLang } from '../lib';
import { Letter } from '../Letter';
import { MapView, colors } from '../MapView';
import { Badge, Empty, Fail, Field, FilePick, Icon, Input, Loading, Note, Pager, Pair, Photo, StaffPage, Strip } from '../ui';
import { type Office, desks, officeNames, statusWords } from '../words';

/** Sign-in page of one office. The account decides which portal opens, not this page. */
export function OfficeLogin() {
  const { office } = useParams(), { L } = useLang(), { user, ready, login } = useAuth(), a = useAction(), [id, setId] = useState(''), [password, setPassword] = useState('');
  const o = officeNames.find(x => x === office);
  if (!o) return <Navigate replace to="/login" />;
  if (!ready) return <Loading />;
  if (user) return <Navigate replace to={homeOf(user)} />;
  const d = desks[o], link = 'font-label text-label-md text-primary hover:underline py-1';
  const submit = (e: FormEvent) => { e.preventDefault(); a.run(async () => { const r = await post('/auth/staff/login', { staffId: id, password }); login(r.user, r.csrfToken); }); };
  return <div className="min-h-screen flex flex-col"><Strip />
    <header className="border-b border-outline-variant"><div className="px-gutter-md md:px-page-margin py-gutter-md flex items-center justify-between gap-gutter-md"><Link to="/" className="flex items-center gap-gutter-sm hover:text-primary"><Icon n="arrow_back" className="text-primary !text-title-lg" /><span className="font-title text-title-md">{L('Back to Home', 'ಮುಖಪುಟಕ್ಕೆ ಹಿಂತಿರುಗಿ')}</span></Link><span className="small hidden sm:inline">{L(...d.org)}</span></div></header>
    <main className="flex-1 grid grid-cols-1 lg:grid-cols-2">
      <div className="relative min-h-[220px] bg-secondary overflow-hidden"><img src={`/images/login-${o}.webp`} alt="" className="absolute inset-0 w-full h-full object-cover" /><div className="absolute inset-0 bg-gradient-to-t from-[#121317] via-[#121317]/50 to-[#121317]/10" />
        <div className="absolute inset-x-0 bottom-0 p-gutter-md md:p-gutter-xl text-white flex flex-col gap-gutter-xs"><span className="font-label text-label-md text-inverse-primary">{L(...d.org)}</span><p className="font-headline text-headline-sm md:text-headline-md">{L(...d.hero)}</p><p className="font-body text-body-md max-w-md">{L(...d.heroText)}</p><span className="font-label text-label-sm text-white/80">{L('Illustrative picture', 'ಸಾಂಕೇತಿಕ ಚಿತ್ರ')}</span></div></div>
      <section className="flex items-center justify-center p-gutter-lg lg:p-16"><div className="w-full max-w-lg flex flex-col gap-gutter-lg">
        <div className="flex flex-col items-start gap-gutter-sm"><span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-label text-label-md ${d.tone}`}><Icon n={d.icon} className="!text-[14px]" />{L(...d.name)}</span><h1 className="font-headline text-headline-lg-mobile md:text-headline-lg">{L(...d.signIn)}</h1><p className="muted">{L(...d.signInText)}</p></div>
        <form onSubmit={submit} className="flex flex-col gap-gutter-md">
          <Field label={L('Staff ID', 'ಸಿಬ್ಬಂದಿ ಐಡಿ')}><Input required maxLength={40} autoComplete="username" value={id} onChange={e => setId(e.target.value)} placeholder={d.staffId} /></Field>
          <Field label={L('Password', 'ಪಾಸ್‌ವರ್ಡ್')}><Input required type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></Field>
          <Fail e={a.error} /><button className="btn btn-primary !py-3" disabled={a.busy}>{L(...d.enter)}</button></form>
        <nav aria-label={L('Other department portals', 'ಇತರ ಇಲಾಖೆಗಳ ಪೋರ್ಟಲ್')} className="pt-gutter-lg border-t border-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm"><span className="small">{L('Other department portals', 'ಇತರ ಇಲಾಖೆಗಳ ಪೋರ್ಟಲ್')}:</span><span className="flex flex-wrap gap-gutter-md">{officeNames.filter(x => x !== o).map(x => <Link key={x} className={link} to={`/login/${x}`}>{L(...desks[x].name)}</Link>)}<Link className={link} to="/login?next=/police/map">{L('District Police', 'ಜಿಲ್ಲಾ ಪೊಲೀಸ್')}</Link></span></nav>
      </div></section>
    </main></div>;
}

/** Approve and reject. A rejection always needs a reason, because the organiser acts on it. */
function Decide({ l, office, done, card }: { l: Row; office: Office; done: () => Promise<void>; card?: boolean }) {
  const { L } = useLang(), a = useAction(), [open, setOpen] = useState(!card), [remarks, setRemarks] = useState('');
  const decide = (decision: 'approve' | 'reject') => a.run(async () => { await post(`/letters/${l.id}/decision`, { decision, remarks }); await done(); });
  const approve = <button type="button" className={`btn btn-primary ${card ? 'btn-sm' : ''}`} aria-label={card ? `${L(...desks[office].approve)} ${l.letter_no}` : undefined} disabled={a.busy} onClick={() => decide('approve')}>{L(...desks[office].approve)}</button>;
  const reason = <Field label={L('Remarks', 'ಟಿಪ್ಪಣಿ')} hint={L('Needed to reject. The organiser will see this.', 'ತಿರಸ್ಕರಿಸಲು ಅಗತ್ಯ. ಆಯೋಜಕರಿಗೆ ಇದು ಕಾಣುತ್ತದೆ.')} error={(a.error as Row)?.fields?.remarks && L('Please write the reason', 'ದಯವಿಟ್ಟು ಕಾರಣ ಬರೆಯಿರಿ')}><textarea className="input" autoFocus={card} rows={card ? 2 : 3} maxLength={1000} value={remarks} onChange={e => setRemarks(e.target.value)} /></Field>;
  if (!card) return <>{reason}<Fail e={a.error} />{approve}<button type="button" className="btn btn-danger" disabled={a.busy} onClick={() => decide('reject')}>{L('Reject', 'ತಿರಸ್ಕರಿಸಿ')}</button></>;
  return open ? <div className="w-full flex flex-col gap-gutter-sm">{reason}<Fail e={a.error} /><div className="flex flex-wrap gap-gutter-sm"><button type="button" className="btn btn-danger btn-sm" disabled={a.busy} onClick={() => decide('reject')}>{L('Reject with this reason', 'ಈ ಕಾರಣದೊಂದಿಗೆ ತಿರಸ್ಕರಿಸಿ')}</button><button type="button" className="btn btn-outline btn-sm" onClick={() => { setOpen(false); a.setError(null); }}>{L('Close', 'ಮುಚ್ಚಿ')}</button></div></div>
    : <><button type="button" className="btn btn-outline btn-sm" aria-label={`${L('Reject', 'ತಿರಸ್ಕರಿಸಿ')} ${l.letter_no}`} disabled={a.busy} onClick={() => setOpen(true)}>{L('Reject', 'ತಿರಸ್ಕರಿಸಿ')}</button>{approve}<Fail e={a.error} /></>;
}

/** The office may add its own photo of the place given by the applicant, until it decides. */
function SitePhoto({ l, done }: { l: Row; done: () => Promise<void> }) {
  const { L, stamp } = useLang(), a = useAction(), pending = l.status === 'pending', c = l.content;
  const send = (photo: File) => a.run(async () => { if (photo.size > 5 * 1024 * 1024) throw { code: 'FILE_TOO_LARGE' }; await call('POST', `/letters/${l.id}/site-photo`, formData({ photo })); await done(); });
  if (!pending && !l.site_photo_at) return null;
  return <section className="card p-gutter-md md:p-gutter-lg flex flex-col gap-gutter-md"><h2 className="font-title text-title-lg">{pending ? L('Site photo (optional)', 'ಸ್ಥಳದ ಫೋಟೋ (ಐಚ್ಛಿಕ)') : L('Site photo', 'ಸ್ಥಳದ ಫೋಟೋ')}</h2>
    {pending && <p className="muted">{L('You may add a photo of the place given by the applicant. You can also decide without it.', 'ಅರ್ಜಿದಾರರು ನೀಡಿದ ಸ್ಥಳದ ಫೋಟೋ ಸೇರಿಸಬಹುದು. ಫೋಟೋ ಇಲ್ಲದೆಯೂ ನಿರ್ಧರಿಸಬಹುದು.')} <strong>{c.address}</strong> · <a className="text-primary hover:underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${c.location.lat},${c.location.lng}`}>{L('Get directions', 'ದಾರಿ ನೋಡಿ')}</a></p>}
    {l.site_photo_at && <><Photo src={`/api/letters/${l.id}/site-photo?v=${encodeURIComponent(l.site_photo_at)}`} alt={L('Site photo', 'ಸ್ಥಳದ ಫೋಟೋ')} /><Note>{L('Site photo added', 'ಸ್ಥಳದ ಫೋಟೋ ಸೇರಿಸಲಾಗಿದೆ')} · {l.site_photo_by_name} · {stamp(l.site_photo_at)}</Note></>}
    {pending && <FilePick photo disabled={a.busy} onPick={send} label={l.site_photo_at ? L('Replace site photo', 'ಸ್ಥಳದ ಫೋಟೋ ಬದಲಿಸಿ') : L('Add site photo (JPG or PNG, max 5 MB)', 'ಸ್ಥಳದ ಫೋಟೋ ಸೇರಿಸಿ (JPG ಅಥವಾ PNG, ಗರಿಷ್ಠ 5 MB)')} />}<Fail e={a.error} /></section>;
}

const tabs = ['all', 'pending', 'approved', 'rejected'] as const;
export function Letters() {
  const { L, N, day, stamp } = useLang(), { user } = useAuth(), office = user!.role as Office, d = desks[office], [params, setParams] = useSearchParams(), status = tabs.find(t => t === params.get('status')) ?? 'all', [page, setPage] = useState(1), [q, setQ] = useState('');
  const { data, error, reload } = useGet(`/letters?page=${page}${status === 'all' ? '' : `&status=${status}`}${q ? `&q=${encodeURIComponent(q)}` : ''}`, ['notification']);
  // The numbers stay on screen while another tab or search loads.
  const { data: board, reload: again } = useGet('/letters?limit=1', ['notification']), n: Row | undefined = board?.counts, count = (t: typeof tabs[number]) => !n ? '' : ` (${t === 'all' ? n.pending + n.approved + n.rejected : n[t]})`;
  const facts = (c: Row) => { const size = `${L('Pandal', 'ಪೆಂಡಾಲ್')}: ${c.length_ft} × ${c.width_ft} ${L('ft', 'ಅಡಿ')}`, crowd = L(`Up to ${c.expected_crowd} people`, `${c.expected_crowd} ಜನರವರೆಗೆ`), space = L(`${c.open_space_sqm} sq m open space`, `${c.open_space_sqm} ಚ.ಮೀ ಖಾಲಿ ಜಾಗ`), hours = `${c.open_time} – ${c.close_time}`;
    return ({ municipal: [size, space, crowd], electricity: [size, hours, c.loudspeaker ? L('Loudspeaker', 'ಧ್ವನಿವರ್ಧಕ ಇದೆ') : L('No loudspeaker', 'ಧ್ವನಿವರ್ಧಕ ಇಲ್ಲ')], fire: [crowd, space, size, `${L('Idol', 'ವಿಗ್ರಹ')}: ${c.idol_height_ft} ${L('ft', 'ಅಡಿ')}`] })[office].join(' · '); };
  const stats: [string, number | undefined, string, string][] = [[L('Pending', 'ಬಾಕಿ ಇದೆ'), n?.pending, 'text-warning', L('Waiting for your decision', 'ನಿಮ್ಮ ನಿರ್ಧಾರಕ್ಕಾಗಿ ಕಾಯುತ್ತಿವೆ')], [L('Approved', 'ಅನುಮೋದಿಸಲಾಗಿದೆ'), n?.approved, 'text-success', L('The organiser can see it', 'ಆಯೋಜಕರಿಗೆ ಕಾಣುತ್ತದೆ')], [L('Rejected', 'ತಿರಸ್ಕರಿಸಲಾಗಿದೆ'), n?.rejected, 'text-error', L('Sent back with a reason', 'ಕಾರಣದೊಂದಿಗೆ ಹಿಂತಿರುಗಿಸಲಾಗಿದೆ')], [L('Waiting over 2 days', '2 ದಿನಕ್ಕಿಂತ ಹೆಚ್ಚು ಬಾಕಿ'), n?.waiting, 'text-primary', L('Please decide these first', 'ಇವುಗಳನ್ನು ಮೊದಲು ನಿರ್ಧರಿಸಿ')]];
  return <StaffPage title={L(...d.title)} sub={L(...d.sub)} right={!!n?.pending && <Badge s="pending">{L(`${n.pending} pending review`, `${n.pending} ಪರಿಶೀಲನೆ ಬಾಕಿ`)}</Badge>}>
    <section aria-label={L('Totals', 'ಒಟ್ಟು')} className="grid grid-cols-2 xl:grid-cols-4 gap-gutter-md">{stats.map(([label, value, tone, sub]) => <article key={label} className="p-gutter-md rounded-lg border border-outline-variant bg-surface-container-low flex flex-col gap-gutter-xs"><span className="small !text-on-surface">{label}</span><span className={`font-headline text-headline-md tabular-nums ${tone}`}>{value ?? '–'}</span><span className="small">{sub}</span></article>)}</section>
    <div className="flex flex-wrap items-end justify-between gap-gutter-md pb-gutter-sm border-b border-outline-variant"><div data-tour="letter-tabs" role="group" aria-label={L('Status', 'ಸ್ಥಿತಿ')} className="flex flex-wrap gap-gutter-sm">{tabs.map(t => <button key={t} type="button" aria-pressed={t === status} onClick={() => { setParams(t === 'all' ? {} : { status: t }, { replace: true }); setPage(1); }} className={`px-gutter-md py-2 rounded-full font-label text-label-md ${t === status ? 'bg-primary text-on-primary' : 'bg-surface-container text-on-surface-variant hover:bg-surface-container-high'}`}>{t === 'all' ? L('All', 'ಎಲ್ಲಾ') : L(...statusWords[t])}{count(t)}</button>)}</div>
      <Field className="w-full sm:w-72" label={L('Search name or letter number', 'ಹೆಸರು ಅಥವಾ ಪತ್ರ ಸಂಖ್ಯೆ ಹುಡುಕಿ')}><Input type="search" maxLength={80} value={q} onChange={e => { setQ(e.target.value); setPage(1); }} /></Field></div>
    {!data ? <Loading e={error} /> : !data.items.length ? <Empty>{L('No applications here.', 'ಇಲ್ಲಿ ಅರ್ಜಿಗಳಿಲ್ಲ.')}</Empty> : <ul className="flex flex-col gap-gutter-md">{data.items.map((l: Row) => <li key={l.id} data-testid="letter-card" className="card p-gutter-md md:p-gutter-lg flex flex-wrap items-center justify-between gap-gutter-md">
      <div className="min-w-0 flex-1 basis-80 flex flex-col gap-gutter-xs"><div className="flex flex-wrap items-center gap-gutter-sm"><span className="font-mono text-mono-sm text-primary">{l.letter_no}</span><span className="px-2.5 py-1 rounded-full bg-surface-container-high font-label text-label-sm">{L('Ward', 'ವಾರ್ಡ್')} {l.ward_no} · {N(l, 'ward_name')}</span><Badge s={l.status} />{l.site_photo_at && <span className="inline-flex items-center gap-1 small"><Icon n="photo_camera" className="!text-[14px]" />{L('Site photo added', 'ಸ್ಥಳದ ಫೋಟೋ ಸೇರಿಸಲಾಗಿದೆ')}</span>}</div>
        <h2 className="font-title text-title-md break-words">{l.pandal_name}</h2><p className="muted">{l.content.samiti_name !== l.pandal_name && `${l.content.samiti_name} · `}{l.organiser_name}</p><p className="muted">{facts(l.content)} · {day(l.content.start_date)} – {day(l.content.end_date)}</p>
        {l.status === 'rejected' && l.remarks && <p className="font-body text-body-md text-error break-words">{L('Reason', 'ಕಾರಣ')}: {l.remarks}</p>}<span className="small">{l.decided_at ? `${L('Decided', 'ನಿರ್ಧರಿಸಿದ್ದು')} ${stamp(l.decided_at)}` : `${L('Received', 'ಬಂದದ್ದು')} ${stamp(l.sent_at)}`}</span></div>
      <div className="flex flex-wrap items-center gap-gutter-sm"><Link className="btn btn-outline btn-sm" aria-label={`${L('Open', 'ತೆರೆಯಿರಿ')} ${l.letter_no}`} to={`/office/letters/${l.id}`}><Icon n="description" className="!text-title-md" />{L('View letter', 'ಪತ್ರ ನೋಡಿ')}</Link>{l.status === 'pending' && <Decide card l={l} office={office} done={async () => { await Promise.all([reload(), again()]); }} />}</div></li>)}</ul>}{data && <Pager d={data} page={page} setPage={setPage} />}</StaffPage>;
}

export function OfficeMap() {
  const { L } = useLang(), { data, error } = useGet('/letters/map', ['notification']);
  return <StaffPage title={L('Pandal Map', 'ಪೆಂಡಾಲ್ ನಕ್ಷೆ')} sub={L('Every pandal that sent you a letter. Tap a pin to open it.', 'ನಿಮಗೆ ಪತ್ರ ಕಳುಹಿಸಿದ ಎಲ್ಲಾ ಪೆಂಡಾಲ್‌ಗಳು. ತೆರೆಯಲು ಪಿನ್ ಒತ್ತಿ.')}>
    {!data ? <Loading e={error} /> : <><div className="flex flex-wrap gap-gutter-sm">{['pending', 'approved', 'rejected'].map(s => <Badge key={s} s={s} />)}</div><MapView fit className="h-[65vh]" label={L('Pandal Map', 'ಪೆಂಡಾಲ್ ನಕ್ಷೆ')} markers={data.items.map((l: Row) => ({ key: 'l' + l.id, at: l.location, icon: 'festival', color: colors[l.status], title: l.pandal_name, text: `${l.letter_no} · ${L(...statusWords[l.status])}`, link: `/office/letters/${l.id}` }))} /></>}</StaffPage>;
}

export function LetterReview() {
  const { id } = useParams(), { user } = useAuth(), { L, N, day, stamp } = useLang(), { data: l, error, reload } = useGet(`/letters/${id}`);
  if (!l) return <StaffPage title={L('Letter', 'ಪತ್ರ')}><Loading e={error} /></StaffPage>;
  const c = l.content, office = user!.role as Office;
  return <StaffPage title={c.pandal_name} sub={l.letter_no} right={l.status === 'withdrawn' ? <Badge s="cancelled">{L('Withdrawn', 'ಹಿಂಪಡೆಯಲಾಗಿದೆ')}</Badge> : <Badge s={l.status} />}>
    <Link className="btn btn-outline btn-sm self-start" to="/office/letters">{L('Back to the list', 'ಪಟ್ಟಿಗೆ ಹಿಂತಿರುಗಿ')}</Link>
    {l.status === 'withdrawn' && <Note tone="warning">{L('The organiser changed the details after sending. A new letter must be sent.', 'ಕಳುಹಿಸಿದ ನಂತರ ಆಯೋಜಕರು ವಿವರ ಬದಲಿಸಿದ್ದಾರೆ. ಹೊಸ ಪತ್ರ ಕಳುಹಿಸಬೇಕು.')}</Note>}
    <div className="grid xl:grid-cols-3 gap-gutter-lg items-start"><div className="xl:col-span-2 min-w-0"><Letter office={office} c={c} letter={l} /></div>
      <div className="flex flex-col gap-gutter-lg min-w-0"><SitePhoto l={l} done={reload} />{l.status === 'pending' ? <section className="card p-gutter-md md:p-gutter-lg flex flex-col gap-gutter-md"><h2 className="font-title text-title-lg">{L('Your decision', 'ನಿಮ್ಮ ನಿರ್ಧಾರ')}</h2><Decide l={l} office={office} done={reload} /></section>
        : l.decided_at && <Note tone={l.status === 'rejected' ? 'warning' : 'info'}>{l.decided_by_name} · {stamp(l.decided_at)}{l.remarks && <div>{l.remarks}</div>}</Note>}
        <section className="card p-gutter-md md:p-gutter-lg"><h2 className="font-title text-title-lg mb-gutter-md">{L('Pandal details', 'ಪೆಂಡಾಲ್ ವಿವರ')}</h2><dl className="grid sm:grid-cols-2 xl:grid-cols-1 gap-gutter-md"><Pair k={L('Organiser', 'ಆಯೋಜಕರು')}>{c.organiser_name}</Pair>{c.samiti_name !== c.pandal_name && <Pair k={L('Samiti', 'ಸಮಿತಿ')}>{c.samiti_name}</Pair>}<Pair k={L('Address', 'ವಿಳಾಸ')}>{c.address} · {L('Ward', 'ವಾರ್ಡ್')} {c.ward_no} — {N(c, 'ward_name')}</Pair><Pair k={L('Pandal size (feet)', 'ಪೆಂಡಾಲ್ ಅಳತೆ (ಅಡಿ)')}>{c.length_ft} × {c.width_ft}</Pair><Pair k={L('Idol height (feet)', 'ವಿಗ್ರಹದ ಎತ್ತರ (ಅಡಿ)')}>{c.idol_height_ft}</Pair><Pair k={L('Dates', 'ದಿನಾಂಕ')}>{day(c.start_date)} – {day(c.end_date)}, {c.open_time} – {c.close_time}</Pair><Pair k={L('People at the busiest time', 'ಹೆಚ್ಚು ಜನ ಇರುವ ಸಮಯದಲ್ಲಿ')}>{c.expected_crowd}</Pair><Pair k={L('Open space (square metres)', 'ಖಾಲಿ ಜಾಗ (ಚದರ ಮೀಟರ್)')}>{c.open_space_sqm}</Pair><Pair k={L('Loudspeaker', 'ಧ್ವನಿವರ್ಧಕ')}>{c.loudspeaker ? L('Yes', 'ಹೌದು') : L('No', 'ಇಲ್ಲ')}</Pair><Pair k="DIGIPIN">{c.digipin}</Pair></dl></section>
        <MapView label={L('Pandal place', 'ಪೆಂಡಾಲ್ ಸ್ಥಳ')} className="h-72" center={c.location} markers={[{ key: 'a', at: c.location, icon: 'festival', color: colors.blue, title: c.pandal_name }]} /></div></div></StaffPage>;
}
