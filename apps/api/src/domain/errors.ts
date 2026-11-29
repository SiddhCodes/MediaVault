export class DomainError extends Error {
  readonly code: string;
  readonly statusCode: number;
  readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    code: string,
    statusCode: number,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export class ValidationError extends DomainError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 'VALIDATION_ERROR', 400, details);
  }
}

export class UnauthorizedError extends DomainError {
  constructor(message = 'Authentication required') {
    super(message, 'UNAUTHORIZED', 401);
  }
}

export class ForbiddenError extends DomainError {
  constructor(message = 'Access denied') {
    super(message, 'FORBIDDEN', 403);
  }
}

export class NotFoundError extends DomainError {
  constructor(message = 'Resource not found') {
    super(message, 'NOT_FOUND', 404);
  }
}

export class ConflictError extends DomainError {
  constructor(message = 'Resource conflict') {
    super(message, 'CONFLICT', 409);
  }
}

export class BandwidthExceededError extends DomainError {
  constructor(message = 'Daily bandwidth limit exceeded') {
    super(message, 'BANDWIDTH_EXCEEDED', 429);
  }
}

export class RateLimitError extends DomainError {
  readonly retryAfterSeconds: number;
  readonly limit?: number;

  constructor(
    message = 'Too many requests, please try again later',
    retryAfterSeconds = 60,
    limit?: number,
  ) {
    super(message, 'RATE_LIMIT_EXCEEDED', 429, { retryAfterSeconds });
    this.retryAfterSeconds = retryAfterSeconds;
    this.limit = limit;
  }
}

export class SignatureInvalidError extends DomainError {
  constructor(message = 'Invalid URL signature') {
    super(message, 'SIGNATURE_INVALID', 403);
  }
}

export class SignatureExpiredError extends DomainError {
  constructor(message = 'URL signature has expired') {
    super(message, 'SIGNATURE_EXPIRED', 403);
  }
}
