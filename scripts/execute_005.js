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

  console.log("=== EXECUTING MIGRATION 005 INSIDE EXPLICIT TRANSACTION ===");
  const sqlFile = path.resolve('db/migrations/005_handoff_tokens.sql');
  const sqlContent = fs.readFileSync(sqlFile, 'utf8');

  console.log(`Read ${sqlContent.length} bytes from ${sqlFile}`);

  try {
    await client.query('BEGIN');
    const startTime = Date.now();
    await client.query(sqlContent);
    await client.query('COMMIT');
    const elapsed = Date.now() - startTime;
    console.log(`Migration 005 committed successfully in ${elapsed}ms.\n`);
  } catch (err) {
    console.error("Migration 005 failed, issuing ROLLBACK...", err);
    try {
      await client.query('ROLLBACK');
      console.log("Rollback completed.");
    } catch (rbErr) {
      console.error("Rollback error:", rbErr);
    }
    throw err;
  }

  console.log("=== RUNNING POST-005 VERIFICATION QUERIES ===\n");

  // Query 1: Columns
  console.log("--- Query 1: Columns ---");
  const colRes = await client.query(`
    SELECT column_name, data_type, is_nullable, column_default
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'handoff_tokens'
    ORDER BY ordinal_position;
  `);
  colRes.rows.forEach(r => {
    console.log(`  ${r.column_name}: ${r.data_type} (nullable: ${r.is_nullable}, default: ${r.column_default})`);
  });

  // Query 2: Constraints
  console.log("\n--- Query 2: Constraints ---");
  const conRes = await client.query(`
    SELECT conname, pg_get_constraintdef(oid) AS def
    FROM pg_constraint
    WHERE conrelid = 'public.handoff_tokens'::regclass;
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
      AND tablename = 'handoff_tokens'
    ORDER BY indexname;
  `);
  idxRes.rows.forEach(r => {
    console.log(`  index ${r.indexname}: ${r.indexdef}`);
  });

  // Query 4: Row count
  console.log("\n--- Query 4: Row Count ---");
  const cntRes = await client.query(`
    SELECT COUNT(*) AS handoff_token_count
    FROM public.handoff_tokens;
  `);
  console.log(`  handoff_token_count: ${cntRes.rows[0].handoff_token_count}`);

  console.log("\n=== POST-005 VERIFICATION COMPLETE ===");
}

run()
  .catch(err => {
    console.error("\nMIGRATION 005 TERMINATED WITH ERROR:", err.message);
    process.exit(1);
  })
  .finally(async () => {
    await client.end();
  });
