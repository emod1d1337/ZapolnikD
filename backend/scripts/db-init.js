'use strict';
require('dotenv').config();
const fs=require('node:fs');const path=require('node:path');
const {connect}=require('../src/db');
const name=process.env.DB_NAME||'zhyldam_db';
function schemaBody(){const batches=fs.readFileSync(path.join(__dirname,'../schema.sql'),'utf8').split(/^\s*GO\s*$/mi).map(s=>s.trim()).filter(Boolean);if(batches.length!==3)throw Error('Unexpected schema.sql batch count');return batches[2];}
async function ensureDatabase(name){if(!/^[A-Za-z][A-Za-z0-9_]{0,127}$/.test(name)||['master','model','msdb','tempdb'].includes(name.toLowerCase()))throw Error('DB_NAME must be a non-system database name (letters, digits, underscore)');const master=await connect('master');try{await master.request().batch(`IF DB_ID(N'${name}') IS NULL EXEC(N'CREATE DATABASE [${name}]');`);}finally{await master.close();}}
async function init(){await ensureDatabase(name);const db=await connect(name);try{await db.request().batch(schemaBody());console.log('SQL Server schema ready:',name);}finally{await db.close();}}
if(require.main===module)init().catch(e=>{console.error('SQL Server setup failed:',e.message);process.exitCode=1;});
module.exports={schemaBody,ensureDatabase,init};
