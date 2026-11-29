import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { ProjectService } from '../../services/project.service.js';

const presetDefinitionSchema = z.object({
  w: z.union([z.number().int().min(1).max(16384), z.literal('auto')]).optional(),
  h: z.number().int().min(1).max(16384).optional(),
  q: z.number().int().min(1).max(100).optional(),
  c: z.enum(['fill', 'fit', 'contain', 'cover', 'attention']).optional(),
  f: z.enum(['auto', 'avif', 'webp', 'jpeg', 'png']).optional(),
});

const presetsMapSchema = z.record(z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/), presetDefinitionSchema);

const createProjectSchema = z.object({
  name: z.string().trim().min(1).max(120),
  presets: presetsMapSchema.optional(),
  dailyBandwidthLimitBytes: z.number().int().nonnegative().optional(),
  requireSignedUrls: z.boolean().optional(),
});

const updatePresetsSchema = z.object({
  presets: presetsMapSchema,
});

const updateSettingsSchema = z.object({
  requireSignedUrls: z.boolean().optional(),
  name: z.string().trim().min(1).max(120).optional(),
});

export function createProjectsRouter(
  projectService: ProjectService,
  requireSessionMiddleware: RequestHandler,
): Router {
  const router = Router();
  router.use(requireSessionMiddleware);

  router.post('/', async (req, res) => {
    const body = createProjectSchema.parse(req.body);
    const result = await projectService.createProject({
      ownerId: req.user!.id,
      name: body.name,
      presets: body.presets,
      dailyBandwidthLimitBytes: body.dailyBandwidthLimitBytes,
      requireSignedUrls: body.requireSignedUrls,
    });
    res.status(201).json(result);
  });

  router.get('/', async (req, res) => {
    const projects = await projectService.listProjects(req.user!.id);
    res.json({ projects });
  });

  router.patch('/:id/presets', async (req, res) => {
    const projectId = String(req.params.id);
    const body = updatePresetsSchema.parse(req.body);
    const project = await projectService.updatePresets(projectId, req.user!.id, body.presets);
    res.json({ project });
  });

  router.post('/:id/rotate-key', async (req, res) => {
    const projectId = String(req.params.id);
    const result = await projectService.rotateSecretKey(projectId, req.user!.id);
    res.json(result);
  });

  router.get('/:id/usage', async (req, res) => {
    const projectId = String(req.params.id);
    const usage = await projectService.getProjectUsage(projectId, req.user!.id);
    res.json({ usage });
  });

  router.patch('/:id/settings', async (req, res) => {
    const projectId = String(req.params.id);
    const body = updateSettingsSchema.parse(req.body);
    const project = await projectService.updateProjectSettings(projectId, req.user!.id, body);
    res.json({ project });
  });

  router.delete('/:id', async (req, res) => {
    const projectId = String(req.params.id);
    const result = await projectService.deleteProject(req.user!.id, projectId);
    res.json(result);
  });

  return router;
}
