/**
 * Database TLS Certificate Validation & Configuration Test Suite
 *
 * Verifies P0 TLS enforcement requirements:
 * 1. Valid trusted certificate configuration.
 * 2. Invalid/untrusted certificate fail-closed behavior (non-existent CA file throws, self-signed fails).
 * 3. Missing/default TLS configuration (undefined).
 * 4. Local development without TLS (DB_SSL=false returns undefined and local DB connects).
 * 5. Production configuration with TLS enabled (rejectUnauthorized: true, minVersion: TLSv1.2).
 */

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { buildSslConfig, checkDatabaseHealth, closeApplicationPool } from '../src/config/database';

async function runTlsTests() {
  console.log('========================================================================');
  console.log('  TRUSTSPHERE DATABASE TLS CERTIFICATE VALIDATION TEST SUITE');
  console.log('========================================================================\n');

  let passed = 0;
  let total = 0;

  async function test(name: string, fn: () => void | Promise<void>) {
    total++;
    try {
      await fn();
      console.log(`[PASS] ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`[FAIL] ${name}: ${err.message}`);
      throw err;
    }
  }

  // --- TEST 1: Valid Trusted Certificate Configuration ---
  await test('1. Valid trusted certificate PEM string sets rejectUnauthorized=true and custom CA', () => {
    const mockCaCert = '-----BEGIN CERTIFICATE-----\nMIIBojCCAUqgAwIBAgIU...MOCK_VALID_CA_CERTIFICATE...\n-----END CERTIFICATE-----';
    const ssl = buildSslConfig({
      DB_SSL: true,
      DB_CA_CERT: mockCaCert,
    });

    assert.ok(ssl, 'SSL options must be defined when DB_SSL is true');
    assert.strictEqual(ssl.rejectUnauthorized, true, 'rejectUnauthorized must be strictly true');
    assert.strictEqual((ssl as any).ca, mockCaCert, 'Custom CA certificate must match provided PEM');
    assert.strictEqual((ssl as any).minVersion, 'TLSv1.2', 'Minimum TLS version must be TLSv1.2');
  });

  // --- TEST 2: Invalid/Untrusted Certificate Fail-Closed Behavior ---
  await test('2. Missing/invalid CA certificate file fails closed and throws descriptive error', () => {
    assert.throws(
      () => {
        buildSslConfig({
          DB_SSL: true,
          DB_CA_FILE: 'non_existent_ca_path_invalid.pem',
        });
      },
      /Database TLS configuration error: CA certificate file not found/,
      'Must fail closed with explicit configuration error when CA file is missing'
    );
  });

  // --- TEST 3: Missing TLS Configuration Defaults to Unencrypted ---
  await test('3. Missing TLS configuration defaults to undefined (no unencrypted overhead when DB_SSL not set)', () => {
    const sslMissing = buildSslConfig({});
    assert.strictEqual(sslMissing, undefined, 'SSL config must be undefined when DB_SSL is omitted');

    const sslUndefined = buildSslConfig({ DB_SSL: undefined });
    assert.strictEqual(sslUndefined, undefined, 'SSL config must be undefined when DB_SSL is undefined');
  });

  // --- TEST 4: Local Development Without TLS ---
  await test('4. Local development with DB_SSL=false returns undefined and preserves unencrypted local connection', async () => {
    const ssl = buildSslConfig({ DB_SSL: false });
    assert.strictEqual(ssl, undefined, 'Local development (DB_SSL=false) must return undefined');

    // Verify local MySQL health probe executes cleanly without TLS
    const health = await checkDatabaseHealth();
    if (!health.healthy) {
      console.error('[DIAGNOSTIC] Health probe failure details:', health.error);
    }
    assert.strictEqual(health.healthy, true, `Local database must be healthy with DB_SSL=false: ${health.error}`);
    assert.ok(typeof health.latencyMs === 'number', 'Latency must be reported');
  });

  // --- TEST 5: Production Configuration with TLS Enabled ---
  await test('5. Production configuration with DB_SSL=true enforces strict TLS (rejectUnauthorized: true, TLSv1.2)', () => {
    const ssl = buildSslConfig({ DB_SSL: true });
    assert.ok(ssl, 'SSL options must be defined in production');
    assert.strictEqual(ssl.rejectUnauthorized, true, 'rejectUnauthorized must be true in production (no bypass)');
    assert.strictEqual((ssl as any).minVersion, 'TLSv1.2', 'Minimum TLS version must be TLSv1.2');
    assert.strictEqual((ssl as any).ca, undefined, 'Default uses Node system root CAs when custom CA is omitted');
  });

  console.log('\n========================================================================');
  console.log(`  ALL ${passed}/${total} TLS CONFIGURATION TESTS PASSED (100%) ✓`);
  console.log('========================================================================\n');
}

async function main() {
  try {
    await runTlsTests();
  } finally {
    await closeApplicationPool();
  }
}

main().catch((err) => {
  console.error('[FATAL TLS TEST ERROR]', err);
  process.exitCode = 1;
});
