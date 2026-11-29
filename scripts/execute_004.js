import { Client } from '@neondatabase/serverless';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';

dotenv.config({ path: '.env.local' });
dotenv.config();

const dbUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!dbUrl) {
  console.error("Missing DATABASE_URL");
  process.exit(1);
}

const safeUrl = dbUrl.replace(/\/\/[^@]+@/, '//[REDACTED]@');
console.log(`Connecting to: ${safeUrl}\n`);

const client = new Client(dbUrl);

async function run() {
  await client.connect();

  console.log("=== EXECUTING MIGRATION 004 INSIDE EXPLICIT TRANSACTION ===");
  const sqlFile = path.resolve('db/migrations/004_email_verification_tokens.sql');
  const sqlContent = fs.readFileSync(sqlFile, 'utf8');

  console.log(`Read ${sqlContent.length} bytes from ${sqlFile}`);

  try {
    await client.query('BEGIN');
    const startTime = Date.now();
    await client.query(sqlContent);
    await client.query('COMMIT');
    const elapsed = Date.now() - startTime;
    console.log(`Migration 004 committed successfully in ${elapsed}ms.\n`);
  } catch (err) {
    console.error("Migration 004 failed, issuing ROLLBACK...", err);
    try {
      await client.query('ROLLBACK');
      console.log("Rollback completed.");
    } catch (rbErr) {
      console.error("Rollback error:", rbErr);
    }
    throw err;
  }

  console.log("=== RUNNING POST-004 VERIFICATION QUERIES ===\n");

  // Query 1: Columns, types, nullability, defaults
  console.log("--- Query 1: Columns ---");
  const colRes = await client.query(`
    SELECT column_name, data_type, is_nullable, column_default
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'email_verification_tokens'
    ORDER BY ordinal_position;
  `);
  colRes.rows.forEach(r => {
    console.log(`  ${r.column_name}: ${r.data_type} (nullable: ${r.is_nullable}, default: ${r.column_default})`);
  });

  // Query 2: Constraints (PK, FK, Unique, Not Null)
  console.log("\n--- Query 2: Constraints ---");
  const conRes = await client.query(`
    SELECT conname, pg_get_constraintdef(oid) AS def
    FROM pg_constraint
    WHERE conrelid = 'public.email_verification_tokens'::regclass;
  `);
  conRes.rows.forEach(r => {
    console.log(`  constraint ${r.conname}: ${r.def}`);
  });

  // Query 3: Indexes
  console.log("\n--- Query 3: Indexes ---");
  const idxRes = await client.query(`
    SELECT indexname, indexdef
    FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'email_verification_tokens'
    ORDER BY indexname;
  `);
  idxRes.rows.forEach(r => {
    console.log(`  index ${r.indexname}: ${r.indexdef}`);
  });

  // Query 4: Row count
  console.log("\n--- Query 4: Row Count ---");
  const cntRes = await client.query(`SELECT count(*) FROM email_verification_tokens;`);
  console.log(`  Row count: ${cntRes.rows[0].count}`);

  console.log("\n=== POST-004 VERIFICATION COMPLETE ===");
}

run()
  .catch(err => {
    console.error("\nMIGRATION 004 TERMINATED WITH ERROR:", err.message);
    process.exit(1);
  })
  .finally(async () => {
    await client.end();
  });
