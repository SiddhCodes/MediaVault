import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { getPrimaryFrontendUrl } from '../../config/env.js';
import { ValidationError } from '../../domain/errors.js';
import type { AuthService } from '../../services/auth.service.js';
import { extractSessionToken } from '../middleware/auth.js';

export interface AuthRoutesConfig {
  authService: AuthService;
  requireSessionMiddleware: RequestHandler;
  sessionCookieName: string;
  frontendUrl: string;
  nodeEnv: 'development' | 'production' | 'test';
}

const devLoginSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1).max(100).optional(),
});

const SESSION_COOKIE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export function createAuthRouter(config: AuthRoutesConfig): Router {
  const router = Router();
  const { authService, requireSessionMiddleware, sessionCookieName, frontendUrl, nodeEnv } = config;
  const isProduction = nodeEnv === 'production';
  const cookieSameSite = isProduction ? ('none' as const) : ('lax' as const);

  const setSessionCookie = (res: import('express').Response, token: string) => {
    res.cookie(sessionCookieName, token, {
      httpOnly: true,
      sameSite: cookieSameSite,
      secure: isProduction,
      maxAge: SESSION_COOKIE_MAX_AGE_MS,
      path: '/',
    });
  };

  router.get('/google', (req, res) => {
    const state = typeof req.query.state === 'string' ? req.query.state : undefined;
    const url = authService.getGoogleAuthUrl(state);
    res.redirect(url);
  });

  router.get('/google/callback', async (req, res) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    if (!code) {
      throw new ValidationError('Missing OAuth code parameter');
    }

    const { token, user } = await authService.exchangeGoogleCode(code);
    setSessionCookie(res, token);

    if (req.query.format === 'json') {
      res.json({ user });
      return;
    }

    res.redirect(getPrimaryFrontendUrl(frontendUrl));
  });

  router.post('/logout', async (req, res) => {
    const token = extractSessionToken(req, sessionCookieName);
    if (token) {
      await authService.logout(token);
    }
    res.clearCookie(sessionCookieName, {
      path: '/',
      httpOnly: true,
      sameSite: cookieSameSite,
      secure: isProduction,
    });
    res.json({ ok: true });
  });

  router.get('/me', requireSessionMiddleware, (req, res) => {
    res.json({ user: req.user });
  });

  if (nodeEnv === 'development') {
    router.post('/dev-login', async (req, res) => {
      const body = devLoginSchema.parse(req.body);
      const { token, user } = await authService.devLogin(body.email, body.name);
      setSessionCookie(res, token);
      res.json({ token, user });
    });
  }

  return router;
}
