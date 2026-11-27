-- =============================================================================
-- Migration 003: Widen Brand Identifier Columns (up)
-- =============================================================================
-- Expands brand_id columns from VARCHAR(50) to VARCHAR(100) on both:
-- 1. brands.brand_id (Primary Key)
-- 2. canonical_products.brand_id (Foreign Key referencing brands.brand_id)
-- 
-- Rationale:
-- Normalized Indian e-commerce marketplace brand slugs and multi-brand vendor
-- identifiers frequently exceed 50 characters (e.g. up to 80 characters).
-- 
-- Invariants:
-- - Drops fk_products_brand foreign key constraint before altering column widths.
-- - Modifies both columns to VARCHAR(100) NOT NULL.
-- - Re-establishes fk_products_brand constraint with ON DELETE RESTRICT.
-- - Fully compatible with MySQL 8.0+, MySQL 8.4, and TiDB Cloud Serverless.
-- =============================================================================

ALTER TABLE canonical_products DROP FOREIGN KEY fk_products_brand;

ALTER TABLE brands MODIFY COLUMN brand_id VARCHAR(100) NOT NULL;

ALTER TABLE canonical_products MODIFY COLUMN brand_id VARCHAR(100) NOT NULL;

ALTER TABLE canonical_products 
    ADD CONSTRAINT fk_products_brand 
    FOREIGN KEY (brand_id) REFERENCES brands(brand_id) ON DELETE RESTRICT;
