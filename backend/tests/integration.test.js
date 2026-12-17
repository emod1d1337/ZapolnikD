'use strict';
// Requires actual SQL Server, installed npm dependencies and a migrated test DB.
// Creates isolated fixtures and deletes only its own rows. Do not run on production.
const {test}=require('node:test');const assert=require('node:assert/strict');const crypto=require('node:crypto');
if(process.env.QA_ALLOW_WRITE!=='1')throw Error('Use a test DB and set QA_ALLOW_WRITE=1');
require('dotenv').config();
const secret=process.env.ADMIN_SECRET;if(!secret||secret.length<32)throw Error('ADMIN_SECRET must contain at least 32 characters');
const venue=crypto.randomUUID(),otherVenue=crypto.randomUUID(),category=crypto.randomUUID(),item=crypto.randomUUID(),second=crypto.randomUUID(),blocked=crypto.randomUUID(),foreign=crypto.randomUUID();
const {hash}=require('../src/auth');
const courierId=crypto.randomUUID(),otherCourierId=crypto.randomUUID();
const roleTokens={venue:crypto.randomBytes(32).toString('hex'),otherVenue:crypto.randomBytes(32).toString('hex'),courier:crypto.randomBytes(32).toString('hex'),otherCourier:crypto.randomBytes(32).toString('hex'),dispatcher:crypto.randomBytes(32).toString('hex')};
process.env.STAFF_TOKENS_JSON=JSON.stringify([{role:'venue',venue_id:venue,token_hash:hash(roleTokens.venue)},{role:'venue',venue_id:otherVenue,token_hash:hash(roleTokens.otherVenue)},{role:'courier',courier_id:courierId,token_hash:hash(roleTokens.courier)},{role:'courier',courier_id:otherCourierId,token_hash:hash(roleTokens.otherCourier)},{role:'dispatcher',token_hash:hash(roleTokens.dispatcher)}]);
process.env.ENABLE_LEGACY_STAFF_TOKENS='true';process.env.JWT_SECRET=crypto.randomBytes(32).toString('hex');
const {app,pool}=require('../src/app');
const orderBody={venue_id:venue,customer_name:'QA test',customer_phone:'+77000000000',customer_address:'QA test address 1',payment_method:'cash',delivery_type:'delivery',items:[{item_id:item,quantity:2},{item_id:second,quantity:1}]};
const expectedTotal=4300.35;
let server,base;
async function req(path,method='GET',body,token,expected=200){const r=await fetch(base+path,{method,headers:{...(body!==undefined?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});const j=await r.json();assert.equal(r.status,expected,`${method} ${path}: ${JSON.stringify(j)}`);return j;}
const patch=(id,status,expected=200,token=secret)=>req('/api/orders/'+id+'/status','PATCH',{status},token,expected);
const read=(id,token,expected=200)=>req('/api/orders/'+id,'GET',undefined,token,expected);
const create=async(overrides={})=>(await req('/api/orders','POST',{...orderBody,...overrides},undefined,201)).data;
const hist=async(id,token)=>(await req('/api/orders/'+id+'/history','GET',undefined,token)).data;
const pay=(o,expected=200,token=o.access_token)=>req('/api/payments/demo','POST',{order_id:o.id},token,expected);
const cancel=(o,expected=200,token=o.access_token)=>req('/api/orders/'+o.id+'/cancel','POST',{},token,expected);
test('real SQL Server + HTTP integration',async t=>{
  t.after(async()=>{try{for(const table of ['orders','stop_list','menu_items','menu_categories','venues'])await pool.query(`DELETE FROM dbo.${table} WHERE ${table==='venues'?'id':'venue_id'} IN (@p1,@p2)`,[venue,otherVenue]);}finally{if(server)await new Promise(resolve=>server.close(resolve));await pool.end();}});
  await pool.query('SELECT 1');
  await pool.query("INSERT INTO dbo.venues(id,name,city,min_order_amount,delivery_fee) VALUES(@p1,'QA venue',N'Астана',1500,500.05),(@p2,'QA other',N'Астана',0,0)",[venue,otherVenue]);
  await pool.query("INSERT INTO dbo.menu_categories(id,venue_id,name) VALUES(@p1,@p2,'QA category')",[category,venue]);
  await pool.query("INSERT INTO dbo.menu_items(id,venue_id,category_id,name,price) VALUES(@p1,@p5,@p6,'QA item',1800.10),(@p2,@p5,NULL,'QA uncategorized',200.10),(@p3,@p5,@p6,'QA stopped',1800),(@p4,@p7,NULL,'QA foreign',1800)",[item,second,blocked,foreign,venue,category,otherVenue]);
  await pool.query('INSERT INTO dbo.stop_list(venue_id,item_id) VALUES(@p1,@p2)',[venue,blocked]);
  server=app.listen(0,'127.0.0.1');await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});base='http://127.0.0.1:'+server.address().port;
  await t.test('health, catalog, menu and stop-list',async()=>{assert.equal((await req('/health')).db,'connected');assert.ok((await req('/api/venues?city='+encodeURIComponent('Астана'))).data.some(x=>x.id===venue));assert.equal((await req('/api/venues/'+venue)).data.id,venue);await req('/api/venues/not-uuid','GET',undefined,undefined,400);const m=await req('/api/venues/'+venue+'/menu');assert.ok(m.stop_list.includes(blocked));assert.ok(m.categories.find(x=>x.id===null).items.some(x=>x.id===second));assert.equal(m.categories.flatMap(x=>x.items).find(x=>x.id===blocked).is_available,false);});
  await t.test('validation, stop-list, closed venue and rollback',async()=>{const bad=[{items:[{item_id:item,quantity:0}]},{items:[{item_id:item,quantity:1},{item_id:item,quantity:1}]},{items:[{item_id:blocked,quantity:1}]},{items:[{item_id:foreign,quantity:1}]},{items:[{item_id:second,quantity:1}]},{customer_address:''},{customer_phone:'123'},{customer_address:'a'},{customer_address:undefined,delivery_address:'a'}];for(const b of bad)await req('/api/orders','POST',{...orderBody,...b},undefined,400);await req('/api/orders','POST',undefined,undefined,400);await pool.query('UPDATE dbo.venues SET is_open=0 WHERE id=@p1',[venue]);try{await req('/api/orders','POST',orderBody,undefined,409);}finally{await pool.query('UPDATE dbo.venues SET is_open=1 WHERE id=@p1',[venue]);}assert.equal((await pool.query('SELECT COUNT(*) AS n FROM dbo.orders WHERE venue_id=@p1',[venue])).rows[0].n,0);});
  await t.test('cash order, totals, DB persistence, access, history and transitions',async()=>{const o=await create();assert.match(o.access_token,/^[a-f0-9]{64}$/);assert.match(o.order_number,/^ZH-\d+$/);assert.equal(Number(o.total_amount),expectedTotal);assert.ok(!('access_token_hash'in o));const db=(await pool.query('SELECT * FROM dbo.orders WHERE id=@p1',[o.id])).rows[0];assert.equal(db.access_token_hash,crypto.createHash('sha256').update(o.access_token).digest('hex'));assert.equal((await pool.query('SELECT COUNT(*) AS n FROM dbo.order_items WHERE order_id=@p1',[o.id])).rows[0].n,2);await read(o.id,undefined,403);await read(o.id,'a'.repeat(64),403);assert.equal((await read(o.order_number,o.access_token)).data.id,o.id);assert.equal((await read(o.id,secret)).data.id,o.id);await patch(o.id,'confirmed',401,o.access_token);await patch(o.id,'delivered',409);await req('/api/orders/'+o.id+'/status','PATCH',{status:'confirmed',payment_status:'paid'},secret,400);await req('/api/orders/'+o.id+'/status','PATCH',{status:'confirmed',payment_status:null},secret);for(const s of ['preparing','ready','delivering','delivered'])await patch(o.id,s);await patch(o.id,'delivered');assert.equal((await read(o.id,o.access_token)).data.payment_status,'paid');assert.deepEqual((await hist(o.id,o.access_token)).map(x=>x.to_status),['new','confirmed','preparing','ready','delivering','delivered']);await cancel(o,409);});
  await t.test('online payment, repeat and cancellation rules',async()=>{const o=await create({payment_method:'online'});await patch(o.id,'confirmed',409);await pay(o,403,'b'.repeat(64));const result=await Promise.all([pay(o),pay(o)]);assert.ok(result.every(x=>x.data.payment_status==='paid'));await patch(o.id,'confirmed');await cancel(o,409);const c=await create({payment_method:'online'});await cancel(c,403,'a'.repeat(64));await cancel(c);await cancel(c);await pay(c,409);assert.deepEqual((await hist(c.id,c.access_token)).map(x=>x.to_status),['new','cancelled']);});
  await t.test('pickup, staff list, constraints and concurrent unique numbers',async()=>{const [a,b]=await Promise.all([create({delivery_type:'pickup',customer_address:''}),create()]);assert.notEqual(a.order_number,b.order_number);assert.equal(Number(a.delivery_fee),0);for(const s of ['confirmed','preparing','ready'])await patch(a.id,s);await patch(a.id,'delivering',409);await patch(a.id,'delivered');await req('/api/orders','GET',undefined,undefined,401);const list=await req('/api/orders?venue_id='+venue+'&status=delivered','GET',undefined,secret);assert.ok(list.data.some(x=>x.id===a.id));assert.ok(list.data.every(x=>!('access_token_hash'in x)));for(const col of ['status','payment_status','payment_method','delivery_type'])await assert.rejects(pool.query(`UPDATE dbo.orders SET ${col}='invalid' WHERE id=@p1`,[b.id]),e=>e.number===547);await assert.rejects(pool.query('INSERT INTO dbo.stop_list(venue_id,item_id) VALUES(@p1,@p2)',[venue,blocked]),e=>[2601,2627].includes(e.number));});
  await t.test('V7 scoped roles, assignment, stop-list and history',async()=>{
    const t=roleTokens,o=await create();
    assert.deepEqual((await req('/api/staff/me','GET',undefined,t.venue)).data,{role:'venue',venue_id:venue});
    await req('/api/staff/me','GET',undefined,o.access_token,401);
    await read(o.id,t.otherVenue,403);await read(o.id,t.courier,403);
    await req('/api/orders/'+o.id+'/history','GET',undefined,t.otherVenue,403);
    assert.deepEqual((await read(o.id,t.venue)).data.available_actions,{next_statuses:['confirmed','cancelled'],can_assign_courier:false});
    assert.ok(!('available_actions' in (await read(o.id,o.access_token)).data));
    const list=await req('/api/orders?venue_id='+venue,'GET',undefined,t.otherVenue);assert.equal(list.count,0);
    await patch(o.id,'confirmed',403,t.otherVenue);await patch(o.id,'confirmed',403,t.dispatcher);
    for(const status of ['confirmed','preparing','ready'])await patch(o.id,status,200,t.venue);
    await patch(o.id,'delivering',403,t.venue);
    assert.deepEqual((await read(o.id,t.dispatcher)).data.available_actions,{next_statuses:[],can_assign_courier:true});
    assert.deepEqual((await read(o.id,t.venue)).data.available_actions,{next_statuses:[],can_assign_courier:false});
    const assign=(token,id,expected)=>req('/api/orders/'+o.id+'/courier','PATCH',{courier_id:id},token,expected);
    await assign(t.venue,courierId,403);await assign(t.dispatcher,crypto.randomUUID(),400);
    const couriers=(await req('/api/staff/couriers','GET',undefined,t.dispatcher)).data;assert.ok(couriers.some(x=>x.id===courierId));
    await assign(t.dispatcher,courierId,200);assert.deepEqual((await read(o.id,t.courier)).data.available_actions,{next_statuses:['delivering'],can_assign_courier:false});await read(o.id,t.otherCourier,403);
    assert.ok((await req('/api/orders','GET',undefined,t.courier)).data.some(x=>x.id===o.id&&x.available_actions.next_statuses.includes('delivering')));
    assert.ok(!(await req('/api/orders','GET',undefined,t.otherCourier)).data.some(x=>x.id===o.id));
    await patch(o.id,'delivering',403,t.otherCourier);await patch(o.id,'delivering',200,t.courier);await assign(t.dispatcher,otherCourierId,409);await patch(o.id,'delivered',200,t.courier);
    assert.deepEqual((await hist(o.id,o.access_token)).map(x=>x.actor),['customer','venue','venue','venue','courier','courier']);
    const stop=(token,id,active,expected)=>req('/api/venues/'+venue+'/stop-list/'+id,'PUT',{is_active:active},token,expected);
    await stop(t.otherVenue,item,true,403);await stop(t.courier,item,true,403);await stop(t.venue,foreign,true,404);
    await stop(t.venue,item,true,200);await req('/api/orders','POST',orderBody,undefined,400);await stop(t.venue,item,false,200);await create();
    const pickup=await create({delivery_type:'pickup',customer_address:''});for(const status of ['confirmed','preparing','ready','delivered'])await patch(pickup.id,status,200,t.venue);
  });

  await t.test('order token survives admin key rotation and server recreation',async()=>{
    const o=await create({payment_method:'online'}),rotated=crypto.randomBytes(32).toString('hex');
    const modulePath=require.resolve('../src/app'),oldModule=require.cache[modulePath],oldBase=base;let secondServer;
    try{process.env.ADMIN_SECRET=rotated;delete require.cache[modulePath];const rotatedApp=require('../src/app').app;
      secondServer=rotatedApp.listen(0,'127.0.0.1');await new Promise((resolve,reject)=>{secondServer.once('listening',resolve);secondServer.once('error',reject);});base='http://127.0.0.1:'+secondServer.address().port;
      await req('/api/staff/me','GET',undefined,secret,401);await req('/api/staff/me','GET',undefined,rotated,200);await read(o.id,o.access_token);await pay(o);
    }finally{base=oldBase;process.env.ADMIN_SECRET=secret;require.cache[modulePath]=oldModule;if(secondServer)await new Promise(resolve=>secondServer.close(resolve));}
  });

});
