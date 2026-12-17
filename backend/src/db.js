'use strict';
const sql = require('mssql');
const { normalizeRow, bindParams } = require('./db-contract');
function config(database=process.env.DB_NAME||'zhyldam_db') {
  const instance=process.env.DB_INSTANCE?.trim();
  return {server:process.env.DB_HOST||'localhost', ...(instance?{}:{port:Number(process.env.DB_PORT||1433)}), database,
    user:process.env.DB_USER||'sa',password:process.env.DB_PASSWORD||'',connectionTimeout:10000,requestTimeout:30000,
    options:{encrypt:process.env.DB_ENCRYPT!=='false',trustServerCertificate:process.env.DB_TRUST_CERT==='true',useUTC:true, ...(instance?{instanceName:instance}:{})},pool:{max:10,min:0,idleTimeoutMillis:30000}};
}
async function connect(database) { const p=new sql.ConnectionPool(config(database));p.on('error',e=>console.error('SQL Server pool:',e.code||e.message));await p.connect();return p; }
let pending;
function getPool(){if(!pending)pending=connect().catch(e=>{pending=undefined;throw e;});return pending;}
function queryOn(target){return async (text,params=[])=>{const request=target.request();bindParams(request,sql,params);const result=await request.query(text);const rows=(result.recordset||[]).map(normalizeRow);return {rows,rowCount:rows.length};};}
const pool={query:async(...args)=>queryOn(await getPool())(...args),end:async()=>{const p=pending;pending=undefined;if(p)await (await p.catch(()=>null))?.close();}};
async function transaction(fn){const tx=new sql.Transaction(await getPool());let active=false;tx.on('rollback',()=>{active=false;});await tx.begin(sql.ISOLATION_LEVEL.READ_COMMITTED);active=true;try{const result=await fn({query:queryOn(tx)});await tx.commit();active=false;return result;}catch(e){if(active)try{await tx.rollback();}catch(r){console.error('Rollback failed:',r.code||r.message);}throw e;}}
module.exports={sql,connect,pool,transaction};
