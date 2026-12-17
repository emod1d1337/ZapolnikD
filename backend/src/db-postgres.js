'use strict';
const { Pool } = require('pg');
const { normalizeRow } = require('./db-contract');

function createPool(config = {}) {
  const connectionString = config.connectionString || process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is required for PostgreSQL');
  const sslMode = process.env.PGSSL;
  const pool = new Pool({
    connectionString,
    max: Number(process.env.PGPOOL_MAX || 10),
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
    ...(sslMode === 'disable' ? { ssl: false } : { ssl: { rejectUnauthorized: false } })
  });
  pool.on('error', error => console.error('PostgreSQL pool:', error.code || error.message));
  return pool;
}

let pendingPool;
function getPool() {
  if (!pendingPool) {
    pendingPool = createPool();
    pendingPool.on('error', error => console.error('PostgreSQL idle client:', error.code || error.message));
  }
  return pendingPool;
}

function queryOn(target) {
  return async (text, params = []) => {
    const result = await target.query(text, params);
    return {
      rows: (result.rows || []).map(normalizeRow),
      rowCount: result.rowCount ?? (result.rows || []).length
    };
  };
}

const pool = {
  query: async (...args) => queryOn(getPool())(...args),
  end: async () => {
    const current = pendingPool;
    pendingPool = undefined;
    if (current) await current.end();
  }
};

async function transaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn({ query: queryOn(client) });
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); }
    catch (rollbackError) { console.error('PostgreSQL rollback failed:', rollbackError.code || rollbackError.message); }
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { createPool, getPool, pool, transaction };
