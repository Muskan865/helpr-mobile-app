// Adds the indexes the API relies on, skipping any that already exist.
// Safe to run more than once. Uses the DB_* settings from .env:
//   node migrations/002_add_missing_indexes.js
const { pool } = require('../config/db');

const COLUMNS = [
  ['users', 'contact_number'],
  ['users', 'email'],
  ['worker', 'user_id'],
  ['service_request', 'requester_id'],
  ['service_request', 'status'],
  ['bid', 'request_id'],
  ['bid', 'worker_id'],
  ['job', 'request_id'],
  ['job', 'worker_id'],
  ['message', 'job_id'],
  ['rating_review', 'reviewee_id'],
];

async function main() {
  for (const [table, column] of COLUMNS) {
    const [existing] = await pool.execute(
      `SELECT 1 FROM information_schema.statistics
       WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ? AND seq_in_index = 1`,
      [table, column],
    );
    if (existing.length > 0) {
      console.log(`ok       ${table}.${column}`);
      continue;
    }
    try {
      await pool.query(`CREATE INDEX idx_${table}_${column} ON \`${table}\` (\`${column}\`)`);
      console.log(`added    ${table}.${column}`);
    } catch (err) {
      console.error(`FAILED   ${table}.${column}: ${err.message}`);
      process.exitCode = 1;
    }
  }
}

main()
  .catch((err) => { console.error(err.message); process.exitCode = 1; })
  .finally(() => pool.end());
