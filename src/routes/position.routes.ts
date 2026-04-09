import { Router } from 'express';
import * as positionController from '../controllers/position.controller';
import { authenticate } from '../middleware/auth';
import { uploadResume } from '../middleware/upload';

const router = Router();
router.use(authenticate);

// POST /api/positions — create position with optional resume (form-data)
router.post('/', uploadResume, positionController.create);

// POST /api/positions/:positionId/resume — upload resume to existing position
router.post('/:positionId/resume', uploadResume, positionController.uploadResume);

router.get('/', positionController.list);
router.get('/:id', positionController.getById);

export default router;
