import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { type User, homeOf, post, useAuth, useLang } from './lib';
import { TOUR_EVENT } from './ui';

/** at: what the box points to; the first visible match is used. page: opened first. follow: opens the page of the first link that matches. */
type Step = { at: string; page?: string; follow?: string; title: [string, string]; text: [string, string] };
/** A link in the menu. On a small screen the menu is closed, so the box points to the menu button. */
const menu = (to: string) => `nav a[href="${to}"], [data-tour="menu"]`;
const bell: Step = { at: '[data-tour="bell"]', title: ['Notifications', 'ಸೂಚನೆಗಳು'], text: ['Click the bell to see new decisions and messages. The red number shows how many are new.', 'ಹೊಸ ನಿರ್ಧಾರ ಮತ್ತು ಸಂದೇಶ ನೋಡಲು ಗಂಟೆ ಒತ್ತಿ. ಕೆಂಪು ಸಂಖ್ಯೆ ಹೊಸ ಸೂಚನೆಗಳನ್ನು ತೋರಿಸುತ್ತದೆ.'] };
const end: Step = { at: '[data-tour="help"]', title: ['See this tour again', 'ಈ ಪರಿಚಯ ಮತ್ತೆ ನೋಡಿ'], text: ['Click “Show me around” at any time to start the tour again.', 'ಪರಿಚಯವನ್ನು ಮತ್ತೆ ಆರಂಭಿಸಲು ಯಾವಾಗ ಬೇಕಾದರೂ “ಪರಿಚಯ ತೋರಿಸಿ” ಒತ್ತಿ.'] };

const guest: Step[] = [
  { page: '/', at: '[data-tour="apply"]', title: ['Apply for a pandal', 'ಪೆಂಡಾಲ್‌ಗೆ ಅರ್ಜಿ'], text: ['Click here first to ask for pandal permission. You log in with your mobile number, then fill four steps.', 'ಪೆಂಡಾಲ್ ಅನುಮತಿಗೆ ಮೊದಲು ಇಲ್ಲಿ ಒತ್ತಿ. ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯಿಂದ ಲಾಗಿನ್ ಮಾಡಿ, ನಂತರ ನಾಲ್ಕು ಹಂತ ತುಂಬಿ.'] },
  { page: '/', at: '[data-tour="track"]', title: ['Track your application', 'ಅರ್ಜಿ ಸ್ಥಿತಿ ನೋಡಿ'], text: ['Click here and type your application ID to see how far it is.', 'ಇಲ್ಲಿ ಒತ್ತಿ ಅರ್ಜಿ ಐಡಿ ನಮೂದಿಸಿ, ಅದು ಯಾವ ಹಂತದಲ್ಲಿದೆ ಎಂದು ನೋಡಿ.'] },
  { page: '/', at: '[data-tour="report"]', title: ['Report a problem', 'ಸಮಸ್ಯೆ ತಿಳಿಸಿ'], text: ['Click here to tell the police about noise, traffic or danger near a pandal.', 'ಪೆಂಡಾಲ್ ಹತ್ತಿರದ ಶಬ್ದ, ಸಂಚಾರ ಅಥವಾ ಅಪಾಯವನ್ನು ಪೊಲೀಸರಿಗೆ ತಿಳಿಸಲು ಇಲ್ಲಿ ಒತ್ತಿ.'] },
  { page: '/', at: menu('/check-permit'), title: ['Check a permit', 'ಅನುಮತಿ ಪರಿಶೀಲಿಸಿ'], text: ['Anyone can check here that a pandal permit is real and still valid.', 'ಪೆಂಡಾಲ್ ಅನುಮತಿ ನಿಜವೇ ಮತ್ತು ಮಾನ್ಯವೇ ಎಂದು ಯಾರು ಬೇಕಾದರೂ ಇಲ್ಲಿ ನೋಡಬಹುದು.'] },
  { page: '/', at: '[data-tour="language"]', title: ['Choose your language', 'ಭಾಷೆ ಆಯ್ಕೆಮಾಡಿ'], text: ['Click to change between English and Kannada.', 'ಇಂಗ್ಲಿಷ್ ಮತ್ತು ಕನ್ನಡದ ನಡುವೆ ಬದಲಿಸಲು ಒತ್ತಿ.'] },
  { page: '/', at: 'header a[href="/login"]', title: ['Log in', 'ಲಾಗಿನ್'], text: ['Click here if you already have an account, or work for the police or an office.', 'ನಿಮಗೆ ಈಗಾಗಲೇ ಖಾತೆ ಇದ್ದರೆ, ಅಥವಾ ನೀವು ಪೊಲೀಸ್ ಅಥವಾ ಕಚೇರಿ ಸಿಬ್ಬಂದಿಯಾಗಿದ್ದರೆ ಇಲ್ಲಿ ಒತ್ತಿ.'] },
  { page: '/login', at: '[data-tour="who"]', title: ['Say who you are', 'ನೀವು ಯಾರು ಎಂದು ತಿಳಿಸಿ'], text: ['Pick Organiser, Public, or Police, Offices & Admin. A mobile number can register only once.', 'ಆಯೋಜಕರು, ಸಾರ್ವಜನಿಕರು ಅಥವಾ ಪೊಲೀಸ್, ಕಚೇರಿ ಮತ್ತು ಆಡಳಿತ ಆಯ್ಕೆಮಾಡಿ. ಒಂದು ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ಒಮ್ಮೆ ಮಾತ್ರ ನೋಂದಣಿಯಾಗುತ್ತದೆ.'] },
  { page: '/login', at: '#login-panel button.btn-primary', title: ['Get your code', 'ಕೋಡ್ ಪಡೆಯಿರಿ'], text: ['Fill your name and number, click here, then type the 6-digit code to log in.', 'ಹೆಸರು ಮತ್ತು ಸಂಖ್ಯೆ ತುಂಬಿ ಇಲ್ಲಿ ಒತ್ತಿ, ನಂತರ 6 ಅಂಕಿಯ ಕೋಡ್ ನಮೂದಿಸಿ ಲಾಗಿನ್ ಮಾಡಿ.'] },
];
const applicant: Step[] = [
  { page: '/organiser', at: menu('/organiser'), title: ['My pandal', 'ನನ್ನ ಪೆಂಡಾಲ್'], text: ['Click here to come back to your own application and its status.', 'ನಿಮ್ಮ ಅರ್ಜಿ ಮತ್ತು ಅದರ ಸ್ಥಿತಿಗೆ ಹಿಂತಿರುಗಲು ಇಲ್ಲಿ ಒತ್ತಿ.'] },
  { page: '/organiser', at: '[data-tour="my-list"]', title: ['Your application', 'ನಿಮ್ಮ ಅರ್ಜಿ'], text: ['Its status is shown here. Use the button in the row to continue, see details or open the certificate.', 'ಅರ್ಜಿಯ ಸ್ಥಿತಿ ಇಲ್ಲಿದೆ. ಮುಂದುವರಿಸಲು, ವಿವರ ಅಥವಾ ಪ್ರಮಾಣಪತ್ರ ನೋಡಲು ಸಾಲಿನ ಬಟನ್ ಒತ್ತಿ.'] },
  { page: '/organiser', at: menu('/apply/details'), title: ['Application', 'ಅರ್ಜಿ'], text: ['Click here to fill the form. Each person can send one application for a festival.', 'ಫಾರ್ಮ್ ತುಂಬಲು ಇಲ್ಲಿ ಒತ್ತಿ. ಒಂದು ಹಬ್ಬಕ್ಕೆ ಒಬ್ಬರು ಒಂದು ಅರ್ಜಿ ಮಾತ್ರ ಸಲ್ಲಿಸಬಹುದು.'] },
  { page: '/apply/details', at: '[data-tour="steps"]', title: ['Four steps', 'ನಾಲ್ಕು ಹಂತಗಳು'], text: ['Go through them in order: details, place on the map, documents and office letters, then immersion.', 'ಕ್ರಮವಾಗಿ ಮುಂದುವರಿಯಿರಿ: ವಿವರ, ನಕ್ಷೆಯಲ್ಲಿ ಸ್ಥಳ, ದಾಖಲೆ ಮತ್ತು ಕಚೇರಿ ಪತ್ರಗಳು, ನಂತರ ವಿಸರ್ಜನೆ.'] },
  { page: '/apply/details', at: 'button[name="go"][value="save"]', title: ['Save Draft', 'ಕರಡು ಉಳಿಸಿ'], text: ['Click here to stop now and finish later.', 'ಈಗ ನಿಲ್ಲಿಸಿ ನಂತರ ಮುಗಿಸಲು ಇಲ್ಲಿ ಒತ್ತಿ.'] },
  { page: '/apply/details', at: 'button[name="go"][value="next"]', title: ['Save and continue', 'ಉಳಿಸಿ ಮುಂದುವರಿಸಿ'], text: ['Click here when a step is complete. The last step sends the application to the police, after all three offices approve your letters.', 'ಹಂತ ಪೂರ್ಣವಾದಾಗ ಇಲ್ಲಿ ಒತ್ತಿ. ಮೂರೂ ಕಚೇರಿಗಳು ಪತ್ರ ಅನುಮೋದಿಸಿದ ನಂತರ ಕೊನೆಯ ಹಂತ ಅರ್ಜಿಯನ್ನು ಪೊಲೀಸರಿಗೆ ಕಳುಹಿಸುತ್ತದೆ.'] },
  { page: '/organiser', at: menu('/organiser/route'), title: ['Procession route', 'ಮೆರವಣಿಗೆ ಮಾರ್ಗ'], text: ['After approval, click here to see the route and times that police chose.', 'ಅನುಮೋದನೆಯ ನಂತರ ಪೊಲೀಸರು ಆಯ್ಕೆ ಮಾಡಿದ ಮಾರ್ಗ ಮತ್ತು ಸಮಯ ನೋಡಲು ಇಲ್ಲಿ ಒತ್ತಿ.'] },
  { page: '/organiser', at: menu('/organiser/safety'), title: ['Safety', 'ಸುರಕ್ಷತೆ'], text: ['Click here to see inspection results and send a photo of a repair.', 'ತಪಾಸಣೆ ಫಲಿತಾಂಶ ನೋಡಲು ಮತ್ತು ದುರಸ್ತಿ ಫೋಟೋ ಕಳುಹಿಸಲು ಇಲ್ಲಿ ಒತ್ತಿ.'] },
  bell,
];
const reports: Step = { page: '/public', at: menu('/public'), title: ['My reports', 'ನನ್ನ ದೂರುಗಳು'], text: ['Click here to see the problems you reported and what happened to them.', 'ನೀವು ತಿಳಿಸಿದ ಸಮಸ್ಯೆಗಳು ಮತ್ತು ಅವುಗಳ ಸ್ಥಿತಿ ನೋಡಲು ಇಲ್ಲಿ ಒತ್ತಿ.'] };
const review = 'main a[href^="/police/applications/"]';
const police: Step[] = [
  { page: '/police/map', at: menu('/police/dashboard'), title: ['Dashboard', 'ಡ್ಯಾಶ್‌ಬೋರ್ಡ್'], text: ['Click here for the totals of applications, complaints and incidents.', 'ಅರ್ಜಿ, ದೂರು ಮತ್ತು ಘಟನೆಗಳ ಒಟ್ಟು ಸಂಖ್ಯೆ ನೋಡಲು ಇಲ್ಲಿ ಒತ್ತಿ.'] },
  { page: '/police/map', at: '[data-tour="layers"]', title: ['Live map', 'ನೇರ ನಕ್ಷೆ'], text: ['Click these buttons to show or hide pandals, complaints, incidents, processions and closed roads.', 'ಪೆಂಡಾಲ್, ದೂರು, ಘಟನೆ, ಮೆರವಣಿಗೆ ಮತ್ತು ಮುಚ್ಚಿದ ರಸ್ತೆ ತೋರಿಸಲು ಅಥವಾ ಮರೆಮಾಡಲು ಈ ಬಟನ್ ಒತ್ತಿ.'] },
  { page: '/police/map', at: menu('/police/applications'), title: ['Applications', 'ಅರ್ಜಿಗಳು'], text: ['Click here to see the applications you have to decide.', 'ನೀವು ನಿರ್ಧರಿಸಬೇಕಾದ ಅರ್ಜಿಗಳನ್ನು ನೋಡಲು ಇಲ್ಲಿ ಒತ್ತಿ.'] },
  { page: '/police/applications', at: '[data-tour="search"]', title: ['Find an application', 'ಅರ್ಜಿ ಹುಡುಕಿ'], text: ['Search by ID or name, or choose Pending to see only those that wait for you.', 'ಐಡಿ ಅಥವಾ ಹೆಸರಿನಿಂದ ಹುಡುಕಿ, ಅಥವಾ ಬಾಕಿ ಇರುವವುಗಳನ್ನು ಮಾತ್ರ ನೋಡಲು “ಬಾಕಿ ಇದೆ” ಆಯ್ಕೆಮಾಡಿ.'] },
  { page: '/police/applications', at: review, title: ['Open one', 'ಒಂದನ್ನು ತೆರೆಯಿರಿ'], text: ['Click Review or Open to see all details of a pandal. The next box shows that page.', 'ಪೆಂಡಾಲ್‌ನ ಎಲ್ಲಾ ವಿವರ ನೋಡಲು ಪರಿಶೀಲಿಸಿ ಅಥವಾ ತೆರೆಯಿರಿ ಒತ್ತಿ. ಮುಂದಿನ ಪೆಟ್ಟಿಗೆ ಆ ಪುಟವನ್ನು ತೋರಿಸುತ್ತದೆ.'] },
  { follow: review, at: '[data-tour="roads"]', title: ['Possible routes', 'ಸಾಧ್ಯ ಮಾರ್ಗಗಳು'], text: ['Compare the coloured routes to the immersion place. Click a number on the map to pick that route.', 'ವಿಸರ್ಜನಾ ಸ್ಥಳಕ್ಕೆ ಇರುವ ಬಣ್ಣದ ಮಾರ್ಗಗಳನ್ನು ಹೋಲಿಸಿ. ಮಾರ್ಗ ಆಯ್ಕೆಗೆ ನಕ್ಷೆಯಲ್ಲಿನ ಸಂಖ್ಯೆ ಒತ್ತಿ.'] },
  { follow: review, at: '[data-tour="verify"]', title: ['1. Verify the location', '1. ಸ್ಥಳ ಪರಿಶೀಲಿಸಿ'], text: ['Save your GPS position here; a site photo is optional. Without the position the pandal cannot be approved.', 'ನಿಮ್ಮ GPS ಸ್ಥಳ ಇಲ್ಲಿ ಉಳಿಸಿ; ಫೋಟೋ ಐಚ್ಛಿಕ. GPS ಸ್ಥಳ ಇಲ್ಲದೆ ಪೆಂಡಾಲ್ ಅನುಮೋದಿಸಲು ಆಗುವುದಿಲ್ಲ.'] },
  { follow: review, at: '[data-tour="decide"]', title: ['2. Decide', '2. ನಿರ್ಧರಿಸಿ'], text: ['Choose a route, then approve, ask for changes or reject. Write a reason for the last two.', 'ಮಾರ್ಗ ಆಯ್ಕೆ ಮಾಡಿ, ನಂತರ ಅನುಮೋದಿಸಿ, ಬದಲಾವಣೆ ಕೇಳಿ ಅಥವಾ ತಿರಸ್ಕರಿಸಿ. ಕೊನೆಯ ಎರಡಕ್ಕೆ ಕಾರಣ ಬರೆಯಿರಿ.'] },
  { page: '/police/applications', at: menu('/police/verification'), title: ['Site verification', 'ಸ್ಥಳ ಪರಿಶೀಲನೆ'], text: ['Click here for the list of places that still need a visit.', 'ಇನ್ನೂ ಭೇಟಿ ನೀಡಬೇಕಾದ ಸ್ಥಳಗಳ ಪಟ್ಟಿಗೆ ಇಲ್ಲಿ ಒತ್ತಿ.'] },
  { page: '/police/applications', at: menu('/police/routes'), title: ['Routes and immersion', 'ಮಾರ್ಗ ಮತ್ತು ವಿಸರ್ಜನೆ'], text: ['Click here to review routes, mark closed roads and follow processions.', 'ಮಾರ್ಗ ಪರಿಶೀಲಿಸಲು, ಮುಚ್ಚಿದ ರಸ್ತೆ ಗುರುತಿಸಲು ಮತ್ತು ಮೆರವಣಿಗೆ ಗಮನಿಸಲು ಇಲ್ಲಿ ಒತ್ತಿ.'] },
  { page: '/police/applications', at: menu('/police/inspections'), title: ['Inspections', 'ತಪಾಸಣೆಗಳು'], text: ['Click here for safety checks and repairs that are waiting.', 'ಸುರಕ್ಷತಾ ತಪಾಸಣೆ ಮತ್ತು ಬಾಕಿ ದುರಸ್ತಿಗಳಿಗೆ ಇಲ್ಲಿ ಒತ್ತಿ.'] },
  { page: '/police/applications', at: menu('/police/complaints'), title: ['Complaints', 'ದೂರುಗಳು'], text: ['Click here to give public complaints to an officer and close them.', 'ಸಾರ್ವಜನಿಕ ದೂರುಗಳನ್ನು ಅಧಿಕಾರಿಗೆ ನೀಡಲು ಮತ್ತು ಮುಕ್ತಾಯಗೊಳಿಸಲು ಇಲ್ಲಿ ಒತ್ತಿ.'] },
  { page: '/police/applications', at: menu('/police/incidents'), title: ['Incidents and alerts', 'ಘಟನೆ ಮತ್ತು ಎಚ್ಚರಿಕೆ'], text: ['Click here to record an incident and alert other stations.', 'ಘಟನೆ ದಾಖಲಿಸಲು ಮತ್ತು ಇತರ ಠಾಣೆಗಳನ್ನು ಎಚ್ಚರಿಸಲು ಇಲ್ಲಿ ಒತ್ತಿ.'] },
  { page: '/police/applications', at: menu('/police/reports'), title: ['Reports', 'ವರದಿಗಳು'], text: ['Click here to see totals and download them as PDF or Excel, if your account allows it.', 'ಒಟ್ಟು ಸಂಖ್ಯೆ ನೋಡಲು ಮತ್ತು ಅನುಮತಿ ಇದ್ದರೆ PDF ಅಥವಾ Excel ಡೌನ್‌ಲೋಡ್ ಮಾಡಲು ಇಲ್ಲಿ ಒತ್ತಿ.'] },
  bell,
];
const letter = 'main a[href^="/office/letters/"]';
const office: Step[] = [
  { page: '/office/letters', at: menu('/office/letters'), title: ['Your letters', 'ನಿಮ್ಮ ಪತ್ರಗಳು'], text: ['Click here to come back to all letters sent to your office.', 'ನಿಮ್ಮ ಕಚೇರಿಗೆ ಬಂದ ಎಲ್ಲಾ ಪತ್ರಗಳಿಗೆ ಹಿಂತಿರುಗಲು ಇಲ್ಲಿ ಒತ್ತಿ.'] },
  { page: '/office/letters', at: '[data-tour="letter-tabs"]', title: ['Pick a list', 'ಪಟ್ಟಿ ಆಯ್ಕೆಮಾಡಿ'], text: ['Click Pending to see only letters that wait for your decision.', 'ನಿಮ್ಮ ನಿರ್ಧಾರಕ್ಕೆ ಕಾಯುತ್ತಿರುವ ಪತ್ರಗಳನ್ನು ಮಾತ್ರ ನೋಡಲು ಬಾಕಿ ಒತ್ತಿ.'] },
  { page: '/office/letters', at: '[data-testid="letter-card"]', title: ['One letter', 'ಒಂದು ಪತ್ರ'], text: ['Read the details, then use the buttons on this card to open, approve or reject the letter.', 'ವಿವರ ಓದಿ, ನಂತರ ಪತ್ರ ತೆರೆಯಲು, ಅನುಮೋದಿಸಲು ಅಥವಾ ತಿರಸ್ಕರಿಸಲು ಈ ಕಾರ್ಡ್‌ನ ಬಟನ್ ಬಳಸಿ.'] },
  { follow: letter, at: '[data-testid="letter"]', title: ['The full letter', 'ಪೂರ್ಣ ಪತ್ರ'], text: ['Opening a letter shows everything the applicant sent, next to your optional site photo and your decision.', 'ಪತ್ರ ತೆರೆದರೆ ಅರ್ಜಿದಾರರು ಕಳುಹಿಸಿದ ಎಲ್ಲವೂ, ನಿಮ್ಮ ಸ್ಥಳದ ಫೋಟೋ ಮತ್ತು ನಿರ್ಧಾರ ಕಾಣುತ್ತದೆ.'] },
  { page: '/office/letters', at: menu('/office/map'), title: ['Pandal Map', 'ಪೆಂಡಾಲ್ ನಕ್ಷೆ'], text: ['Click here to see where the pandals are before you visit them.', 'ಭೇಟಿ ನೀಡುವ ಮೊದಲು ಪೆಂಡಾಲ್‌ಗಳು ಎಲ್ಲಿವೆ ಎಂದು ನೋಡಲು ಇಲ್ಲಿ ಒತ್ತಿ.'] },
  bell,
];
const admin: Step[] = [
  { page: '/admin/users', at: menu('/admin/users'), title: ['Users', 'ಬಳಕೆದಾರರು'], text: ['Click here to add staff accounts or turn them off.', 'ಸಿಬ್ಬಂದಿ ಖಾತೆ ಸೇರಿಸಲು ಅಥವಾ ನಿಲ್ಲಿಸಲು ಇಲ್ಲಿ ಒತ್ತಿ.'] },
  { page: '/admin/users', at: menu('/admin/stations'), title: ['Stations', 'ಠಾಣೆಗಳು'], text: ['Click here to change police stations and their places.', 'ಪೊಲೀಸ್ ಠಾಣೆಗಳು ಮತ್ತು ಅವುಗಳ ಸ್ಥಳ ಬದಲಿಸಲು ಇಲ್ಲಿ ಒತ್ತಿ.'] },
  { page: '/admin/users', at: menu('/admin/routes'), title: ['Procession routes', 'ಮೆರವಣಿಗೆ ಮಾರ್ಗಗಳು'], text: ['Click here to choose a route for an approved pandal.', 'ಅನುಮೋದಿತ ಪೆಂಡಾಲ್‌ಗೆ ಮಾರ್ಗ ಆಯ್ಕೆ ಮಾಡಲು ಇಲ್ಲಿ ಒತ್ತಿ.'] },
  { page: '/admin/users', at: menu('/admin/permissions'), title: ['Permissions', 'ಅನುಮತಿಗಳು'], text: ['Click here to decide what police officers may do.', 'ಪೊಲೀಸ್ ಅಧಿಕಾರಿಗಳು ಏನು ಮಾಡಬಹುದು ಎಂದು ನಿರ್ಧರಿಸಲು ಇಲ್ಲಿ ಒತ್ತಿ.'] },
  { page: '/admin/users', at: menu('/admin/settings'), title: ['Settings', 'ಸೆಟ್ಟಿಂಗ್‌ಗಳು'], text: ['Click here for the festival dates and warning distances.', 'ಹಬ್ಬದ ದಿನಾಂಕ ಮತ್ತು ಎಚ್ಚರಿಕೆ ದೂರಗಳಿಗೆ ಇಲ್ಲಿ ಒತ್ತಿ.'] },
  { page: '/admin/users', at: menu('/admin/history'), title: ['History', 'ಇತಿಹಾಸ'], text: ['Click here to see who did what, and when.', 'ಯಾರು, ಏನು, ಯಾವಾಗ ಮಾಡಿದರು ಎಂದು ನೋಡಲು ಇಲ್ಲಿ ಒತ್ತಿ.'] },
  bell,
];
const stepsFor = (u: User | null): Step[] => [...(!u ? guest : u.role === 'organiser' ? applicant : u.role === 'public' ? [reports, ...applicant] : u.role === 'admin' ? admin : u.role === 'officer' || u.role === 'senior' ? police : office), end];

const find = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].find(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
/** Tours that already started since the site was opened: 'guest' or an account number. */
const started = new Set<string | number>();
/** A visitor has no account, so the browser remembers that they skipped or finished the tour. For an account the server does. */
const GUEST = 'tour:visitor-done', guestDone = () => { try { return !!localStorage.getItem(GUEST); } catch { return false; } };
/** Only the browser tests set this, so the tour does not cover the page they test. */
const off = () => { try { return !!localStorage.getItem('tour:off'); } catch { return false; } };
type Rect = { x: number; y: number; w: number; h: number };
const PAD = 6, GAP = 14, WAIT = 4000;

/** A tour of the website: one small box at a time, next to the button it explains. Nothing is really clicked, so no decision or data can change. */
export function Tour() {
  const { user, ready } = useAuth(), { L } = useLang(), nav = useNavigate(), { pathname } = useLocation();
  const [i, setI] = useState(-1), [rect, setRect] = useState<Rect | null>(null), [height, setHeight] = useState(180);
  const box = useRef<HTMLDivElement>(null), shown = useRef<number[]>([]), back = useRef(false), from = useRef<Element | null>(null), opened = useRef('');
  // The home page has the same tour for everyone. Somebody who is logged in does not need its login steps.
  const who = user?.id ?? 'guest', here = pathname === '/' ? 'guest' : who, [kind, setKind] = useState<string | number>(here);
  const steps = kind === 'guest' ? stepsFor(null).filter(s => !user || !(s.page === '/login' || s.at.includes('/login'))) : stepsFor(user), step = steps[i] as Step | undefined;

  const stop = useCallback(() => { setI(-1); setRect(null); (from.current as HTMLElement | null)?.focus?.(); }, []);
  /** Skipped or finished: from now on it only starts with the button. */
  const done = useCallback(() => { stop(); if (kind === 'guest') { try { localStorage.setItem(GUEST, '1'); } catch { /* it may start again next time */ } } else post('/auth/tour-done').catch(() => { /* it may start again next time */ }); }, [kind, stop]);
  const start = useCallback(() => { from.current = document.activeElement; shown.current = []; opened.current = ''; back.current = false; started.add(here); setKind(here); setRect(null); setI(0); }, [here]);
  const next = () => { back.current = false; if (i + 1 >= steps.length) return done(); setRect(null); setI(i + 1); };
  const previous = () => { shown.current.pop(); const to = shown.current.pop(); if (to === undefined) return; back.current = true; setRect(null); setI(to); };

  useEffect(() => { window.addEventListener(TOUR_EVENT, start); return () => window.removeEventListener(TOUR_EVENT, start); }, [start]);
  // Starts by itself for a visitor on the home page, and for an account on its own first page, until that person skips or finishes it.
  const first = user ? !user.tourDone && (pathname === homeOf(user) || pathname === '/admin/users') : pathname === '/' && !guestDone();
  useEffect(() => { if (ready && first && !started.has(here) && !off()) { const t = setTimeout(start, 800); return () => clearTimeout(t); } }, [ready, first, here, start]);
  // Logging in or out changes the steps, so a running tour ends.
  useEffect(() => stop, [who, stop]);

  // Opens the page of the step, waits for its element, and then follows it while the page moves.
  useEffect(() => {
    if (!step) return;
    let frame = 0, last = '', placed = false; const began = performance.now(); let there = !step.page && !step.follow, moved = false;
    const skip = () => { back.current && shown.current.length ? setI(shown.current.pop()!) : i + 1 < steps.length ? setI(i + 1) : done(); };
    const tick = () => {
      const late = performance.now() - began;
      if (!there) {
        const link = step.follow && !opened.current ? find(step.follow)?.getAttribute('href') : null;
        if (link) opened.current = link;
        const to = step.page ?? opened.current;
        if (to) { if (location.pathname !== to) { nav(to); moved = true; } there = true; }
      }
      const el = there ? find(step.at) : undefined;
      if (el) {
        if (!placed) { placed = true; if (shown.current.at(-1) !== i) shown.current.push(i); el.scrollIntoView({ block: el.offsetHeight > innerHeight * 0.6 ? 'start' : 'center' }); if (el.offsetHeight > innerHeight * 0.6) scrollBy(0, -80); }
        const r = el.getBoundingClientRect(), key = [r.x, r.y, r.width, r.height].map(Math.round).join();
        if (key !== last) { last = key; setRect({ x: r.x, y: r.y, w: r.width, h: r.height }); }
      } else if (late > (!there || (step.page && location.pathname !== step.page) ? 700 : moved ? WAIT : 1500)) return skip(); // not on this person's page, for example nothing to decide
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [i, who]);
  const visible = !!rect;
  useEffect(() => { if (visible) { setHeight(box.current?.offsetHeight ?? 180); box.current?.querySelector<HTMLButtonElement>('[data-next]')?.focus({ preventScroll: true }); } }, [visible, i, L]);
  useEffect(() => {
    if (!step) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); return done(); }
      const b = [...box.current?.querySelectorAll('button') ?? []], at = b.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === 'Tab' && b.length) { e.preventDefault(); b[(at + (e.shiftKey ? -1 : 1) + b.length) % b.length].focus(); } };
    document.addEventListener('keydown', key, true); return () => document.removeEventListener('keydown', key, true);
  }, [step, done]);

  if (!step || !rect) return null;
  const W = Math.min(340, innerWidth - 24), bottom = rect.y + rect.h + PAD, fitsBelow = bottom + GAP + height < innerHeight, fitsAbove = rect.y - PAD - GAP - height > 0, middle = rect.x + rect.w / 2;
  // Below or above. Beside something tall, so its buttons stay visible. Only when nothing fits, over its lower edge.
  const side = fitsBelow || fitsAbove ? null : rect.x - PAD - GAP - W > 0 ? rect.x - PAD - GAP - W : rect.x + rect.w + PAD + GAP + W < innerWidth ? rect.x + rect.w + PAD + GAP : null;
  const top = fitsBelow ? bottom + GAP : fitsAbove ? rect.y - PAD - GAP - height : side !== null ? Math.min(Math.max(12, rect.y + 24), innerHeight - height - 16) : innerHeight - height - 16, left = side ?? Math.min(Math.max(12, middle - W / 2), innerWidth - W - 12), arrow = Math.min(Math.max(18, middle - left), W - 18);
  const inMenu = find(step.at)?.dataset.tour === 'menu';
  const inside = (e: { clientX: number; clientY: number }) => e.clientX >= rect.x - PAD && e.clientX <= rect.x + rect.w + PAD && e.clientY >= rect.y - PAD && e.clientY <= bottom;
  return <div className="no-print fixed inset-0 z-[1000]" onClick={e => { if (inside(e)) next(); }}>
    <div aria-hidden="true" className="fixed rounded-lg border-2 border-white pointer-events-none" style={{ left: rect.x - PAD, top: rect.y - PAD, width: rect.w + 2 * PAD, height: rect.h + 2 * PAD, boxShadow: '0 0 0 3px #0B57D0, 0 0 0 9999px rgb(0 0 0 / .55)' }} />
    <div ref={box} role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-text" data-testid="tour" onClick={e => e.stopPropagation()} className="fixed card shadow-lg p-gutter-md flex flex-col gap-gutter-sm" style={{ left, top, width: W }}>
      {(fitsBelow || fitsAbove) && <span aria-hidden="true" className="absolute w-3 h-3 rotate-45 bg-surface-container-lowest" style={{ left: arrow - 6, ...(fitsBelow ? { top: -6 } : { bottom: -6 }) }} />}
      <h2 id="tour-title" className="font-title text-title-md">{L(...step.title)}</h2><p id="tour-text" className="font-body text-body-md">{inMenu && <strong className="block">{L(`Open this menu, then choose “${step.title[0]}”.`, `ಈ ಪಟ್ಟಿ ತೆರೆದು “${step.title[1]}” ಆಯ್ಕೆಮಾಡಿ.`)}</strong>}{L(...step.text)}</p>
      <div aria-hidden="true" className="h-1 rounded-full bg-surface-container-high overflow-hidden"><div className="h-full bg-primary" style={{ width: `${100 * (i + 1) / steps.length}%` }} /></div>
      <div className="flex items-center justify-between gap-gutter-sm"><button type="button" className="font-label text-label-md text-on-surface-variant hover:underline py-2" onClick={done}>{L('Skip tour', 'ಪರಿಚಯ ಬಿಡಿ')}</button><span className="flex gap-gutter-sm">{shown.current.length > 1 && <button type="button" className="btn btn-outline btn-sm" onClick={previous}>{L('Back', 'ಹಿಂದೆ')}</button>}<button type="button" data-next className="btn btn-primary btn-sm" onClick={next}>{i + 1 === steps.length ? L('Finish', 'ಮುಗಿಸಿ') : L('Next', 'ಮುಂದೆ')}</button></span></div>
    </div></div>;
}
