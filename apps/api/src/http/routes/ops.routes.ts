import { Router } from 'express';

export interface ReadinessProbes {
  checkMongo: () => Promise<boolean>;
  checkRedis: () => Promise<boolean>;
}

export function createOpsRouter(probes: ReadinessProbes): Router {
  const router = Router();

  router.get('/healthz', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'mediavault-api',
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/readyz', async (_req, res) => {
    const [mongoOk, redisOk] = await Promise.all([
      probes.checkMongo().catch(() => false),
      probes.checkRedis().catch(() => false),
    ]);

    const ready = mongoOk && redisOk;
    res.status(ready ? 200 : 503).json({
      status: ready ? 'ready' : 'not_ready',
      checks: {
        mongo: mongoOk ? 'ok' : 'down',
        redis: redisOk ? 'ok' : 'down',
      },
    });
  });

  return router;
}
