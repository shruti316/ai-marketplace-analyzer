"""
MuRIL ONNX INT8 Inference Engine with Execution Provenance (Milestone 4.1).
"""

import argparse
import json
import os
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

PROJECT_ROOT = Path(__file__).resolve().parents[2]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from src.nlp.muril_absa_architecture import (
    ASPECT_GATES,
    DECEPTION_CLASSES,
    SENTIMENT_CLASSES,
)

MODEL_DIR = PROJECT_ROOT / "models" / "muril_onnx"
INT8_MODEL_PATH = MODEL_DIR / "muril_multitask_absa_int8.onnx"
METADATA_PATH = MODEL_DIR / "model_metadata.json"


class MurilOnnxInferenceEngine:
    """
    In-memory ONNX Runtime CPU inference engine for MuRIL multi-task ABSA.
    """
    _instance: Optional["MurilOnnxInferenceEngine"] = None

    def __init__(self, model_path: Path = INT8_MODEL_PATH, model_dir: Path = MODEL_DIR):
        self.model_path = Path(model_path)
        self.model_dir = Path(model_dir)
        self.session: Optional[ort.InferenceSession] = None
        self.tokenizer: Optional[Any] = None
        self.model_version = "1.0.0"
        self.model_type = "TRANSFORMER_MURIL_INT8"
        self._load_metadata()

    def _load_metadata(self):
        if METADATA_PATH.exists():
            try:
                with open(METADATA_PATH, "r", encoding="utf-8") as f:
                    meta = json.load(f)
                    self.model_version = meta.get("model_version", "1.0.0")
                    self.model_type = meta.get("model_type", "TRANSFORMER_MURIL_INT8")
            except Exception:
                pass

    def load(self):
        """Initializes ONNX Runtime CPU session and loads tokenizer."""
        if self.session is not None and self.tokenizer is not None:
            return

        if not self.model_path.exists():
            raise FileNotFoundError(f"MuRIL INT8 ONNX model not found at {self.model_path}")

        # Configure session options for predictable CPU latency
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 2
        opts.inter_op_num_threads = 1
        opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL

        self.session = ort.InferenceSession(
            str(self.model_path), opts, providers=["CPUExecutionProvider"]
        )
        tokenizer_json_path = self.model_dir / "tokenizer.json"
        if not tokenizer_json_path.exists():
            raise FileNotFoundError(f"tokenizer.json not found at {tokenizer_json_path}")
        self.tokenizer = Tokenizer.from_file(str(tokenizer_json_path))

    def predict_single(self, text: str, max_length: int = 128) -> Dict[str, Any]:
        """
        Executes single review inference and returns full execution provenance.
        """
        if self.session is None or self.tokenizer is None:
            self.load()

        assert self.session is not None
        assert self.tokenizer is not None

        t0 = time.perf_counter()

        # Fast tokenization via Rust tokenizers
        self.tokenizer.enable_truncation(max_length=max_length)
        self.tokenizer.enable_padding(length=max_length)
        enc = self.tokenizer.encode(text)

        input_ids = np.array([enc.ids], dtype=np.int64)
        attention_mask = np.array([enc.attention_mask], dtype=np.int64)
        token_type_ids = np.array([enc.type_ids], dtype=np.int64)

        ort_inputs = {
            "input_ids": input_ids,
            "attention_mask": attention_mask,
            "token_type_ids": token_type_ids,
        }

        # ONNX Run
        outputs = self.session.run(None, ort_inputs)
        latency_ms = (time.perf_counter() - t0) * 1000

        # Parse sentiment logits: [1, 4]
        sent_logits = outputs[0][0]
        # Numerically stable softmax
        exp_s = np.exp(sent_logits - np.max(sent_logits))
        sent_probs = exp_s / exp_s.sum()
        top_sent_idx = int(np.argmax(sent_probs))
        pred_sentiment = SENTIMENT_CLASSES[top_sent_idx]
        confidence = float(sent_probs[top_sent_idx])

        # Parse aspect gate logits: [1, 5]
        aspect_logits = outputs[1][0]
        # Sigmoid
        aspect_sigmoids = 1.0 / (1.0 + np.exp(-aspect_logits))
        aspect_findings = {}
        for idx, gate_name in enumerate(ASPECT_GATES):
            prob = float(aspect_sigmoids[idx])
            aspect_findings[gate_name] = {
                "active": prob >= 0.50,
                "presence_probability": round(prob, 4),
            }

        # Parse deception logits: [1, 2]
        dec_logits = outputs[2][0]
        exp_d = np.exp(dec_logits - np.max(dec_logits))
        dec_probs = exp_d / exp_d.sum()
        top_dec_idx = int(np.argmax(dec_probs))
        deception_verdict = DECEPTION_CLASSES[top_dec_idx]
        deception_risk_score = round(float(dec_probs[1]) * 100, 2)

        return {
            "model_type": self.model_type,
            "model_version": self.model_version,
            "execution_time_ms": round(latency_ms, 2),
            "fallback_applied": False,
            "inference_status": "SUCCESS",
            "confidence": round(confidence, 4),
            "predicted_sentiment": pred_sentiment,
            "sentiment_probabilities": {
                SENTIMENT_CLASSES[i]: round(float(sent_probs[i]), 4)
                for i in range(len(SENTIMENT_CLASSES))
            },
            "aspect_gates": aspect_findings,
            "deception_assessment": {
                "verdict": deception_verdict,
                "manipulation_risk_pct": deception_risk_score,
            },
        }

    def predict_batch(self, reviews: List[str], max_length: int = 128) -> List[Dict[str, Any]]:
        """Executes inference sequentially across a batch of reviews."""
        return [self.predict_single(r, max_length=max_length) for r in reviews]


def main():
    parser = argparse.ArgumentParser(description="MuRIL ONNX INT8 Inference CLI")
    parser.add_argument("--text", type=str, help="Single review text to analyze")
    parser.add_argument("--batch-json", type=str, help="JSON array of strings to analyze")
    args = parser.parse_args()

    engine = MurilOnnxInferenceEngine()
    engine.load()

    if args.text:
        result = engine.predict_single(args.text)
        print(json.dumps(result, indent=2))
    elif args.batch_json:
        texts = json.loads(args.batch_json)
        results = engine.predict_batch(texts)
        print(json.dumps(results, indent=2))
    else:
        # Default self-test
        sample = "The strap quality is very poor and broke in two days, but dial is okay."
        res = engine.predict_single(sample)
        print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
