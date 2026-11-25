import { Request, Response, NextFunction } from 'express';
import { ingestService } from './ingest.service';
import { IngestPayload } from './ingest.schemas';

export class IngestController {
  async handleIngest(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const payload = req.body as IngestPayload;
      const userId = req.user?.id || null;
      const result = await ingestService.ingest(payload, userId);

      if (result.status === 'retrieval_blocked') {
        res.status(200).json({
          success: false,
          status: 'retrieval_blocked',
          message: result.message,
          fallback_actions: result.fallback_actions,
        });
        return;
      }

      res.status(200).json({
        success: true,
        status: 'success',
        data: result.data,
      });
    } catch (err) {
      next(err);
    }
  }
}

export const ingestController = new IngestController();
