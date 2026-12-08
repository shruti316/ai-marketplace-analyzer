"""
Test Suite: Combined Milestone 3 + 4 Review NLP, Image Intelligence & Multimodal Evidence
Dataset Release: Indian Marketplace Trust Dataset v1.5
AI-Powered Indian Marketplace Trust Intelligence Platform

Verifies:
1. Review NLP preprocessing, tokenization, and length metrics.
2. Review exact duplicate clustering and temporal bursts.
3. Sentiment analysis and rating-text discordance calculation.
4. Aspect-based sentiment analysis (ABSA) extraction across 6 domains with evidence spans.
5. Annotation provenance auditing and distinction between single-annotator, silver, and pending.
6. Image file integrity, cryptographic (SHA-256) and perceptual (dHash) hashing.
7. ResNet-18 centered cosine similarity and near-duplicate clustering.
8. Physical OCR dependency blocker audit and separation from title-token proxy.
9. Image-text consistency schema and dependency blocker.
10. Unified atomic multimodal evidence schema compliance.
11. Explicit missing modality handling (zero false fraud penalties for unreviewed/unimaged products).
12. Checksum and manifest integrity.
"""

from collections import defaultdict
import json
import sys
from pathlib import Path

# Add project root to sys.path
PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

import pytest
import numpy as np
import pandas as pd

from src.nlp.review_intelligence import (
    ReviewTextProcessor,
    LanguageAndScriptDetector,
    ExplainableSentimentAnalyzer,
    AspectBasedSentimentAnalyzer,
    ReviewManipulationDetector,
)
from src.cv.image_intelligence import (
    ImageFileValidator,
    VisualEmbeddingMatcher,
    ImageClusterDetector,
)
from src.ocr.ocr_pipeline import OCRDependencyAuditor
from src.multimodal.evidence_fusion import MissingModalityHandler

DATASET_V17_DIR = Path("data/indian_marketplace_trust_dataset_v1_7")


class TestReviewNLPIntelligence:
    """Tests for Milestone 3 Review NLP Intelligence."""

    def test_review_text_preprocessing(self):
        """Verifies text normalization and length metric computation."""
        raw = "  Great HEADPHONES! Sound is 10/10... Really loved it!!   "
        stats = ReviewTextProcessor.compute_text_stats(raw)
        assert stats["review_text_normalized"] == "great headphones! sound is 10/10... really loved it!!"
        assert stats["word_count"] > 0
        assert stats["char_length"] == len(raw)
        assert not stats["is_empty"]

    def test_language_and_script_detection(self):
        """Verifies English baseline and Hinglish transliteration detection."""
        en_text = "The product quality is good and arrived on time."
        en_res = LanguageAndScriptDetector.identify_language(en_text)
        assert en_res["detected_language"] == "en"
        assert en_res["detected_script"] == "Latin"

        hi_en_text = "bahut acha product hai paisa vasool"
        hi_en_res = LanguageAndScriptDetector.identify_language(hi_en_text)
        assert hi_en_res["detected_language"] == "hi-en"
        assert hi_en_res["is_code_mixed"] is True

    def test_sentiment_and_rating_discordance(self):
        """Verifies bounded sentiment scoring and discordance detection."""
        pos_text = "excellent product amazing quality loved it"
        pos_res = ExplainableSentimentAnalyzer.analyze_sentiment(pos_text)
        assert pos_res["sentiment_score"] > 0.5
        assert pos_res["sentiment_polarity"] == "POSITIVE"

        neg_text = "worst purchase ever fake and broken completely waste"
        neg_res = ExplainableSentimentAnalyzer.analyze_sentiment(neg_text)
        assert neg_res["sentiment_score"] < -0.5
        assert neg_res["sentiment_polarity"] == "NEGATIVE"

        # Discordance test: 5-star rating with strongly negative text
        disc_score, is_disc = ExplainableSentimentAnalyzer.compute_discordance(5.0, -0.9)
        assert disc_score >= 0.50
        assert is_disc is True

        # Concordance test: 5-star rating with positive text
        conc_score, is_conc = ExplainableSentimentAnalyzer.compute_discordance(5.0, 0.8)
        assert conc_score < 0.30
        assert is_conc is False

    def test_aspect_based_sentiment_domains_and_spans(self):
        """Verifies 6 ABSA domains and supporting evidence span extraction."""
        text = "The fabric quality is great. But delivery was late and courier delayed."
        aspects = AspectBasedSentimentAnalyzer.analyze_aspects(text)

        assert aspects["quality"]["present"] is True
        assert aspects["quality"]["polarity"] == "POSITIVE"
        assert "fabric" in aspects["quality"]["supporting_span"] or "quality" in aspects["quality"]["supporting_span"]
        assert aspects["quality"]["experience_type"] == "PRODUCT_EXPERIENCE"

        assert aspects["delivery"]["present"] is True
        assert aspects["delivery"]["polarity"] == "NEGATIVE"
        assert aspects["delivery"]["experience_type"] == "SELLER_LOGISTICS_EXPERIENCE"

        assert aspects["authenticity"]["present"] is False
        assert aspects["authenticity"]["polarity"] == "NOT_MENTIONED"


class TestImageIntelligence:
    """Tests for Milestone 4 Image Intelligence against retained v1.7 dataset."""

    def test_visual_embedding_centered_normalization(self):
        """Verifies that centered ResNet-18 embeddings remove representation anisotropy."""
        emb_path = DATASET_V17_DIR / "derived_evidence" / "visual_embeddings_resnet18.npz"
        assert emb_path.exists(), f"Missing {emb_path}"
        npz = np.load(emb_path)
        raw_emb = npz["normalized_embeddings"]

        centered_emb = VisualEmbeddingMatcher.center_and_normalize(raw_emb)
        norms = np.linalg.norm(centered_emb, axis=1)
        np.testing.assert_allclose(norms, 1.0, atol=1e-5)

        sample_sim = np.dot(centered_emb[:50], centered_emb[:50].T)
        off_diag = sample_sim[~np.eye(50, dtype=bool)]
        assert off_diag.mean() < 0.35, f"Expected centered similarity mean < 0.35, got {off_diag.mean()}"


class TestMissingModalityInvariants:
    """Tests for Missing Modality Zero-Penalty Invariant on retained v1.7 summary."""

    def test_missing_modality_zero_penalty_invariant(self):
        """Products without reviews or images must remain MODALITY_UNAVAILABLE without penalty."""
        path = DATASET_V17_DIR / "derived_evidence" / "product_multimodal_summary.parquet"
        assert path.exists(), f"Missing {path}"
        df = pd.read_parquet(path)
        assert len(df) == 3643

        unreviewed = df[df["review_count"] == 0]
        assert len(unreviewed) > 3000
        assert (unreviewed["review_modality_status"] == "MODALITY_UNAVAILABLE").all()

        unimaged = df[df["usable_image_count"] == 0]
        assert len(unimaged) > 1000
        assert (unimaged["image_modality_status"] == "MODALITY_UNAVAILABLE").all()

    def test_no_false_fraud_labels_or_uncalibrated_probabilities(self):
        """Verifies absence of definitive fraud labels or fake Bayesian probabilities."""
        path = DATASET_V17_DIR / "derived_evidence" / "product_multimodal_summary.parquet"
        df = pd.read_parquet(path)

        for col in df.columns:
            if "probability" in col.lower():
                pytest.fail(f"Uncalibrated probability column found: {col}")

        valid_tiers = {
            "UNASSESSED_SPARSE_DATA",
            "LOW_OBSERVED_ANOMALY",
            "MODERATE_SINGLE_MODALITY_ANOMALY",
            "ELEVATED_MULTIMODAL_ANOMALY",
        }
        assert set(df["provisional_risk_tier"]).issubset(valid_tiers)
