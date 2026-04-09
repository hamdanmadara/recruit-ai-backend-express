import { Request, Response } from 'express';
import * as positionService from '../services/position.service';
import * as resumeService from '../services/resume.service';
import { success, error } from '../utils/apiResponse';

export async function create(req: Request, res: Response): Promise<void> {
  try {
    const { title, description } = req.body;

    if (!title || !description) {
      error(res, 'Title and description are required', 400);
      return;
    }

    const position = await positionService.createPosition({
      userId: req.user!.userId,
      title,
      description,
    });

    // If resume file is attached, process it
    let resumeResult = null;
    let resumeError = null;
    if (req.file) {
      try {
        resumeResult = await resumeService.processResume({
          file: {
            buffer: req.file.buffer,
            originalname: req.file.originalname,
            mimetype: req.file.mimetype,
          },
          positionId: position.id,
          userId: req.user!.userId,
          jobDescription: description,
        });
      } catch (err: any) {
        console.error('Resume processing error:', err);
        resumeError = err.message;
      }
    }

    success(
      res,
      {
        position,
        ...(resumeResult && {
          candidate: resumeResult.candidate,
          candidatePosition: resumeResult.candidatePosition,
          extraction: resumeResult.extraction,
          matchResult: resumeResult.matchResult,
        }),
        ...(resumeError && { resumeError }),
      },
      resumeResult
        ? 'Position created and resume processed'
        : resumeError
          ? 'Position created but resume processing failed'
          : 'Position created',
      201
    );
  } catch (err: any) {
    error(res, err.message, err.statusCode || 500);
  }
}

export async function uploadResume(req: Request, res: Response): Promise<void> {
  try {
    if (!req.file) {
      error(res, 'Resume file is required', 400);
      return;
    }

    const positionId = req.params.positionId as string;
    const userId = req.user!.userId;

    const position = await positionService.getPositionById(positionId, userId);
    if (!position) {
      error(res, 'Position not found', 404);
      return;
    }

    const result = await resumeService.processResume({
      file: {
        buffer: req.file.buffer,
        originalname: req.file.originalname,
        mimetype: req.file.mimetype,
      },
      positionId,
      userId,
      jobDescription: position.description as string,
    });

    success(
      res,
      {
        candidate: result.candidate,
        candidatePosition: result.candidatePosition,
        extraction: result.extraction,
        matchResult: result.matchResult,
      },
      'Resume processed successfully',
      201
    );
  } catch (err: any) {
    console.error('Resume processing error:', err);
    error(res, err.message, err.statusCode || 500);
  }
}

export async function list(req: Request, res: Response): Promise<void> {
  try {
    const positions = await positionService.getPositionsByUser(req.user!.userId);
    success(res, positions);
  } catch (err: any) {
    error(res, err.message, err.statusCode || 500);
  }
}

export async function getById(req: Request, res: Response): Promise<void> {
  try {
    const position = await positionService.getPositionById(req.params.id as string, req.user!.userId);
    if (!position) {
      error(res, 'Position not found', 404);
      return;
    }
    success(res, position);
  } catch (err: any) {
    error(res, err.message, err.statusCode || 500);
  }
}
