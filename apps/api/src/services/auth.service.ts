import { ForbiddenError, UnauthorizedError, ValidationError } from '../domain/errors.js';
import { generateSessionToken, isValidSessionTokenFormat } from '../domain/keys.js';
import { SESSION_TTL_SECONDS, sessionCacheKey } from '../adapters/redisCacheLock.adapter.js';
import type { CacheLockPort } from '../ports/cacheLock.port.js';
import type { UserRecord, UserRepositoryPort } from '../ports/repositories.port.js';

export interface AuthServiceConfig {
  nodeEnv: 'development' | 'production' | 'test';
  googleClientId: string;
  googleClientSecret: string;
  googleCallbackUrl: string;
}

export interface SessionData {
  userId: string;
  email: string;
  name: string;
  avatarUrl?: string;
  createdAt: string;
}

interface GoogleTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GoogleUserInfo {
  id: string;
  email: string;
  name: string;
  picture?: string;
}

export class AuthService {
  constructor(
    private readonly userRepo: UserRepositoryPort,
    private readonly cacheLock: CacheLockPort,
    private readonly config: AuthServiceConfig,
  ) {}

  getGoogleAuthUrl(state?: string): string {
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.searchParams.set('client_id', this.config.googleClientId);
    url.searchParams.set('redirect_uri', this.config.googleCallbackUrl);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid email profile');
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('prompt', 'consent');
    if (state) {
      url.searchParams.set('state', state);
    }
    return url.toString();
  }

  async exchangeGoogleCode(code: string): Promise<{ token: string; user: UserRecord }> {
    if (!code.trim()) {
      throw new ValidationError('Missing authorization code');
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: this.config.googleClientId,
        client_secret: this.config.googleClientSecret,
        redirect_uri: this.config.googleCallbackUrl,
        grant_type: 'authorization_code',
      }),
    });

    if (!tokenRes.ok) {
      throw new UnauthorizedError('Failed to exchange Google OAuth authorization code');
    }

    const tokenData = (await tokenRes.json()) as GoogleTokenResponse;
    if (!tokenData.access_token) {
      throw new UnauthorizedError(tokenData.error_description ?? 'Missing Google access token');
    }

    const userRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });

    if (!userRes.ok) {
      throw new UnauthorizedError('Failed to fetch Google user profile');
    }

    const profile = (await userRes.json()) as GoogleUserInfo;
    if (!profile.id || !profile.email) {
      throw new UnauthorizedError('Incomplete Google user profile');
    }

    const user = await this.userRepo.upsertByGoogleId({
      googleId: profile.id,
      email: profile.email.toLowerCase(),
      name: profile.name || profile.email,
      avatarUrl: profile.picture,
    });

    const token = await this.createSession(user);
    return { token, user };
  }

  async devLogin(email: string, name?: string): Promise<{ token: string; user: UserRecord }> {
    if (this.config.nodeEnv !== 'development') {
      throw new ForbiddenError('devLogin is only permitted when NODE_ENV=development');
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !normalizedEmail.includes('@')) {
      throw new ValidationError('Valid email is required for dev login');
    }

    const user = await this.userRepo.upsertByGoogleId({
      googleId: `dev:${normalizedEmail}`,
      email: normalizedEmail,
      name: name?.trim() || normalizedEmail.split('@')[0] || 'Dev User',
    });

    const token = await this.createSession(user);
    return { token, user };
  }

  async getSession(token: string): Promise<UserRecord | null> {
    if (!isValidSessionTokenFormat(token)) {
      return null;
    }

    const session = await this.cacheLock.getJson<SessionData>(sessionCacheKey(token));
    if (!session) {
      return null;
    }

    return this.userRepo.findById(session.userId);
  }

  async logout(token: string): Promise<void> {
    if (isValidSessionTokenFormat(token)) {
      await this.cacheLock.del(sessionCacheKey(token));
    }
  }

  private async createSession(user: UserRecord): Promise<string> {
    const token = generateSessionToken();
    const session: SessionData = {
      userId: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl,
      createdAt: new Date().toISOString(),
    };
    await this.cacheLock.setJson(sessionCacheKey(token), session, SESSION_TTL_SECONDS);
    return token;
  }
}
