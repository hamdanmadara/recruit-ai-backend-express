import { Request, Response } from 'express';
import * as authService from '../services/auth.service';
import { success, error } from '../utils/apiResponse';
import { verifyToken } from '../utils/jwt';

export async function signup(req: Request, res: Response): Promise<void> {
  try {
    const result = await authService.signup({
      email: req.body.email,
      password: req.body.password,
      firstName: req.body.firstName,
      lastName: req.body.lastName,
      companyName: req.body.companyName,
    });
    success(res, result, 'Account created successfully', 201);
  } catch (err: any) {
    error(res, err.message, err.statusCode || 500);
  }
}

export async function login(req: Request, res: Response): Promise<void> {
  try {
    const result = await authService.login({
      email: req.body.email,
      password: req.body.password,
    });
    success(res, result, 'Login successful');
  } catch (err: any) {
    error(res, err.message, err.statusCode || 500);
  }
}

export async function me(req: Request, res: Response): Promise<void> {
  try {
    const user = await authService.getMe(req.user!.userId);
    success(res, user);
  } catch (err: any) {
    error(res, err.message, err.statusCode || 500);
  }
}

export async function refresh(req: Request, res: Response): Promise<void> {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) {
      error(res, 'Refresh token is required', 400);
      return;
    }

    const payload = verifyToken(refreshToken);
    const tokens = await authService.refreshTokens(payload.userId);
    success(res, tokens, 'Token refreshed');
  } catch (err: any) {
    error(res, 'Invalid or expired refresh token', 401);
  }
}
