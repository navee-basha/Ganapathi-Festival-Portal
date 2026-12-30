import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { type Row, call, useAction, useAuth, useGet, useLang } from '../lib';
import { type Line, MapView, type Marker, colors } from '../MapView';
import { Badge, Empty, Fail, Field, Icon, Input, Loading, Note, Pager, StaffPage, Table, Td } from '../ui';
import { restrictionLines } from './organiser';

const paint = [colors.blue, '#C2410C', colors.purple, '#0F766E', '#BE185D'];
const useBase = () => useAuth().user?.role === 'admin' ? '/admin/routes' : '/police/routes/choose';

/** Approved pandals. Those without an approved route come first. */
export function RouteChoices() {
  const { L, N, stamp } = useLang(), base = useBase(), [page, setPage] = useState(1), { data, error } = useGet(`/routes/choices?page=${page}`, ['route', 'application']);
  return <StaffPage title={L('Choose procession routes', 'ಮೆರವಣಿಗೆ ಮಾರ್ಗ ಆಯ್ಕೆ')} sub={L('Approved pandals. Open one to see its possible routes on a map.', 'ಅನುಮೋದಿತ ಪೆಂಡಾಲ್‌ಗಳು. ಸಾಧ್ಯ ಮಾರ್ಗಗಳನ್ನು ನಕ್ಷೆಯಲ್ಲಿ ನೋಡಲು ಒಂದನ್ನು ತೆರೆಯಿರಿ.')}>
    <section className="card overflow-hidden">{!data ? <Loading e={error} /> : !data.items.length ? <Empty>{L('No approved pandals yet.', 'ಇನ್ನೂ ಅನುಮೋದಿತ ಪೆಂಡಾಲ್‌ಗಳಿಲ್ಲ.')}</Empty> : <Table head={[L('Pandal', 'ಪೆಂಡಾಲ್'), L('Police station', 'ಪೊಲೀಸ್ ಠಾಣೆ'), L('Immersion', 'ವಿಸರ್ಜನೆ'), L('Route', 'ಮಾರ್ಗ'), '']}>{data.items.map((a: Row) => <tr key={a.application_id}>
      <Td><div className="font-title text-title-md">{a.pandal_name}</div><span className="font-mono text-mono-sm">{a.application_no}</span></Td><Td>{N(a, 'station_name')}</Td><Td>{N(a, 'immersion_name')}<div className="small">{stamp(a.immersion_at)}</div></Td>
      <Td>{a.route_status && a.route_status !== 'draft' ? <Badge s={a.route_status} /> : <span className="muted">{L('Not chosen', 'ಆಯ್ಕೆ ಮಾಡಿಲ್ಲ')}</span>}</Td>
      <Td className="text-right"><Link aria-label={`${L('Choose a route', 'ಮಾರ್ಗ ಆಯ್ಕೆ ಮಾಡಿ')}: ${a.pandal_name}`} className={`btn btn-sm ${a.route_status === 'approved' ? 'btn-outline' : 'btn-primary'}`} to={`${base}/${a.application_id}`}>{a.route_status === 'approved' ? L('Open', 'ತೆರೆಯಿರಿ') : L('Choose a route', 'ಮಾರ್ಗ ಆಯ್ಕೆ ಮಾಡಿ')}</Link></Td></tr>)}</Table>}{data && <Pager d={data} page={page} setPage={setPage} />}</section></StaffPage>;
}

/** The point of a route that is farthest from the other routes, so the numbers do not cover each other. */
function labelAt(list: Row[], i: number): [number, number] {
  const others = list.filter((_, n) => n !== i).flatMap(o => o.path as [number, number][]), p = list[i].path as [number, number][];
  if (!others.length) return p[Math.floor(p.length / 2)];
  const gap = (x: [number, number]) => Math.min(...others.map(y => (x[0] - y[0]) ** 2 + (x[1] - y[1]) ** 2));
  return p.map(x => ({ x, g: gap(x) })).reduce((a, b) => b.g > a.g ? b : a).x;
}

/** The day of the immersion with the chosen start time, in India time. */
export const startAt = (immersion: string, start: string) => `${new Date(new Date(immersion).getTime() + 5.5 * 3600_000).toISOString().slice(0, 10)}T${start}:00+05:30`;
/** Two hours before the immersion, for the time box. */
export const usualStart = (immersion: string) => time24(new Date(new Date(immersion).getTime() - 2 * 3600_000).toISOString());

/** All possible routes on one map. Pressing a number on the map picks that route. */
export function OptionsMap({ d, pick, onPick, className }: { d: Row; pick: number; onPick: (i: number) => void; className: string }) {
  const { L, N, stamp } = useLang(), list: Row[] = d.options, unique = (rows: Row[]) => Object.values(Object.fromEntries(rows.map(r => [r.id, r]))) as Row[];
  const order = [...list.keys()].filter(i => i !== pick).concat(pick < 0 ? [] : pick), zones = unique(list.flatMap(o => o.conflicts)), busy = unique(list.flatMap(o => o.busy_points));
  const lines: Line[] = [...order.map(i => ({ key: 'r' + i, points: list[i].path, color: paint[i], weight: i === pick ? 8 : 4 })), ...restrictionLines(zones)];
  const markers: Marker[] = [{ key: 's', at: d.pandal_location, icon: 'flag', color: colors.approved, title: d.pandal_name }, { key: 'e', at: d.immersion_location, icon: 'water', color: colors.blue, title: N(d, 'immersion_name') }, ...busy.map(b => ({ key: 'b' + b.id, at: b.location, icon: 'traffic', color: colors.rejected, title: N(b), text: L('Busy point', 'ದಟ್ಟಣೆ ಸ್ಥಳ') })),
    ...list.map((o, i) => { const [lat, lng] = labelAt(list, i); return { key: 'n' + i, at: { lat, lng }, icon: `counter_${i + 1}`, color: paint[i], title: `${L('Route', 'ಮಾರ್ಗ')} ${i + 1}`, onClick: () => onPick(i) }; })];
  return <><p className="muted">{L('From the pandal', 'ಪೆಂಡಾಲ್‌ನಿಂದ')} ({d.address}) {L('to', '→')} {N(d, 'immersion_name')}, {stamp(d.immersion_at)}</p><MapView fit label={L('Map of possible routes', 'ಸಾಧ್ಯ ಮಾರ್ಗಗಳ ನಕ್ಷೆ')} className={className} lines={lines} markers={markers} /><p className="small">{L('Routes come from a road map for cars. Check road width, overhead wires and one-way roads before you choose.', 'ಮಾರ್ಗಗಳು ಕಾರುಗಳ ರಸ್ತೆ ನಕ್ಷೆಯಿಂದ ಬಂದಿವೆ. ಆಯ್ಕೆ ಮಾಡುವ ಮೊದಲು ರಸ್ತೆ ಅಗಲ, ಮೇಲಿನ ತಂತಿ ಮತ್ತು ಏಕಮುಖ ರಸ್ತೆಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.')}</p></>;
}
/** The same routes as a list, with length, roads, closed roads and busy points. */
export function OptionsList({ list, pick, onPick, chosen = -1 }: { list: Row[]; pick: number; onPick: (i: number) => void; chosen?: number }) {
  const { L, N } = useLang();
  return <>{list.map((o, i) => <label key={o.key} className={`flex gap-gutter-sm p-gutter-md rounded-lg border cursor-pointer ${i === pick ? 'border-primary bg-surface-container-low' : 'border-outline-variant'}`}><input type="radio" name="route" className="mt-1 text-primary" checked={i === pick} onChange={() => onPick(i)} /><span className="flex flex-col gap-1 min-w-0"><span className="font-title text-title-md flex flex-wrap items-center gap-2"><span aria-hidden="true" className="inline-block w-6 h-1.5 rounded-full" style={{ background: paint[i] }} />{L('Route', 'ಮಾರ್ಗ')} {i + 1} · {(o.length_m / 1000).toFixed(1)} km{i === 0 && list.length > 1 && <span className="small">{L('Shortest', 'ಅತಿ ಚಿಕ್ಕದು')}</span>}{i === chosen && <Badge s="approved">{L('Chosen', 'ಆಯ್ಕೆಯಾಗಿದೆ')}</Badge>}</span>
          {!!o.roads.length && <span className="muted break-words">{o.roads.join(', ')}</span>}{!!o.conflicts.length && <span className="small !text-error">{L('Crosses a closed road', 'ಮುಚ್ಚಿದ ರಸ್ತೆ ದಾಟುತ್ತದೆ')}: {o.conflicts.map((z: Row) => N(z)).join(', ')}</span>}{!!o.busy_points.length && <span className="small">{L('Busy points', 'ದಟ್ಟಣೆ ಸ್ಥಳಗಳು')}: {o.busy_points.map((b: Row) => N(b)).join(', ')}</span>}</span></label>)}</>;
}
/** Shown while the roads are looked for, and when that fails. */
export function OptionsWait({ error, reload }: { error: unknown; reload: () => Promise<void> }) {
  const { L } = useLang(), [busy, setBusy] = useState(false);
  return error ? <><Fail e={error} /><button type="button" className="btn btn-primary self-start" disabled={busy} onClick={async () => { setBusy(true); await reload(); setBusy(false); }}>{L('Try again', 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ')}</button></> : <><Loading /><p className="muted" role="status">{L('Looking for possible routes. This can take about 10 seconds.', 'ಸಾಧ್ಯ ಮಾರ್ಗಗಳನ್ನು ಹುಡುಕಲಾಗುತ್ತಿದೆ. ಇದಕ್ಕೆ ಸುಮಾರು 10 ಸೆಕೆಂಡ್ ಬೇಕಾಗಬಹುದು.')}</p></>;
}

export function ChooseRoute() {
  const { id } = useParams(), { L, N } = useLang(), base = useBase(), { data, error, reload } = useGet(`/routes/choices/${id}`, ['route', 'application']);
  const back = <Link className="btn btn-outline btn-sm" to={base}><Icon n="arrow_back" className="!text-title-md" />{L('All pandals', 'ಎಲ್ಲಾ ಪೆಂಡಾಲ್')}</Link>;
  if (!data) return <StaffPage title={L('Choose a route', 'ಮಾರ್ಗ ಆಯ್ಕೆ ಮಾಡಿ')} right={back}><OptionsWait error={error} reload={reload} /></StaffPage>;
  return <StaffPage title={data.pandal_name} sub={`${data.application_no} · ${N(data, 'station_name')}`} right={back}>{data.valid_now ? <Chooser key={id} d={data} reload={reload} /> : <Note tone="warning">{L('The pandal must be approved first.', 'ಮೊದಲು ಪೆಂಡಾಲ್ ಅನುಮೋದನೆಯಾಗಬೇಕು.')}</Note>}</StaffPage>;
}
/** Choose or change the route of an approved pandal. Used on its own page and inside the application page. */
export function Chooser({ d, reload }: { d: Row; reload: () => Promise<void> }) {
  const { L, time } = useLang(), { user } = useAuth(), a = useAction(), list: Row[] = d.options, chosen = list.findIndex(o => o.chosen), started = !!d.progress && d.progress !== 'not_started';
  const [pick, setPick] = useState(Math.max(0, chosen)), [start, setStart] = useState(d.start_at ? time24(d.start_at) : usualStart(d.immersion_at)), [note, setNote] = useState('');
  const now = list[pick];
  const saved = pick === chosen && !!d.start_at && start === time24(d.start_at) && !note.trim();
  // After saving, bring the confirmation into view. It can be below the edge of a small screen.
  const done = useRef<HTMLDivElement>(null), sent = useRef(false);
  useEffect(() => { if (saved && sent.current) { sent.current = false; done.current?.scrollIntoView({ block: 'center' }); } }, [saved]);
  const save = () => a.run(async () => { await call('POST', `/routes/choices/${d.application_id}`, { key: now.key, start_at: startAt(d.immersion_at, start), note }); sent.current = true; setNote(''); await reload(); });
  return <>
    {chosen >= 0 && <Note><strong>{L(`Route ${chosen + 1} is chosen`, `ಮಾರ್ಗ ${chosen + 1} ಆಯ್ಕೆಯಾಗಿದೆ`)}</strong> · {L('The organiser can see it.', 'ಆಯೋಜಕರು ಇದನ್ನು ನೋಡಬಹುದು.')} {user?.role !== 'admin' && <Link className="underline" to={`/police/routes/${d.route_id}`}>{L('Open this route', 'ಈ ಮಾರ್ಗ ತೆರೆಯಿರಿ')}</Link>}</Note>}
    {chosen < 0 && ['pending', 'approved'].includes(d.route_status) && <Note tone="info">{d.route_status === 'pending' ? L('The organiser has sent their own route. Choosing one here replaces it.', 'ಆಯೋಜಕರು ತಮ್ಮದೇ ಮಾರ್ಗ ಕಳುಹಿಸಿದ್ದಾರೆ. ಇಲ್ಲಿ ಆಯ್ಕೆ ಮಾಡಿದರೆ ಅದು ಬದಲಾಗುತ್ತದೆ.') : L('Another route is already approved. Choosing one here replaces it.', 'ಬೇರೆ ಮಾರ್ಗ ಈಗಾಗಲೇ ಅನುಮೋದನೆಯಾಗಿದೆ. ಇಲ್ಲಿ ಆಯ್ಕೆ ಮಾಡಿದರೆ ಅದು ಬದಲಾಗುತ್ತದೆ.')}</Note>}
    <div className="grid xl:grid-cols-3 gap-gutter-lg items-start"><section className="xl:col-span-2 card p-gutter-md md:p-gutter-lg min-w-0 flex flex-col gap-gutter-md"><h2 className="font-title text-title-lg">{L('Possible routes', 'ಸಾಧ್ಯ ಮಾರ್ಗಗಳು')}</h2><OptionsMap d={d} pick={pick} onPick={setPick} className="h-[420px] lg:h-[560px]" /></section>
      <form className="card p-gutter-md md:p-gutter-lg flex flex-col gap-gutter-md min-w-0" onSubmit={e => { e.preventDefault(); save(); }}><fieldset disabled={started} className="flex flex-col gap-gutter-sm min-w-0"><legend className="font-title text-title-lg mb-gutter-sm">{L('Choose one', 'ಒಂದನ್ನು ಆಯ್ಕೆ ಮಾಡಿ')}</legend>
        <OptionsList list={list} pick={pick} onPick={setPick} chosen={chosen} />
        <Field label={L('Start time', 'ಆರಂಭ ಸಮಯ')} hint={`${L('Immersion is at', 'ವಿಸರ್ಜನೆ ಸಮಯ')} ${time(d.immersion_at)}`}><Input required type="time" value={start} onChange={e => setStart(e.target.value)} /></Field><Field label={L('Note to the organiser (optional)', 'ಆಯೋಜಕರಿಗೆ ಟಿಪ್ಪಣಿ (ಐಚ್ಛಿಕ)')}><textarea className="input" rows={2} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} /></Field></fieldset>
        {d.route_id && !started && <p className="small">{L('Stops that are away from the chosen road are removed.', 'ಆಯ್ಕೆ ಮಾಡಿದ ರಸ್ತೆಯಿಂದ ದೂರದ ನಿಲುಗಡೆಗಳನ್ನು ತೆಗೆಯಲಾಗುತ್ತದೆ.')}</p>}<Fail e={a.error} />
        {started ? <Note tone="info">{L('The procession has started, so the route cannot be changed here.', 'ಮೆರವಣಿಗೆ ಆರಂಭವಾಗಿದೆ, ಆದ್ದರಿಂದ ಮಾರ್ಗವನ್ನು ಇಲ್ಲಿ ಬದಲಿಸಲಾಗದು.')}</Note> : saved ? <div ref={done} className="flex flex-col gap-gutter-md"><Note><strong>{L(`Route ${pick + 1} is saved and sent to the organiser.`, `ಮಾರ್ಗ ${pick + 1} ಉಳಿಸಲಾಗಿದೆ ಮತ್ತು ಆಯೋಜಕರಿಗೆ ಕಳುಹಿಸಲಾಗಿದೆ.`)}</strong> {L('To change it, pick another route or time.', 'ಬದಲಿಸಲು ಬೇರೆ ಮಾರ್ಗ ಅಥವಾ ಸಮಯ ಆರಿಸಿ.')}</Note><button type="button" className="btn btn-primary" disabled><Icon n="check" className="!text-title-md" />{L(`Route ${pick + 1} chosen`, `ಮಾರ್ಗ ${pick + 1} ಆಯ್ಕೆಯಾಗಿದೆ`)}</button></div>
          : <button className="btn btn-primary" disabled={a.busy}>{a.busy ? L('Saving…', 'ಉಳಿಸಲಾಗುತ್ತಿದೆ…') : pick === chosen ? L('Save changes', 'ಬದಲಾವಣೆ ಉಳಿಸಿ') : chosen >= 0 ? L(`Change to route ${pick + 1}`, `ಮಾರ್ಗ ${pick + 1} ಕ್ಕೆ ಬದಲಿಸಿ`) : L(`Choose route ${pick + 1}`, `ಮಾರ್ಗ ${pick + 1} ಆಯ್ಕೆ ಮಾಡಿ`)}</button>}</form></div></>;
}
/** HH:MM in India time, for the time box. */
const time24 = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600_000).toISOString().slice(11, 16);
