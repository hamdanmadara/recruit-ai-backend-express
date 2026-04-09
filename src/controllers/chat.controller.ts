import { Request, Response } from 'express';
import * as chatService from '../services/chat.service';
import { success, error } from '../utils/apiResponse';

export async function sendMessage(req: Request, res: Response): Promise<void> {
  try {
    const { message, threadId, positionId } = req.body;

    if (!message) {
      error(res, 'Message is required', 400);
      return;
    }

    const result = await chatService.chat({
      userId: req.user!.userId,
      message,
      threadId,
      positionId,
    });

    success(res, result);
  } catch (err: any) {
    console.error('Chat error:', err);
    error(res, err.message, err.statusCode || 500);
  }
}

export async function listThreads(req: Request, res: Response): Promise<void> {
  try {
    const threads = await chatService.getThreads(req.user!.userId);
    success(res, threads);
  } catch (err: any) {
    error(res, err.message, err.statusCode || 500);
  }
}

export async function getThread(req: Request, res: Response): Promise<void> {
  try {
    const result = await chatService.getThreadMessages(req.params.threadId as string, req.user!.userId);
    if (!result) {
      error(res, 'Thread not found', 404);
      return;
    }
    success(res, result);
  } catch (err: any) {
    error(res, err.message, err.statusCode || 500);
  }
}
