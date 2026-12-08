import { URL } from 'node:url';
import { IngestPayload, IngestReviewItem } from './ingest.schemas';
import { investigationOrchestrator, ProductIntelligenceReport } from '../investigate/investigation_orchestrator';

export interface IngestResponse {
  status: 'success' | 'retrieval_blocked';
  message?: string;
  data?: ProductIntelligenceReport;
  fallback_actions?: Array<{ type: string; label: string }>;
}

/**
 * Boundary intake service for browser extension and external listing capture.
 * Enforces SSRF validation and delegates all trust scoring, NLP, CV, pricing,
 * and persistence to InvestigationOrchestrator.
 */
export class IngestService {
  /**
   * SSRF Guard: Verifies URL protocol and blocks private/loopback hosts.
   */
  public validateUrlSafe(rawUrl: string): URL {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Only HTTP and HTTPS URLs are permitted.');
    }
    const host = parsed.hostname.toLowerCase();
    const isPrivate =
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host === '0.0.0.0' ||
      host === '[::1]' ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host);
    if (isPrivate) {
      throw new Error('Restricted host access blocked by SSRF policy.');
    }
    return parsed;
  }

  public analyzeReviewsNlp(
    reviews: IngestReviewItem[],
    url: string,
    categoryGuess?: string,
    title?: string,
    sourceTag?: string
  ) {
    return investigationOrchestrator.analyzeIngestedReviewsNlp(reviews, url, categoryGuess, title, sourceTag);
  }

  public async analyzeImagesCv(imageUrls: string[], title: string, brand: string) {
    return investigationOrchestrator.analyzeIngestedImagesCv(imageUrls, title, brand, (u) => this.validateUrlSafe(u));
  }

  public async ingest(payload: IngestPayload, userId?: string | null): Promise<IngestResponse> {
    const parsedUrl = this.validateUrlSafe(payload.url.trim());
    return investigationOrchestrator.evaluateIngestedListing(
      payload,
      parsedUrl,
      (u) => this.validateUrlSafe(u),
      userId
    );
  }
}

export const ingestService = new IngestService();
