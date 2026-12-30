import { type Browser, type Page, expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { toured } from './playwright.config';

const root = resolve(import.meta.dirname, '..'), IDS = { officer: 'SMG-OFFICER-01', senior: 'SMG-SENIOR-01', admin: 'SMG-ADMIN-01', municipal: 'SMG-MUNICIPAL-01', electricity: 'SMG-ELECTRIC-01', fire: 'SMG-FIRE-01' };
const PNG = { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') };
const PDF = { name: 'paper.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%fictional') };

function watch(page: Page) { const bad: string[] = []; page.on('pageerror', e => bad.push(e.message)); page.on('response', r => { if (r.status() >= 500) bad.push(`${r.status()} ${r.url()}`); }); return bad; }
async function person(browser: Browser) { const c = await browser.newContext({ storageState: toured, baseURL: 'http://localhost:5174', geolocation: { latitude: 13.9299, longitude: 75.5681 }, permissions: ['geolocation'], viewport: { width: 1360, height: 850 } }); const page = await c.newPage(); return { page, bad: watch(page) }; }
async function organiser(page: Page, mobile: string, name = 'Test Organiser') {
  await page.getByLabel('Your name').fill(name); await page.getByLabel('Mobile number').fill(mobile); await page.getByRole('checkbox').check(); await page.getByRole('button', { name: 'Get code' }).click();
  await expect(page.getByText('Demo code')).toBeVisible();
  await page.getByLabel('6-digit code').fill(await page.getByTestId('demo-code').innerText()); await page.locator('form').getByRole('button', { name: 'Log in' }).click();
}
async function staff(page: Page, who: keyof typeof IDS) {
  const pw = JSON.parse(readFileSync(resolve(root, '.local/e2e/passwords.json'), 'utf8'));
  const office = ['municipal', 'electricity', 'fire'].includes(who);
  if (office) await page.goto(`/login/${who}`); else { await page.goto('/login'); await page.getByRole('tab', { name: 'Police, Offices & Admin' }).click(); }
  await page.getByLabel('Staff ID').fill(IDS[who]); await page.getByLabel('Password').fill(pw[IDS[who]]); await page.locator('form').getByRole('button', { name: office ? /^Sign In to/ : 'Log in' }).click(); await expect(page).not.toHaveURL(/\/login/);
}

/** Step 3: identity proof, three letters, and the decisions of the offices. */
async function documents(o: Page, browser: Browser, name: string) {
  await expect(o.locator('input[type=file]')).toHaveCount(1); await o.getByLabel(/Choose file: .*identity/).setInputFiles(PDF); await expect(o.getByLabel(/Replace: .*identity/)).toBeAttached();
  const review = async (who: 'municipal' | 'electricity' | 'fire', title: string) => {
    await o.getByRole('tab', { name: title }).click(); await expect(o.getByTestId('letter')).toContainText(name); await o.getByRole('button', { name: `Send: ${title}` }).dblclick(); await expect(o.getByTestId(`status-${who}`)).toHaveText(/Pending/);
    const m = await person(browser); await staff(m.page, who); await expect(m.page).toHaveURL('/office/letters'); await m.page.getByLabel(/Search/).fill(name); await expect(m.page.getByTestId('letter-card')).toHaveCount(1); await expect(m.page.getByTestId('letter-card')).toContainText(name);
    if (who === 'electricity') return m; // decided on the card
    await m.page.getByRole('link', { name: /^Open (MUN|ELE|FIR)-/ }).click();
    await expect(m.page.getByTestId('letter')).toContainText(name); return m;
  };
  for (const [who, title] of [['electricity', 'MESCOM (electricity)'], ['fire', 'Fire department']] as const) { const x = await review(who, title); if (who === 'electricity') { await x.page.getByRole('button', { name: /^Reject ELE-/ }).click(); await x.page.getByRole('button', { name: 'Reject with this reason' }).click(); await expect(x.page.getByText('Please write the reason')).toBeVisible(); await x.page.getByRole('button', { name: 'Close' }).click(); } await x.page.getByRole('button', { name: /^Approve / }).click(); await expect(o.getByTestId(`status-${who}`)).toHaveText(/Approved/); expect(x.bad).toEqual([]); await x.page.context().close(); }
  return review('municipal', 'Municipal office');
}

test('full story', async ({ browser }) => {
  test.setTimeout(180_000); // the whole journey with three offices and the police
  const o = await person(browser), p = await person(browser), c = await person(browser), s = await person(browser), name = 'Story Pandal ' + Date.now();
  // 1–3
  await o.page.goto('/'); await expect(o.page).toHaveURL(/5174\/$/); await expect(o.page.getByRole('heading', { level: 1 })).toContainText('Pandal Permissions');
  await o.page.getByRole('main').getByRole('link', { name: 'Apply for a pandal' }).first().click(); await expect(o.page).toHaveURL('/login?next=/apply/details');
  await organiser(o.page, '9111100001'); await expect(o.page).toHaveURL('/apply/details');
  await staff(s.page, 'senior'); await s.page.goto('/police/reports'); const before = Number(await s.page.getByTestId('total-applications').innerText()), beforeOk = Number(await s.page.getByTestId('total-approved').innerText()), closed = Number((await s.page.getByTestId('total-closed').innerText()).split('/')[0]);
  // 4
  await o.page.getByLabel('Pandal / Mandali name').fill(name); await o.page.getByLabel(/^Ward/).selectOption('14'); await o.page.getByLabel('Street address').fill('Near Main Circle');
  await o.page.getByLabel(/Pandal length/).fill('20'); await o.page.getByLabel(/Pandal width/).fill('16'); await o.page.getByLabel(/idol height/).fill('6'); await o.page.getByLabel('Last day').fill('2027-09-10');
  await o.page.getByRole('button', { name: 'Save and continue' }).click(); await expect(o.page).toHaveURL(/\/apply\/place/);
  await o.page.getByRole('button', { name: 'Use my location' }).click(); await expect(o.page.getByTestId('pin')).toContainText('13.92990'); await o.page.getByLabel(/busiest time/).fill('400'); await o.page.getByLabel(/Open space/).fill('200'); await expect(o.page.getByText(/Estimate only: 2/)).toBeVisible();
  await o.page.getByRole('button', { name: 'Save and continue' }).click(); await expect(o.page).toHaveURL(/\/apply\/documents/);
  { const m = await documents(o.page, browser, name); await m.page.getByRole('button', { name: 'Reject' }).click(); await expect(m.page.getByText('Please write the reason')).toBeVisible(); await m.page.getByLabel('Remarks').fill('Please check the size'); await m.page.getByRole('button', { name: 'Reject' }).click(); await expect(m.page.getByRole('button', { name: 'Reject' })).toBeHidden();
    // The organiser sees it without reloading, and sends again
    await expect(o.page.getByTestId('next-steps')).toContainText('Municipal office rejected your letter. Reason: Please check the size'); await expect(o.page.getByTestId('next-steps')).toContainText('2 of 3 offices approved'); await o.page.getByRole('button', { name: 'Open to send again' }).click(); await expect(o.page.getByTestId('status-municipal')).toHaveText(/Rejected/); await o.page.getByRole('button', { name: 'Send again: Municipal office' }).click(); await expect(o.page.getByTestId('status-municipal')).toHaveText(/Pending/);
    await m.page.goto('/office/letters'); await m.page.getByLabel(/Search/).fill(name); await expect(m.page.getByTestId('letter-card')).toHaveCount(2); await m.page.getByRole('button', { name: /^Pending/ }).click(); await expect(m.page.getByTestId('letter-card')).toHaveCount(1); await m.page.getByRole('link', { name: /^Open MUN-/ }).click(); await expect(m.page).toHaveURL(/\/office\/letters\/\d+$/); await expect(m.page.getByTestId('letter')).toBeVisible(); await m.page.getByLabel(/^Add site photo/).setInputFiles(PNG); await expect(m.page.getByText(/^Site photo added ·/)).toBeVisible(); await expect(m.page.getByLabel('Replace site photo')).toBeAttached(); await m.page.getByRole('button', { name: 'Approve' }).click(); await expect(o.page.getByTestId('status-municipal')).toHaveText(/Approved/); await expect(o.page.getByRole('link', { name: 'Go to step 4' })).toBeVisible();
    // The map of the office shows the pins
    await m.page.goto('/office/map'); await expect(m.page.locator('.pin').first()).toBeAttached(); expect(m.bad).toEqual([]); }
  await o.page.getByRole('button', { name: 'Save and continue' }).click(); await expect(o.page).toHaveURL(/\/apply\/route/);
  await o.page.getByRole('combobox', { name: 'Immersion place' }).selectOption({ index: 1 }); await expect(o.page.getByLabel('Immersion time').locator('option:not([disabled])').nth(1)).toBeAttached(); await o.page.getByLabel('Immersion time').selectOption({ index: 3 });
  await o.page.getByRole('button', { name: 'Send for police review' }).click(); await expect(o.page.getByText(/^Sent\. Your application ID is/)).toBeVisible(); const no = await o.page.getByTestId('application-no').innerText(); expect(no).toMatch(/^SMG-2027-\d{4}$/); const appUrl = new URL(o.page.url()).pathname;
  // 5
  await staff(p.page, 'officer'); await expect(p.page).toHaveURL('/police/map'); await expect(p.page.locator(`[title="${name}"]`)).toBeAttached();
  await p.page.goto('/police/applications?status=pending'); await p.page.getByLabel(/Search/).fill(no); await p.page.getByRole('button', { name: 'Search' }).click(); await p.page.getByRole('link', { name: `Open ${no}` }).click(); await expect(p.page.getByRole('heading', { level: 1 })).toContainText(name); const policeUrl = p.page.url();
  // 6
  await p.page.getByRole('button', { name: 'Approve' }).click(); await expect(p.page.getByRole('alert')).toContainText(/verif/i);
  // 7
  await p.page.getByRole('button', { name: 'Use my GPS position' }).click(); await expect(p.page.getByTestId('position')).toContainText('GPS'); await p.page.getByLabel('Add site photo (optional)').setInputFiles(PNG); await p.page.getByRole('button', { name: 'Verify location' }).click(); await expect(p.page.getByText(/Location verified ·/)).toBeVisible();
  await p.page.getByRole('button', { name: 'Approve' }).click(); await expect(p.page.getByRole('link', { name: 'Open permit' })).toBeVisible();
  // 8
  await o.page.goto(appUrl); await o.page.getByRole('link', { name: 'Open permit' }).click(); await expect(o.page.getByText(name)).toBeVisible();
  const pdf = await o.page.request.get('/api' + new URL(o.page.url()).pathname.replace('/organiser/permit', '/permits') + '/pdf'); expect(pdf.status()).toBe(200); expect((await pdf.body()).subarray(0, 4).toString()).toBe('%PDF');
  const link = await o.page.getByTestId('verify-link').getAttribute('href'); expect(link).toMatch(/\/verify\/[\w-]{32,}$/); await c.page.goto(link!); await expect(c.page.getByText('This permit is valid')).toBeVisible(); await expect(c.page.getByRole('main')).not.toContainText('Test Organiser');
  // 9 route: the organiser draws one, then police choose one of the possible roads
  await o.page.goto('/organiser'); await expect(o.page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Procession route' })).toBeVisible();
  await o.page.goto('/organiser/route'); await o.page.getByRole('button', { name: 'Save route' }).click(); await o.page.getByRole('button', { name: 'Send route to police' }).click(); await expect(o.page.getByRole('button', { name: 'Send route to police' })).toBeHidden();
  await p.page.goto(policeUrl); await p.page.getByRole('link', { name: 'Procession route' }).click(); await p.page.getByRole('button', { name: 'Approve route' }).click(); await expect(p.page.getByText('Live procession update')).toBeVisible();
  await p.page.goto(policeUrl); await expect(p.page.getByRole('radio').nth(2)).toBeVisible(); await p.page.getByRole('radio').nth(1).check(); await p.page.getByRole('button', { name: 'Change to route 2' }).click(); await expect(p.page.getByText('Route 2 is saved and sent to the organiser.')).toBeInViewport();
  await o.page.goto('/organiser/route'); await expect(o.page.getByText('1.5 km')).toBeVisible(); await expect(o.page.getByRole('button', { name: 'Save route' })).toHaveCount(0); await p.page.getByRole('link', { name: 'Open this route' }).click(); await expect(p.page.getByText('Live procession update')).toBeVisible();
  await p.page.getByLabel('Procession state').selectOption('moving'); await p.page.getByRole('button', { name: 'Use my GPS position' }).click(); await expect(p.page.getByTestId('position')).toBeVisible(); await p.page.getByRole('button', { name: 'Send update' }).click(); await expect(p.page.getByRole('alert')).toHaveCount(0);
  // 9 inspection, with repair
  await p.page.goto(policeUrl); await p.page.getByRole('button', { name: 'Safety inspection' }).click(); await expect(p.page).toHaveURL(/\/police\/inspections\/\d+/);
  const boxes = p.page.locator('main article input[type=checkbox]'); await expect(boxes.first()).toBeVisible(); const n = await boxes.count(); expect(n).toBeGreaterThan(4);
  for (let i = 0; i < n; i++) { await boxes.nth(i).click(); await expect(boxes.nth(i)).toBeChecked(); await expect(boxes.nth(i)).toBeEnabled(); }
  await p.page.getByRole('button', { name: 'Use my GPS position' }).click(); await expect(p.page.getByTestId('position')).toBeVisible(); await p.page.getByLabel('Attach inspection photo (optional)').setInputFiles(PNG); await p.page.getByRole('button', { name: 'Save visit' }).click(); await expect(p.page.getByAltText('Inspection photo')).toBeVisible();
  await p.page.getByLabel('What must be repaired?').fill('Cover the open wire'); await p.page.getByLabel('Deadline').fill('2027-09-05T10:00'); await p.page.getByRole('button', { name: 'Ask for repair' }).click(); await expect(p.page.getByText('Cover the open wire')).toBeVisible();
  await o.page.goto('/organiser/safety'); await o.page.getByRole('main').getByRole('link', { name: new RegExp(name) }).click(); await o.page.getByLabel('Add repair photo').setInputFiles(PNG); await o.page.getByRole('button', { name: 'Send proof' }).click(); await expect(o.page.getByAltText('Repair proof')).toBeVisible();
  await p.page.reload(); await p.page.getByRole('button', { name: 'Accept repair' }).click(); await expect(p.page.getByRole('button', { name: 'Accept repair' })).toBeHidden(); await expect(p.page.getByText('Passed').first()).toBeVisible();
  // 10
  await c.page.goto('/report'); await c.page.getByLabel('What happened?').fill('Very loud speaker at night'); await expect(c.page.getByText(/Suggested:/)).toBeVisible(); await c.page.getByLabel('Ward').selectOption('14'); await c.page.getByLabel(/Your mobile number/).fill('9111100099'); await c.page.getByLabel(/Attach photo/).setInputFiles(PNG); await c.page.getByRole('button', { name: 'Send report' }).click();
  const cno = await c.page.getByTestId('complaint-no').innerText(), code = await c.page.getByTestId('tracking-code').innerText();
  await p.page.goto('/police/complaints'); await p.page.getByRole('link', { name: `Open ${cno}` }).click(); await p.page.getByLabel('Assign officer').selectOption({ index: 1 }); await expect(p.page.getByRole('listitem').filter({ hasText: /Assigned/ }).first()).toBeVisible();
  await p.page.getByRole('textbox', { name: 'Update' }).fill('Secret police note'); await p.page.getByRole('button', { name: 'Add update' }).click(); await expect(p.page.getByRole('listitem').filter({ hasText: 'Secret police note' })).toBeVisible();
  await p.page.getByRole('textbox', { name: 'Update' }).fill('Sound turned down'); await p.page.getByRole('button', { name: 'Close complaint' }).click(); await expect(p.page.getByRole('button', { name: 'Close complaint' })).toBeHidden();
  await c.page.goto('/track?type=report'); await c.page.getByLabel('Tracking number').fill(cno); await c.page.getByLabel('Private tracking code').fill(code); await c.page.getByRole('button', { name: 'Check status' }).click(); await expect(c.page.getByText('Sound turned down')).toBeVisible(); await expect(c.page.getByRole('main')).not.toContainText(/Secret police note|9111100099/);
  await s.page.goto('/police/reports'); await expect(s.page.getByTestId('total-applications')).toHaveText(String(before + 1)); await expect(s.page.getByTestId('total-approved')).toHaveText(String(beforeOk + 1)); await expect(s.page.getByTestId('total-closed')).toHaveText(new RegExp(`^${closed + 1} /`));
  for (const f of ['pdf', 'xlsx']) expect((await s.page.request.get(`/api/reports/export.${f}`)).status()).toBe(200);
  // another organiser sees nothing of this
  const x = await person(browser); await x.page.goto('/login?next=' + appUrl); await organiser(x.page, '9111100002', 'Other Organiser'); await expect(x.page).toHaveURL(appUrl); await expect(x.page.getByRole('alert')).toBeVisible(); await expect(x.page.getByRole('main')).not.toContainText(name);
  await x.page.goto('/police/map'); await expect(x.page.getByRole('heading', { name: 'No access' })).toBeVisible(); expect((await x.page.request.get('/api/map/live')).status()).toBe(403);
  for (const w of [o, p, c, s, x]) expect(w.bad).toEqual([]);
});

test('login, roles, return and log out', async ({ page }) => {
  const bad = watch(page);
  await page.goto('/organiser'); await expect(page).toHaveURL(/\/login\?next=%2Forganiser$/); await organiser(page, '9111100003'); await expect(page).toHaveURL('/organiser');
  await page.goto('/'); await page.getByRole('main').getByRole('link', { name: 'Apply for a pandal' }).first().click(); await expect(page).toHaveURL('/apply/details');
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toMatch(/token|session|csrf/i);
  await page.getByRole('button', { name: 'Log out' }).first().click(); await expect(page).toHaveURL(/5174\/$/); expect((await page.request.get('/api/applications')).status()).toBe(401);
  await staff(page, 'admin'); await expect(page).toHaveURL(/\/admin/); await page.goto('/police/applications'); await expect(page.getByRole('heading', { name: 'No access' })).toBeVisible();
  await page.goto('/admin/users'); await page.getByRole('button', { name: 'Add staff' }).click(); await page.getByLabel('Name', { exact: true }).fill('New Officer'); await page.locator('form').getByLabel('Staff ID').fill('SMG-OFFICER-77'); await page.locator('form').getByLabel('Station').selectOption({ index: 1 }); await page.getByRole('button', { name: 'Save' }).click(); await expect(page.getByTestId('new-password')).toContainText('SMG-OFFICER-77');
  for (const u of ['stations', 'permissions', 'settings', 'history']) { await page.goto('/admin/' + u); await expect(page.getByRole('heading', { level: 1 })).toBeVisible(); }
  await page.goto('/admin/settings'); await page.getByRole('button', { name: 'Save' }).click(); await expect(page.getByText('Saved')).toBeVisible();
  await page.goto('/login?next=https://evil.example'); await expect(page).toHaveURL(/5174\/admin/); expect(bad).toEqual([]);
});

test('live incident alert reaches police, on a phone in Kannada', async ({ browser }) => {
  const s = await person(browser), p = await person(browser); await staff(p.page, 'officer'); await expect(p.page).toHaveURL('/police/map'); await p.page.goto('/police/incidents'); await expect(p.page.getByRole('heading', { level: 1 })).toBeVisible();
  await staff(s.page, 'senior'); await expect(s.page).toHaveURL('/police/map'); await s.page.goto('/police/incidents'); await s.page.getByRole('button', { name: 'Record incident' }).click(); await s.page.getByLabel('What happened?').fill('Crowd near bridge'); await s.page.getByRole('combobox', { name: /Police station/ }).selectOption({ index: 2 }); await s.page.getByRole('button', { name: 'Use my GPS position' }).click(); await expect(s.page.getByTestId('position')).toBeVisible();
  for (const b of await s.page.locator('fieldset input[type=checkbox]').all()) await b.check(); await s.page.getByRole('button', { name: 'Save and send alert' }).click();
  await expect(p.page.getByRole('heading', { name: 'Crowd near bridge' })).toBeVisible();
  const phone = await browser.newContext({ storageState: toured, baseURL: 'http://localhost:5174', viewport: { width: 390, height: 844 } }), page = await phone.newPage(); await page.goto('/'); await page.getByRole('button', { name: /ಕನ್ನಡ/ }).first().click(); await expect(page.getByRole('heading', { level: 1 })).toContainText('ಪೆಂಡಾಲ್');
  for (const u of ['/', '/login', '/report', '/track', '/check-permit', '/guidelines']) { await page.goto(u); await expect(page.locator('main')).toBeVisible(); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), u).toBeLessThanOrEqual(0); }
  expect([...s.bad, ...p.bad]).toEqual([]);
});

test('double clicks and lost replies never send an application twice @after', async ({ browser }) => {
  const { page, bad } = await person(browser); await page.goto('/login?next=/apply/details'); await organiser(page, '9111100077'); await expect(page).toHaveURL('/apply/details');
  // The request reaches the server, but its first reply is lost on the way back.
  const lose = (url: RegExp, method: string) => { let n = 0; return page.route(url, async r => { if (r.request().method() !== method || n++) return r.continue(); await r.fetch(); await r.abort(); }); };
  await page.getByLabel('Pandal / Mandali name').fill('Once Only'); await page.getByLabel(/^Ward/).selectOption('17'); await page.getByLabel('Street address').fill('Near Gopala Circle');
  await page.getByLabel(/Pandal length/).fill('20'); await page.getByLabel(/Pandal width/).fill('16'); await page.getByLabel(/idol height/).fill('6'); await page.getByLabel('Last day').fill('2027-09-10');
  await lose(/\/api\/applications\/\d+$/, 'PATCH'); await page.getByRole('button', { name: 'Save and continue' }).click(); await expect(page.getByText(/Cannot reach the server/)).toBeVisible();
  await page.getByRole('button', { name: 'Save and continue' }).dblclick(); await expect(page).toHaveURL(/\/apply\/place/); await expect(page.getByTestId('area')).toContainText('17 — Gopala');
  await page.getByRole('region', { name: 'Map to mark the pandal' }).click({ position: { x: 300, y: 200 } }); await page.getByLabel(/busiest time/).fill('100'); await page.getByLabel(/Open space/).fill('200'); await page.getByRole('button', { name: 'Save and continue' }).click(); await expect(page).toHaveURL(/\/apply\/documents/);
  { const m = await documents(page, browser, 'Once Only'); await m.page.getByRole('button', { name: 'Approve' }).click(); await expect(page.getByTestId('status-municipal')).toHaveText(/Approved/); }
  await page.getByRole('button', { name: 'Save and continue' }).click(); await expect(page).toHaveURL(/\/apply\/route/);
  await page.getByRole('combobox', { name: 'Immersion place' }).selectOption({ index: 1 }); await expect(page.getByLabel('Immersion time').locator('option:not([disabled])').nth(1)).toBeAttached(); await page.getByLabel('Immersion time').selectOption({ index: 5 });
  let sends = 0; page.on('request', r => { if (r.url().endsWith('/submit')) sends++; }); await lose(/\/submit$/, 'POST');
  await page.getByRole('button', { name: 'Send for police review' }).dblclick(); await expect(page.getByText(/^Sent\. Your application ID is/)).toBeVisible(); expect(sends).toBe(1);
  const list = await (await page.request.get('/api/applications')).json(); expect(list.items).toHaveLength(1); expect(list.items[0].status).toBe('pending'); expect(bad).toEqual([]);
});

test('map type can be changed and is remembered', async ({ page }) => {
  const bad = watch(page); await page.goto('/report'); await expect(page.locator('.leaflet-control-attribution')).toHaveText('Leaflet | Tiles © Esri World Imagery');
  for (const [name, host] of [['Street', 'World_Street_Map'], ['Satellite', 'World_Imagery'], ['OSM', 'tile.openstreetmap.org'], ['Satellite', 'World_Imagery']]) {
    await page.getByRole('button', { name, exact: true }).click(); await expect(page.locator(`img.leaflet-tile-loaded[src*="${host}"]`).first()).toBeAttached(); await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true');
  }
  await expect(page.locator('img.leaflet-tile[src*="openstreetmap"]')).toHaveCount(0);
  await page.getByRole('region', { name: 'Map to mark the place' }).click({ position: { x: 150, y: 150 } }); await expect(page.locator('.pin')).toHaveCount(1);
  await page.reload(); await expect(page.getByRole('button', { name: 'Satellite' })).toHaveAttribute('aria-pressed', 'true'); expect(bad).toEqual([]);
});

test('added workflow: unfinished letter, closed roads, new police pages', async ({ browser }) => {
  const o = await person(browser), s = await person(browser), p = await person(browser);
  // The letter cannot be sent while details are missing
  await o.page.goto('/login?next=/apply/details'); await organiser(o.page, '9111100007'); await o.page.getByLabel('Pandal / Mandali name').fill('Papers Pandal'); await o.page.getByRole('checkbox', { name: /loudspeaker/ }).check(); await o.page.getByRole('button', { name: 'Save Draft' }).click(); await expect(o.page).toHaveURL(/details\?id=\d+/); await expect(o.page.getByRole('checkbox', { name: /loudspeaker/ })).toBeChecked();
  const id = new URL(o.page.url()).searchParams.get('id'); await o.page.goto(`/apply/place?id=${id}`); await o.page.getByRole('button', { name: 'Use my location' }).click(); await expect(o.page.getByTestId('pin')).toContainText(/DIGIPIN \w{3}-\w{3}-\w{4}/);
  await o.page.goto(`/apply/documents?id=${id}`); await expect(o.page.getByRole('link', { name: 'Open step 1' })).toBeVisible(); await expect(o.page.getByRole('button', { name: 'Send: Municipal office' })).toBeDisabled();
  // Senior officer: an approved sample route crosses a closed road; use the way around
  await staff(s.page, 'senior'); await s.page.goto('/police/routes'); await s.page.getByLabel('Status').selectOption('approved'); await s.page.getByRole('row').filter({ hasText: 'Closed road' }).first().getByRole('link', { name: 'Open' }).click();
  await expect(s.page.getByText('This route crosses a closed or limited road')).toBeVisible(); await s.page.getByRole('button', { name: 'Use the green route' }).click(); await expect(s.page.getByText('This route crosses a closed or limited road')).toBeHidden();
  // Add a closed road on the map, then turn it off
  await s.page.goto('/police/routes'); await s.page.getByRole('button', { name: 'Add closed road' }).click(); await s.page.getByLabel('Name (English)').fill('Test lane'); await s.page.getByLabel('Reason').fill('Road work'); await s.page.getByRole('button', { name: 'Save', exact: true }).click(); await expect(s.page.getByRole('alert')).toContainText('at least 3 corners');
  const map = s.page.getByRole('region', { name: 'Map to mark the closed road' }); for (const [n, position] of [{ x: 60, y: 200 }, { x: 60, y: 240 }, { x: 110, y: 240 }].entries()) { await map.click({ position }); await expect(map.locator('.pin')).toHaveCount(n + 1); }
  await s.page.getByRole('button', { name: 'Save', exact: true }).click(); await s.page.getByRole('button', { name: 'Turn off Test lane' }).click(); await expect(s.page.getByRole('button', { name: 'Turn on Test lane' })).toBeVisible();
  // Every new page opens for an officer, also on a phone, with no sideways scrolling
  await staff(p.page, 'officer');
  for (const [u, h] of [['dashboard', 'Dashboard'], ['verification', 'Site verification'], ['immersion', 'Immersion bookings'], ['compliance', 'Safety status'], ['notices', 'Notices']]) for (const width of [1360, 390]) {
    await p.page.setViewportSize({ width, height: 850 }); await p.page.goto('/police/' + u); await expect(p.page.getByRole('heading', { level: 1, name: h })).toBeVisible(); await expect(p.page.getByText('Loading…')).toHaveCount(0); await expect(p.page.getByRole('alert')).toHaveCount(0);
    expect(await p.page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${u} ${width}`).toBeLessThanOrEqual(0);
  }
  await o.page.goto('/police/dashboard'); await expect(o.page.getByRole('heading', { name: 'No access' })).toBeVisible();
  for (const w of [o, s, p]) expect(w.bad).toEqual([]);
});

test('police send a unit to an incident', async ({ page }) => {
  const bad = watch(page); await staff(page, 'officer'); await page.goto('/police/incidents'); await page.getByRole('button', { name: 'Record incident' }).click(); await page.getByLabel('What happened?').fill('Wire fell on road'); await page.getByRole('button', { name: 'Use my GPS position' }).click(); await expect(page.getByTestId('position')).toBeVisible(); await page.getByRole('button', { name: 'Save and send alert' }).click();
  const card = page.getByRole('article').filter({ hasText: 'Wire fell on road' }); await card.getByLabel('Police unit to send').fill('Beat 4'); await card.getByRole('button', { name: 'Send unit' }).click(); await expect(card.getByText('Unit sent')).toBeVisible(); await expect(card.getByText('Beat 4')).toBeVisible(); expect(bad).toEqual([]);
});

test('public login, report a problem and see it on my page @after', async ({ browser }) => {
  const { page, bad } = await person(browser);
  await page.goto('/login'); await page.getByRole('tab', { name: 'Public' }).click(); await organiser(page, '9444400001', 'Meera Public'); await expect(page).toHaveURL('/public'); await expect(page.getByRole('heading', { name: 'Welcome, Meera Public' })).toBeVisible(); await expect(page.getByText('You have not reported any problem yet.')).toBeVisible();
  await page.getByRole('main').getByRole('link', { name: 'Report a problem' }).click(); await expect(page.getByText('Your name (Meera Public) and mobile number are sent')).toBeVisible(); await page.getByLabel('What happened?').fill('Loud speaker after midnight'); await page.getByLabel('Ward').selectOption({ index: 1 }); await page.getByRole('button', { name: 'Send report' }).click();
  const no = await page.getByTestId('complaint-no').innerText(); await page.getByRole('link', { name: 'Open my reports' }).click(); await expect(page.getByTestId('my-report')).toHaveCount(1); await expect(page.getByTestId('my-report')).toContainText(no);
  await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Procession route' }).click(); await expect(page).toHaveURL('/organiser/route'); await expect(page.getByRole('button', { name: 'Save route' })).toHaveCount(0); await expect(page.getByText('This page opens after police approve')).toBeVisible();
  // Every tab of the organiser, and a draft that goes on to the next step
  for (const [tab, url] of [['Safety', '/organiser/safety'], ['My pandal', '/organiser'], ['Application', '/apply/details']] as const) { await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: tab }).click(); await expect(page).toHaveURL(url); await expect(page.getByRole('heading', { level: 1 })).toBeVisible(); }
  await page.getByLabel('Pandal / Mandali name').fill('Public Draft'); await page.getByLabel('Ward & police station').selectOption({ index: 1 }); await page.getByLabel('Street address').fill('Near Main Circle'); await page.getByLabel('Pandal length (feet)').fill('20'); await page.getByLabel('Pandal width (feet)').fill('16'); await page.getByLabel('Clay idol height (feet)').fill('6'); await page.getByLabel('Last day').fill(await page.getByLabel('First day').inputValue()); await page.getByRole('button', { name: 'Save and continue' }).click(); await expect(page).toHaveURL(/\/apply\/place/);
  await page.goto('/organiser'); await expect(page.getByText('Public Draft').first()).toBeVisible(); await expect(page.getByRole('link', { name: 'New application' })).toHaveCount(0); await page.goto('/apply/details'); await expect(page).toHaveURL(/\/apply\/place\?id=\d+/); await page.goto('/police/map'); await expect(page.getByRole('heading', { name: 'No access' })).toBeVisible(); await page.getByRole('button', { name: 'Log out' }).first().click(); await expect(page.getByRole('link', { name: 'Log in' }).first()).toBeVisible(); expect(bad).toEqual([]);
});

test('admin chooses a procession route on the map @after', async ({ page }) => {
  const bad = watch(page); await staff(page, 'admin'); await page.getByRole('navigation', { name: 'Staff menu' }).getByRole('link', { name: 'Procession routes' }).click(); await expect(page).toHaveURL('/admin/routes');
  await page.getByRole('link', { name: /^Choose a route: / }).first().click(); await expect(page).toHaveURL(/\/admin\/routes\/\d+/); await expect(page.getByRole('radio').nth(1)).toBeVisible();
  await page.locator('[title="Route 2"]').click(); await expect(page.getByRole('radio').nth(1)).toBeChecked(); await page.getByRole('button', { name: 'Choose route 2' }).click(); await expect(page.getByText('Route 2 is saved and sent to the organiser.')).toBeInViewport(); await expect(page.getByRole('button', { name: 'Route 2 chosen' })).toBeDisabled(); await page.getByRole('radio').first().check(); await page.getByRole('button', { name: 'Change to route 1' }).click(); await expect(page.getByRole('button', { name: 'Route 1 chosen' })).toBeDisabled(); expect(bad).toEqual([]);
});

test('police approve a pandal together with one of several routes @after', async ({ page }) => {
  const bad = watch(page); await staff(page, 'senior'); await page.goto('/police/applications?status=pending'); await page.getByRole('link', { name: /^Open SMG-/ }).first().click(); await expect(page).toHaveURL(/\/police\/applications\/\d+$/);
  await expect(page.getByRole('heading', { name: 'Possible routes to the immersion place' })).toBeVisible(); await expect(page.getByRole('radio', { name: 'Decide the route later' })).toBeChecked(); await expect(page.getByRole('button', { name: 'Approve without a route' })).toBeVisible(); await expect(page.getByRole('button', { name: 'Reject' })).toBeVisible();
  await expect(page.getByText(/Location verified ·|Not verified yet/).first()).toBeVisible();
  if (await page.getByRole('button', { name: 'Verify location' }).isVisible()) { await page.getByRole('button', { name: 'Use my GPS position' }).click(); await expect(page.getByTestId('position')).toContainText('GPS'); await page.getByRole('button', { name: 'Verify location' }).click(); await expect(page.getByText(/Location verified ·/)).toBeVisible(); }
  await page.locator('[title="Route 2"]').click(); await expect(page.getByRole('radio').nth(1)).toBeChecked(); await expect(page.getByLabel('Start time')).not.toHaveValue(''); await page.screenshot({ path: '.local/e2e/approve-with-route.png', fullPage: true });
  await page.getByRole('button', { name: 'Approve with route 2' }).click(); await expect(page.getByRole('link', { name: 'Open permit' })).toBeVisible(); await expect(page.getByText('Route 2 is chosen')).toBeVisible(); await expect(page.getByRole('button', { name: 'Reject' })).toHaveCount(0); expect(bad).toEqual([]);
});

test('the tour shows each button in turn, and never clicks anything itself', async ({ browser }) => {
  const c = await browser.newContext({ baseURL: 'http://localhost:5174', storageState: { cookies: [], origins: [] }, viewport: { width: 1360, height: 850 } }), page = await c.newPage(), bad = watch(page), box = page.getByTestId('tour'), title = box.getByRole('heading'), next = box.getByRole('button', { name: 'Next' });
  const changes: string[] = []; page.on('request', r => { if (r.method() !== 'GET' && r.url().includes('/api/') && !/auth/.test(r.url())) changes.push(r.url()); });
  const inView = async () => { const b = (await box.boundingBox())!, v = page.viewportSize()!; expect(b.x).toBeGreaterThanOrEqual(0); expect(b.y).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(v.width); expect(b.y + b.height).toBeLessThanOrEqual(v.height); };
  const walk = async (want: string[]) => { for (const [n, t] of want.entries()) { await expect(title).toHaveText(t); await inView(); await (n === want.length - 1 ? box.getByRole('button', { name: 'Finish' }) : next).click(); } await expect(box).toHaveCount(0); };
  // A first visit starts it. Clicking the lit button also goes on, without opening its page. Back and Escape work.
  await page.goto('/'); await expect(title).toHaveText('Apply for a pandal'); await page.screenshot({ path: '.local/e2e/tour-home.png' });
  const lit = (await page.locator('[data-tour="apply"]').boundingBox())!; await page.mouse.click(lit.x + 20, lit.y + 15); await expect(title).toHaveText('Track your application'); await expect(page).toHaveURL('/'); await box.getByRole('button', { name: 'Back' }).click();
  await walk(['Apply for a pandal', 'Track your application', 'Report a problem', 'Check a permit', 'Choose your language', 'Log in', 'Say who you are', 'Get your code', 'See this tour again']);
  // Finished once: a visitor does not get it again in this browser, only with the button
  const quiet = async () => { await expect(page.getByRole('button', { name: 'Show me around' })).toBeVisible(); await page.waitForTimeout(1800); await expect(box).toHaveCount(0); };
  await page.goto('/'); await quiet(); await page.getByRole('button', { name: 'Show me around' }).click(); await expect(title).toHaveText('Apply for a pandal'); await page.keyboard.press('Escape'); await expect(box).toHaveCount(0);
  await staff(page, 'senior'); for (const t of ['Dashboard', 'Live map', 'Applications', 'Find an application', 'Open one']) { await expect(title).toHaveText(t); await inView(); await next.click(); }
  await expect(title).toHaveText('Possible routes'); await expect(page).toHaveURL(/\/police\/applications\/\d+$/); await next.click(); await expect(title).toHaveText('1. Verify the location'); await next.click(); await expect(title).toHaveText('2. Decide'); await expect(page.getByRole('radio').nth(2)).toBeVisible(); await expect.poll(async () => { const b = (await box.boundingBox())!, d = (await page.locator('[data-tour="decide"]').boundingBox())!; return d.x - b.x - b.width; }).toBeGreaterThanOrEqual(0); await page.screenshot({ path: '.local/e2e/tour-decide.png' });
  await walk(['2. Decide', 'Site verification', 'Routes and immersion', 'Inspections', 'Complaints', 'Incidents and alerts', 'Reports', 'Notifications', 'See this tour again']);
  // The same login ID never gets it again: not after a refresh, and not in another browser
  await page.goto('/police/map'); await quiet(); { const c2 = await browser.newContext({ baseURL: 'http://localhost:5174', storageState: { cookies: [], origins: [] } }), p2 = await c2.newPage(); await staff(p2, 'senior'); await expect(p2).toHaveURL('/police/map'); await p2.waitForTimeout(2000); await expect(p2.getByTestId('tour')).toHaveCount(0); await c2.close(); }
  // Another ID gets its own. Left half way it comes back after a refresh; skipped it does not
  await c.clearCookies(); await staff(page, 'municipal'); await expect(title).toHaveText('Your letters'); await next.click(); await expect(title).toHaveText('Pick a list'); await page.reload(); await expect(title).toHaveText('Your letters'); { const saved = page.waitForResponse(/auth\/tour-done/); await box.getByRole('button', { name: 'Skip tour' }).click(); expect((await saved).status()).toBe(200); } await page.reload(); await quiet();
  await c.clearCookies(); await staff(page, 'fire'); await walk(['Your letters', 'Pick a list', 'One letter', 'The full letter', 'Pandal Map', 'Notifications', 'See this tour again']);
  // On a phone the menu is closed, so the box points to the menu button
  await c.clearCookies(); await page.setViewportSize({ width: 390, height: 780 }); await page.goto('/login'); await organiser(page, '9111100055'); await expect(title).toHaveText('My pandal'); await expect(box).toContainText('Open this menu, then choose “My pandal”.'); await page.screenshot({ path: '.local/e2e/tour-phone.png' });
  await walk(['My pandal', 'Your application', 'Application', 'Four steps', 'Save Draft', 'Save and continue', 'Procession route', 'Safety', 'Notifications', 'See this tour again']);
  expect(changes).toEqual([]); expect(bad).toEqual([]);
});

test('police ask for another pandal size, and an organiser changes the immersion date @after', async ({ browser }) => {
  const p = await person(browser), o = await person(browser), o2 = await person(browser);
  // Size: keeping it is the normal choice. Asking for another one needs no remarks
  await staff(p.page, 'senior'); await p.page.goto('/police/applications?status=pending'); await p.page.getByRole('link', { name: /^Open SMG-/ }).last().click(); await expect(p.page).toHaveURL(/\/police\/applications\/\d+$/);
  const size = p.page.getByTestId('size'), mobile = (await p.page.locator('a[href^="tel:+91"]').innerText()).trim(); await expect(size.getByRole('radio', { name: /The size is fine/ })).toBeChecked();
  await size.getByRole('radio', { name: 'Ask for a different size' }).check(); await expect(p.page.getByRole('button', { name: /^Approve/ })).toBeDisabled(); await size.getByLabel('Length (feet)').fill('15'); await size.getByLabel('Width (feet)').fill('12'); await size.scrollIntoViewIfNeeded(); await p.page.screenshot({ path: '.local/e2e/size-police.png' });
  await p.page.getByRole('button', { name: 'Ask for 15 × 12 ft' }).click(); await expect(p.page.getByText('Size asked: 15 × 12 ft')).toBeVisible();
  await o.page.goto('/login'); await organiser(o.page, mobile); await expect(o.page).toHaveURL('/organiser'); await o.page.getByRole('button', { name: /^Notifications/ }).click(); await o.page.getByRole('button', { name: /Police ask for another size .*15 × 12 ft/ }).click();
  await expect(o.page.getByTestId('size-asked')).toContainText('Police ask for a pandal of 15 × 12 ft'); await o.page.getByRole('button', { name: 'Use 15 × 12 ft' }).click(); await expect(o.page).toHaveURL(/\/apply\/documents/); await expect(o.page.getByTestId('size-asked')).toHaveCount(0); expect((await (await o.page.request.get('/api/applications')).json()).items[0]).toMatchObject({ length_ft: 15, width_ft: 12 });
  // Immersion date of an approved pandal, on a phone
  await o2.page.setViewportSize({ width: 390, height: 844 }); await o2.page.goto('/login'); await organiser(o2.page, '9000000003'); await expect(o2.page).toHaveURL('/organiser'); const id = (await (await o2.page.request.get('/api/applications')).json()).items[0].id; await o2.page.goto(`/organiser/application/${id}`);
  const card = o2.page.getByTestId('change-immersion'), save = card.getByRole('button', { name: 'Save and tell the police' }), date = card.getByLabel('Immersion date'); await card.getByRole('button', { name: 'Change immersion date' }).click(); await expect(save).toBeDisabled();
  const was = await date.inputValue(), to = new Date(Date.parse(was) + (was > '2027-09-05' ? -1 : 1) * 86400_000).toISOString().slice(0, 10); await date.fill(to); await expect(card.getByLabel('Immersion time').locator('option:not([disabled])').nth(1)).toBeAttached(); await card.getByLabel('Immersion time').selectOption(await card.getByLabel('Immersion time').locator('option:not([disabled])').nth(1).getAttribute('value')); await o2.page.screenshot({ path: '.local/e2e/immersion-phone.png' });
  expect(await o2.page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await save.click(); await expect(card.getByText('Saved. The police have been told about the new date.')).toBeVisible(); await expect(o2.page.getByText('Immersion changed').first()).toBeVisible();
  await p.page.getByRole('button', { name: /^Notifications/ }).click(); await p.page.getByRole('button', { name: new RegExp(`changed the immersion from .* to ${to.split('-').reverse().join('-')}`) }).click(); await expect(p.page).toHaveURL(`/police/applications/${id}`); await expect(p.page.getByText('Immersion changed').first()).toBeVisible();
  for (const w of [p, o, o2]) expect(w.bad).toEqual([]);
});
