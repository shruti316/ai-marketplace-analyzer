import { Router } from 'express';
import { ingestController } from './ingest.controller';
import { validateRequest } from '../../middleware/validator';
import { ingestPayloadSchema } from './ingest.schemas';
import { optionalAuthentication } from '../../middleware/auth';

const router = Router();

// POST /api/ingest & POST /api/v1/ingest
router.post(
  '/',
  optionalAuthentication,
  validateRequest({ body: ingestPayloadSchema }),
  (req, res, next) => {
    ingestController.handleIngest(req, res, next);
  }
);

export const ingestRoutes = router;
