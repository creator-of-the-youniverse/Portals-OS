import { Client } from '@neondatabase/serverless';
import dotenv from 'dotenv';

dotenv.config({ path: '.env.local' });
dotenv.config();

const dbUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
const client = new Client(dbUrl);

async function check() {
  await client.connect();

  for (const table of ['sessions', 'email_verification_tokens', 'handoff_tokens']) {
    console.log(`\n=================== ${table} ===================`);
    const cols = await client.query(`
      SELECT column_name, data_type, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1
      ORDER BY ordinal_position
    `, [table]);
    console.log('--- Columns ---');
    cols.rows.forEach(r => console.log(`  ${r.column_name}: ${r.data_type} (nullable: ${r.is_nullable}, default: ${r.column_default})`));

    const constraints = await client.query(`
      SELECT conname, pg_get_constraintdef(oid) as def
      FROM pg_constraint
      WHERE conrelid = ('public.' || $1)::regclass
    `, [table]);
    console.log('--- Constraints ---');
    constraints.rows.forEach(r => console.log(`  ${r.conname}: ${r.def}`));

    const indexes = await client.query(`
      SELECT indexname, indexdef
      FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = $1
      ORDER BY indexname
    `, [table]);
    console.log('--- Indexes ---');
    indexes.rows.forEach(r => console.log(`  ${r.indexname}: ${r.indexdef}`));

    const count = await client.query(`SELECT COUNT(*) as c FROM public."${table}"`);
    console.log('--- Count ---');
    console.log(`  Count: ${count.rows[0].c}`);
  }
  await client.end();
}

check().catch(err => {
  console.error(err);
  process.exit(1);
});
