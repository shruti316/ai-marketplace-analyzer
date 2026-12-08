"""
tests/test_relationships.py
---------------------------
Unit tests for auditable entity relationship graph modeling.
"""

import os
import pandas as pd
from src.data.relationships import CanonicalRelationship


def test_canonical_relationship_dataclass():
    rel = CanonicalRelationship(
        relationship_id="brand_amz_01_philips",
        source_entity_id="amazon_B001",
        source_entity_type="product",
        target_entity_id="brand_philips",
        target_entity_type="brand",
        relationship_type="belongs_to_brand",
        marketplace="amazon",
        evidence_source="canonical_products.brand",
        verification_status="OBSERVED_CATALOG_ATTRIBUTE",
        confidence_score=0.85,
    )
    assert rel.confidence_score == 0.85
    assert rel.relationship_type == "belongs_to_brand"
    assert "OBSERVED" in rel.verification_status


def test_relationship_table_integrity():
    rel_path = "data/marketplace_trust_dataset_v1.7/relationships/entity_relationships.parquet"
    assert os.path.exists(rel_path), f"Relationship table missing: {rel_path}"
    df = pd.read_parquet(rel_path)
    assert len(df) == 67175, f"Expected 67,175 relationships, got {len(df)}"

    required_cols = [
        "relationship_id",
        "source_entity_id",
        "source_entity_type",
        "target_entity_id",
        "target_entity_type",
        "relationship_type",
        "relationship_confidence",
        "evidence_reference",
        "detection_method",
        "validation_status",
        "provenance",
    ]
    for col in required_cols:
        assert col in df.columns, f"Missing column {col} in relationships table"

    assert df["relationship_id"].nunique() == len(df), "Relationship IDs must be unique"
    assert (df["source_entity_id"] != df["target_entity_id"]).all(), "Found self-referential edges"
    assert set(df["relationship_type"].unique()) == {
        "HAS_REVIEW",
        "HAS_IMAGE",
        "HAS_PRICE",
        "IMAGE_PERCEPTUAL_DUPLICATE_OF",
        "IMAGE_EXACT_DUPLICATE_OF",
    }
