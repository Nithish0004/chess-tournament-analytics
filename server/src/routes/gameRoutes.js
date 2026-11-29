import { Router } from 'express';
import {
  recordGameResult,
  recordResultSchema,
  getRecentResults,
  getOrProvisionGameRoom
} from '../controllers/gameController.js';
import { authMiddleware, requireApproved, requireTournamentAccess } from '../middleware/authMiddleware.js';
import { validateBody } from '../middleware/validateMiddleware.js';

const router = Router();

// Every route requires an authenticated ACTIVE user
router.use(authMiddleware);

router.get('/recent', getRecentResults);
router.get('/:id/room', getOrProvisionGameRoom);
router.post('/:id/room', getOrProvisionGameRoom);
router.post('/:id/result', requireApproved, requireTournamentAccess('game'), validateBody(recordResultSchema), recordGameResult);

export default router;
