import { Router } from 'express';
import { ValidationError } from '../../domain/errors.js';
import type { DeliveryService } from '../../services/delivery.service.js';
import { extractClientIp } from '../middleware/rateLimit.js';

function joinWildcardPath(raw: string | string[] | undefined): string {
  if (Array.isArray(raw)) {
    return raw.join('/');
  }
  return raw ?? '';
}

export function createCdnRouter(deliveryService: DeliveryService): Router {
  const router = Router();

  router.get('/:publicKey/tr\\::params/*path', async (req, res) => {
    const routeParams = req.params as Record<string, string | string[] | undefined>;
    const publicKey = String(routeParams.publicKey ?? '');
    const rawParams = String(routeParams.params ?? '');
    const assetPath = joinWildcardPath(routeParams.path);

    const result = await deliveryService.deliver({
      publicKey,
      rawParams,
      assetPath,
      headers: req.headers,
      clientIp: extractClientIp(req),
      query: {
        exp: typeof req.query.exp === 'string' ? req.query.exp : undefined,
        sig: typeof req.query.sig === 'string' ? req.query.sig : undefined,
      },
    });

    res.set(result.headers);
    res.status(200).send(result.buffer);
  });

  router.get('/:publicKey/*path', async (req, res) => {
    const publicKey = String(req.params.publicKey);
    const assetPath = joinWildcardPath(req.params.path);

    if (assetPath.startsWith('tr:')) {
      throw new ValidationError('Invalid transformation URL syntax');
    }

    const result = await deliveryService.deliver({
      publicKey,
      assetPath,
      headers: req.headers,
      clientIp: extractClientIp(req),
      query: {
        exp: typeof req.query.exp === 'string' ? req.query.exp : undefined,
        sig: typeof req.query.sig === 'string' ? req.query.sig : undefined,
      },
    });

    res.set(result.headers);
    res.status(200).send(result.buffer);
  });

  return router;
}
