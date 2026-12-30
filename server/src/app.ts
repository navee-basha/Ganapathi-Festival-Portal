import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import express from 'express';
import helmet from 'helmet';
import { config } from './config.js';
import { pool } from './db.js';
import { errorHandler } from './lib/api.js';
import { ApiError } from './lib/errors.js';
import { openapi } from './openapi.js';
import * as admin from './routes/admin.js';
import * as applications from './routes/applications.js';
import * as auth from './routes/auth.js';
import * as complaints from './routes/complaints.js';
import * as files from './routes/files.js';
import * as incidents from './routes/incidents.js';
import * as inspections from './routes/inspections.js';
import * as letters from './routes/letters.js';
import * as map from './routes/map.js';
import * as permits from './routes/permits.js';
import * as processions from './routes/processions.js';
import * as reports from './routes/reports.js';
import * as restrictions from './routes/restrictions.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', config.TRUST_PROXY);
  app.use(helmet({ referrerPolicy: { policy: 'strict-origin-when-cross-origin' } }));
  app.use(express.json({ limit: '200kb' }));
  app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.get('/api/health', async (_req, res) => { await pool.query('SELECT 1'); res.json({ ok: true }); });

  const ui = dirname(createRequire(import.meta.url).resolve('swagger-ui-dist/package.json'));
  app.get('/api/docs/openapi.json', (_req, res) => { res.json(openapi()); });
  app.get('/api/docs/start.js', (_req, res) => { res.type('js').send(`SwaggerUIBundle({ url: '/api/docs/openapi.json', dom_id: '#ui', requestInterceptor: async r => { if (r.method && r.method !== 'GET') { const m = await (await fetch('/api/auth/me')).json(); if (m.csrfToken) r.headers['X-CSRF-Token'] = m.csrfToken; } return r; } })`); });
  app.get('/api/docs', (_req, res) => { res.type('html').send('<!doctype html><html lang="en"><meta charset="utf-8"><title>API documentation</title><link rel="stylesheet" href="/api/docs/ui/swagger-ui.css"><div id="ui"></div><script src="/api/docs/ui/swagger-ui-bundle.js"></script><script src="/api/docs/start.js"></script></html>'); });
  app.use('/api/docs/ui', express.static(ui, { index: false }));

  app.use('/api/auth', auth.router);
  app.use('/api/applications', applications.router);
  app.use('/api/documents', files.router);
  app.use('/api/permits', permits.router);
  app.use('/api/verify', permits.verify.router);
  app.use('/api/routes', processions.router);
  app.use('/api/immersion-points', processions.immersion.router);
  app.use('/api/inspections', inspections.router);
  app.use('/api/complaints', complaints.router);
  app.use('/api/incidents', incidents.router);
  app.use('/api/notifications', incidents.notifications.router);
  app.use('/api/map', map.router);
  app.use('/api/reports', reports.router);
  app.use('/api/restrictions', restrictions.router);
  app.use('/api/letters', letters.router);
  app.use('/api/admin', admin.router);
  app.use((_req, _res, next) => next(new ApiError(404, 'NOT_FOUND', 'Not found')));
  app.use(errorHandler);
  return app;
}
