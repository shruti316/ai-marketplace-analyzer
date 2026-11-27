import { createMigrationPool } from '../src/config/database';
import { RowDataPacket } from 'mysql2/promise';

interface ColumnInfo extends RowDataPacket {
  TABLE_NAME: string;
  COLUMN_NAME: string;
  DATA_TYPE: string;
  CHARACTER_MAXIMUM_LENGTH: number;
}

/**
 * Verification utility for Migration 003 (Brand Identifier Column Width).
 * Inspects `brands.brand_id` and `canonical_products.brand_id` to verify they
 * are widened to VARCHAR(100) and that the foreign key constraint is intact.
 * Avoids duplicate out-of-band schema modifications.
 */
async function main() {
  const pool = createMigrationPool();
  try {
    console.log('[INFO] Verifying brand_id column schema specifications (Migration 003)...');

    const [rows] = await pool.query<ColumnInfo[]>(`
      SELECT TABLE_NAME, COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND COLUMN_NAME = 'brand_id'
        AND TABLE_NAME IN ('brands', 'canonical_products')
      ORDER BY TABLE_NAME ASC
    `);

    let allCompliant = true;
    for (const col of rows) {
      console.log(`  - Table: ${col.TABLE_NAME.padEnd(20)} | Column: ${col.COLUMN_NAME} | Type: ${col.DATA_TYPE}(${col.CHARACTER_MAXIMUM_LENGTH})`);
      if (col.CHARACTER_MAXIMUM_LENGTH < 100) {
        allCompliant = false;
        console.warn(`    [NON-COMPLIANT] ${col.TABLE_NAME}.${col.COLUMN_NAME} length is ${col.CHARACTER_MAXIMUM_LENGTH} (expected 100).`);
      }
    }

    // Verify foreign key constraint
    const [fkRows] = await pool.query<RowDataPacket[]>(`
      SELECT CONSTRAINT_NAME, TABLE_NAME, REFERENCED_TABLE_NAME
      FROM information_schema.KEY_COLUMN_USAGE
      WHERE TABLE_SCHEMA = DATABASE()
        AND CONSTRAINT_NAME = 'fk_products_brand'
        AND TABLE_NAME = 'canonical_products'
    `);

    const fkValid = fkRows.length > 0;
    console.log(`  - Foreign Key fk_products_brand: ${fkValid ? 'ACTIVE & VERIFIED' : 'MISSING'}`);

    if (allCompliant && fkValid) {
      console.log('[SUCCESS] Schema is fully compliant with Migration 003 (brand_id is VARCHAR(100) with active foreign key).');
    } else {
      console.error('[ERROR] Schema is not compliant with Migration 003. Please execute: npm run migrate');
      process.exitCode = 1;
    }
  } finally {
    await pool.end();
  }
}

main().catch(err => {
  console.error('[ERROR]', err);
  process.exit(1);
});
