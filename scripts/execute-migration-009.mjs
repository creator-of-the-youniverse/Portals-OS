#!/usr/bin/env node
/**
 * scripts/execute-migration-009.mjs
 *
 * Transactional executor for Migration 009 (Genesis 001 Title Correction).
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import dotenv from 'dotenv';
import { Client } from '@neondatabase/serverless';

dotenv.config({ path: '.env.local' });

export const MIGRATION_PATH = path.resolve(process.cwd(), 'db/migrations/009_genesis_title_in_the_youniverse.sql');
export const EXPECTED_SHA256 = '08F49FCF7DBDAA744654B62BA042D7D5DBCC2C9FBA2B610BBEF9F7EFCC8A5976';

export async function executeMigration(options = {}) {
  const {
    connectionString,
    dryRun = false,
    lockTimeout = '3s',
    statementTimeout = '15s',
    idleTimeout = '10s',
    wallClockTimeoutMs = 30000,
  } = options;

  if (!connectionString) {
    throw new Error('Connection string is required');
  }

  if (!fs.existsSync(MIGRATION_PATH)) {
    throw new Error(`Migration file not found at: ${MIGRATION_PATH}`);
  }
  const fileBuffer = fs.readFileSync(MIGRATION_PATH);
  const actualSha = crypto.createHash('sha256').update(fileBuffer).digest('hex').toUpperCase();
  if (actualSha !== EXPECTED_SHA256) {
    throw new Error(`Migration 009 checksum mismatch: expected ${EXPECTED_SHA256}, got ${actualSha}`);
  }

  const strippedSql = fileBuffer
    .toString('utf8')
    .replace(/^\s*BEGIN\s*;/im, '')
    .replace(/^\s*COMMIT\s*;/im, '')
    .trim();

  const client = new Client(connectionString);
  let wallClockTimer = null;
  let inTransaction = false;
  let watchdogTriggered = false;

  try {
    await client.connect();

    wallClockTimer = setTimeout(() => {
      watchdogTriggered = true;
      console.error(`[execute-migration-009] External wall-clock deadline (${wallClockTimeoutMs}ms) exceeded.`);
      client.end().catch(() => {});
    }, wallClockTimeoutMs);

    await client.query('BEGIN;');
    inTransaction = true;

    await client.query(`SET LOCAL lock_timeout = '${lockTimeout}';`);
    await client.query(`SET LOCAL statement_timeout = '${statementTimeout}';`);
    await client.query(`SET LOCAL idle_in_transaction_session_timeout = '${idleTimeout}';`);

    await client.query(strippedSql);

    if (dryRun) {
      await client.query('ROLLBACK;');
      inTransaction = false;
      return { success: true, mode: 'dry-run', rolledBack: true };
    } else {
      await client.query('COMMIT;');
      inTransaction = false;
      return { success: true, mode: 'applied', committed: true, sha256: actualSha };
    }
  } catch (err) {
    if (watchdogTriggered) {
      err.outcome = 'UNKNOWN';
      err.isWatchdog = true;
    }
    if (inTransaction) {
      try {
        await client.query('ROLLBACK;');
      } catch (rollbackErr) {
        console.error('[execute-migration-009] Secondary rollback error:', rollbackErr.message);
      }
    }
    throw err;
  } finally {
    if (wallClockTimer) clearTimeout(wallClockTimer);
    await client.end().catch(() => {});
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename ?? '')) {
  const isDryRun = process.argv.includes('--dry-run');
  const connStr = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  executeMigration({ connectionString: connStr, dryRun: isDryRun })
    .then(res => {
      console.log('[execute-migration-009] Result:', res);
      process.exit(0);
    })
    .catch(err => {
      console.error('[execute-migration-009] Failed:', err.message);
      process.exit(err.outcome === 'UNKNOWN' ? 2 : 1);
    });
}

