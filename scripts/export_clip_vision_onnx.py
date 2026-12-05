"""
Export CLIP ViT-B/32 Vision Encoder + Projection to ONNX and Quantize to INT8.
Milestone 4.2 Production Packaging Pipeline.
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

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

import numpy as np
import psutil
import torch
import torch.nn as nn
from transformers import CLIPModel, CLIPProcessor

OUTPUT_DIR = PROJECT_ROOT / "models" / "clip_onnx"
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

FP32_ONNX_PATH = OUTPUT_DIR / "clip_vision_fp32.onnx"
INT8_ONNX_PATH = OUTPUT_DIR / "clip_vision_int8.onnx"
METADATA_PATH = OUTPUT_DIR / "model_metadata.json"

CACHE_DIR = r"C:\Users\shruti\.cache\huggingface\hub\models--openai--clip-vit-base-patch32\snapshots\3d74acf9a28c67741b2f4f2ea7635f0aaf6f0268"


class ClipVisionEncoder(nn.Module):
    """
    Isolated CLIP Vision Encoder + Projection Head.
    Strictly excludes text encoder (~60 MB savings).
    Outputs 512-dimensional L2-normalized embedding vectors.
    """
    def __init__(self, vision_model: nn.Module, visual_projection: nn.Module):
        super().__init__()
        self.vision_model = vision_model
        self.visual_projection = visual_projection

    def forward(self, pixel_values: torch.Tensor) -> torch.Tensor:
        vision_outputs = self.vision_model(pixel_values=pixel_values)
        pooled = vision_outputs.pooler_output  # [batch_size, 768]
        projected = self.visual_projection(pooled)  # [batch_size, 512]
        # L2 normalization to unit hypersphere
        norm = torch.norm(projected, p=2, dim=-1, keepdim=True)
        normalized = projected / torch.clamp(norm, min=1e-12)
        return normalized


def compute_sha256(file_path: Path) -> str:
    hasher = hashlib.sha256()
    with open(file_path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            hasher.update(chunk)
    return hasher.hexdigest()


def export_and_quantize():
    process = psutil.Process()
    start_rss_mb = process.memory_info().rss / (1024 * 1024)
    print(f"[1/5] Starting CLIP Vision packaging. Initial RSS: {start_rss_mb:.2f} MB")

    # 1. Load CLIP model from local snapshot
    print("[2/5] Loading CLIPModel from cached snapshot...")
    t0 = time.perf_counter()
    full_clip = CLIPModel.from_pretrained(CACHE_DIR)
    load_time_sec = time.perf_counter() - t0

    # Extract strictly the vision encoder and projection
    vision_encoder = ClipVisionEncoder(
        vision_model=full_clip.vision_model,
        visual_projection=full_clip.visual_projection,
    )
    vision_encoder.eval()

    vision_params = sum(p.numel() for p in vision_encoder.parameters())
    print(f"      Vision Encoder isolated. Parameters: {vision_params:,} ({vision_params * 4 / (1024**2):.2f} MB FP32)")
    print(f"      Load time: {load_time_sec:.2f}s. Current RSS: {process.memory_info().rss / (1024 * 1024):.2f} MB")

    # Save preprocessor config
    processor = CLIPProcessor.from_pretrained(CACHE_DIR)
    processor.image_processor.save_pretrained(OUTPUT_DIR)

    # Free full CLIP model (including text encoder)
    del full_clip
    gc.collect()

    # 2. Export to FP32 ONNX
    print(f"[3/5] Exporting to FP32 ONNX graph -> {FP32_ONNX_PATH}...")
    dummy_pixels = torch.randn(1, 3, 224, 224, dtype=torch.float32)
    dynamic_axes = {
        "pixel_values": {0: "batch_size"},
        "visual_embedding_512d": {0: "batch_size"},
    }

    t0 = time.perf_counter()
    torch.onnx.export(
        vision_encoder,
        dummy_pixels,
        str(FP32_ONNX_PATH),
        input_names=["pixel_values"],
        output_names=["visual_embedding_512d"],
        dynamic_axes=dynamic_axes,
        opset_version=14,
        do_constant_folding=True,
        dynamo=False,
    )
    fp32_time_sec = time.perf_counter() - t0
    fp32_size_mb = os.path.getsize(FP32_ONNX_PATH) / (1024 * 1024)
    print(f"      FP32 ONNX exported in {fp32_time_sec:.2f}s. File size: {fp32_size_mb:.2f} MB")

    del vision_encoder
    gc.collect()

    # 3. Dynamic INT8 Quantization
    print(f"[4/5] Quantizing to INT8 -> {INT8_ONNX_PATH}...")
    from onnxruntime.quantization import QuantType, quantize_dynamic

    t0 = time.perf_counter()
    quantize_dynamic(
        model_input=str(FP32_ONNX_PATH),
        model_output=str(INT8_ONNX_PATH),
        weight_type=QuantType.QInt8,
        op_types_to_quantize=["MatMul", "Gemm"],
    )
    int8_time_sec = time.perf_counter() - t0
    int8_size_mb = os.path.getsize(INT8_ONNX_PATH) / (1024 * 1024)
    int8_sha256 = compute_sha256(INT8_ONNX_PATH)
    print(f"      INT8 Quantization completed in {int8_time_sec:.2f}s.")
    print(f"      INT8 File Size: {int8_size_mb:.2f} MB (Compression ratio: {fp32_size_mb / int8_size_mb:.2f}x)")
    print(f"      INT8 SHA-256: {int8_sha256}")

    # Remove FP32 file
    if FP32_ONNX_PATH.exists():
        os.remove(FP32_ONNX_PATH)
        print("      Removed intermediate FP32 graph.")

    # 4. Verify ONNX Runtime CPU inference session
    print("[5/5] Verifying ONNX Runtime CPU inference session...")
    import onnxruntime as ort

    sess_options = ort.SessionOptions()
    sess_options.intra_op_num_threads = 2
    sess_options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL

    t0 = time.perf_counter()
    session = ort.InferenceSession(str(INT8_ONNX_PATH), sess_options, providers=["CPUExecutionProvider"])
    cold_start_sec = time.perf_counter() - t0
    active_rss_mb = process.memory_info().rss / (1024 * 1024)
    print(f"      InferenceSession initialized in {cold_start_sec:.3f}s. Active RSS: {active_rss_mb:.2f} MB")

    # Run forward pass test with 5 runs
    test_input = np.random.randn(1, 3, 224, 224).astype(np.float32)
    latencies = []
    for _ in range(5):
        t_run = time.perf_counter()
        out = session.run(None, {"pixel_values": test_input})
        latencies.append((time.perf_counter() - t_run) * 1000)

    avg_latency_ms = sum(latencies) / len(latencies)
    embedding = out[0][0]
    norm = float(np.linalg.norm(embedding))

    print(f"      Forward pass output shape: {out[0].shape}")
    print(f"      Verified L2 norm: {norm:.6f}")
    print(f"      Average CPU latency: {avg_latency_ms:.2f} ms")

    metadata = {
        "model_type": "CLIP_VIT_B32_VISION_INT8",
        "model_version": "1.0.0",
        "upstream_model": "openai/clip-vit-base-patch32",
        "vision_parameters": vision_params,
        "embedding_dimension": 512,
        "onnx_artifact": "clip_vision_int8.onnx",
        "int8_file_size_bytes": os.path.getsize(INT8_ONNX_PATH),
        "int8_file_size_mb": round(int8_size_mb, 2),
        "sha256": int8_sha256,
        "cold_start_time_sec": round(cold_start_sec, 3),
        "peak_rss_mb": round(active_rss_mb, 2),
        "avg_cpu_latency_ms": round(avg_latency_ms, 2),
        "l2_norm_verified": round(norm, 6),
        "exported_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }

    with open(METADATA_PATH, "w", encoding="utf-8") as f:
        json.dump(metadata, f, indent=2)
    print(f"Metadata written to {METADATA_PATH}")
    print("Milestone 4.2 CLIP Vision ONNX Export SUCCESSFUL!")


if __name__ == "__main__":
    export_and_quantize()
