#!/usr/bin/env python3
"""Stage a fresh Hugging Face Space deployment bundle from the repository root.

Usage:
    python deploy/huggingface-space/sync_space.py
    python deploy/huggingface-space/sync_space.py --target /path/to/hf-space-repo
"""

from __future__ import annotations

import argparse
import shutil
from pathlib import Path

SPACE_DIR = Path(__file__).resolve().parent
REPO_ROOT = SPACE_DIR.parents[1]

CORE_FILES = ("app.py", "packages.txt", "README.md", "requirements.txt")
MODEL_FILES = (
    "README.md",
    "advanced_multimodal_gated_model.joblib",
    "hotel_review_baseline.joblib",
    "modality_ablations.json",
    "multimodal_fusion_model.joblib",
    "staging/advanced_multimodal_gated_model.joblib",
    "v1_1/advanced_multimodal_gated_model_v1_1.joblib",
    "v1_1/modality_ablations_v1_1.json",
)


def copy_tree_clean(src: Path, dst: Path) -> int:
    if dst.exists():
        shutil.rmtree(dst)
    copied = 0

    def _ignore(_dir: str, names: list[str]) -> set[str]:
        return {n for n in names if n == "__pycache__" or n.endswith(".pyc")}

    shutil.copytree(src, dst, ignore=_ignore)
    for p in dst.rglob("*"):
        if p.is_file():
            copied += 1
    return copied


def stage_bundle(target: Path) -> None:
    target.mkdir(parents=True, exist_ok=True)

    if target.resolve() != SPACE_DIR.resolve():
        for fname in CORE_FILES:
            shutil.copy2(SPACE_DIR / fname, target / fname)

    src_count = copy_tree_clean(REPO_ROOT / "src", target / "src")
    data_count = copy_tree_clean(
        REPO_ROOT / "data" / "indian_marketplace_trust_dataset_v1_7",
        target / "data" / "indian_marketplace_trust_dataset_v1_7",
    )

    models_dst = target / "models"
    if models_dst.exists():
        shutil.rmtree(models_dst)
    model_count = 0
    for rel in MODEL_FILES:
        src_file = REPO_ROOT / "models" / rel
        if src_file.exists():
            out_file = models_dst / rel
            out_file.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src_file, out_file)
            model_count += 1

    print(
        f"Staged HF Space bundle in {target}: "
        f"{src_count} src files, {data_count} dataset files, {model_count} model artifacts."
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Stage HF Space deployment bundle.")
    parser.add_argument(
        "--target",
        type=Path,
        default=SPACE_DIR,
        help="Destination directory (defaults to deploy/huggingface-space/ or path to HF Space clone).",
    )
    args = parser.parse_args()
    stage_bundle(args.target)


if __name__ == "__main__":
    main()
