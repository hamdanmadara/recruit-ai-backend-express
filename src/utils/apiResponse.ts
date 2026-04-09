import { Response } from 'express';

export function success(res: Response, data: any, message = 'Success', statusCode = 200) {
  return res.status(statusCode).json({ success: true, message, data });
}

export function error(res: Response, message = 'Something went wrong', statusCode = 500, errors?: any) {
  return res.status(statusCode).json({ success: false, message, errors });
}
