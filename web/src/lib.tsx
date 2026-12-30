import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { io } from 'socket.io-client';
import { errors, fieldErrors, officeWords } from './words';

export type Row = Record<string, any>;
export type LatLng = { lat: number; lng: number };
export type User = { id: number; role: 'organiser' | 'public' | 'officer' | 'senior' | 'admin' | 'municipal' | 'electricity' | 'fire'; name: string; staffId: string | null; stationId: number | null; stationName: string | null; stationNameKn: string | null; tourDone: boolean };

// ---------- API ----------
let csrf = '';
let onLoggedOut = () => {};
export class ApiFail extends Error { constructor(public status: number, public code: string, public fields: Record<string, string> = {}) { super(code); } }
export async function call<T = Row>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch('/api' + url, { method, credentials: 'same-origin', headers: { ...(csrf && method !== 'GET' ? { 'X-CSRF-Token': csrf } : {}), ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) }, body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined });
  } catch { throw new ApiFail(0, 'NETWORK'); }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = data?.error;
    if (res.status === 401 && e?.code === 'LOGIN_REQUIRED') onLoggedOut();
    throw new ApiFail(res.status, e?.code ?? 'SERVER_ERROR', e?.fields);
  }
  return data;
}
export const get = <T = Row,>(u: string) => call<T>('GET', u);
export const post = <T = Row,>(u: string, b: unknown = {}) => call<T>('POST', u, b);
export const formData = (o: Record<string, any>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') f.append(k, v); return f; };

// ---------- Language ----------
export type Lang = 'en' | 'kn';
const LangCtx = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({ lang: 'en', setLang: () => {} });
/** Day, month, year in the same order in both languages. */
function dayText(d: Date, loc: string) {
  const p = new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata', numberingSystem: 'latn' }).formatToParts(d), of = (t: string) => p.find(x => x.type === t)?.value;
  return `${of('day')} ${of('month')} ${of('year')}`;
}
export function useLang() {
  const { lang, setLang } = useContext(LangCtx);
  return useMemo(() => {
    const L = (en: string, kn: string) => lang === 'kn' ? kn : en;
    const loc = lang === 'kn' ? 'kn-IN' : 'en-GB', IST = 'Asia/Kolkata';
    const asDate = (v: string) => new Date(v.length === 10 ? v + 'T12:00:00+05:30' : v);
    return {
      lang, setLang, L,
      /** Picks the Kannada column of a database row when it exists. */
      N: (r: Row | null | undefined, key = 'name'): string => (lang === 'kn' && r?.[key + '_kn']) || r?.[key] || '—',
      day: (v?: string | null) => v ? dayText(asDate(v), loc) : '—',
      time: (v?: string | null) => v ? asDate(v).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: IST }) : '—',
      stamp: (v?: string | null) => v ? asDate(v).toLocaleString(loc, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: IST, numberingSystem: 'latn' }) : '—',
      fail: (e: unknown) => { const w = errors[(e as ApiFail)?.code] ?? errors.SERVER_ERROR; return L(...w); },
      fieldFail: (e: unknown, key: string) => { const c = (e as ApiFail)?.fields?.[key]; return c ? L(...(fieldErrors[c] ?? fieldErrors.INVALID)) : undefined; },
    };
  }, [lang, setLang]);
}

// ---------- Login and live updates ----------
type Auth = { user: User | null; ready: boolean; demo: boolean; login: (u: User, token: string) => void; logout: () => Promise<void>; live: (f: (e: LiveEvent) => void) => () => void };
export type LiveEvent = { event: 'changed'; kind: string; id: number } | { event: 'notification'; type: string; params: Row; link: string };
const AuthCtx = createContext<Auth>(null!);
export const useAuth = () => useContext(AuthCtx);

export function Providers({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => localStorage.getItem('lang') === 'kn' ? 'kn' : 'en');
  const setLang = useCallback((l: Lang) => { localStorage.setItem('lang', l); setLangState(l); }, []);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const [state, setState] = useState<{ user: User | null; ready: boolean; demo: boolean }>({ user: null, ready: false, demo: false });
  const listeners = useRef(new Set<(e: LiveEvent) => void>());
  useEffect(() => {
    onLoggedOut = () => { csrf = ''; setState(s => ({ ...s, user: null })); };
    get('/auth/me').then(r => { csrf = r.csrfToken ?? ''; setState({ user: r.user, ready: true, demo: r.demoMode }); }).catch(() => setState(s => ({ ...s, ready: true })));
  }, []);
  const uid = state.user?.id;
  useEffect(() => {
    if (!uid) return;
    const s = io({ withCredentials: true });
    const send = (e: LiveEvent) => listeners.current.forEach(f => f(e));
    s.on('changed', d => send({ event: 'changed', ...d }));
    s.on('notification', d => send({ event: 'notification', ...d }));
    return () => { s.close(); };
  }, [uid]);
  const auth: Auth = {
    ...state,
    login: (user, token) => { csrf = token; setState(s => ({ ...s, user })); },
    logout: async () => { await post('/auth/logout').catch(e => { if (e.status !== 401) throw e; }); window.location.assign('/'); },
    live: useCallback(f => { listeners.current.add(f); return () => { listeners.current.delete(f); }; }, []),
  };
  return <LangCtx.Provider value={useMemo(() => ({ lang, setLang }), [lang, setLang])}><AuthCtx.Provider value={auth}>{children}</AuthCtx.Provider></LangCtx.Provider>;
}

/** Loads data, and loads it again when a matching live change arrives. */
export function useGet<T = Row>(url: string | null, liveKinds: string[] = []) {
  const [state, setState] = useState<{ url: string | null; data: T | null; error: unknown }>({ url: null, data: null, error: null });
  const latest = useRef(0);
  const reload = useCallback(async () => {
    if (!url) return;
    const n = ++latest.current;
    try { const data = await get<T>(url); if (n === latest.current) setState({ url, data, error: null }); }
    catch (error) { if (n === latest.current) setState(s => ({ url, data: s.url === url ? s.data : null, error })); }
  }, [url]);
  useEffect(() => { reload(); return () => { latest.current++; }; }, [reload]);
  const { live } = useAuth(), kinds = liveKinds.join();
  useEffect(() => {
    if (!kinds) return;
    let t: ReturnType<typeof setTimeout>;
    const off = live(e => { if (e.event === 'changed' ? kinds.split(',').includes(e.kind) : kinds.includes('notification')) { clearTimeout(t); t = setTimeout(reload, 250); } });
    return () => { clearTimeout(t); off(); };
  }, [live, kinds, reload]);
  const current = state.url === url;
  return { data: current ? state.data : null, error: current ? state.error : null, reload };
}
/** Runs an action, and keeps its busy and error state. */
export function useAction() {
  const [busy, setBusy] = useState(false), [error, setError] = useState<unknown>(null), running = useRef(false);
  // The ref blocks a second click at once, even before the button is drawn as disabled.
  const run = useCallback(async <T,>(f: () => Promise<T>): Promise<T | undefined> => { if (running.current) return; running.current = true; setBusy(true); setError(null); try { return await f(); } catch (e) { setError(e); } finally { running.current = false; setBusy(false); } }, []);
  return { busy, error, setError, run };
}
/** Asks for the browser position. Only call this from a click. */
export const locate = () => new Promise<LatLng & { accuracy: number }>((ok, fail) => navigator.geolocation
  ? navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }), () => fail(new ApiFail(0, 'GPS')), { enableHighAccuracy: true, timeout: 15000 }) : fail(new ApiFail(0, 'GPS')));

export const homeOf = (u: User) => u.role === 'organiser' ? '/organiser' : u.role === 'public' ? '/public' : u.role === 'admin' ? '/admin' : u.role in officeWords ? '/office/letters' : '/police/map';
/** Only internal pages that the role may open. Everything else falls back to the role's own start page. */
export function safeNext(next: string | null, u: User) {
  if (!next || !/^\/(?![/\\])/.test(next)) return homeOf(u);
  let url: URL; try { url = new URL(next, location.origin); } catch { return homeOf(u); }
  const areas = u.role === 'organiser' ? ['/organiser', '/apply'] : u.role === 'public' ? ['/public', '/organiser', '/apply', '/report', '/track', '/check-permit'] : u.role === 'admin' ? ['/admin'] : u.role in officeWords ? ['/office'] : ['/police'];
  return url.origin === location.origin && areas.some(a => url.pathname === a || url.pathname.startsWith(a + '/')) ? url.pathname + url.search : homeOf(u);
}
