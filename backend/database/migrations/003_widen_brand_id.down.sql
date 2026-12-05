-- =============================================================================
-- Migration 003: Widen Brand Identifier Columns (down)
-- =============================================================================
-- Reverts brand_id columns from VARCHAR(100) back to VARCHAR(50) on:
-- 1. brands.brand_id
-- 2. canonical_products.brand_id
--
-- Safety Guard:
-- Aborts safely and refrains from modifying the schema if any existing record
-- in `brands` or `canonical_products` exceeds 50 characters, preventing silent
-- data truncation or data corruption.
-- =============================================================================

-- 1. Safety Guard Assertion:
-- If any row has CHAR_LENGTH(brand_id) > 50, trigger a guaranteed error to abort the migration.
SELECT CASE 
    WHEN EXISTS (SELECT 1 FROM brands WHERE CHAR_LENGTH(brand_id) > 50)
         OR EXISTS (SELECT 1 FROM canonical_products WHERE CHAR_LENGTH(brand_id) > 50)
    THEN (SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE() LIMIT 2)
    ELSE 1 
END;

-- 2. Narrow columns back to VARCHAR(50)
ALTER TABLE canonical_products DROP FOREIGN KEY fk_products_brand;

ALTER TABLE brands MODIFY COLUMN brand_id VARCHAR(50) NOT NULL;

ALTER TABLE canonical_products MODIFY COLUMN brand_id VARCHAR(50) NOT NULL;

ALTER TABLE canonical_products 
    ADD CONSTRAINT fk_products_brand 
    FOREIGN KEY (brand_id) REFERENCES brands(brand_id) ON DELETE RESTRICT;
