import fs from 'fs';
import path from 'path';
import { Request, Response, NextFunction } from 'express';
import { investigateService } from './investigate.service';
import { investigationOrchestrator } from './investigation_orchestrator';
import {
  InvestigateUrlInput,
  InvestigateImageInput,
  InvestigateAdhocInput,
  AssistantChatInput,
  PipelineInvestigationInput,
  CompareBuyerPhotosInput,
} from './investigate.schemas';

export class InvestigateController {
  async compareBuyerPhotos(req: Request, res: Response, next: NextFunction) {
    try {
      const input = req.body as CompareBuyerPhotosInput;
      const result = await investigateService.compareBuyerPhotos(input);
      res.json({
        status: 'success',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }
  async runPipeline(req: Request, res: Response, next: NextFunction) {
    try {
      const input = req.body as PipelineInvestigationInput;
      const userId = req.user?.id || null;
      const report = await investigationOrchestrator.orchestrate(input, userId);
      res.json({
        status: 'success',
        data: report,
      });
    } catch (err) {
      next(err);
    }
  }

  async resolveUrl(req: Request, res: Response, next: NextFunction) {
    try {
      const input = req.body as InvestigateUrlInput;
      const result = await investigateService.resolveMarketplaceUrl(input);
      res.json({
        status: 'success',
        data: result
      });
    } catch (err) {
      next(err);
    }
  }

  async inspectImage(req: Request, res: Response, next: NextFunction) {
    try {
      const input = req.body as InvestigateImageInput;
      const result = await investigateService.inspectImage(input);
      res.json({
        status: 'success',
        data: result
      });
    } catch (err) {
      next(err);
    }
  }

  async inferAdhoc(req: Request, res: Response, next: NextFunction) {
    try {
      const input = req.body as InvestigateAdhocInput;
      const result = await investigateService.inferAdhoc(input);
      res.json({
        status: 'success',
        data: result
      });
    } catch (err) {
      next(err);
    }
  }

  async chatAssistant(req: Request, res: Response, next: NextFunction) {
    try {
      const input = req.body as AssistantChatInput;
      const result = await investigateService.chatAssistant(input);
      res.json({
        status: 'success',
        data: result
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * Serves a verified manufacturer/archive reference catalog image strictly by SKU
   * from data/authentic_reference_catalog_50.json (when source_url is a product page).
   */
  async getReferenceAsset(req: Request, res: Response, next: NextFunction) {
    try {
      const rawSku = String(req.params.sku || '').trim();
      if (!rawSku || rawSku.length > 80 || /[/\\]/.test(rawSku)) {
        res.status(400).json({ status: 'error', message: 'Invalid catalog SKU parameter.' });
        return;
      }

      const projectRoot = path.resolve(__dirname, '../../../..');
      const catalogPath = path.join(projectRoot, 'data', 'authentic_reference_catalog_50.json');
      if (!fs.existsSync(catalogPath)) {
        res.status(404).json({ status: 'error', message: 'Reference catalog unavailable.' });
        return;
      }

      const entries = JSON.parse(fs.readFileSync(catalogPath, 'utf-8')) as Array<Record<string, any>>;
      const matched = entries.find(
        (e) => String(e.sku || '').toLowerCase() === rawSku.toLowerCase()
      );
      if (!matched || matched.reference_status !== 'VERIFIED' || !matched.local_image_path) {
        res.status(404).json({
          status: 'error',
          message: 'Verified reference image unavailable for this SKU.',
          reference_status: matched?.reference_status || 'REFERENCE_UNAVAILABLE',
        });
        return;
      }

      const allowedRoot = path.resolve(projectRoot, 'data', 'reference_catalog_images');
      const resolvedFile = path.resolve(projectRoot, String(matched.local_image_path));
      if (!resolvedFile.startsWith(allowedRoot + path.sep) || !fs.existsSync(resolvedFile)) {
        res.status(404).json({ status: 'error', message: 'Verified reference image file missing on disk.' });
        return;
      }

      const ext = path.extname(resolvedFile).toLowerCase();
      const contentType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.sendFile(resolvedFile);
    } catch (err) {
      next(err);
    }
  }
}

export const investigateController = new InvestigateController();
