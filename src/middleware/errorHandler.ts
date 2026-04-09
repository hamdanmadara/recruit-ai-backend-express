import { Request, Response, NextFunction } from 'express';
import { error } from '../utils/apiResponse';
import { env } from '../config/env';

export function errorHandler(err: Error, _req: Request, res: Response, _next: NextFunction): void {
  console.error('Unhandled error:', err);

  const message = env.nodeEnv === 'production' ? 'Internal server error' : err.message;
  error(res, message, 500);
}
