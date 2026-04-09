import { Router } from 'express';
import authRoutes from './auth.routes';
import positionRoutes from './position.routes';
import chatRoutes from './chat.routes';

const router = Router();

router.use('/auth', authRoutes);
router.use('/positions', positionRoutes);
router.use('/chat', chatRoutes);

// Health check
router.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

export default router;
