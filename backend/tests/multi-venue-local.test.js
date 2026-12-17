'use strict';
// Route-level test double: invokes real app handlers, NOT Express HTTP or SQL Server.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const Module=require('node:module');
const {HttpError}=require('../src/domain');
const {issueOrderToken,ownsOrder,canRead}=require('../src/auth');
const A='11111111-1111-1111-1111-111111111111', B='22222222-2222-2222-2222-222222222222';
const I='bbbb0001-0000-0000-0000-000000000001', J='bbbb0004-0000-0000-0000-000000000003';
const user={id:crypto.randomUUID(),role:'client'};
const venues=[{id:A,is_open:true,min_order_amount:'1500',delivery_fee:'500'},{id:B,is_open:true,min_order_amount:'2000',delivery_fee:'600'}];
const menu=[{id:I,venue_id:A,name:'Burger',price:'1800'},{id:J,venue_id:B,name:'Pizza',price:'2500'}];
const orders=new Map(), items=[], history=[];let number=0;
const rows=(...rows)=>({rows,rowCount:rows.length});
const db={async query(q,p=[]){
  if(q.startsWith('SELECT COUNT_BIG'))return rows({n:0});
  if(q.startsWith('SELECT * FROM dbo.venues WITH'))return rows(...venues.filter(v=>v.id===p[0]));
  if(q.startsWith('SELECT id,name,price FROM dbo.menu_items'))return rows(...menu.filter(i=>i.venue_id===p[0]&&p.slice(1).includes(i.id)));
  if(q.startsWith('SELECT item_id FROM dbo.stop_list'))return rows();
  if(q.startsWith('INSERT INTO dbo.orders(')){const [id,venue_id,customer_name,customer_phone,customer_address,delivery_type,payment_method,payment_status,status,subtotal,delivery_fee,total_amount,comment,access_token_hash,customer_account_id]=p;const o={id,venue_id,customer_name,customer_phone,customer_address,delivery_type,payment_method,payment_status,status,subtotal,delivery_fee,total_amount,comment,access_token_hash,customer_account_id,order_number:'ZH-'+ ++number,courier_id:null};orders.set(id,o);return rows({...o});}
  if(q.startsWith('INSERT INTO dbo.order_items')){items.push(p);return rows();}
  if(q.startsWith('INSERT INTO dbo.order_status_history')){history.push(p);return rows();}
  if(q.startsWith('SELECT * FROM dbo.orders WITH'))return rows(...[...orders.values()].filter(o=>o.id===p[0]));
  if(q.startsWith("UPDATE dbo.orders SET payment_status='paid'")){const o=orders.get(p[0]);o.payment_status='paid';return rows({id:o.id,status:o.status,payment_status:o.payment_status});}
  if(q.startsWith('UPDATE dbo.orders SET status=')){const o=orders.get(p[2]);Object.assign(o,{status:p[0],payment_status:p[1]});return rows({...o});}
  throw Error('Unexpected query: '+q);
}};
const routes=new Map();const fakeApp={disable(){},use(){}};
for(const m of ['get','post','patch','put'])fakeApp[m]=(path,...handlers)=>routes.set(m+' '+path,handlers);
const express=()=>fakeApp;express.json=()=>()=>{};
const original=Module._load, oldSecret=process.env.JWT_SECRET,oldLegacy=process.env.ENABLE_LEGACY_STAFF_TOKENS;
process.env.JWT_SECRET=crypto.randomBytes(32).toString('hex');process.env.ENABLE_LEGACY_STAFF_TOKENS='false';
Module._load=function(name,parent,...rest){if(name==='express')return express;if(name==='cors')return ()=>()=>{};if(name==='dotenv')return {config(){}};if(name==='./db'&&parent.filename===require.resolve('../src/app'))return {pool:db,transaction:fn=>fn(db)};return original.call(this,name,parent,...rest);};
try{require('../src/app');}finally{Module._load=original;for(const [k,v] of [['JWT_SECRET',oldSecret],['ENABLE_LEGACY_STAFF_TOKENS',oldLegacy]]){if(v===undefined)delete process.env[k];else process.env[k]=v;}}
function invoke(route,{body={},params={},account=user,token,staff}={}){const handler=routes.get(route).at(-1);return new Promise((resolve,reject)=>{let status=200;const req={body,params,account,staff,get:k=>k==='Authorization'&&token?'Bearer '+token:undefined};const res={status(n){status=n;return this;},json(j){resolve({status,data:j.data});return this;}};handler(req,res,e=>{if(e instanceof HttpError)resolve({status:e.status,error:e.message});else reject(e);});});}
const body=(venue_id,item_id,payment_method='cash')=>({venue_id,customer_name:'QA',customer_phone:'+77000000000',customer_address:'Абая 10',delivery_type:'delivery',payment_method,items:[{item_id,quantity:1}]});
test('actual order route with DB double: separate orders, mixed rejection, independent payment and statuses',async()=>{
  const mixed=body(A,I);mixed.items.push({item_id:J,quantity:1});assert.equal((await invoke('post /api/orders',{body:mixed})).status,400);assert.equal(orders.size,0);
  const [a,b]=await Promise.all([invoke('post /api/orders',{body:body(A,I)}),invoke('post /api/orders',{body:body(B,J,'online')})]);
  assert.equal(a.status,201);assert.equal(b.status,201);const x=a.data,y=b.data;assert.notEqual(x.id,y.id);assert.notEqual(x.order_number,y.order_number);assert.notEqual(x.access_token,y.access_token);assert.equal(x.total_amount,2300);assert.equal(y.total_amount,3100);assert.equal(orders.get(x.id).customer_account_id,user.id);assert.equal(orders.get(y.id).customer_account_id,user.id);assert.deepEqual(items.map(p=>[p[0],p[1]]).sort(),[[x.id,I],[y.id,J]].sort());assert.equal(history.length,2);assert.ok(!('access_token_hash'in x));assert.ok(!('access_token_hash'in y));
  assert.equal((await invoke('post /api/payments/demo',{body:{order_id:y.id},account:null,token:x.access_token})).status,403);
  assert.equal((await invoke('post /api/payments/demo',{body:{order_id:y.id},account:user})).data.payment_status,'paid');assert.equal(orders.get(x.id).payment_status,'pending');assert.equal(orders.get(y.id).status,'new');
  assert.equal((await invoke('patch /api/orders/:id/status',{body:{status:'confirmed'},params:{id:y.id},staff:{role:'venue',venue_id:A}})).status,403);
  assert.equal((await invoke('patch /api/orders/:id/status',{body:{status:'confirmed',payment_status:null},params:{id:x.id},staff:{role:'venue',venue_id:A}})).data.status,'confirmed');assert.equal(orders.get(y.id).status,'new');
  assert.equal((await invoke('post /api/orders/:id/cancel',{params:{id:x.id},account:user})).data.status,'cancelled');assert.equal(orders.get(y.id).status,'new');assert.equal(orders.get(y.id).payment_status,'paid');
});
test('two separate order capabilities and staff scopes are not interchangeable',()=>{const a=issueOrderToken(),b=issueOrderToken();const x={venue_id:A,access_token_hash:a.digest,delivery_type:'delivery',courier_id:null},y={venue_id:B,access_token_hash:b.digest,delivery_type:'delivery',courier_id:null};assert.ok(ownsOrder('Bearer '+a.token,x));assert.ok(!ownsOrder('Bearer '+a.token,y));assert.ok(canRead({role:'venue',venue_id:A},x));assert.ok(!canRead({role:'venue',venue_id:A},y));});
