'use strict';
// Real HTTP + Microsoft SQL Server. Creates and drops ONLY a random qa_v8_* DB.
const {test}=require('node:test');const assert=require('node:assert/strict');const crypto=require('node:crypto');
if(process.env.QA_ALLOW_WRITE!=='1')throw Error('Set QA_ALLOW_WRITE=1 on a dedicated SQL Server test instance');
require('dotenv').config();
const {connect}=require('../src/db');const {ensureDatabase,schemaBody}=require('../scripts/db-init');
const name='qa_v8_'+crypto.randomBytes(8).toString('hex');
process.env.DB_NAME=name;process.env.JWT_SECRET=crypto.randomBytes(32).toString('hex');process.env.ENABLE_LEGACY_STAFF_TOKENS='false';
const {app,pool}=require('../src/app');const {createAccount}=require('../src/accounts');const S=require('../src/account-security');
const A='11111111-1111-1111-1111-111111111111',B='22222222-2222-2222-2222-222222222222',I='bbbb0001-0000-0000-0000-000000000001',J='bbbb0004-0000-0000-0000-000000000003';
const pw='QA-only-password-123';
test('V8 release: real SQL Server, JWT, all roles, two venues and independent order lifecycle',{timeout:180000},async()=>{
  let server,created=false;
  try{
    await ensureDatabase(name);created=true;const db=await connect(name);try{await db.request().batch(schemaBody());await db.request().batch(schemaBody());}finally{await db.close();}
    await createAccount(pool,{login:'qa.admin',password:pw,display_name:'QA admin'},'admin');
    server=app.listen(0,'127.0.0.1');await new Promise((r,j)=>{server.once('listening',r);server.once('error',j);});
    const base='http://127.0.0.1:'+server.address().port;
    async function call(path,method='GET',body,token,expected=200){const r=await fetch(base+path,{method,headers:{...(body!==undefined?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});const j=await r.json();assert.equal(r.status,expected,`${method} ${path}: ${JSON.stringify(j.error||j.status||'unexpected response')}`);return j;}
    const api=(path,...args)=>call('/api'+path,...args);
    const login=async(login,password=pw,expected=200)=>(await api('/auth/login','POST',{login,password},undefined,expected)).data;
    assert.equal((await call('/health')).db,'connected');assert.equal((await api('/venues')).count,2);
    const admin=await login('qa.admin');const at=admin.access_token;
    const add=async(login,role,extra={})=>(await api('/admin/staff','POST',{login,role,password:pw,display_name:login,...extra},at,201)).data;
    const va=await add('qa.venuea','venue',{venue_id:A}),vb=await add('qa.venueb','venue',{venue_id:B}),ca=await add('qa.couriera','courier'),cb=await add('qa.courierb','courier'),d=await add('qa.dispatcher','dispatcher');
    const [vat,vbt,cat,cbt,dt]=await Promise.all([va,vb,ca,cb,d].map(x=>login(x.login)));
    for(const l of ['qa.clienta','qa.clientb'])await api('/auth/register','POST',{login:l,password:pw,display_name:l},undefined,201);
    await api('/auth/register','POST',{login:'qa.clienta',password:pw,display_name:'duplicate'},undefined,409);
    await login('qa.clienta','incorrect-password',401);
    const [u,v]=await Promise.all([login('qa.clienta'),login('qa.clientb')]); // 12 auth requests: within default IP limit
    const ut=u.access_token,vt=v.access_token;
    const me=(await api('/auth/me','GET',undefined,ut)).data;assert.equal(me.role,'client');assert.ok(!('password_hash'in me));
    const expired=S.issueAccess(S.jwtSecret(process.env),u.account,S.verifyAccess(S.jwtSecret(process.env),ut).sid,Math.floor(Date.now()/1000)-901);await api('/auth/me','GET',undefined,expired,401);
    const [h,p,s]=ut.split('.');await api('/auth/me','GET',undefined,[h,p,(s[0]==='A'?'B':'A')+s.slice(1)].join('.'),401);
    const stored=(await pool.query('SELECT password_hash FROM dbo.accounts WHERE id=@p1',[u.account.id])).rows[0];assert.match(stored.password_hash,/^scrypt\$/);assert.notEqual(stored.password_hash,pw);
    const sess=(await pool.query('SELECT refresh_hash FROM dbo.auth_sessions WHERE account_id=@p1',[u.account.id])).rows[0];assert.equal(sess.refresh_hash,S.hashToken(u.refresh_token));
    await api('/admin/staff','GET',undefined,vat.access_token,403);await api('/admin/staff','GET',undefined,ut,403);await api('/orders','GET',undefined,ut,403);await api('/client/orders','GET',undefined,dt.access_token,403);
    const body=(venue_id,item_id,payment_method='cash')=>({venue_id,customer_name:'QA',customer_phone:'+77000000000',customer_address:'Абая 10',delivery_type:'delivery',payment_method,items:[{item_id,quantity:1}]});
    const mixed=body(A,I);mixed.items.push({item_id:J,quantity:1});await api('/orders','POST',mixed,ut,400);assert.equal((await pool.query('SELECT COUNT(*) AS n FROM dbo.orders')).rows[0].n,0);
    const [x,y]=await Promise.all([api('/orders','POST',body(A,I),ut,201),api('/orders','POST',body(B,J,'online'),ut,201)]).then(rs=>rs.map(r=>r.data));
    assert.notEqual(x.id,y.id);assert.notEqual(x.order_number,y.order_number);assert.match(x.order_number,/^ZH-\d+$/);assert.match(y.order_number,/^ZH-\d+$/);assert.notEqual(x.access_token,y.access_token);assert.equal(Number(x.total_amount),2300);assert.equal(Number(y.total_amount),3100);
    const list=async(token)=>(await api('/client/orders','GET',undefined,token)).data;assert.deepEqual(new Set((await list(ut)).map(o=>o.id)),new Set([x.id,y.id]));assert.equal((await list(vt)).length,0);
    const read=async(o,token,expected=200)=>(await api('/orders/'+o.id,'GET',undefined,token,expected)).data;
    const status=async(o,value,token,expected=200,extra={})=>(await api('/orders/'+o.id+'/status','PATCH',{status:value,...extra},token,expected)).data;
    const assign=async(o,c,token,expected=200)=>api('/orders/'+o.id+'/courier','PATCH',{courier_id:c},token,expected);
    await read(x,vt,403);await read(y,x.access_token,403);await read(x,vbt.access_token,403);await read(y,vat.access_token,403);await read(x,cat.access_token,403);await read(x,undefined,403);
    const staffList=async(token)=>(await api('/orders','GET',undefined,token)).data;
    assert.deepEqual((await staffList(vat.access_token)).map(o=>o.id),[x.id]);assert.deepEqual((await staffList(vbt.access_token)).map(o=>o.id),[y.id]);assert.equal((await staffList(cat.access_token)).length,0);assert.equal((await staffList(dt.access_token)).length,2);assert.equal((await staffList(at)).length,2);
    await status(x,'confirmed',dt.access_token,403);await status(x,'delivered',vat.access_token,403);await status(y,'confirmed',vbt.access_token,409);await assign(x,ca.courier_id,dt.access_token,409);
    await api('/payments/demo','POST',{order_id:y.id},x.access_token,403);await api('/payments/demo','POST',{order_id:y.id},vt,403);for(let i=0;i<2;i++)assert.equal((await api('/payments/demo','POST',{order_id:y.id},ut)).data.payment_status,'paid');assert.equal((await read(x,ut)).payment_status,'pending');assert.equal((await read(y,ut)).status,'new');
    await status(x,'confirmed',vat.access_token,200,{payment_status:null});await status(x,'preparing',vat.access_token);await status(x,'ready',vat.access_token);assert.equal((await read(y,ut)).status,'new');
    await assign(x,ca.courier_id,vat.access_token,403);await assign(x,crypto.randomUUID(),dt.access_token,400);const couriers=(await api('/staff/couriers','GET',undefined,dt.access_token)).data;assert.ok(couriers.some(c=>c.id===ca.courier_id));assert.ok(couriers.some(c=>c.id===cb.courier_id));await api('/staff/couriers','GET',undefined,vat.access_token,403);
    await assign(x,ca.courier_id,dt.access_token);assert.deepEqual((await staffList(cat.access_token)).map(o=>o.id),[x.id]);assert.equal((await staffList(cbt.access_token)).length,0);await status(x,'delivering',cbt.access_token,403);await status(x,'delivering',cat.access_token);await assign(x,cb.courier_id,dt.access_token,409);await status(x,'delivered',cat.access_token);assert.equal((await read(x,ut)).payment_status,'paid');
    await status(y,'confirmed',at);await status(y,'preparing',vbt.access_token);await status(y,'ready',vbt.access_token);await assign(y,cb.courier_id,dt.access_token);await status(y,'delivering',cbt.access_token);await status(y,'delivered',cbt.access_token);
    for(const o of [x,y]){const detail=await read(o,ut);assert.equal(detail.status,'delivered');assert.equal(detail.items.length,1);assert.equal(detail.items[0].menu_item_id,o.id===x.id?I:J);const hist=(await api('/orders/'+o.id+'/history','GET',undefined,ut)).data;assert.deepEqual(hist.map(h=>h.to_status),['new','confirmed','preparing','ready','delivering','delivered']);}
    const next=(await api('/auth/refresh','POST',{refresh_token:cat.refresh_token})).data;assert.notEqual(next.refresh_token,cat.refresh_token);await api('/auth/refresh','POST',{refresh_token:cat.refresh_token},undefined,401);
    await api('/admin/staff/'+ca.id,'PATCH',{is_active:false},at);await api('/staff/me','GET',undefined,next.access_token,401);await api('/auth/refresh','POST',{refresh_token:next.refresh_token},undefined,401);assert.ok(!(await api('/staff/couriers','GET',undefined,dt.access_token)).data.some(c=>c.id===ca.courier_id));
    await api('/auth/logout','POST',{},ut);await api('/client/orders','GET',undefined,ut,401);await api('/auth/refresh','POST',{refresh_token:u.refresh_token},undefined,401);await read(x,x.access_token);
  }finally{if(server)await new Promise(r=>server.close(r));try{await pool.end();}finally{if(created){const master=await connect('master');try{await master.request().batch(`ALTER DATABASE [${name}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [${name}];`);}finally{await master.close();}}}}
});
