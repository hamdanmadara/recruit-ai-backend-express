import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { TokenPayload, AuthTokens } from '../types';

export function generateTokens(payload: TokenPayload): AuthTokens {
  const accessToken = jwt.sign(payload, env.jwt.secret, {
    expiresIn: env.jwt.accessExpiry as any,
  });

  const refreshToken = jwt.sign(payload, env.jwt.secret, {
    expiresIn: env.jwt.refreshExpiry as any,
  });

  return { accessToken, refreshToken };
}

export function verifyToken(token: string): TokenPayload {
  return jwt.verify(token, env.jwt.secret) as TokenPayload;
}
