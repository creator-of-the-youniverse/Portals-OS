import { neon } from '@neondatabase/serverless';
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();

const dbUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!dbUrl) {
  console.error("No DATABASE_URL found");
  process.exit(1);
}

const safeUrl = dbUrl.replace(/\/\/[^@]+@/, '//[REDACTED]@');
console.log(`Target: ${safeUrl}\n`);

const sql = neon(dbUrl);

async function inspect() {
  console.log("=== 1. Live Target Connection Details ===");
  const [ctx] = await sql`SELECT current_database(), current_user, current_schema(), version()`;
  console.log(`Database:       ${ctx.current_database}`);
  console.log(`User:           ${ctx.current_user}`);
  console.log(`Current Schema: ${ctx.current_schema}`);
  console.log(`Version:        ${ctx.version}`);

  const [sp] = await sql`SHOW search_path`;
  console.log(`search_path:    ${sp.search_path}`);

  console.log("\n=== 2. Existing Public Tables ===");
  const tables = await sql`
    SELECT table_name 
    FROM information_schema.tables 
    WHERE table_schema = 'public' 
    ORDER BY table_name
  `;
  tables.forEach(r => console.log(`  - ${r.table_name}`));

  console.log("\n=== 3. Target Objects Existence Check ===");
  const targetTables = ['youniverse_identities', 'sessions', 'email_verification_tokens', 'handoff_tokens'];
  for (const t of targetTables) {
    const exists = tables.some(r => r.table_name === t);
    console.log(`  ${t}: ${exists ? 'EXISTS' : 'does not exist'}`);
  }

  if (tables.some(r => r.table_name === 'youniverse_identities')) {
    console.log("\n=== 3b. Existing youniverse_identities Columns & Constraints ===");
    const yiCols = await sql`
      SELECT column_name, data_type, is_nullable, column_default 
      FROM information_schema.columns 
      WHERE table_schema = 'public' AND table_name = 'youniverse_identities' 
      ORDER BY ordinal_position
    `;
    yiCols.forEach(r => console.log(`  ${r.column_name}: ${r.data_type} (nullable: ${r.is_nullable}, default: ${r.column_default})`));

    const yiConstraints = await sql`
      SELECT conname, pg_get_constraintdef(oid) AS def
      FROM pg_constraint 
      WHERE conrelid = 'youniverse_identities'::regclass
    `;
    yiConstraints.forEach(r => console.log(`  constraint ${r.conname}: ${r.def}`));

    const yiIndexes = await sql`
      SELECT indexname, indexdef 
      FROM pg_indexes 
      WHERE schemaname = 'public' AND tablename = 'youniverse_identities'
    `;
    yiIndexes.forEach(r => console.log(`  index ${r.indexname}: ${r.indexdef}`));

    const [yiCount] = await sql`SELECT count(*) FROM youniverse_identities`;
    console.log(`  youniverse_identities row count: ${yiCount.count}`);
  }

  console.log("\n=== 4. \"Session\" Table Columns & Indexes ===");
  const sessionCols = await sql`
    SELECT column_name, data_type, is_nullable 
    FROM information_schema.columns 
    WHERE table_schema = 'public' AND table_name = 'Session' 
    ORDER BY ordinal_position
  `;
  sessionCols.forEach(r => {
    const marker = r.column_name === 'token_hash' ? ' [TARGET: ALREADY EXISTS]' : '';
    console.log(`  ${r.column_name}: ${r.data_type} (nullable: ${r.is_nullable})${marker}`);
  });

  const sessionIndexes = await sql`
    SELECT indexname, indexdef 
    FROM pg_indexes 
    WHERE schemaname = 'public' AND tablename = 'Session'
  `;
  sessionIndexes.forEach(r => console.log(`  index: ${r.indexname} -> ${r.indexdef}`));

  console.log("\n=== 5. \"User\" Table Columns ===");
  const userCols = await sql`
    SELECT column_name, data_type, is_nullable 
    FROM information_schema.columns 
    WHERE table_schema = 'public' AND table_name = 'User' 
    ORDER BY ordinal_position
  `;
  userCols.forEach(r => {
    const marker = r.column_name === 'email_verified_at' ? ' [TARGET: ALREADY EXISTS]' : '';
    console.log(`  ${r.column_name}: ${r.data_type} (nullable: ${r.is_nullable})${marker}`);
  });

  console.log("\n=== 6. \"Youniverse\" Table Columns ===");
  const yCols = await sql`
    SELECT column_name, data_type, is_nullable 
    FROM information_schema.columns 
    WHERE table_schema = 'public' AND table_name = 'Youniverse' 
    ORDER BY ordinal_position
  `;
  yCols.forEach(r => console.log(`  ${r.column_name}: ${r.data_type} (nullable: ${r.is_nullable})`));

  console.log("\n=== 7. Row Counts ===");
  const [counts] = await sql`
    SELECT 
      (SELECT COUNT(*) FROM "User") AS user_count,
      (SELECT COUNT(*) FROM "Youniverse") AS youniverse_count,
      (SELECT COUNT(*) FROM "Session") AS session_count
  `;
  console.log(`  User: ${counts.user_count}, Youniverse: ${counts.youniverse_count}, Session: ${counts.session_count}`);

  console.log("\n=== 8. gen_random_uuid() Test ===");
  try {
    const [uuid] = await sql`SELECT gen_random_uuid()::TEXT AS test_uuid`;
    console.log(`  gen_random_uuid(): Available (${uuid.test_uuid})`);
  } catch (e) {
    console.error(`  gen_random_uuid(): FAILED - ${e.message}`);
  }
}

inspect().catch(err => {
  console.error("Inspection error:", err);
  process.exit(1);
});
