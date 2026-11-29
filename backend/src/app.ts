import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { log } from './log.js';
import { observeRequest } from './metrics.js';
import { api } from './routes/api.js';
import { ApiError } from './http.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  app.use(
    helmet({
      // This service only returns JSON; CSP is handled by the frontend host.
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  // Sparkline/markets payloads compress extremely well; this cuts mobile data.
  app.use(compression({ threshold: 1024 }));
  app.use(
    cors({
      origin: config.corsOrigins.length ? config.corsOrigins : true,
      maxAge: 86_400,
    }),
  );
  // 256kb: sync payloads are allowed up to 200kb by the route validator.
  app.use(express.json({ limit: '256kb' }));

  app.use((req: Request, res: Response, next: NextFunction) => {
    const started = Date.now();
    res.on('finish', () => {
      const ms = Date.now() - started;
      observeRequest(req.method, res.statusCode, ms);
      log.info('request', {
        method: req.method,
        path: req.originalUrl.split('?')[0],
        status: res.statusCode,
        ms,
      });
    });
    next();
  });

  // Gentle global limiter to protect the free upstreams. Health checks and AI
  // (which has its own tighter limiter) are exempt.
  app.use(
    rateLimit({
      windowMs: config.rateLimit.windowMs,
      limit: config.rateLimit.max,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      skip: (req) =>
        req.path.startsWith('/api/health') ||
        req.path.startsWith('/api/ai') ||
        req.path.startsWith('/api/metrics'),
      message: { error: 'Terlalu banyak permintaan. Coba lagi sebentar.', code: 'rate_limited' },
    }),
  );

  app.use('/api', api);

  // Optional single-service deployment: serve the built SPA from the backend.
  // Enabled with SERVE_STATIC=1 (the Docker image sets it), disabled in dev so
  // Vite keeps ownership of the frontend.
  if (config.serveStatic) {
    // STATIC_DIR may be relative to the process cwd (e.g. ../frontend/dist);
    // express.static/sendFile require an absolute path.
    const staticDir = path.resolve(config.staticDir);
    const indexFile = path.join(staticDir, 'index.html');
    if (existsSync(indexFile)) {
      app.use(
        express.static(staticDir, {
          index: false,
          setHeaders: (res, filePath) => {
            if (filePath.includes(`${path.sep}assets${path.sep}`)) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            }
          },
        }),
      );
      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api') || req.method !== 'GET') return next();
        res.sendFile(indexFile);
      });
      log.info('serving static frontend', { dir: staticDir });
    } else {
      log.warn('SERVE_STATIC is on but index.html is missing', { dir: staticDir });
    }
  }

  app.use((_req, res) => {
    res.status(404).json({ error: 'Endpoint tidak ditemukan', code: 'not_found' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = err instanceof ApiError ? err.status : 500;
    const code = err instanceof ApiError ? err.code : 'internal_error';
    const message =
      err instanceof ApiError
        ? err.message
        : config.env === 'production'
          ? 'Terjadi kesalahan internal.'
          : err instanceof Error
            ? err.message
            : 'Internal error';

    if (status >= 500) log.error('request failed', { status, code, error: message });
    res.status(status).json({ error: message, code });
  });

  return app;
}
