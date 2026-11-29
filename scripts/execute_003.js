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

  console.log("=== EXECUTING MIGRATION 003 ===");
  const sqlFile = path.resolve('db/migrations/003_neon_session_layer.sql');
  const sqlContent = fs.readFileSync(sqlFile, 'utf8');

  console.log(`Read ${sqlContent.length} bytes from ${sqlFile}`);
  
  const startTime = Date.now();
  await client.query(sqlContent);
  const elapsed = Date.now() - startTime;
  console.log(`Migration 003 executed successfully in ${elapsed}ms.\n`);

  console.log("=== RUNNING POST-003 VERIFICATION QUERIES ===\n");

  // 1. "Session" table columns
  console.log("--- 1. Session Table Columns ---");
  const sessionCols = await client.query(`
    SELECT column_name, data_type, is_nullable
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'Session' AND column_name = 'token_hash'
  `);
  sessionCols.rows.forEach(r => console.log(JSON.stringify(r)));

  // 2. "Session_token_hash_key" unique index
  console.log("\n--- 2. Session Unique Token Hash Index ---");
  const sessionIdx = await client.query(`
    SELECT indexname, indexdef
    FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'Session' AND indexname = 'Session_token_hash_key'
  `);
  sessionIdx.rows.forEach(r => console.log(`${r.indexname}: ${r.indexdef}`));

  // 3. "User" table columns
  console.log("\n--- 3. User Table Columns ---");
  const userCols = await client.query(`
    SELECT column_name, data_type, is_nullable
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'User' AND column_name = 'email_verified_at'
  `);
  userCols.rows.forEach(r => console.log(JSON.stringify(r)));

  // 4. youniverse_identities structure & constraints
  console.log("\n--- 4. youniverse_identities Columns ---");
  const yiCols = await client.query(`
    SELECT column_name, data_type, is_nullable, column_default
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'youniverse_identities'
    ORDER BY ordinal_position
  `);
  yiCols.rows.forEach(r => console.log(`  ${r.column_name}: ${r.data_type} (nullable: ${r.is_nullable}, default: ${r.column_default})`));

  console.log("\n--- 5. youniverse_identities Constraints & Indexes ---");
  const yiConstraints = await client.query(`
    SELECT conname, pg_get_constraintdef(oid) AS def
    FROM pg_constraint
    WHERE conrelid = 'youniverse_identities'::regclass
  `);
  yiConstraints.rows.forEach(r => console.log(`  constraint ${r.conname}: ${r.def}`));

  const yiIndexes = await client.query(`
    SELECT indexname, indexdef
    FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'youniverse_identities'
    ORDER BY indexname
  `);
  yiIndexes.rows.forEach(r => console.log(`  index ${r.indexname}: ${r.indexdef}`));

  // 5. sessions table structure
  console.log("\n--- 6. sessions Table Structure ---");
  const sessCols = await client.query(`
    SELECT column_name, data_type, is_nullable, column_default
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'sessions'
    ORDER BY ordinal_position
  `);
  sessCols.rows.forEach(r => console.log(`  ${r.column_name}: ${r.data_type} (nullable: ${r.is_nullable}, default: ${r.column_default})`));

  // 6. sessions constraints & FK
  console.log("\n--- 7. sessions Constraints (Foreign Key & Unique) ---");
  const sessConstraints = await client.query(`
    SELECT conname, contype, pg_get_constraintdef(oid) AS def
    FROM pg_constraint
    WHERE conrelid = 'sessions'::regclass
  `);
  sessConstraints.rows.forEach(r => console.log(`  constraint ${r.conname} (type ${r.contype}): ${r.def}`));

  const sessIndexes = await client.query(`
    SELECT indexname, indexdef
    FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'sessions'
    ORDER BY indexname
  `);
  sessIndexes.rows.forEach(r => console.log(`  index ${r.indexname}: ${r.indexdef}`));

  // 7. Row counts
  console.log("\n--- 8. Table Row Counts ---");
  const counts = await client.query(`
    SELECT 
      (SELECT COUNT(*) FROM "User") AS user_count,
      (SELECT COUNT(*) FROM "Youniverse") AS youniverse_count,
      (SELECT COUNT(*) FROM "Session") AS session_count,
      (SELECT COUNT(*) FROM youniverse_identities) AS identity_count,
      (SELECT COUNT(*) FROM sessions) AS neon_session_count
  `);
  console.log(JSON.stringify(counts.rows[0]));

  console.log("\n=== POST-003 VERIFICATION COMPLETE ===");
}

run()
  .catch(err => {
    console.error("\nMIGRATION / VERIFICATION FAILED:", err);
    process.exit(1);
  })
  .finally(async () => {
    await client.end();
  });
