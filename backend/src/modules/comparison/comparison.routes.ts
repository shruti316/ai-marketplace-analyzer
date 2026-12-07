import { Router } from 'express';
import { comparisonController } from './comparison.controller';
import { validateRequest } from '../../middleware/validator';
import { createComparisonSchema, comparisonQuerySchema, visualCompareSchema, criteriaComparisonSchema } from './comparison.schemas';
import { entityIdParamSchema } from '../catalog/catalog.schemas';
import { authenticateToken, optionalAuthentication } from '../../middleware/auth';
import { heavyOpsRateLimiter } from '../../middleware/rateLimiter';

const router = Router();

// Criteria-based Product Comparison (supports URL retrieval, selected bases, CV & OCR comparison)
// POST /api/v1/comparisons/evaluate-criteria
router.post(
  '/evaluate-criteria',
  optionalAuthentication,
  heavyOpsRateLimiter,
  validateRequest({ body: criteriaComparisonSchema }),
  (req, res, next) => {
    comparisonController.evaluateCriteria(req, res, next);
  }
);

// All persistent comparison endpoints require authentication
router.use(authenticateToken);

// POST /api/v1/comparisons/visual-compare (Brand Site vs Marketplace visual comparison)
router.post(
  '/visual-compare',
  heavyOpsRateLimiter,
  validateRequest({ body: visualCompareSchema }),
  (req, res, next) => {
    comparisonController.compareVisual(req, res, next);
  }
);

// POST /api/v1/comparisons (Guarded by heavy operations rate limiter)
router.post(
  '/',
  heavyOpsRateLimiter,
  validateRequest({ body: createComparisonSchema }),
  (req, res, next) => {
    comparisonController.createComparison(req, res, next);
  }
);

// GET /api/v1/comparisons
router.get(
  '/',
  validateRequest({ query: comparisonQuerySchema }),
  (req, res, next) => {
    comparisonController.getUserComparisons(req, res, next);
  }
);

// GET /api/v1/comparisons/:id
router.get(
  '/:id',
  validateRequest({ params: entityIdParamSchema }),
  (req, res, next) => {
    comparisonController.getComparisonById(req, res, next);
  }
);

// DELETE /api/v1/comparisons/:id
router.delete(
  '/:id',
  validateRequest({ params: entityIdParamSchema }),
  (req, res, next) => {
    comparisonController.deleteComparison(req, res, next);
  }
);

export const comparisonRoutes = router;
