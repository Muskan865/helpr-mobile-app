const mysql = require('mysql2/promise');
require('dotenv').config({ quiet: true });

const pool = mysql.createPool({
  host:     process.env.DB_HOST,
  user:     process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_DATABASE,
  port:     parseInt(process.env.DB_PORT || '3306', 10),
  waitForConnections: true,
  connectionLimit: 10,
  decimalNumbers: true,
});

// Small query builder that supports named @params on top of mysql2.
// `executor` is the pool, or a single connection inside a transaction.
function makeRequest(executor) {
  const params = {};

  const req = {
    input(name, value) {
      params[name] = value;
      return req;   // chainable
    },

    async query(sqlText) {
      const values = [];
      const converted = sqlText.replace(/@(\w+)/g, (_, name) => {
        if (!(name in params)) {
          throw new Error(`Query uses @${name} but it was never .input()'d`);
        }
        values.push(params[name]);
        return '?';
      });

      const [result] = await executor.execute(converted, values);

      if (Array.isArray(result)) {
        return { recordset: result };
      }
      return {
        recordset: [],
        rowsAffected: result.affectedRows,
        // Read the id from the insert itself. A separate LAST_INSERT_ID()
        // query may run on a different pooled connection.
        insertId: result.insertId,
      };
    },
  };

  return req;
}

const db = { request: () => makeRequest(pool) };
const poolPromise = Promise.resolve(db);

// Runs fn(tx) in one transaction. Rolls back if fn throws.
async function withTransaction(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn({ request: () => makeRequest(conn) });
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = { pool, poolPromise, withTransaction };
