/**
 * Neural NLP Service for MuRIL Multi-Task ABSA & Deterministic Fallback.
 * Milestone 4.1 Production Interface.
 */

import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { reviewNlpEngine, ReviewItem } from './review_nlp_engine';
import { mlWorkerAdmission } from './ml_worker_admission';

export interface ModelExecutionProvenance {
  model_type: 'TRANSFORMER_MURIL_INT8' | 'DETERMINISTIC_LEXICON_V2';
  model_version: string;
  execution_time_ms: number;
  fallback_applied: boolean;
  inference_status: 'SUCCESS' | 'FALLBACK_DETERMINISTIC' | 'CIRCUIT_BREAKER_TRIPPED';
  confidence: number;
  fallback_reason?: string;
}

export interface AspectGateResult {
  active: boolean;
  presence_probability: number;
}

export interface DeceptionAssessmentResult {
  verdict: 'GENUINE' | 'SUSPICIOUS_MANIPULATION';
  manipulation_risk_pct: number;
}

export interface NeuralNlpAnalysisResult extends ModelExecutionProvenance {
  predicted_sentiment: 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL' | 'MIXED';
  sentiment_probabilities: {
    POSITIVE: number;
    NEGATIVE: number;
    NEUTRAL: number;
    MIXED: number;
  };
  aspect_gates: {
    Packaging: AspectGateResult;
    'Quality/Durability': AspectGateResult;
    Performance: AspectGateResult;
    Value: AspectGateResult;
    'Delivery/Authenticity': AspectGateResult;
  };
  deception_assessment: DeceptionAssessmentResult;
}

export class NeuralNlpService {
  private static resolvePythonPath(): string {
    const candidates = [
      path.resolve(process.cwd(), '.venv/Scripts/python.exe'),
      path.resolve(process.cwd(), '../.venv/Scripts/python.exe'),
      path.resolve(__dirname, '../../../../.venv/Scripts/python.exe'),
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
    }
    return 'python';
  }

  private static resolveScriptPath(): string {
    const candidates = [
      path.resolve(process.cwd(), 'src/nlp/muril_onnx_inference.py'),
      path.resolve(process.cwd(), '../src/nlp/muril_onnx_inference.py'),
      path.resolve(__dirname, '../../../../src/nlp/muril_onnx_inference.py'),
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
    }
    return path.resolve(process.cwd(), 'src/nlp/muril_onnx_inference.py');
  }

  /**
   * Analyzes a review text using MuRIL ONNX INT8 with guaranteed fallback to deterministic lexicon.
   */
  public async analyzeReview(
    reviewText: string,
    options: { timeoutMs?: number; forceFallback?: boolean } = {}
  ): Promise<NeuralNlpAnalysisResult> {
    const timeoutMs = options.timeoutMs ?? 30000;
    const forceFallback = options.forceFallback ?? false;

    if (!forceFallback) {
      let lease = null;
      try {
        lease = await mlWorkerAdmission.acquire('MURIL');
        const neuralResult = await this.executeNeuralInference(reviewText, timeoutMs);
        return neuralResult;
      } catch (err: any) {
        console.warn('[NeuralNlpService] Fallback engaged:', err.message);
        return this.executeDeterministicFallback(reviewText, err.message || 'NEURAL_INFERENCE_FAILED');
      } finally {
        lease?.release();
      }
    } else {
      return this.executeDeterministicFallback(reviewText, 'MANUAL_OVERRIDE_FORCE_FALLBACK');
    }
  }

  /**
   * Spawns Python ONNX inference runner and captures structured JSON response.
   */
  private executeNeuralInference(reviewText: string, timeoutMs: number): Promise<NeuralNlpAnalysisResult> {
    return new Promise((resolve, reject) => {
      const startTime = Date.now();
      let timedOut = false;

      const pythonPath = NeuralNlpService.resolvePythonPath();
      const scriptPath = NeuralNlpService.resolveScriptPath();

      const pythonProcess = spawn(pythonPath, [
        scriptPath,
        '--text',
        reviewText,
      ]);

      const timer = setTimeout(() => {
        timedOut = true;
        pythonProcess.kill('SIGTERM');
        reject(new Error(`CIRCUIT_BREAKER_TIMEOUT: Inference exceeded ${timeoutMs}ms threshold`));
      }, timeoutMs);

      let stdout = '';
      let stderr = '';

      pythonProcess.stdout.on('data', (chunk) => {
        stdout += chunk.toString();
      });

      pythonProcess.stderr.on('data', (chunk) => {
        stderr += chunk.toString();
      });

      pythonProcess.on('error', (err) => {
        clearTimeout(timer);
        reject(new Error(`SPAWN_ERROR: ${err.message}`));
      });

      pythonProcess.on('close', (code) => {
        clearTimeout(timer);
        if (timedOut) return;

        if (code !== 0) {
          reject(new Error(`PYTHON_EXIT_${code}: ${stderr.trim()}`));
          return;
        }

        try {
          const parsed = JSON.parse(stdout);
          const executionTime = Date.now() - startTime;
          resolve({
            model_type: 'TRANSFORMER_MURIL_INT8',
            model_version: parsed.model_version || '1.0.0',
            execution_time_ms: executionTime,
            fallback_applied: false,
            inference_status: 'SUCCESS',
            confidence: parsed.confidence || 0.25,
            predicted_sentiment: parsed.predicted_sentiment || 'NEUTRAL',
            sentiment_probabilities: parsed.sentiment_probabilities || {
              POSITIVE: 0.25,
              NEGATIVE: 0.25,
              NEUTRAL: 0.25,
              MIXED: 0.25,
            },
            aspect_gates: parsed.aspect_gates || {
              Packaging: { active: false, presence_probability: 0.5 },
              'Quality/Durability': { active: false, presence_probability: 0.5 },
              Performance: { active: false, presence_probability: 0.5 },
              Value: { active: false, presence_probability: 0.5 },
              'Delivery/Authenticity': { active: false, presence_probability: 0.5 },
            },
            deception_assessment: parsed.deception_assessment || {
              verdict: 'GENUINE',
              manipulation_risk_pct: 50.0,
            },
          });
        } catch (e: any) {
          reject(new Error(`JSON_PARSE_ERROR: ${e.message}`));
        }
      });
    });
  }

  /**
   * Deterministic fallback using review_nlp_engine.ts with exact interface parity.
   */
  public executeDeterministicFallback(reviewText: string, reason: string): NeuralNlpAnalysisResult {
    const startTime = Date.now();
    const lexiconResult = reviewNlpEngine.analyzeReviews(reviewText);
    const executionTime = Date.now() - startTime;

    // Map deterministic findings to sentiment
    let sentiment: 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL' | 'MIXED' = 'NEUTRAL';
    const score = lexiconResult.overall_sentiment_score ?? 0;
    if (score > 0.25) sentiment = 'POSITIVE';
    else if (score < -0.25) sentiment = 'NEGATIVE';
    else if ((lexiconResult.aspects || []).some((a) => a.sentiment_label === 'MIXED')) sentiment = 'MIXED';

    // Map deterministic findings to the 5 aspect gates
    const aspectMap: Record<string, boolean> = {
      Packaging: false,
      'Quality/Durability': false,
      Performance: false,
      Value: false,
      'Delivery/Authenticity': false,
    };

    for (const a of (lexiconResult.aspects || [])) {
      if (a.mention_count > 0) {
        if (a.key.includes('packaging') || a.key.includes('delivery')) aspectMap.Packaging = true;
        if (a.key.includes('quality') || a.key.includes('build')) aspectMap['Quality/Durability'] = true;
        if (a.key.includes('performance') || a.key.includes('battery')) aspectMap.Performance = true;
        if (a.key.includes('value') || a.key.includes('price')) aspectMap.Value = true;
        if (a.key.includes('authenticity') || a.key.includes('delivery')) aspectMap['Delivery/Authenticity'] = true;
      }
    }

    return {
      model_type: 'DETERMINISTIC_LEXICON_V2',
      model_version: '2.1.0',
      execution_time_ms: Math.max(executionTime, 1),
      fallback_applied: true,
      fallback_reason: reason,
      inference_status: 'FALLBACK_DETERMINISTIC',
      confidence: 0.85,
      predicted_sentiment: sentiment,
      sentiment_probabilities: {
        POSITIVE: sentiment === 'POSITIVE' ? 0.85 : 0.05,
        NEGATIVE: sentiment === 'NEGATIVE' ? 0.85 : 0.05,
        NEUTRAL: sentiment === 'NEUTRAL' ? 0.85 : 0.05,
        MIXED: sentiment === 'MIXED' ? 0.85 : 0.05,
      },
      aspect_gates: {
        Packaging: { active: aspectMap.Packaging, presence_probability: aspectMap.Packaging ? 0.9 : 0.1 },
        'Quality/Durability': { active: aspectMap['Quality/Durability'], presence_probability: aspectMap['Quality/Durability'] ? 0.9 : 0.1 },
        Performance: { active: aspectMap.Performance, presence_probability: aspectMap.Performance ? 0.9 : 0.1 },
        Value: { active: aspectMap.Value, presence_probability: aspectMap.Value ? 0.9 : 0.1 },
        'Delivery/Authenticity': { active: aspectMap['Delivery/Authenticity'], presence_probability: aspectMap['Delivery/Authenticity'] ? 0.9 : 0.1 },
      },
      deception_assessment: {
        verdict: lexiconResult.four_way_classification.manipulated_reviews.detected ? 'SUSPICIOUS_MANIPULATION' : 'GENUINE',
        manipulation_risk_pct: lexiconResult.four_way_classification.manipulated_reviews.score,
      },
    };
  }
}

export const neuralNlpService = new NeuralNlpService();
