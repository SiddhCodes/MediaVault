import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../../domain/errors.js';
import type { ProjectRecord, UserRecord } from '../../ports/repositories.port.js';
import type { AuthService } from '../../services/auth.service.js';
import type { ProjectService } from '../../services/project.service.js';

declare global {
  namespace Express {
    interface Request {
      user?: UserRecord;
      sessionToken?: string;
      project?: ProjectRecord;
    }
  }
}

export function extractSessionToken(req: Request, cookieName: string): string | undefined {
  const cookieToken = req.cookies?.[cookieName];
  if (typeof cookieToken === 'string' && cookieToken.length > 0) {
    return cookieToken;
  }

  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice('Bearer '.length).trim();
  }

  return undefined;
}

export function requireSession(authService: AuthService, cookieName: string) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const token = extractSessionToken(req, cookieName);
    if (!token) {
      throw new UnauthorizedError('Missing session token');
    }

    const user = await authService.getSession(token);
    if (!user) {
      throw new UnauthorizedError('Invalid or expired session');
    }

    req.user = user;
    req.sessionToken = token;
    next();
  };
}

export function requireSecretKey(projectService: ProjectService) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.headers.authorization;
    if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedError('Missing Bearer secret key');
    }

    const secretKey = authHeader.slice('Bearer '.length).trim();
    const project = await projectService.authenticateSecretKey(secretKey);
    req.project = project;
    next();
  };
}

export function requireAssetAccess(
  authService: AuthService,
  projectService: ProjectService,
  cookieName: string,
) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer mv_sk_')) {
      const secretKey = authHeader.slice('Bearer '.length).trim();
      req.project = await projectService.authenticateSecretKey(secretKey);
      next();
      return;
    }

    const token = extractSessionToken(req, cookieName);
    if (!token) {
      throw new UnauthorizedError('Missing Bearer secret key or session token');
    }

    const user = await authService.getSession(token);
    if (!user) {
      throw new UnauthorizedError('Invalid or expired session');
    }

    const headerProjectId = req.headers['x-project-id'];
    const queryProjectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
    const projectId =
      typeof headerProjectId === 'string' && headerProjectId.trim().length > 0
        ? headerProjectId.trim()
        : queryProjectId;

    if (!projectId) {
      throw new UnauthorizedError('Missing x-project-id header for session asset access');
    }

    req.user = user;
    req.sessionToken = token;
    req.project = await projectService.getOwnedProject(projectId, user.id);
    next();
  };
}
