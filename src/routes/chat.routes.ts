import { Router } from 'express';
import * as chatController from '../controllers/chat.controller';
import { authenticate } from '../middleware/auth';

const router = Router();
router.use(authenticate);

// POST /api/chat — send a message to the AI assistant
router.post('/', chatController.sendMessage);

// GET /api/chat/threads — list all chat threads
router.get('/threads', chatController.listThreads);

// GET /api/chat/threads/:threadId — get messages for a thread
router.get('/threads/:threadId', chatController.getThread);

export default router;
