import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { AssetService } from '../../services/asset.service.js';

const presignSchema = z.object({
  path: z.string().min(1).max(512),
  contentType: z.string().min(1).max(128),
  sizeBytes: z.number().int().positive().optional(),
  expiresInSeconds: z.number().int().min(60).max(3600).optional(),
});

const confirmSchema = z.object({
  path: z.string().min(1).max(512),
  tags: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
});

const listQuerySchema = z.object({
  prefix: z.string().optional(),
  tag: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

const purgeSchema = z.object({
  path: z.string().min(1).max(512),
});

export function createAssetsRouter(
  assetService: AssetService,
  requireSecretKeyMiddleware: RequestHandler,
): Router {
  const router = Router();
  router.use(requireSecretKeyMiddleware);

  router.post('/presign', async (req, res) => {
    const body = presignSchema.parse(req.body);
    const result = await assetService.createPresignedUpload({
      projectId: req.project!.id,
      path: body.path,
      contentType: body.contentType,
      sizeBytes: body.sizeBytes,
      expiresInSeconds: body.expiresInSeconds,
    });
    res.json(result);
  });

  router.post('/confirm', async (req, res) => {
    const body = confirmSchema.parse(req.body);
    const asset = await assetService.confirmUpload({
      projectId: req.project!.id,
      path: body.path,
      tags: body.tags,
    });
    res.status(201).json({ asset });
  });

  router.get('/', async (req, res) => {
    const query = listQuerySchema.parse(req.query);
    const assets = await assetService.listAssets(req.project!.id, query);
    res.json({ assets });
  });

  router.post('/purge', async (req, res) => {
    const body = purgeSchema.parse(req.body);
    const result = await assetService.purgeAsset({
      projectId: req.project!.id,
      path: body.path,
    });
    res.json(result);
  });

  router.delete('/:id', async (req, res) => {
    const assetId = String(req.params.id);
    const result = await assetService.deleteAsset(req.project!.id, assetId);
    res.json(result);
  });

  return router;
}
