import { type ReactNode, Suspense, lazy, useEffect } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { type User, homeOf, useAuth, useLang } from './lib';
import { Loading, PublicPage } from './ui';
import { officeNames } from './words';
import { CheckPermit, Guidelines, Home, MyReports, Report, Track, VerifyQr } from './pages/public';
import { Login } from './pages/login';
import { Tour } from './Tour';

const page = <M extends Record<string, any>>(load: () => Promise<M>, name: keyof M) => lazy(async () => ({ default: (await load())[name] }));
const org = () => import('./pages/organiser'), apply = () => import('./pages/apply'), police = () => import('./pages/police'), police2 = () => import('./pages/police2'), police3 = () => import('./pages/police3'), admin = () => import('./pages/admin'), permit = () => import('./pages/permit'), office = () => import('./pages/office');
const [Dashboard, MyApplication, MyRoute, Safety, SafetyOne] = (['Dashboard', 'MyApplication', 'MyRoute', 'Safety', 'SafetyOne'] as const).map(n => page(org, n));
const [LiveMap, Applications, ApplicationReview, PoliceRoutes, RouteReview] = (['LiveMap', 'Applications', 'ApplicationReview', 'PoliceRoutes', 'RouteReview'] as const).map(n => page(police, n));
const [Inspections, InspectionOne, Complaints, ComplaintOne, Incidents, Reports] = (['Inspections', 'InspectionOne', 'Complaints', 'ComplaintOne', 'Incidents', 'Reports'] as const).map(n => page(police2, n));
const [PoliceDashboard, Verification, ImmersionLoad, Compliance, Notices] = (['PoliceDashboard', 'Verification', 'ImmersionLoad', 'Compliance', 'Notices'] as const).map(n => page(police3, n));
const [Users, Stations, Permissions, SettingsPage, History] = (['Users', 'Stations', 'Permissions', 'SettingsPage', 'History'] as const).map(n => page(admin, n));
const Letters = page(office, 'Letters'), LetterReview = page(office, 'LetterReview'), OfficeMap = page(office, 'OfficeMap'), OfficeLogin = page(office, 'OfficeLogin');
const choose = () => import('./pages/choose'), RouteChoices = page(choose, 'RouteChoices'), ChooseRoute = page(choose, 'ChooseRoute');
const Apply = page(apply, 'Apply'), Permit = page(permit, 'Permit');

function Message({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return <PublicPage><section className="card p-gutter-xl text-center flex flex-col items-center gap-gutter-md"><h1 className="font-headline text-headline-md">{title}</h1><p className="muted">{text}</p>{children}</section></PublicPage>;
}
function NoAccess() {
  const { L } = useLang(), { user } = useAuth();
  return <Message title={L('No access', 'ಪ್ರವೇಶ ಇಲ್ಲ')} text={L('Your account cannot open this page.', 'ನಿಮ್ಮ ಖಾತೆಯಿಂದ ಈ ಪುಟ ತೆರೆಯಲು ಆಗುವುದಿಲ್ಲ.')}><Link className="btn btn-primary" to={user ? homeOf(user) : '/'}>{L('Go to my page', 'ನನ್ನ ಪುಟಕ್ಕೆ ಹೋಗಿ')}</Link></Message>;
}
function NotFound() { const { L } = useLang(); return <Message title={L('Page not found', 'ಪುಟ ಸಿಗಲಿಲ್ಲ')} text={L('Check the address, or go to Home.', 'ವಿಳಾಸ ಪರಿಶೀಲಿಸಿ ಅಥವಾ ಮುಖಪುಟಕ್ಕೆ ಹೋಗಿ.')}><Link className="btn btn-primary" to="/">{L('Home', 'ಮುಖಪುಟ')}</Link></Message>; }
function For({ roles, children }: { roles: User['role'][]; children: ReactNode }) {
  const { user, ready } = useAuth(), at = useLocation();
  if (!ready) return <Loading />;
  if (!user) return <Navigate replace to={`/login?next=${encodeURIComponent(at.pathname + at.search)}`} />;
  return roles.includes(user.role) ? children : <NoAccess />;
}
const P = ({ children }: { children: ReactNode }) => <For roles={['officer', 'senior']}>{children}</For>;
const O = ({ children }: { children: ReactNode }) => <For roles={['organiser', 'public']}>{children}</For>;
const Office = ({ children }: { children: ReactNode }) => <For roles={officeNames}>{children}</For>;
const A = ({ children }: { children: ReactNode }) => <For roles={['admin']}>{children}</For>;

export function App() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return <><Tour /><Suspense fallback={<Loading />}><Routes>
    <Route path="/" element={<Home />} /><Route path="/login" element={<Login />} /><Route path="/public" element={<For roles={['public']}><MyReports /></For>} /><Route path="/report" element={<Report />} /><Route path="/track" element={<Track />} /><Route path="/check-permit" element={<CheckPermit />} /><Route path="/verify/:token" element={<VerifyQr />} /><Route path="/guidelines" element={<Guidelines />} />
    <Route path="/apply" element={<Navigate replace to="/apply/details" />} /><Route path="/apply/:step" element={<O><Apply /></O>} />
    <Route path="/organiser" element={<O><Dashboard /></O>} /><Route path="/organiser/application/:id" element={<O><MyApplication /></O>} /><Route path="/organiser/permit/:id" element={<O><Permit /></O>} /><Route path="/organiser/route" element={<O><MyRoute /></O>} /><Route path="/organiser/safety" element={<O><Safety /></O>} /><Route path="/organiser/safety/:id" element={<O><SafetyOne /></O>} />
    <Route path="/police" element={<Navigate replace to="/police/map" />} /><Route path="/police/map" element={<P><LiveMap /></P>} /><Route path="/police/applications" element={<P><Applications /></P>} /><Route path="/police/applications/:id" element={<P><ApplicationReview /></P>} /><Route path="/police/permit/:id" element={<P><Permit /></P>} />
    <Route path="/police/routes" element={<P><PoliceRoutes /></P>} /><Route path="/police/routes/choose" element={<P><RouteChoices /></P>} /><Route path="/police/routes/choose/:id" element={<P><ChooseRoute /></P>} /><Route path="/police/routes/:id" element={<P><RouteReview /></P>} /><Route path="/police/inspections" element={<P><Inspections /></P>} /><Route path="/police/inspections/:id" element={<P><InspectionOne /></P>} /><Route path="/police/complaints" element={<P><Complaints /></P>} /><Route path="/police/complaints/:id" element={<P><ComplaintOne /></P>} /><Route path="/police/incidents" element={<P><Incidents /></P>} /><Route path="/police/reports" element={<P><Reports /></P>} />
    <Route path="/police/dashboard" element={<P><PoliceDashboard /></P>} /><Route path="/police/verification" element={<P><Verification /></P>} /><Route path="/police/immersion" element={<P><ImmersionLoad /></P>} /><Route path="/police/compliance" element={<P><Compliance /></P>} /><Route path="/police/notices" element={<P><Notices /></P>} />
    <Route path="/admin" element={<Navigate replace to="/admin/users" />} /><Route path="/admin/users" element={<A><Users /></A>} /><Route path="/admin/stations" element={<A><Stations /></A>} /><Route path="/admin/routes" element={<A><RouteChoices /></A>} /><Route path="/admin/routes/:id" element={<A><ChooseRoute /></A>} /><Route path="/admin/permissions" element={<A><Permissions /></A>} /><Route path="/admin/settings" element={<A><SettingsPage /></A>} /><Route path="/admin/history" element={<A><History /></A>} />
    <Route path="/office" element={<Navigate replace to="/office/letters" />} /><Route path="/municipal/*" element={<Navigate replace to="/office/letters" />} /><Route path="/login/:office" element={<OfficeLogin />} /><Route path="/office/map" element={<Office><OfficeMap /></Office>} /><Route path="/office/letters" element={<Office><Letters /></Office>} /><Route path="/office/letters/:id" element={<Office><LetterReview /></Office>} />
    <Route path="*" element={<NotFound />} />
  </Routes></Suspense></>;
}
