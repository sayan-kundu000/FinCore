import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import swaggerUi from 'swagger-ui-express';
import yaml from 'js-yaml';
import type { DbClient } from '../../db/types.js';
import type { AppConfig } from '../../config/env.js';
import { metrics } from '../../config/metrics.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OPENAPI_PATH = path.resolve(__dirname, '../../../../../docs/api/openapi.yaml');

export function createHealthRouter(db: DbClient, cfg: AppConfig): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'fincore-api',
      environment: cfg.APP_ENV,
      dbDriver: db.driver,
      redisMode: cfg.REDIS_MODE,
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/ready', async (_req, res) => {
    let dbHealthy = false;
    try {
      dbHealthy = await db.ping();
    } catch {
      dbHealthy = false;
    }

    let analyticsHealthy = false;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1500);
      const r = await fetch(`${cfg.ANALYTICS_SERVICE_URL}/health`, { signal: controller.signal });
      clearTimeout(timer);
      analyticsHealthy = r.ok;
    } catch {
      analyticsHealthy = false;
    }

    const status = dbHealthy ? 200 : 503;
    res.status(status).json({
      ready: dbHealthy,
      dependencies: {
        database: dbHealthy ? 'up' : 'down',
        analyticsService: analyticsHealthy ? 'up' : 'degraded',
      },
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/metrics', (req, res) => {
    if (req.header('accept')?.includes('application/json') || req.query.format === 'json') {
      res.status(200).json(metrics.snapshot());
      return;
    }
    res.setHeader('Content-Type', 'text/plain; version=0.0.4');
    res.status(200).send(metrics.toPrometheus());
  });

  if (fs.existsSync(OPENAPI_PATH)) {
    const spec = yaml.load(fs.readFileSync(OPENAPI_PATH, 'utf8')) as Record<string, unknown>;
    router.use('/api/docs', swaggerUi.serve, swaggerUi.setup(spec));
    router.get('/api/openapi.json', (_req, res) => res.json(spec));
  }

  return router;
}
