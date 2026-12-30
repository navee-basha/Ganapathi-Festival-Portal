import { type FormEvent, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { type Row, post, safeNext, useAction, useAuth, useLang } from '../lib';
import { Fail, Field, Icon, Input, Loading, Note, Strip } from '../ui';
import { desks, officeNames } from '../words';

export function Login() {
  const { L, fieldFail } = useLang(), { user, ready, login } = useAuth(), [params] = useSearchParams(), next = params.get('next');
  const [tab, setTab] = useState<'organiser' | 'public' | 'staff'>(next?.startsWith('/police') || next?.startsWith('/admin') || next?.startsWith('/office') ? 'staff' : next?.startsWith('/public') || next?.startsWith('/report') ? 'public' : 'organiser');
  const [f, setF] = useState({ name: '', mobile: '', consent: false, code: '', staffId: '', password: '' }), [sent, setSent] = useState<Row | null>(null), a = useAction();
  const set = (k: keyof typeof f) => (e: { target: HTMLInputElement }) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  if (!ready) return <Loading />;
  if (user) return <Navigate replace to={safeNext(next, user)} />;
  const ask = async () => { const r = await a.run(() => post('/auth/otp/request', { name: f.name, mobile: f.mobile, consent: f.consent, role: tab })); if (r) { setSent(r); setF(v => ({ ...v, code: '' })); } };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (tab !== 'staff' && !sent) return ask();
    return a.run(async () => { const r = tab === 'staff' ? await post('/auth/staff/login', { staffId: f.staffId, password: f.password }) : await post('/auth/otp/verify', { mobile: f.mobile, code: f.code }); login(r.user, r.csrfToken); });
  };
  const tabBtn = (t: typeof tab, label: string) => <button type="button" role="tab" id={`tab-${t}`} aria-controls="login-panel" aria-selected={tab === t} onClick={() => { if (t === tab) return; setTab(t); setSent(null); setF(v => ({ ...v, consent: false, code: '' })); a.setError(null); }} className={`py-2 px-gutter-sm rounded font-label text-label-lg ${tab === t ? 'bg-surface-container-lowest text-primary border border-outline-variant' : 'text-on-surface-variant hover:text-on-surface'}`}>{label}</button>;
  return <div className="min-h-screen flex flex-col"><Strip />
    <header className="border-b border-outline-variant"><div className="max-w-7xl mx-auto px-gutter-md md:px-page-margin py-gutter-md flex items-center justify-between"><Link to="/" className="flex items-center gap-gutter-sm hover:text-primary"><Icon n="arrow_back" className="text-primary !text-title-lg" /><span className="font-title text-title-md">{L('Back to Home', 'ಮುಖಪುಟಕ್ಕೆ ಹಿಂತಿರುಗಿ')}</span></Link><span className="small hidden sm:inline">{L('Shivamogga Ganeshotsava', 'ಶಿವಮೊಗ್ಗ ಗಣೇಶೋತ್ಸವ')}</span></div></header>
    <main className="flex-1 grid grid-cols-1 lg:grid-cols-2">
      <div className="relative min-h-[180px] lg:min-h-full bg-surface-container-low overflow-hidden"><img src="/images/ganesha.webp" alt={L('Illustration of Ganapathi', 'ಗಣಪತಿಯ ಚಿತ್ರ')} className="absolute inset-0 w-full h-full object-cover brightness-105 saturate-110" /></div>
      <section className="flex items-center justify-center p-gutter-lg lg:p-16 border-t lg:border-t-0 lg:border-l border-outline-variant"><div className="w-full max-w-lg flex flex-col gap-gutter-lg">
        <div className="flex flex-col gap-gutter-xs"><h1 className="font-headline text-headline-lg-mobile md:text-headline-lg">{L('Log in', 'ಲಾಗಿನ್')}</h1><p className="muted">{tab === 'organiser' ? L('Use your mobile number. A new number creates an organiser account.', 'ನಿಮ್ಮ ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ಬಳಸಿ. ಹೊಸ ಸಂಖ್ಯೆಗೆ ಆಯೋಜಕರ ಖಾತೆ ತೆರೆಯುತ್ತದೆ.') : tab === 'public' ? L('For everyone. Use your name and mobile number to apply for a pandal, report problems and follow both.', 'ಎಲ್ಲರಿಗೂ. ಪೆಂಡಾಲ್‌ಗೆ ಅರ್ಜಿ ಹಾಕಲು, ಸಮಸ್ಯೆ ತಿಳಿಸಲು ಮತ್ತು ಅವುಗಳ ಸ್ಥಿತಿ ನೋಡಲು ನಿಮ್ಮ ಹೆಸರು ಮತ್ತು ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ಬಳಸಿ.') : L('For police, the municipal, electricity and fire offices, and administrators. Accounts are made by the administrator.', 'ಪೊಲೀಸ್, ಪಾಲಿಕೆ, ವಿದ್ಯುತ್ ಮತ್ತು ಅಗ್ನಿಶಾಮಕ ಕಚೇರಿ ಹಾಗೂ ನಿರ್ವಾಹಕರಿಗೆ. ಖಾತೆಗಳನ್ನು ನಿರ್ವಾಹಕರು ಮಾಡುತ್ತಾರೆ.')}</p></div>
        <div data-tour="who" role="tablist" aria-label={L('Who are you?', 'ನೀವು ಯಾರು?')} className="grid grid-cols-3 border border-outline-variant rounded p-1 bg-surface-container-low gap-1">{tabBtn('organiser', L('Organiser', 'ಆಯೋಜಕರು'))}{tabBtn('public', L('Public', 'ಸಾರ್ವಜನಿಕರು'))}{tabBtn('staff', L('Police, Offices & Admin', 'ಪೊಲೀಸ್, ಕಚೇರಿ ಮತ್ತು ಆಡಳಿತ'))}</div>
        <form id="login-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} onSubmit={submit} className="flex flex-col gap-gutter-md">
          {tab === 'staff' ? <>
            <Field label={L('Staff ID', 'ಸಿಬ್ಬಂದಿ ಐಡಿ')}><Input required maxLength={40} autoComplete="username" value={f.staffId} onChange={set('staffId')} placeholder="SMG-OFFICER-01" /></Field>
            <Field label={L('Password', 'ಪಾಸ್‌ವರ್ಡ್')}><Input required type="password" autoComplete="current-password" value={f.password} onChange={set('password')} /></Field>
          </> : !sent ? <>
            <Field label={L('Your name', 'ನಿಮ್ಮ ಹೆಸರು')} error={fieldFail(a.error, 'name')}><Input required minLength={2} maxLength={80} autoComplete="name" value={f.name} onChange={set('name')} /></Field>
            <Field label={L('Mobile number', 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ')} error={fieldFail(a.error, 'mobile')} hint={L('10-digit number', '10 ಅಂಕಿಯ ಸಂಖ್ಯೆ')}><Input required type="tel" inputMode="numeric" autoComplete="tel" value={f.mobile} onChange={set('mobile')} placeholder="90000 00001" /></Field>
            <label className="flex items-start gap-gutter-sm muted"><input required type="checkbox" checked={f.consent} onChange={set('consent')} className="mt-1 rounded-sm border-outline text-primary" />{tab === 'public' ? L('I agree that my name and number are used to handle my pandal application and the problems I report, and that the police can see them.', 'ನನ್ನ ಪೆಂಡಾಲ್ ಅರ್ಜಿ ಮತ್ತು ನಾನು ತಿಳಿಸುವ ಸಮಸ್ಯೆಗಳಿಗಾಗಿ ನನ್ನ ಹೆಸರು ಮತ್ತು ಸಂಖ್ಯೆ ಬಳಸಲು ಹಾಗೂ ಪೊಲೀಸರು ಅವುಗಳನ್ನು ನೋಡಲು ಒಪ್ಪುತ್ತೇನೆ.') : L('I agree that my name and number are used to handle my pandal application.', 'ನನ್ನ ಪೆಂಡಾಲ್ ಅರ್ಜಿಗಾಗಿ ನನ್ನ ಹೆಸರು ಮತ್ತು ಸಂಖ್ಯೆ ಬಳಸಲು ಒಪ್ಪುತ್ತೇನೆ.')}</label>
          </> : <>
            {sent.demoCode ? <Note tone="info">{L('Demo code', 'ಡೆಮೊ ಕೋಡ್')}: <strong data-testid="demo-code" className="font-mono text-title-lg">{sent.demoCode}</strong></Note> : <Note>{L('We sent a code to your mobile.', 'ನಿಮ್ಮ ಮೊಬೈಲ್‌ಗೆ ಕೋಡ್ ಕಳುಹಿಸಿದ್ದೇವೆ.')}</Note>}
            <Field label={L('6-digit code', '6 ಅಂಕಿಯ ಕೋಡ್')} hint={L('Works for 5 minutes', '5 ನಿಮಿಷ ಕೆಲಸ ಮಾಡುತ್ತದೆ')}><Input required autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={f.code} onChange={set('code')} /></Field>
            <div className="flex justify-between"><button type="button" className="font-label text-label-md text-primary hover:underline" onClick={() => { setSent(null); a.setError(null); }}>{L('Change number', 'ಸಂಖ್ಯೆ ಬದಲಿಸಿ')}</button><button type="button" disabled={a.busy} className="font-label text-label-md text-primary hover:underline" onClick={ask}>{L('Send a new code', 'ಹೊಸ ಕೋಡ್ ಕಳುಹಿಸಿ')}</button></div>
          </>}
          <Fail e={a.error} /><button className="btn btn-primary !py-3" disabled={a.busy}>{tab !== 'staff' && !sent ? L('Get code', 'ಕೋಡ್ ಪಡೆಯಿರಿ') : L('Log in', 'ಲಾಗಿನ್')}</button>
        </form>{tab === 'staff' && <nav aria-label={L('Department portals', 'ಇಲಾಖೆಗಳ ಪೋರ್ಟಲ್')} className="pt-gutter-lg border-t border-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm"><span className="small">{L('Department portals', 'ಇಲಾಖೆಗಳ ಪೋರ್ಟಲ್')}:</span><span className="flex flex-wrap gap-gutter-md">{officeNames.map(o => <Link key={o} className="font-label text-label-md text-primary hover:underline py-1" to={`/login/${o}`}>{L(...desks[o].name)}</Link>)}</span></nav>}</div></section>
    </main></div>;
}
