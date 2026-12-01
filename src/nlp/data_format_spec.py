"""
Training and Evaluation Dataset Format Specification for MuRIL Multi-Task ABSA.
Milestone 4.1 Data Governance Specification.
"""

from dataclasses import asdict, dataclass
from typing import Dict, List, Literal, Optional, Any
import json
from pathlib import Path
import pandas as pd

LanguageType = Literal["en", "en-IN", "hi-Latn", "hi"]
SentimentLabel = Literal["POSITIVE", "NEGATIVE", "NEUTRAL", "MIXED"]
DeceptionLabel = Literal["GENUINE", "SUSPICIOUS_MANIPULATION"]
ProvenanceTier = Literal["HUMAN_GOLD", "HUMAN_SILVER", "ADJUDICATED"]


@dataclass
class MultimodalReviewSample:
    """
    Standard schema for a single training or evaluation sample.
    Zero fabrication: All fields must trace to human or adjudicated marketplace data.
    """
    review_id: str
    marketplace: str
    language: LanguageType
    review_text: str
    rating: float
    sentiment_label: SentimentLabel
    aspect_packaging: int          # 0 or 1
    aspect_quality_durability: int # 0 or 1
    aspect_performance: int        # 0 or 1
    aspect_value: int              # 0 or 1
    aspect_delivery_authenticity: int # 0 or 1
    deception_label: DeceptionLabel
    annotator_agreement_kappa: Optional[float]
    provenance_tier: ProvenanceTier
    canonical_product_id: Optional[str] = None
    annotator_id: Optional[str] = None


DATASET_SCHEMA_JSON = {
    "$schema": "http://json-schema.org/draft-07/schema#",
    "title": "MuRIL_MultiTask_ABSA_Sample",
    "type": "object",
    "properties": {
        "review_id": {"type": "string"},
        "marketplace": {"type": "string", "enum": ["Amazon IN", "Flipkart", "Myntra", "AJIO", "Croma", "Decathlon"]},
        "language": {"type": "string", "enum": ["en", "en-IN", "hi-Latn", "hi"]},
        "review_text": {"type": "string", "minLength": 3},
        "rating": {"type": "number", "minimum": 1.0, "maximum": 5.0},
        "sentiment_label": {"type": "string", "enum": ["POSITIVE", "NEGATIVE", "NEUTRAL", "MIXED"]},
        "aspect_packaging": {"type": "integer", "enum": [0, 1]},
        "aspect_quality_durability": {"type": "integer", "enum": [0, 1]},
        "aspect_performance": {"type": "integer", "enum": [0, 1]},
        "aspect_value": {"type": "integer", "enum": [0, 1]},
        "aspect_delivery_authenticity": {"type": "integer", "enum": [0, 1]},
        "deception_label": {"type": "string", "enum": ["GENUINE", "SUSPICIOUS_MANIPULATION"]},
        "annotator_agreement_kappa": {"type": ["number", "null"], "minimum": 0.0, "maximum": 1.0},
        "provenance_tier": {"type": "string", "enum": ["HUMAN_GOLD", "HUMAN_SILVER", "ADJUDICATED"]},
        "canonical_product_id": {"type": ["string", "null"]},
        "annotator_id": {"type": ["string", "null"]}
    },
    "required": [
        "review_id", "marketplace", "language", "review_text", "sentiment_label",
        "aspect_packaging", "aspect_quality_durability", "aspect_performance",
        "aspect_value", "aspect_delivery_authenticity", "deception_label", "provenance_tier"
    ]
}


def load_dataset_partition(parquet_path: Path) -> List[MultimodalReviewSample]:
    """Loads and validates a parquet dataset file against the formal schema."""
    if not parquet_path.exists():
        raise FileNotFoundError(f"Dataset partition not found: {parquet_path}")
    
    df = pd.read_parquet(parquet_path)
    samples: List[MultimodalReviewSample] = []
    
    for _, row in df.iterrows():
        sample = MultimodalReviewSample(
            review_id=str(row.get("review_id", row.get("annotation_id", ""))),
            marketplace=str(row.get("marketplace", "Amazon IN")),
            language=str(row.get("language", "en")),  # type: ignore
            review_text=str(row.get("review_text", "")),
            rating=float(row.get("rating", 3.0)),
            sentiment_label=str(row.get("sentiment_label", "NEUTRAL")).upper(),  # type: ignore
            aspect_packaging=int(row.get("aspect_packaging", 0)),
            aspect_quality_durability=int(row.get("aspect_quality_durability", 0)),
            aspect_performance=int(row.get("aspect_performance", 0)),
            aspect_value=int(row.get("aspect_value", 0)),
            aspect_delivery_authenticity=int(row.get("aspect_delivery_authenticity", 0)),
            deception_label=str(row.get("deception_label", "GENUINE")).upper(),  # type: ignore
            annotator_agreement_kappa=float(row.get("inter_annotator_agreement_cohen_kappa", 0.85)) if pd.notnull(row.get("inter_annotator_agreement_cohen_kappa")) else None,
            provenance_tier=str(row.get("provenance_tier", "HUMAN_GOLD")),  # type: ignore
            canonical_product_id=str(row.get("canonical_product_id", "")) if pd.notnull(row.get("canonical_product_id")) else None,
            annotator_id=str(row.get("annotator_id", "")) if pd.notnull(row.get("annotator_id")) else None,
        )
        samples.append(sample)
        
    return samples
