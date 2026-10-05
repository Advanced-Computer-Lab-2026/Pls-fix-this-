import express from 'express';
import { lookup, add ,remove,assign} from './controller.js';

const router = express.Router();

// TODO: add Team 1's authenticate + a coordinator-only guard when login is ready
router.get('/lookup', lookup);
router.post('/', add);
router.delete('/', remove);
router.put('/students/:studentId', assign);

export default router;