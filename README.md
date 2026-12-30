# Ganapathi Festival Portal (Shivamogga)

A working prototype for pandal permission, procession routes, safety inspections, public complaints and live police coordination, in English and Kannada. All people, documents and records are fictional. It is **not an official government website**.

| Part | Technology |
|---|---|
| `web/` | React, React Router, Tailwind (tokens from the original design), Leaflet and OpenStreetMap |
| `server/` | Node.js, Express, TypeScript, Zod, Socket.IO |
| Database | PostgreSQL 16 + PostGIS, `server/migrations`, sample data in `server/src/seed.ts` |
| Tests | `server/test` (API, Vitest) and `e2e` (browser, Playwright) |

## Start with Docker

You need Docker with Compose.

1. Copy `.env.example` to `.env` and replace each `CHANGE_ME` value. The file shows how to make a random `APP_SECRET`. Use only letters and numbers in the database password.
2. Run:

```
docker compose up -d --build
docker compose run --rm api npm run setup:prod
```

The second command makes the sample data and prints the staff passwords **once**. Save them. Open http://localhost:8080.

## Start on Windows without Docker

You need Node.js 24 and PostgreSQL 16 installed in `C:\Program Files\PostgreSQL\16` (or set `PG16_HOME`). The script downloads PostGIS (84 MB) and makes a private database in `.local/` on port 5433. It only copies from the installed PostgreSQL and does not change it.

```
npm install
copy .env.example .env
```

Replace each `CHANGE_ME` in `.env` (use the same database password in all three places), then:

```
node scripts/local-db.mjs start
npm run setup
```

Daily use: double-click `Start site.cmd`. The site and the database then run in the background without a window (messages are in `.local/site.log`). `Stop site.cmd` stops both safely.

Or start the API and the website in two terminals:

```
npm run dev:api
npm run dev:web
```

Open http://localhost:5173. Stop the database with `node scripts/local-db.mjs stop`.

## Demo accounts

| Role | Log in with |
|---|---|
| Organiser | Mobile `9000000001`. The code is shown on screen as "Demo code" |
| Police officer (Jayanagar) | `SMG-OFFICER-01` |
| Senior officer | `SMG-SENIOR-01` |
| Municipal, electricity and fire officers | `SMG-MUNICIPAL-01`, `SMG-ELECTRIC-01`, `SMG-FIRE-01` (older databases: run `npm run setup` once to add them) |
| Administrator | `SMG-ADMIN-01` |

Lost a staff password? `npm run reset-password -w server -- SMG-OFFICER-01`

To start again with new sample data, delete the `gfp` database (or the Docker volume, `docker compose down -v`) and run setup again. This removes all records.

## Closed roads, documents and police pages

- **Office letters:** in step 3 the organiser adds an identity proof and sends letters to the municipal office, MESCOM (electricity) and the fire department. They are filled in from steps 1 and 2. Each office approves or rejects its own letters at `/office/letters`. The application can go to the police only after all three approve. Changing the details later withdraws the letters.
- **Closed roads:** a senior officer draws an area under Routes and immersion; police turn it on or off. Routes that cross it get a warning and, when possible, a suggested way around. The warning does not block approval.
- **Routes while deciding:** the application page of the police shows several possible routes on a map. An officer can approve the pandal together with one route, or decide the route later on the same page.
- **One each:** a mobile number registers once, as organiser or as public, and has one application for a festival. A draft or a rejected application counts too; police can ask for changes instead of rejecting.
- **Privacy:** organisers see only their own applications. If another pandal is very close to the place they mark, they are told so, but not which one.
- **Tour:** “Show me around” at the top of every page explains each button in a small box beside it. It starts by itself on an account's first page until that person skips or finishes it, then never again for that login ID on any device. Visitors who are not logged in get it on the home page, and their browser remembers it. The steps are in `web/src/Tour.tsx`.
- **Immersion date:** the organiser can change it on the application page while the application is pending or approved, until the procession starts. Police get a notification with the old and new date. An approved route moves with it and police confirm it again; with another immersion place it becomes a draft.
- **Pandal size:** while deciding, police keep the size or ask for another length and width. The organiser can take the asked size with one click. The three offices then approve the letters again.
- **Site photos:** optional for the municipal, MESCOM and fire offices and for police visits and inspections. Police still save their GPS position.
- **Police pages:** Dashboard, Site verification, Immersion bookings, Safety status and Notices.
- **Other:** DIGIPIN for each pandal (also works in Track status), a warning for pandals that are too close (distance in Settings), complaint priority, and sending a police unit to an incident.

## Tests

```
npm run typecheck
npm test
npm run test:e2e
```

Both test sets use their own databases, never the demo one. The database must be running. Browser tests use installed Google Chrome; set `PW_CHANNEL` for another browser.

## API

Documentation: http://localhost:5173/api/docs (Docker: http://localhost:8080/api/docs). Errors look like `{ "error": { "code", "message", "fields" } }`; the website translates the code.

Every route states its allowed roles in one place (`server/src/lib/api.ts`), which also checks CSRF, uploads and input. Records a person may not see answer 404.

## Before real use

- Set `DEMO_MODE=false` and connect an SMS company in `server/src/lib/sms.ts`. Until then, organisers cannot log in outside demo mode.
- Use HTTPS, then set `COOKIE_SECURE=true` and the public address (`PUBLIC_URL`, or `DOCKER_PUBLIC_URL` with Docker). Phones allow GPS only on HTTPS.
- For cloud file storage, replace `server/src/lib/storage.ts`. Add virus scanning and backups.
- Get tile provider agreements. The public OpenStreetMap server is not for heavy use, and the Esri street and satellite maps need an ArcGIS account and must follow Esri's terms. The addresses are in `web/src/MapView.tsx`.

## Known limits

- Docker files were written but have not been run; Docker was not available on the development computer.
- Kannada text needs a check by a native speaker. PDF and Excel files are in English.
- Station, ward and place positions are approximate. Crowd limits are demo values, not official safety limits.
- When police or the admin choose a route, the possible routes follow real roads. They come from a road-map service for cars (`ROUTING_URL`), so an officer must check road width, overhead wires and one-way rules. The public OSRM server is only for testing. Use your own OSRM server for real use.
- Lines that an organiser or officer draws are straight between the points. They do not follow roads by themselves. The suggested way around a closed road is also made of straight lines, so compare it with the real roads.
- Procession positions come from updates that officers send, not from automatic tracking.
- An officer can choose a position by hand; the record says whether it was GPS or manual and how far it was from the pin.
- A browser can send a false GPS position. The system cannot detect this.
- Complaint categories use simple keywords in English and Kannada, so staff can correct them.
- Live updates work with one API server. More servers need a shared Socket.IO adapter.
