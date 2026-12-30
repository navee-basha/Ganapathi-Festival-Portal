# Tech Stack: Ganapathi Festival Portal (Shivamogga)

Pandal permission, office approvals, procession routes, safety inspections and public complaints, in English and Kannada.

Versions are the ones installed on 30 December 2026.

## At a glance

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS |
| Backend | Node.js 24, Express 5, TypeScript |
| Database | PostgreSQL 16 with PostGIS |
| Live updates | Socket.IO |
| Maps | Leaflet with OpenStreetMap and Esri tiles |
| Testing | Vitest, Supertest, Playwright |
| Deployment files | Docker Compose (written, not yet run) |

## How the parts connect

```
Browser (React)
   |  REST API + Socket.IO
   v
Express API (port 4000)
   |                    |
   v                    v
PostgreSQL + PostGIS    uploads/ folder
(port 5433)             (photos and documents)
```

In development, Vite serves the website on port 5173 and passes `/api` requests to the API.

## Frontend (`web/`)

| Technology | Version | Used for |
|---|---|---|
| React, React DOM | 19.3.1 | User interface |
| TypeScript | 5.9.3 | Typed code |
| Vite | 8.4.6 | Development server and build |
| React Router | 7.18.8 | Pages and navigation |
| Tailwind CSS | 3.4.19 | Styling, with the colours and sizes of the supplied design |
| @tailwindcss/forms | 0.5.11 | Form styling |
| PostCSS, Autoprefixer | 8.5.35, 10.7.1 | CSS processing |
| Leaflet | 1.9.4 | Maps and pins |
| Socket.IO Client | 4.8.4 | Live notifications and status changes |
| Fontsource | 6.0.x | Plus Jakarta Sans, Roboto, Red Hat Mono, Noto Sans Kannada and Material Symbols icons, served locally |

The browser's own Geolocation API provides the GPS position.

## Backend (`server/`)

| Technology | Version | Used for |
|---|---|---|
| Node.js | 24.22.3 | Runs the server |
| Express | 5.3.0 | REST API |
| TypeScript | 5.9.3 | Typed code |
| tsx | 4.23.16 | Runs TypeScript in development |
| Zod | 4.6.7 | Input checks |
| pg | 8.23.1 | PostgreSQL connection, with plain SQL and no ORM |
| Socket.IO | 4.8.4 | Live updates |
| Multer | 2.5.0 | File uploads |
| PDFKit | 0.21.0 | Permit PDF |
| qrcode | 1.5.4 | QR code on permits |
| write-excel-file | 4.1.24 | Excel reports |
| Swagger UI | 5.36.0 | API documentation at `/api/docs` |
| dotenv | 18.0.10 | Settings from `.env` |

## Database

| Technology | Version | Used for |
|---|---|---|
| PostgreSQL | 16.15 | All records |
| PostGIS | 3.7.0 | Locations, distances and areas |

- Table changes are numbered SQL files in `server/migrations` (7 so far). New ones are applied when the API starts.
- On Windows, a private copy of the database runs from `.local/`. The Docker setup uses the `postgis/postgis:16-3.5` image.

## Login and security

| Technology | Used for |
|---|---|
| Mobile number and 6-digit code | Organiser and public login. In demo mode the code is shown on screen |
| Staff ID and password | Police, offices and administrators |
| @node-rs/argon2 2.2.2 | Password hashing (Argon2) |
| Server sessions | HttpOnly cookies, with CSRF tokens |
| Helmet 9.0.0 | Security headers |
| express-rate-limit 8.7.6 | Limits repeated login and public requests |
| Role checks | Organiser, public, officer, senior officer, administrator, municipal, electricity, fire |

Uploaded files are identified by their content, not their name.

## Outside services

| Service | Used for | Status |
|---|---|---|
| OpenStreetMap | Map tiles | In use. The public server is not for heavy use |
| OSRM demo server | Finds the possible procession routes on real roads. Receives only the two map positions | In use. For testing only. Real use needs an own OSRM server (`ROUTING_URL`) |
| Esri ArcGIS Online | Street and satellite tiles | In use. Real use needs an Esri account |
| Google Maps | "Get directions" links | Link only |
| SMS provider | Sending login codes | Not connected yet |

## Built in the project

- **DIGIPIN:** converts between map positions and DIGIPIN codes.
- **Detours:** suggests a way around closed roads.
- **Complaint sorting:** suggests a category and priority from English and Kannada keywords. It does not use AI.
- **Two languages:** English and Kannada text without a translation library.

## Testing

| Technology | Version | Used for |
|---|---|---|
| Vitest | 5.1.2 | Server tests (44) |
| Supertest | 7.3.2 | API requests in server tests |
| Playwright | 1.66.1 | Browser tests in Google Chrome (8) |

## Project layout

```
web/         website
server/      API, SQL migrations and server tests
e2e/         browser tests
scripts/     start-up and local database scripts
uploads/     uploaded photos and documents
.local/      private database and backups (do not delete)
```

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Starts the database, API and website |
| `npm run build` | Builds the server and website |
| `npm run typecheck` | Checks the TypeScript code |
| `npm test` | Runs the server tests |
| `npm run test:e2e` | Runs the browser tests |
