'use strict';
// Creates and drops a separate temporary SQL Server database. Requires CREATE DATABASE permission.
const fs=require('node:fs');const path=require('node:path');const {test}=require('node:test');const assert=require('node:assert/strict');const crypto=require('node:crypto');
if(process.env.QA_ALLOW_WRITE!=='1')throw Error('Set QA_ALLOW_WRITE=1 for a dedicated SQL Server test instance');
require('dotenv').config();const {connect}=require('../src/db');const {schemaBody,ensureDatabase}=require('../scripts/db-init');
const name='qa_zhyldam_'+crypto.randomBytes(6).toString('hex');
test('SQL Server: fresh schema, rerun, constraints, seed and history',async()=>{
 await ensureDatabase(name);let db;try{db=await connect(name);const q=text=>db.request().query(text);const migrate=()=>db.request().batch(schemaBody());await migrate();await migrate();
 assert.equal((await q('SELECT COUNT(*) AS n FROM dbo.venues')).recordset[0].n,2);
 assert.equal((await q('SELECT COUNT(*) AS n FROM dbo.menu_items')).recordset[0].n,4);
 assert.equal((await q("SELECT city FROM dbo.venues WHERE id='11111111-1111-1111-1111-111111111111'")).recordset[0].city,'Астана');
 const insert=()=>q("INSERT INTO dbo.orders(venue_id,customer_name,customer_phone,payment_method,access_token_hash) OUTPUT INSERTED.id,INSERTED.order_number VALUES('11111111-1111-1111-1111-111111111111',N'QA',N'+77000000000','cash',REPLICATE('a',64))");
 const a=(await insert()).recordset[0],b=(await insert()).recordset[0];assert.match(a.order_number,/^ZH-\d+$/);assert.notEqual(a.order_number,b.order_number);
 for(const col of ['status','payment_status','payment_method','delivery_type'])await assert.rejects(q(`UPDATE dbo.orders SET ${col}='invalid' WHERE id='${a.id}'`),e=>e.number===547);
 await q(`UPDATE dbo.orders SET status='confirmed' WHERE id='${a.id}'`);await migrate();await migrate();
 const order=(await q(`SELECT order_number,status,access_token_hash FROM dbo.orders WHERE id='${a.id}'`)).recordset[0];assert.deepEqual(order,{order_number:a.order_number,status:'confirmed',access_token_hash:'a'.repeat(64)});
 const indexes=(await q("SELECT name FROM sys.indexes WHERE name IN ('venues_city_active_idx','menu_items_venue_active_idx','orders_venue_status_idx','orders_courier_status_idx')")).recordset;assert.equal(indexes.length,4);
 const h=(await q(`SELECT from_status,to_status,actor FROM dbo.order_status_history WHERE order_id='${a.id}'`)).recordset;assert.deepEqual(h,[{from_status:null,to_status:'confirmed',actor:'migration'}]);
 }finally{if(db)await db.close();const master=await connect('master');try{await master.request().batch(`ALTER DATABASE [${name}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [${name}];`);}finally{await master.close();}}
});

test('SQL Server: V6 to V7 migration preserves existing data and enables role history',async()=>{
 const oldName=name+'_upgrade';await ensureDatabase(oldName);let db;try{db=await connect(oldName);const q=text=>db.request().query(text);
 const old=fs.readFileSync(path.join(__dirname,'fixtures/schema-v6.sql'),'utf8').split(/^\s*GO\s*$/mi).map(s=>s.trim()).filter(Boolean)[2];await db.request().batch(old);
 const a=(await q("INSERT INTO dbo.orders(venue_id,customer_name,customer_phone,payment_method,access_token_hash) OUTPUT INSERTED.id,INSERTED.order_number VALUES('11111111-1111-1111-1111-111111111111',N'QA',N'+77000000000','cash',REPLICATE('a',64))")).recordset[0];
 await q(`INSERT INTO dbo.order_status_history(order_id,from_status,to_status,actor) VALUES('${a.id}',NULL,'new','customer')`);
 await db.request().batch(schemaBody());await db.request().batch(schemaBody());
 const r=(await q(`SELECT order_number,access_token_hash,courier_id,customer_account_id FROM dbo.orders WHERE id='${a.id}'`)).recordset[0];assert.deepEqual(r,{order_number:a.order_number,access_token_hash:'a'.repeat(64),courier_id:null,customer_account_id:null});assert.equal((await q("SELECT COUNT(*) AS n FROM sys.tables WHERE name IN ('accounts','auth_sessions')")).recordset[0].n,2);
 await q(`INSERT INTO dbo.order_status_history(order_id,from_status,to_status,actor) VALUES('${a.id}','new','confirmed','venue')`);
 await assert.rejects(q(`INSERT INTO dbo.order_status_history(order_id,from_status,to_status,actor) VALUES('${a.id}','confirmed','ready','unknown')`),e=>e.number===547);
 }finally{if(db)await db.close();const master=await connect('master');try{await master.request().batch(`ALTER DATABASE [${oldName}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [${oldName}];`);}finally{await master.close();}}
});
