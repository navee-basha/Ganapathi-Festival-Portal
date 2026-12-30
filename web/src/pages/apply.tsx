import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { type LatLng, type Row, call, formData, get, locate, post, useAction, useGet, useLang } from '../lib';
import { Letter } from '../Letter';
import { MapView, type Marker, colors } from '../MapView';
import { Badge, Banner, Fail, Field, FilePick, Icon, Input, Loading, Note, OrganiserPage, Select } from '../ui';
import { stepPath } from './organiser';
import { type Office, documentWords, errors, officeNames, officeWords } from '../words';

const steps = ['details', 'place', 'documents', 'route'];
const kindIcon: Record<string, string> = { hospital: 'local_hospital', school: 'school', religious: 'temple_hindu' };
export function nearbyMarkers(n: Row | null, N: (r: Row) => string): Marker[] {
  return [...(n?.places ?? []).map((p: Row) => ({ key: 'p' + p.id, at: p.location, icon: kindIcon[p.kind], color: p.kind === 'hospital' ? colors.rejected : p.kind === 'school' ? colors.blue : colors.grey, title: N(p), text: `${p.distance_m} m` })), ...(n?.pandals ?? []).map((p: Row) => ({ key: 'a' + p.id, at: p.location, icon: 'festival', color: colors[p.status], title: p.name, text: `${p.distance_m} m` }))];
}
export function NearbyList({ n }: { n: Row | null }) {
  const { L, N } = useLang();
  if (!n) return null;
  const all = [...n.places.map((p: Row) => ({ ...p, icon: kindIcon[p.kind], label: N(p) })), ...n.pandals.map((p: Row) => ({ ...p, icon: 'festival', label: p.name }))].sort((a, b) => a.distance_m - b.distance_m);
  return <div className="flex flex-col gap-gutter-sm">{n.other_close && <Note tone="warning">{L(`Another pandal is very close to this place (within ${n.overlap_m} m).`, `ಈ ಸ್ಥಳಕ್ಕೆ ಬೇರೆ ಪೆಂಡಾಲ್ ತುಂಬಾ ಹತ್ತಿರದಲ್ಲಿದೆ (${n.overlap_m} ಮೀ ಒಳಗೆ).`)}</Note>}{!!n.overlaps?.length && <Note tone="warning">{L(`Very close to another pandal (within ${n.overlap_m} m)`, `ಬೇರೆ ಪೆಂಡಾಲ್‌ಗೆ ತುಂಬಾ ಹತ್ತಿರ (${n.overlap_m} ಮೀ ಒಳಗೆ)`)}: {n.overlaps.map((p: Row) => `${p.name} (${p.distance_m} m)`).join(', ')}</Note>}<h3 className="font-title text-title-md">{L(`Within ${n.radius_m} m`, `${n.radius_m} ಮೀ ಒಳಗೆ`)} ({all.length})</h3>{!all.length ? <p className="muted">{L('No pandals or important places nearby.', 'ಹತ್ತಿರ ಪೆಂಡಾಲ್ ಅಥವಾ ಮುಖ್ಯ ಸ್ಥಳಗಳಿಲ್ಲ.')}</p> : <ul className="grid sm:grid-cols-2 gap-gutter-sm">{all.map(p => <li key={p.icon + p.id} className="p-3 rounded-lg border border-outline-variant flex items-center gap-gutter-sm"><Icon n={p.icon} className="text-primary" /><span className="min-w-0"><span className="block font-label text-label-md truncate">{p.label}</span><span className="font-mono text-mono-sm text-on-surface-variant">{p.distance_m} m</span></span></li>)}</ul>}</div>;
}
export function Crowd({ c }: { c: Row | null | undefined }) {
  const { L } = useLang();
  if (!c) return null;
  return <div className="flex flex-wrap items-center gap-gutter-sm muted"><Badge s={c.level} /><span>{L(`Estimate only: ${c.density} people per square metre. This never decides the application.`, `ಅಂದಾಜು ಮಾತ್ರ: ಪ್ರತಿ ಚದರ ಮೀಟರ್‌ಗೆ ${c.density} ಜನ. ಇದು ಅರ್ಜಿಯನ್ನು ನಿರ್ಧರಿಸುವುದಿಲ್ಲ.`)}</span></div>;
}

export function Apply() {
  const { step = 'details' } = useParams(), [params] = useSearchParams(), id = params.get('id'), { L } = useLang();
  const { data: ref, error: e1 } = useGet('/map/reference'), { data: app, error: e2, reload } = useGet(id ? `/applications/${id}` : null, ['notification']), { data: mine, error: e3 } = useGet(id ? null : '/applications?limit=1'); // shows the decision of an office at once
  const i = steps.indexOf(step);
  if (i < 0 || (!id && i > 0)) return <Navigate replace to="/apply/details" />;
  // Each person has one application, so opening the form again leads to the one they already have.
  const own: Row | undefined = mine?.items[0];
  if (!id && own) return <Navigate replace to={own.status === 'draft' ? stepPath(own) : `/organiser/application/${own.id}`} />;
  if (!ref || (id ? !app : !mine)) return <OrganiserPage><Loading e={e1 ?? e2 ?? e3} /></OrganiserPage>;
  if (app && !app.editable) return <Navigate replace to={`/organiser/application/${id}`} />;
  const names = [['edit_document', L('1. Fill the form', '1. ಫಾರ್ಮ್ ತುಂಬಿ')], ['location_on', L('2. Mark the place', '2. ಸ್ಥಳ ಗುರುತಿಸಿ')], ['fact_check', L('3. Documents', '3. ದಾಖಲೆಗಳು')], ['route', L('4. Immersion', '4. ವಿಸರ್ಜನೆ')]];
  const Step = [Details, Place, Documents, Immersion][i];
  return <OrganiserPage><div className="max-w-5xl w-full mx-auto flex flex-col gap-gutter-lg">
    <Banner eyebrow={L('Pandal application', 'ಪೆಂಡಾಲ್ ಅರ್ಜಿ')} title={L(`Apply for ${ref.settings.festival_year} pandal permission`, `${ref.settings.festival_year} ಪೆಂಡಾಲ್ ಅನುಮತಿಗಾಗಿ ಅರ್ಜಿ ಸಲ್ಲಿಸಿ`)} text={L('Four simple steps: details, place, documents and immersion.', 'ನಾಲ್ಕು ಸರಳ ಹಂತಗಳು: ವಿವರ, ಸ್ಥಳ, ದಾಖಲೆ ಮತ್ತು ವಿಸರ್ಜನೆ.')} img="flag" alt="" />
    <ol data-tour="steps" aria-label={L('Application steps', 'ಅರ್ಜಿ ಹಂತಗಳು')} className="grid grid-cols-2 lg:grid-cols-4 gap-gutter-sm md:gap-gutter-md">{names.map(([icon, t], n) => { const c = `p-3 md:p-gutter-md rounded-lg flex items-center gap-2 font-label text-label-md ${n === i ? 'bg-primary text-on-primary' : 'bg-surface-container-low border border-outline-variant'}`, x = <><Icon n={icon} className={`!text-title-md ${n === i ? '' : 'text-primary'}`} />{t}</>; return <li key={t} aria-current={n === i ? 'step' : undefined}>{id && n !== i ? <Link className={c} to={`/apply/${steps[n]}?id=${id}`}>{x}</Link> : <span className={c}>{x}</span>}</li>; })}</ol>
    {app?.status === 'changes_needed' && app.remarks && <Note tone="warning"><strong>{L('Police asked for changes', 'ಪೊಲೀಸರು ಬದಲಾವಣೆ ಕೇಳಿದ್ದಾರೆ')}:</strong> {app.remarks}</Note>}{app && <SizeAsked a={app} />}
    <Step key={step + (id ?? '')} app={app} refData={ref} reload={reload} /></div></OrganiserPage>;
}
/** Police asked for another pandal size. The organiser can take it with one click, or write a size in the form. */
export function SizeAsked({ a }: { a: Row }) {
  const { L } = useLang(), nav = useNavigate(), act = useAction();
  if (a.status !== 'changes_needed' || a.asked_length_ft == null || (a.asked_length_ft === a.length_ft && a.asked_width_ft === a.width_ft)) return null;
  const size = `${a.asked_length_ft} × ${a.asked_width_ft}`;
  return <section data-testid="size-asked" className="card p-gutter-md md:p-gutter-lg flex flex-col gap-gutter-sm"><h2 className="font-title text-title-md">{L(`Police ask for a pandal of ${size} ft`, `ಪೊಲೀಸರು ${size} ಅಡಿ ಪೆಂಡಾಲ್ ಕೇಳಿದ್ದಾರೆ`)}</h2><p className="muted">{L(`Your size is ${a.length_ft} × ${a.width_ft} ft. With a new size, the three offices must approve your letters again.`, `ನಿಮ್ಮ ಅಳತೆ ${a.length_ft} × ${a.width_ft} ಅಡಿ. ಅಳತೆ ಬದಲಿಸಿದರೆ ಮೂರೂ ಕಚೇರಿಗಳು ನಿಮ್ಮ ಪತ್ರಗಳನ್ನು ಮತ್ತೆ ಅನುಮೋದಿಸಬೇಕು.`)}</p><Fail e={act.error} />
    <button type="button" className="btn btn-primary self-start" disabled={act.busy} onClick={() => act.run(async () => { await call('PATCH', `/applications/${a.id}`, { length_ft: a.asked_length_ft, width_ft: a.asked_width_ft }); nav(`/apply/documents?id=${a.id}`); })}>{L(`Use ${size} ft`, `${size} ಅಡಿ ಬಳಸಿ`)}</button></section>;
}
type P = { app: Row | null; refData: Row; reload: () => Promise<void> };
function Actions({ back, busy, saved, last }: { back?: string; busy: boolean; saved: boolean; last?: boolean }) {
  const { L } = useLang();
  return <div className="pt-gutter-md border-t border-outline-variant flex flex-wrap items-center justify-between gap-gutter-md"><span className="small" role="status">{busy ? L('Please wait. Do not close this page.', 'ದಯವಿಟ್ಟು ಕಾಯಿರಿ. ಈ ಪುಟವನ್ನು ಮುಚ್ಚಬೇಡಿ.') : saved ? L('Draft saved', 'ಕರಡು ಉಳಿಸಲಾಗಿದೆ') : L('Each step is saved as a draft.', 'ಪ್ರತಿ ಹಂತ ಕರಡಾಗಿ ಉಳಿಯುತ್ತದೆ.')}</span><div className="flex flex-wrap gap-gutter-sm">{back && <Link className="btn btn-outline" to={back}>{L('Back', 'ಹಿಂದೆ')}</Link>}<button className="btn btn-outline" name="go" value="save" disabled={busy}>{L('Save Draft', 'ಕರಡು ಉಳಿಸಿ')}</button><button className="btn btn-primary" name="go" value="next" disabled={busy}>{last ? L('Send for police review', 'ಪೊಲೀಸ್ ಪರಿಶೀಲನೆಗೆ ಕಳುಹಿಸಿ') : L('Save and continue', 'ಉಳಿಸಿ ಮುಂದುವರಿಸಿ')}</button></div></div>;
}
const isNext = (e: FormEvent) => ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value !== 'save';
/** Leaves out empty boxes, so a half-filled step can be saved. */
const filled = (o: Row, numbers: string[] = []) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v != null).map(([k, v]) => [k, numbers.includes(k) ? Number(v) : v]));

function Details({ app, refData, reload }: P) {
  const { L, N, day, fieldFail } = useLang(), nav = useNavigate(), a = useAction(), [saved, setSaved] = useState(false), s = refData.settings, started = useRef<number | undefined>(app?.id);
  const [f, setF] = useState<Row>(() => ({ pandal_name: '', ward_no: '', address: '', length_ft: '', width_ft: '', idol_height_ft: '', start_date: s.festival_start, end_date: '', open_time: '06:00', close_time: '22:00', loudspeaker: false, ...Object.fromEntries(Object.entries(app ?? {}).filter(([, v]) => v != null)) }));
  const keys = ['pandal_name', 'ward_no', 'address', 'length_ft', 'width_ft', 'idol_height_ft', 'start_date', 'end_date', 'open_time', 'close_time', 'loudspeaker'];
  const box = (k: string, label: string, p: Row = {}) => <Field label={label} error={fieldFail(a.error, k)}><Input required value={f[k]} onChange={e => { setSaved(false); setF({ ...f, [k]: e.target.value }); }} {...p} /></Field>;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const next = isNext(e);
    if (next && !e.currentTarget.reportValidity()) return;
    a.run(async () => { /* One name for both. An older application keeps its separate mandali name until the name is changed. */ const samiti_name = app?.samiti_name && f.pandal_name === app.pandal_name ? app.samiti_name : f.pandal_name; const id = started.current ??= (await post('/applications')).id as number; /* a retry uses the same draft */ await call('PATCH', `/applications/${id}`, { ...filled({ ...Object.fromEntries(keys.map(k => [k, f[k]])), samiti_name }, ['ward_no', 'length_ft', 'width_ft', 'idol_height_ft']), step: next ? 2 : 1 }); if (app) await reload(); if (next) nav(`/apply/place?id=${id}`); else { setSaved(true); if (!app) nav(`/apply/details?id=${id}`, { replace: true }); } });
  };
  return <form noValidate onSubmit={submit} className="card p-gutter-md md:p-gutter-xl flex flex-col gap-gutter-lg"><h2 className="font-title text-title-lg">{L('Pandal & Idol Details', 'ಪೆಂಡಾಲ್ ಮತ್ತು ವಿಗ್ರಹದ ವಿವರ')}</h2><div className="grid md:grid-cols-2 gap-gutter-md">
    <div className="md:col-span-2">{box('pandal_name', L('Pandal / Mandali name', 'ಪೆಂಡಾಲ್ / ಮಂಡಳಿ ಹೆಸರು'), { minLength: 2, maxLength: 120 })}</div>
    <Field label={L('Ward & police station', 'ವಾರ್ಡ್ ಮತ್ತು ಪೊಲೀಸ್ ಠಾಣೆ')} error={fieldFail(a.error, 'ward_no')}><Select required value={String(f.ward_no)} onChange={v => setF({ ...f, ward_no: v })} options={[['', L('Choose ward', 'ವಾರ್ಡ್ ಆಯ್ಕೆಮಾಡಿ')], ...refData.wards.map((w: Row) => [String(w.no), `${w.no} — ${N(w)} (${N(w, 'station_name')})`] as [string, string])]} /></Field>{box('address', L('Street address', 'ಬೀದಿ ವಿಳಾಸ'), { minLength: 5, maxLength: 300 })}
    {box('length_ft', L('Pandal length (feet)', 'ಪೆಂಡಾಲ್ ಉದ್ದ (ಅಡಿ)'), { type: 'number', min: 1, max: 500, step: 0.1 })}{box('width_ft', L('Pandal width (feet)', 'ಪೆಂಡಾಲ್ ಅಗಲ (ಅಡಿ)'), { type: 'number', min: 1, max: 500, step: 0.1 })}{box('idol_height_ft', L('Clay idol height (feet)', 'ಮಣ್ಣಿನ ವಿಗ್ರಹದ ಎತ್ತರ (ಅಡಿ)'), { type: 'number', min: 0.5, max: 100, step: 0.1 })}<p className="muted self-end">{L('Festival dates', 'ಹಬ್ಬದ ದಿನಾಂಕಗಳು')}: {day(s.festival_start)} – {day(s.festival_end)}</p>
    {box('start_date', L('First day', 'ಮೊದಲ ದಿನ'), { type: 'date', min: s.festival_start, max: s.festival_end })}{box('end_date', L('Last day', 'ಕೊನೆಯ ದಿನ'), { type: 'date', min: f.start_date || s.festival_start, max: s.festival_end })}{box('open_time', L('Opens at', 'ತೆರೆಯುವ ಸಮಯ'), { type: 'time' })}{box('close_time', L('Closes at', 'ಮುಚ್ಚುವ ಸಮಯ'), { type: 'time' })}
  </div><label className="flex items-center gap-2 font-body text-body-md"><input type="checkbox" className="rounded-sm text-primary" checked={!!f.loudspeaker} onChange={e => { setSaved(false); setF({ ...f, loudspeaker: e.target.checked }); }} />{L('We want to use a loudspeaker', 'ನಾವು ಧ್ವನಿವರ್ಧಕ ಬಳಸಲು ಬಯಸುತ್ತೇವೆ')}</label><Fail e={a.error} /><Actions busy={a.busy} saved={saved} /></form>;
}

/** The ward whose centre is closest. Wards have no borders in the data, so this is only a hint. */
function closestWard(at: LatLng, wards: Row[]): Row | undefined {
  const far = (w: Row) => Math.hypot(w.location.lat - at.lat, (w.location.lng - at.lng) * Math.cos(at.lat * Math.PI / 180));
  return [...wards].sort((a, b) => far(a) - far(b))[0];
}
function Place({ app, refData, reload }: P) {
  const { L, N, fail, fieldFail } = useLang(), nav = useNavigate(), a = useAction(), gps = useAction(), [saved, setSaved] = useState(false);
  const ward = refData.wards.find((w: Row) => w.no === app!.ward_no), [at, setAt] = useState<LatLng | null>(app!.location), [f, setF] = useState<Row>({ expected_crowd: app!.expected_crowd ?? '', open_space_sqm: app!.open_space_sqm ?? '' });
  // A pin saved for another ward must not hide the ward chosen in step 1, so the map opens on the chosen ward.
  const [moved, setMoved] = useState(false), station = refData.stations.find((x: Row) => x.id === ward?.station_id), closest = at && ward ? closestWard(at, refData.wards) : undefined, other = closest && closest.no !== ward.no ? closest : undefined;
  const center: LatLng | undefined = at && (moved || !other) ? at : ward?.location;
  const areaMarkers: Marker[] = [...(ward && (!at || other) ? [{ key: 'ward', at: ward.location, icon: 'location_city', color: colors.purple, title: `${ward.no} — ${N(ward)}`, text: L('Selected ward', 'ಆಯ್ಕೆಮಾಡಿದ ವಾರ್ಡ್') }] : []), ...(station ? [{ key: 'station', at: station.location, icon: 'local_police', color: colors.grey, title: N(station) }] : [])];
  const { data: near } = useGet(at ? `/map/nearby?lat=${at.lat}&lng=${at.lng}&exclude=${app!.id}` : null), ok = Number(f.expected_crowd) > 0 && Number(f.open_space_sqm) > 0;
  const { data: crowd } = useGet(ok ? `/map/crowd-estimate?crowd=${Math.round(f.expected_crowd)}&space=${f.open_space_sqm}` : null);
  const pick = (p: LatLng) => { setSaved(false); setMoved(true); setAt({ lat: p.lat, lng: p.lng }); };
  const submit = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const next = isNext(e); if (next && !e.currentTarget.reportValidity()) return; if (next && !at) return a.setError({ code: 'VALIDATION', fields: { location: 'REQUIRED' } }); a.run(async () => { await call('PATCH', `/applications/${app!.id}`, { ...filled(f, ['expected_crowd', 'open_space_sqm']), ...(at ? { location: at } : {}), step: next ? 3 : 2 }); await reload(); next ? nav(`/apply/documents?id=${app!.id}`) : setSaved(true); }); };
  return <form noValidate onSubmit={submit} className="card p-gutter-md md:p-gutter-xl flex flex-col gap-gutter-lg"><div className="flex flex-wrap items-center justify-between gap-gutter-sm"><div><h2 className="font-title text-title-lg">{L('Mark the exact pandal place', 'ಪೆಂಡಾಲ್ ಸ್ಥಳವನ್ನು ನಿಖರವಾಗಿ ಗುರುತಿಸಿ')}</h2><p className="muted">{L('Tap the map to place the pin.', 'ಪಿನ್ ಇಡಲು ನಕ್ಷೆಯನ್ನು ಒತ್ತಿ.')}</p>{ward && <p className="font-label text-label-md mt-1" data-testid="area">{L('Selected area', 'ಆಯ್ಕೆಮಾಡಿದ ಪ್ರದೇಶ')}: {ward.no} — {N(ward)} ({N(ward, 'station_name')})</p>}</div><button type="button" className="btn btn-outline btn-sm" disabled={gps.busy} onClick={() => gps.run(async () => pick(await locate()))}><Icon n="my_location" className="!text-title-md" />{L('Use my location', 'ನನ್ನ ಸ್ಥಳ ಬಳಸಿ')}</button></div>
    {!!gps.error && <Note tone="warning">{fail(gps.error)}</Note>}{other && <Note tone="warning">{L(`Your pin looks closer to ${N(other)} than to ${N(ward)}. If you changed the ward, tap the map to move the pin.`, `ನಿಮ್ಮ ಪಿನ್ ${N(ward)} ಗಿಂತ ${N(other)} ಗೆ ಹತ್ತಿರವಿದೆ. ವಾರ್ಡ್ ಬದಲಿಸಿದ್ದರೆ, ಪಿನ್ ಸರಿಸಲು ನಕ್ಷೆಯನ್ನು ಒತ್ತಿ.`)}</Note>}
    <MapView label={L('Map to mark the pandal', 'ಪೆಂಡಾಲ್ ಗುರುತಿಸುವ ನಕ್ಷೆ')} center={center} circle={at && center === at ? near?.radius_m : undefined} onPick={pick} markers={[...areaMarkers, ...nearbyMarkers(near, N), ...(at ? [{ key: 'me', at, icon: 'location_on', color: colors.blue, title: L('Your pandal', 'ನಿಮ್ಮ ಪೆಂಡಾಲ್') }] : [])]} />
    {at ? <p className="font-mono text-mono-sm text-on-surface-variant" data-testid="pin">{at.lat.toFixed(5)}, {at.lng.toFixed(5)}{near?.digipin && ` · DIGIPIN ${near.digipin}`}</p> : fieldFail(a.error, 'location') && <span role="alert" className="text-error font-label text-label-md">{L('Mark the place on the map', 'ನಕ್ಷೆಯಲ್ಲಿ ಸ್ಥಳ ಗುರುತಿಸಿ')}</span>}<NearbyList n={near} />
    <div className="grid md:grid-cols-2 gap-gutter-md"><Field label={L('People at the busiest time', 'ಹೆಚ್ಚು ಜನ ಇರುವ ಸಮಯದಲ್ಲಿ ಎಷ್ಟು ಜನ')} error={fieldFail(a.error, 'expected_crowd')}><Input required type="number" min={1} step={1} value={f.expected_crowd} onChange={e => setF({ ...f, expected_crowd: e.target.value })} /></Field><Field label={L('Open space for people (square metres)', 'ಜನರಿಗೆ ಖಾಲಿ ಜಾಗ (ಚದರ ಮೀಟರ್)')} error={fieldFail(a.error, 'open_space_sqm')}><Input required type="number" min={1} step={0.1} value={f.open_space_sqm} onChange={e => setF({ ...f, open_space_sqm: e.target.value })} /></Field></div><Crowd c={crowd} />
    <Fail e={a.error} /><Actions back={`/apply/details?id=${app!.id}`} busy={a.busy} saved={saved} /></form>;
}

/** Tells the organiser what each decision means for them. */
function NextSteps({ app, ready, hasId, open }: { app: Row; ready: boolean; hasId: boolean; open: (o: Office) => void }) {
  const { L } = useLang(), letters: Partial<Record<Office, Row>> = app.letters, done = officeNames.filter(o => letters[o]?.status === 'approved').length, refused = officeNames.some(o => letters[o]?.status === 'rejected');
  const see = (o: Office, text: string) => <button type="button" className="btn btn-outline btn-sm" onClick={() => open(o)}>{text}</button>;
  const row = (key: string, icon: string, tone: string, text: ReactNode, action?: ReactNode) => <li key={key} className="py-3 flex flex-wrap items-center justify-between gap-gutter-sm"><span className="flex items-start gap-gutter-sm min-w-0 flex-1 basis-64"><Icon n={icon} className={`!text-title-lg ${tone}`} /><span className="font-body text-body-md min-w-0 break-words">{text}</span></span>{action && <span className="flex flex-wrap gap-gutter-sm">{action}</span>}</li>;
  return <section aria-label={L('What to do next', 'ಮುಂದೆ ಏನು ಮಾಡಬೇಕು')} aria-live="polite" data-testid="next-steps" className="p-gutter-md md:p-gutter-lg rounded-lg bg-surface-container-low border border-outline-variant"><div className="flex flex-wrap items-center justify-between gap-gutter-sm"><h3 className="font-title text-title-md">{L('What to do next', 'ಮುಂದೆ ಏನು ಮಾಡಬೇಕು')}</h3><span className="small">{L(`${done} of ${officeNames.length} offices approved`, `${officeNames.length} ರಲ್ಲಿ ${done} ಕಚೇರಿಗಳು ಅನುಮೋದಿಸಿವೆ`)}</span></div>
    <ul className="divide-y divide-outline-variant">{!hasId && row('id', 'upload_file', 'text-primary', L('Add your identity proof below.', 'ಕೆಳಗೆ ನಿಮ್ಮ ಗುರುತಿನ ಪುರಾವೆ ಸೇರಿಸಿ.'))}
      {officeNames.map(o => { const l = letters[o], who = L(...officeWords[o]);
        if (l?.status === 'approved') return row(o, 'check_circle', 'text-success', L(`${who} approved. Nothing to do.`, `${who} ಅನುಮೋದಿಸಿದೆ. ಏನೂ ಮಾಡಬೇಕಿಲ್ಲ.`), see(o, L('See letter', 'ಪತ್ರ ನೋಡಿ')));
        if (l?.status === 'pending') return row(o, 'schedule', 'text-warning', L(`${who} is reviewing your letter. Please wait.`, `${who} ನಿಮ್ಮ ಪತ್ರ ಪರಿಶೀಲಿಸುತ್ತಿದೆ. ದಯವಿಟ್ಟು ಕಾಯಿರಿ.`), see(o, L('See letter', 'ಪತ್ರ ನೋಡಿ')));
        if (l?.status === 'rejected') return row(o, 'cancel', 'text-error', <><strong>{L(`${who} rejected your letter.`, `${who} ನಿಮ್ಮ ಪತ್ರ ತಿರಸ್ಕರಿಸಿದೆ.`)}</strong> {L('Reason', 'ಕಾರಣ')}: {l.remarks}</>, <><Link className="btn btn-outline btn-sm" to={`/apply/details?id=${app.id}`}>{L('Correct details', 'ವಿವರ ಸರಿಪಡಿಸಿ')}</Link><Link className="btn btn-outline btn-sm" to={`/apply/place?id=${app.id}`}>{L('Correct place', 'ಸ್ಥಳ ಸರಿಪಡಿಸಿ')}</Link>{see(o, L('Open to send again', 'ಮತ್ತೆ ಕಳುಹಿಸಲು ತೆರೆಯಿರಿ'))}</>);
        return row(o, 'mail', 'text-primary', ready ? l ? L(`Your details changed. Send the letter to ${who} again.`, `ನಿಮ್ಮ ವಿವರ ಬದಲಾಗಿದೆ. ${who} ಗೆ ಮತ್ತೆ ಪತ್ರ ಕಳುಹಿಸಿ.`) : L(`Send the letter to ${who}.`, `${who} ಗೆ ಪತ್ರ ಕಳುಹಿಸಿ.`) : L(`Complete steps 1 and 2, then send the letter to ${who}.`, `ಹಂತ 1 ಮತ್ತು 2 ಪೂರ್ಣಗೊಳಿಸಿ, ನಂತರ ${who} ಗೆ ಪತ್ರ ಕಳುಹಿಸಿ.`), ready && see(o, L('Open letter', 'ಪತ್ರ ತೆರೆಯಿರಿ'))); })}
      {done === officeNames.length && hasId && row('go', 'arrow_forward', 'text-primary', <strong>{L('All offices approved. Choose the immersion time and send to the police.', 'ಎಲ್ಲಾ ಕಚೇರಿಗಳು ಅನುಮೋದಿಸಿವೆ. ವಿಸರ್ಜನಾ ಸಮಯ ಆಯ್ಕೆಮಾಡಿ ಪೊಲೀಸರಿಗೆ ಕಳುಹಿಸಿ.')}</strong>, <Link className="btn btn-primary btn-sm" to={`/apply/route?id=${app.id}`}>{L('Go to step 4', 'ಹಂತ 4 ಕ್ಕೆ ಹೋಗಿ')}</Link>)}</ul>
    {refused && <p className="small pt-gutter-sm">{L('If you change details in step 1 or 2, all three letters must be sent again. If nothing needs changing, you can send only the rejected letter again.', 'ಹಂತ 1 ಅಥವಾ 2 ರಲ್ಲಿ ವಿವರ ಬದಲಿಸಿದರೆ, ಮೂರೂ ಪತ್ರಗಳನ್ನು ಮತ್ತೆ ಕಳುಹಿಸಬೇಕು. ಬದಲಾವಣೆ ಬೇಡವಾದರೆ, ತಿರಸ್ಕೃತ ಪತ್ರವನ್ನು ಮಾತ್ರ ಮತ್ತೆ ಕಳುಹಿಸಬಹುದು.')}</p>}</section>;
}

function Documents({ app, reload }: P) {
  const { L, stamp } = useLang(), nav = useNavigate(), a = useAction(), up = useAction(), send = useAction(), [saved, setSaved] = useState(false), id = app!.documents.find((d: Row) => d.kind === 'organiser_id'), letters: Partial<Record<Office, Row>> = app!.letters, isSent = (o: Office) => ['pending', 'approved'].includes(letters[o]?.status), draft: Row = app!.letter_draft;
  const [params] = useSearchParams(), asked = params.get('office');
  // Opens the letter from the notification, or the first one that needs the organiser.
  const [office, setOffice] = useState<Office>(() => officeNames.find(o => o === asked) ?? officeNames.find(o => letters[o]?.status === 'rejected') ?? officeNames.find(o => !isSent(o)) ?? 'municipal'), letter = letters[office], who = L(...officeWords[office]);
  useEffect(() => { const o = officeNames.find(x => x === asked); if (o) setOffice(o); }, [asked]);
  const lack = (keys: string[]) => keys.some(k => draft[k] == null), details = lack(['samiti_name', 'pandal_name', 'ward_no', 'address', 'length_ft', 'width_ft', 'idol_height_ft', 'start_date', 'end_date', 'open_time', 'close_time']), place = lack(['location', 'expected_crowd', 'open_space_sqm']), name = L(...documentWords.organiser_id);
  const pick = (file: File) => up.run(async () => { if (file.size > 5 * 1024 * 1024) throw { code: 'FILE_TOO_LARGE' }; await call('POST', `/applications/${app!.id}/documents`, formData({ kind: 'organiser_id', file })); await reload(); });
  const submit = (e: FormEvent) => { e.preventDefault(); const next = isNext(e); if (next && (!id || !officeNames.every(isSent))) return a.setError({ code: 'DOCUMENTS_FIRST' }); a.run(async () => { await call('PATCH', `/applications/${app!.id}`, { step: next ? 4 : 3 }); await reload(); next ? nav(`/apply/route?id=${app!.id}`) : setSaved(true); }); };
  return <form onSubmit={submit} className="card p-gutter-md md:p-gutter-xl flex flex-col gap-gutter-lg"><div><h2 className="font-title text-title-lg">{L('Documents', 'ದಾಖಲೆಗಳು')}</h2><p className="muted">{L('Add your identity proof and send a letter to each of the three offices. The letters are filled in from steps 1 and 2.', 'ನಿಮ್ಮ ಗುರುತಿನ ಪುರಾವೆ ಸೇರಿಸಿ ಮತ್ತು ಮೂರೂ ಕಚೇರಿಗಳಿಗೆ ಪತ್ರ ಕಳುಹಿಸಿ. ಪತ್ರಗಳನ್ನು ಹಂತ 1 ಮತ್ತು 2 ರಿಂದ ತುಂಬಲಾಗಿದೆ.')}</p></div>
    <NextSteps app={app!} ready={!details && !place} hasId={!!id} open={o => { setOffice(o); send.setError(null); document.getElementById('letters')?.scrollIntoView({ block: 'start' }); }} />
    <section className="p-gutter-md rounded-lg border border-outline-variant grid md:grid-cols-2 gap-gutter-md items-center"><div><h3 className="font-title text-title-md">{name}</h3><div className="small">{id ? <a className="text-primary hover:underline break-all" target="_blank" rel="noreferrer" href={`/api/documents/${id.id}`}>{id.original_name}</a> : L('Required. JPG, PNG or PDF, up to 5 MB. In this demo use only made-up documents.', 'ಅಗತ್ಯ. JPG, PNG ಅಥವಾ PDF, 5 MB ವರೆಗೆ. ಈ ಡೆಮೊದಲ್ಲಿ ಕಾಲ್ಪನಿಕ ದಾಖಲೆಗಳನ್ನು ಮಾತ್ರ ಬಳಸಿ.')}</div></div><FilePick disabled={up.busy} onPick={pick} label={`${id ? L('Replace', 'ಬದಲಿಸಿ') : L('Choose file', 'ಫೈಲ್ ಆಯ್ಕೆ')}: ${name}`} /></section><Fail e={up.error} />
    <section id="letters" className="scroll-mt-20 flex flex-col gap-gutter-md"><h3 className="font-title text-title-md">{L('Letters', 'ಪತ್ರಗಳು')}</h3>
      <div role="tablist" aria-label={L('Choose a letter', 'ಪತ್ರ ಆಯ್ಕೆಮಾಡಿ')} className="grid md:grid-cols-3 gap-gutter-sm">{officeNames.map(o => { const l = letters[o]; return <button key={o} type="button" role="tab" id={`tab-${o}`} aria-controls="letter-panel" aria-selected={o === office} onClick={() => { setOffice(o); send.setError(null); }} className={`p-gutter-md rounded-lg border-2 flex flex-wrap items-center justify-between gap-gutter-sm text-left font-label text-label-lg ${o === office ? 'border-primary bg-surface-container-low' : 'border-outline-variant hover:bg-surface-container-low'}`}>{L(...officeWords[o])}<span data-testid={`status-${o}`}>{l && l.status !== 'withdrawn' ? <Badge s={l.status} /> : <Badge s="draft">{L('Not sent', 'ಕಳುಹಿಸಿಲ್ಲ')}</Badge>}</span></button>; })}</div>
      <div role="tabpanel" id="letter-panel" aria-labelledby={`tab-${office}`} className="flex flex-col gap-gutter-md">
      {letter?.status === 'pending' && <Note tone="info">{L(`Sent on ${stamp(letter.sent_at)}. ${who} is reviewing it. The decision will appear here.`, `${stamp(letter.sent_at)} ರಂದು ಕಳುಹಿಸಲಾಗಿದೆ. ${who} ಪರಿಶೀಲಿಸುತ್ತಿದೆ. ನಿರ್ಧಾರ ಇಲ್ಲಿ ಕಾಣುತ್ತದೆ.`)}</Note>}
      {letter?.status === 'approved' && <Note>{L(`${who} approved your letter.`, `${who} ನಿಮ್ಮ ಪತ್ರವನ್ನು ಅನುಮೋದಿಸಿದೆ.`)} {stamp(letter.decided_at)}{letter.remarks && <div>{letter.remarks}</div>}</Note>}
      {letter?.status === 'rejected' && <Note tone="error"><strong>{L(`${who} rejected your letter`, `${who} ನಿಮ್ಮ ಪತ್ರವನ್ನು ತಿರಸ್ಕರಿಸಿದೆ`)}:</strong> {letter.remarks}<div>{L('Correct the details in steps 1 and 2, then send it again.', 'ಹಂತ 1 ಮತ್ತು 2 ರಲ್ಲಿ ವಿವರ ಸರಿಪಡಿಸಿ, ನಂತರ ಮತ್ತೆ ಕಳುಹಿಸಿ.')}</div></Note>}
      {letter?.status === 'withdrawn' && <Note tone="warning">{L('You changed the details after sending the letter. Please send it again.', 'ಪತ್ರ ಕಳುಹಿಸಿದ ನಂತರ ನೀವು ವಿವರ ಬದಲಿಸಿದ್ದೀರಿ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಕಳುಹಿಸಿ.')}</Note>}
      {(details || place) && <Note tone="warning">{L('Some details for the letter are missing.', 'ಪತ್ರಕ್ಕೆ ಬೇಕಾದ ಕೆಲವು ವಿವರಗಳು ಇಲ್ಲ.')} <span className="inline-flex gap-gutter-sm">{details && <Link className="underline" to={`/apply/details?id=${app!.id}`}>{L('Open step 1', 'ಹಂತ 1 ತೆರೆಯಿರಿ')}</Link>}{place && <Link className="underline" to={`/apply/place?id=${app!.id}`}>{L('Open step 2', 'ಹಂತ 2 ತೆರೆಯಿರಿ')}</Link>}</span></Note>}
      <Letter office={office} c={isSent(office) ? letter!.content : draft} letter={isSent(office) ? letter : null} />
      <Fail e={send.error} />{!isSent(office) && <button type="button" className="btn btn-primary self-start" disabled={send.busy || details || place} onClick={() => send.run(async () => { await post(`/applications/${app!.id}/letters/${office}`); a.setError(null); await reload(); })}><Icon n="send" className="!text-title-md" />{letter ? L(`Send again: ${who}`, `ಮತ್ತೆ ಕಳುಹಿಸಿ: ${who}`) : L(`Send: ${who}`, `ಕಳುಹಿಸಿ: ${who}`)}</button>}</div></section>
    <Fail e={a.error} /><Actions back={`/apply/place?id=${app!.id}`} busy={a.busy} saved={saved} /></form>;
}

/** Immersion place, date and free time. Also used on the route page. */
export function SlotPicker({ refData, value, onChange, minDate }: { refData: Row; value: { point: string; date: string; at: string }; onChange: (v: { point: string; date: string; at: string }) => void; minDate?: string }) {
  const { L, N, time } = useLang(), s = refData.settings, { data } = useGet(value.point && value.date ? `/immersion-points/${value.point}/slots?date=${value.date}` : null);
  return <div className="grid md:grid-cols-3 gap-gutter-md"><Field label={L('Immersion place', 'ವಿಸರ್ಜನಾ ಸ್ಥಳ')}><Select required value={value.point} onChange={point => onChange({ ...value, point, at: '' })} options={[['', L('Choose place', 'ಸ್ಥಳ ಆಯ್ಕೆಮಾಡಿ')], ...refData.immersion_points.map((p: Row) => [String(p.id), N(p)] as [string, string])]} /></Field><Field label={L('Immersion date', 'ವಿಸರ್ಜನಾ ದಿನಾಂಕ')}><Input required type="date" min={minDate ?? s.festival_start} max={s.festival_end} value={value.date} onChange={e => onChange({ ...value, date: e.target.value, at: '' })} /></Field>
    <Field label={L('Immersion time', 'ವಿಸರ್ಜನಾ ಸಮಯ')}><select required className="input" value={value.at} onChange={e => onChange({ ...value, at: e.target.value })}><option value="">{L('Choose time', 'ಸಮಯ ಆಯ್ಕೆಮಾಡಿ')}</option>{(data?.items ?? []).map((x: Row) => { const free = x.capacity - x.booked, mine = x.at === value.at; return <option key={x.at} value={x.at} disabled={free <= 0 && !mine}>{time(x.at)} — {free > 0 ? L(`${free} free`, `${free} ಖಾಲಿ`) : L('Full', 'ಭರ್ತಿ')}</option>; })}</select></Field></div>;
}
export const slotOf = (a: Row, end?: string) => ({ point: a.immersion_point_id ? String(a.immersion_point_id) : '', date: a.immersion_at ? new Date(new Date(a.immersion_at).getTime() + 5.5 * 3600_000).toISOString().slice(0, 10) : end ?? '', at: a.immersion_at ?? '' });

function Immersion({ app, refData, reload }: P) {
  const { L, N } = useLang(), nav = useNavigate(), a = useAction(), [saved, setSaved] = useState(false), [v, setV] = useState(() => slotOf(app!, app!.end_date)), point = refData.immersion_points.find((p: Row) => String(p.id) === v.point);
  const missing = (a.error as Row)?.code === 'INCOMPLETE' ? Object.keys((a.error as Row).fields ?? {}) : [];
  useEffect(() => { setSaved(false); }, [v]);
  const stepFor = (k: string) => k in documentWords || k.endsWith('_letter') ? 'documents' : ['location', 'expected_crowd', 'open_space_sqm'].includes(k) ? 'place' : k === 'immersion_at' ? 'route' : 'details';
  const submit = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const next = isNext(e); if (next && !e.currentTarget.reportValidity()) return; a.run(async () => {
    try { await call('PATCH', `/applications/${app!.id}`, { step: 4, ...(v.at ? { immersion: { point_id: Number(v.point), at: v.at } } : {}) }); if (!next) { await reload(); return setSaved(true); } await post(`/applications/${app!.id}/submit`); }
    // On a weak connection the application can arrive while the reply is lost. Check before showing an error.
    catch (e) { if ((await get(`/applications/${app!.id}`).catch(() => null))?.status !== 'pending') throw e; }
    nav(`/organiser/application/${app!.id}?sent=1`); }); };
  return <form noValidate onSubmit={submit} className="card p-gutter-md md:p-gutter-xl flex flex-col gap-gutter-lg"><div><h2 className="font-title text-title-lg">{L('Choose immersion place and time', 'ವಿಸರ್ಜನಾ ಸ್ಥಳ ಮತ್ತು ಸಮಯ ಆಯ್ಕೆಮಾಡಿ')}</h2><p className="muted">{L('You can draw the procession route after sending.', 'ಕಳುಹಿಸಿದ ನಂತರ ಮೆರವಣಿಗೆ ಮಾರ್ಗ ಬಿಡಿಸಬಹುದು.')}</p></div><SlotPicker refData={refData} value={v} onChange={setV} minDate={app!.start_date} />
    <MapView label={L('Immersion places', 'ವಿಸರ್ಜನಾ ಸ್ಥಳಗಳು')} className="h-72" fit markers={[...refData.immersion_points.map((p: Row) => ({ key: 'i' + p.id, at: p.location, icon: 'water', color: p === point ? colors.approved : colors.blue, title: N(p) })), ...(app!.location ? [{ key: 'me', at: app!.location, icon: 'festival', color: colors.pending, title: app!.pandal_name ?? '' }] : [])]} />
    {officeNames.some(o => app!.letters[o]?.status !== 'approved') && <Note tone="warning">{L('You can send to the police after all three offices approve your letters.', 'ಮೂರೂ ಕಚೇರಿಗಳು ನಿಮ್ಮ ಪತ್ರಗಳನ್ನು ಅನುಮೋದಿಸಿದ ನಂತರ ಪೊಲೀಸರಿಗೆ ಕಳುಹಿಸಬಹುದು.')} <Link className="underline" to={`/apply/documents?id=${app!.id}`}>{L('See the letters', 'ಪತ್ರಗಳನ್ನು ನೋಡಿ')}</Link></Note>}
    {missing.length ? <Note tone="error">{L(...errors.INCOMPLETE)}<div className="flex flex-wrap gap-gutter-sm mt-2">{[...new Set(missing.map(stepFor))].map(s => <Link key={s} className="underline" to={`/apply/${s}?id=${app!.id}`}>{L('Open step', 'ಹಂತ ತೆರೆಯಿರಿ')} {steps.indexOf(s) + 1}</Link>)}</div></Note> : <Fail e={a.error} />}<Actions last back={`/apply/documents?id=${app!.id}`} busy={a.busy} saved={saved} /></form>;
}
