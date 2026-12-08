# TrustSphere — Scientific & Engineering Reports

This directory retains the core scientific validation, ML readiness, and dataset audit artifacts referenced by automated test suites and project documentation.

## Retained Report Suites

| Directory / File | Contents | Verification |
| :--- | :--- | :--- |
| `final_ml_readiness/` | 12 master ML readiness, calibration, OCR, visual robustness, and zero-penalty stress-test reports | Master ML validation suite |
| `vision_v1_1_hardening/` | 8 V1.1 CV/OCR hardening, provenance, and threshold-readiness records | `tests/test_vision_v1_1_hardening.py` |
| `multimodal_dataset_audit/` | Normalized multimodal dataset entity, review, image, pricing, and relationship audit tables | `tests/test_multimodal_dataset.py` |
| `phase_1_final/` | Target registry, double-blind annotation protocol, model inventory, and benchmark summaries | `tests/test_phase1_final_architecture.py` |
| `phase_1_scientific_validation/` | Leakage audit CSVs, group-CV split verification, and NLP fold-level results | `tests/test_scientific_leakage_audit.py` |
| `indian_review_matching_audit.md` | Review-to-product matching integrity audit for the Indian catalog | `tests/test_indian_dataset.py` |
