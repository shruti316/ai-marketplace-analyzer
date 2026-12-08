-- =============================================================================
-- Migration 004: Cross-Listing Perceptual Image Hash Index (up)
-- =============================================================================
-- Stores SHA-256 content hashes and 64-bit spatial dHash perceptual hashes
-- across inspected listings so TrustSphere can detect cross-listing image reuse
-- and stock/reposted product photos honestly across marketplace URLs.
-- =============================================================================

CREATE TABLE IF NOT EXISTS listing_image_hashes (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    investigation_id VARCHAR(36) NULL,
    canonical_url_key VARCHAR(255) NULL,
    listing_url TEXT NULL,
    marketplace VARCHAR(100) NULL,
    product_title VARCHAR(500) NULL,
    image_sha256 CHAR(64) NOT NULL,
    perceptual_dhash CHAR(16) NULL,
    created_at DATETIME(3) NOT NULL,
    INDEX idx_img_hash_sha256 (image_sha256),
    INDEX idx_img_hash_dhash (perceptual_dhash),
    INDEX idx_img_hash_url_key (canonical_url_key),
    INDEX idx_img_hash_inv (investigation_id),
    INDEX idx_img_hash_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
