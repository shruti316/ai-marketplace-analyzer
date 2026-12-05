"""
Export google/muril-base-cased + Multi-Task ABSA Head to ONNX and Quantize to INT8.
Milestone 4.1 Production Packaging Pipeline.
"""

import gc
import hashlib
import json
import os
import shutil
import sys
import time
from pathlib import Path

try:
    import truststore
    truststore.inject_into_ssl()
except ImportError:
    pass

# Add project root to sys.path
PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

import numpy as np
import psutil
import torch
from transformers import AutoTokenizer, BertConfig, BertModel

from src.nlp.muril_absa_architecture import (
    ASPECT_GATES,
    DECEPTION_CLASSES,
    SENTIMENT_CLASSES,
    MurilMultiTaskABSA,
)

PROJECT_ROOT = Path(__file__).resolve().parents[1]
OUTPUT_DIR = PROJECT_ROOT / "models" / "muril_onnx"
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

FP32_ONNX_PATH = OUTPUT_DIR / "muril_multitask_absa_fp32.onnx"
INT8_ONNX_PATH = OUTPUT_DIR / "muril_multitask_absa_int8.onnx"
METADATA_PATH = OUTPUT_DIR / "model_metadata.json"


def compute_sha256(file_path: Path) -> str:
    hasher = hashlib.sha256()
    with open(file_path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            hasher.update(chunk)
    return hasher.hexdigest()


def export_and_quantize():
    process = psutil.Process()
    start_rss_mb = process.memory_info().rss / (1024 * 1024)
    print(f"[1/6] Starting packaging process. Initial RSS: {start_rss_mb:.2f} MB")
    
    # 1. Load tokenizer and save to models/muril_onnx
    print("[2/6] Loading MuRIL tokenizer...")
    tokenizer = AutoTokenizer.from_pretrained("google/muril-base-cased")
    tokenizer.save_pretrained(OUTPUT_DIR)
    print(f"      Tokenizer saved to {OUTPUT_DIR}. Vocab size: {len(tokenizer)}")

    # 2. Load PyTorch model with ABSA head
    print("[3/6] Initializing MurilMultiTaskABSA model from google/muril-base-cased...")
    t0 = time.perf_counter()
    backbone = BertModel.from_pretrained("google/muril-base-cased")
    model = MurilMultiTaskABSA(backbone=backbone)
    model.eval()
    load_time_sec = time.perf_counter() - t0
    
    loaded_rss_mb = process.memory_info().rss / (1024 * 1024)
    print(f"      PyTorch model loaded in {load_time_sec:.2f}s. Peak RSS: {loaded_rss_mb:.2f} MB")

    # 3. Export to FP32 ONNX
    print(f"[4/6] Exporting to FP32 ONNX graph at {FP32_ONNX_PATH}...")
    dummy_input_ids = torch.ones(1, 32, dtype=torch.long)
    dummy_attention_mask = torch.ones(1, 32, dtype=torch.long)
    dummy_token_type_ids = torch.zeros(1, 32, dtype=torch.long)

    input_names = ["input_ids", "attention_mask", "token_type_ids"]
    output_names = ["sentiment_logits", "aspect_gate_logits", "deception_logits"]
    dynamic_axes = {
        "input_ids": {0: "batch_size", 1: "sequence_length"},
        "attention_mask": {0: "batch_size", 1: "sequence_length"},
        "token_type_ids": {0: "batch_size", 1: "sequence_length"},
        "sentiment_logits": {0: "batch_size"},
        "aspect_gate_logits": {0: "batch_size"},
        "deception_logits": {0: "batch_size"},
    }

    t0 = time.perf_counter()
    torch.onnx.export(
        model,
        (dummy_input_ids, dummy_attention_mask, dummy_token_type_ids),
        str(FP32_ONNX_PATH),
        input_names=input_names,
        output_names=output_names,
        dynamic_axes=dynamic_axes,
        opset_version=14,
        do_constant_folding=True,
        dynamo=False,
    )
    fp32_export_time_sec = time.perf_counter() - t0
    fp32_size_mb = os.path.getsize(FP32_ONNX_PATH) / (1024 * 1024)
    print(f"      FP32 ONNX exported in {fp32_export_time_sec:.2f}s. File size: {fp32_size_mb:.2f} MB")

    # Free PyTorch model memory before ONNX quantization
    del model
    del backbone
    gc.collect()

    # 4. INT8 Dynamic Quantization
    print(f"[5/6] Performing reproducible INT8 dynamic quantization -> {INT8_ONNX_PATH}...")
    from onnxruntime.quantization import QuantType, quantize_dynamic

    t0 = time.perf_counter()
    quantize_dynamic(
        model_input=str(FP32_ONNX_PATH),
        model_output=str(INT8_ONNX_PATH),
        weight_type=QuantType.QInt8,
        op_types_to_quantize=["MatMul", "Gemm", "Gather"],
    )
    int8_quant_time_sec = time.perf_counter() - t0
    int8_size_mb = os.path.getsize(INT8_ONNX_PATH) / (1024 * 1024)
    int8_sha256 = compute_sha256(INT8_ONNX_PATH)
    print(f"      INT8 Quantization completed in {int8_quant_time_sec:.2f}s.")
    print(f"      INT8 File Size: {int8_size_mb:.2f} MB (Compression ratio: {fp32_size_mb / int8_size_mb:.2f}x)")
    print(f"      INT8 SHA-256: {int8_sha256}")

    # 5. Clean up large FP32 intermediate file to save disk and memory
    if FP32_ONNX_PATH.exists():
        os.remove(FP32_ONNX_PATH)
        print("      Removed intermediate FP32 graph to conserve disk space.")

    # 6. Verify ONNX Runtime CPU forward pass
    print("[6/6] Verifying ONNX Runtime CPU inference session...")
    import onnxruntime as ort

    sess_options = ort.SessionOptions()
    sess_options.intra_op_num_threads = 2
    sess_options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL

    t0 = time.perf_counter()
    session = ort.InferenceSession(str(INT8_ONNX_PATH), sess_options, providers=["CPUExecutionProvider"])
    cold_start_sec = time.perf_counter() - t0
    
    active_rss_mb = process.memory_info().rss / (1024 * 1024)
    print(f"      InferenceSession initialized in {cold_start_sec:.3f}s. Active RSS: {active_rss_mb:.2f} MB")

    # Test inference on 4 linguistic samples
    test_samples = [
        ("English", "The packaging was crushed, but the watch dial is authentic and working well."),
        ("Indian English", "Very poor quality strap, broke within 2 days of usage. Total money waste."),
        ("Hinglish", "Pehle laga original product hai but charging wire duplicate nikli."),
        ("Hindi", "यह घड़ी एकदम घटिया है, बैटरी दो घंटे भी नहीं चलती।"),
    ]

    benchmark_results = []
    print("\n--- Running Independent Multilingual Inference Verification ---")
    for lang, text in test_samples:
        enc = tokenizer(text, max_length=64, padding="max_length", truncation=True, return_tensors="np")
        ort_inputs = {
            "input_ids": enc["input_ids"].astype("int64"),
            "attention_mask": enc["attention_mask"].astype("int64"),
            "token_type_ids": enc["token_type_ids"].astype("int64") if "token_type_ids" in enc else np.zeros_like(enc["input_ids"]),
        }

        # Measure latency over 5 warmup/runs
        latencies = []
        for _ in range(5):
            t_inf_0 = time.perf_counter()
            outputs = session.run(None, ort_inputs)
            latencies.append((time.perf_counter() - t_inf_0) * 1000)
            
        avg_latency_ms = sum(latencies) / len(latencies)
        
        sent_logits = outputs[0][0]
        aspect_logits = outputs[1][0]
        dec_logits = outputs[2][0]

        # Softmax for sentiment
        exp_s = torch.softmax(torch.from_numpy(sent_logits), dim=-1).numpy()
        pred_sentiment = SENTIMENT_CLASSES[exp_s.argmax()]
        
        # Sigmoid for aspect gates
        sig_a = torch.sigmoid(torch.from_numpy(aspect_logits)).numpy()
        active_aspects = [ASPECT_GATES[i] for i, v in enumerate(sig_a) if v >= 0.5]

        print(f"[{lang}] Text: '{text[:50]}...'")
        print(f"       Latency: {avg_latency_ms:.2f} ms | Predicted Sentiment: {pred_sentiment} ({exp_s.max():.2f})")
        print(f"       Active Aspect Gates (threshold >= 0.5): {active_aspects} (Raw Sigmoids: {sig_a.round(3).tolist()})")
        
        benchmark_results.append({
            "language": lang,
            "text": text,
            "latency_ms": round(avg_latency_ms, 2),
            "predicted_sentiment": pred_sentiment,
            "sentiment_confidence": float(round(exp_s.max(), 4)),
            "aspect_gate_sigmoids": [float(round(v, 4)) for v in sig_a],
        })

    # Save metadata record
    metadata = {
        "model_type": "TRANSFORMER_MURIL_INT8",
        "model_version": "1.0.0",
        "backbone": "google/muril-base-cased",
        "onnx_artifact": "muril_multitask_absa_int8.onnx",
        "int8_file_size_bytes": os.path.getsize(INT8_ONNX_PATH),
        "int8_file_size_mb": round(int8_size_mb, 2),
        "sha256": int8_sha256,
        "vocab_size": len(tokenizer),
        "sentiment_classes": SENTIMENT_CLASSES,
        "aspect_gates": ASPECT_GATES,
        "deception_classes": DECEPTION_CLASSES,
        "cold_start_time_sec": round(cold_start_sec, 3),
        "peak_rss_mb": round(active_rss_mb, 2),
        "verification_benchmarks": benchmark_results,
        "exported_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }

    with open(METADATA_PATH, "w", encoding="utf-8") as f:
        json.dump(metadata, f, indent=2)
    print(f"\nMetadata written to {METADATA_PATH}")
    print("Milestone 4.1 MuRIL ONNX Packaging SUCCESSFUL!")


if __name__ == "__main__":
    export_and_quantize()
