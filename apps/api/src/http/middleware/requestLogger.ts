import pino from 'pino';
import { pinoHttp } from 'pino-http';

export function createLogger(nodeEnv: string) {
  return pino({
    level: nodeEnv === 'test' ? 'silent' : nodeEnv === 'production' ? 'info' : 'debug',
  });
}

export function createRequestLogger(logger: pino.Logger) {
  return pinoHttp({
    logger,
    autoLogging: {
      ignore: (req) => req.url === '/healthz',
    },
  });
}
