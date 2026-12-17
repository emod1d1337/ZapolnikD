'use strict';
require('dotenv').config();
const express=require('express');
const cors=require('cors');
const {pool,transaction}=require('./db');
const crypto=require('node:crypto');
const {deliveryPoint}=require('./delivery-point');
const {makePush,parseSubscription,endpointValid,hash}=require('./push');
const push=makePush({pool});
const {HttpError,uuid,statuses,validateOrder,calculate,changeStatus,paymentAction,field,fail}=require('./domain');
const {issueOrderToken,ownsOrder,staffConfig,requireRole,requireOrderRead,authorizeStatus,validateStatusPatch,authorizeAssignment,authorizeStopList,availableActions,staffScope}=require('./auth');
const S=require('./account-security');
const {createAccount,accountService,cols}=require('./accounts');
const legacy=process.env.ENABLE_LEGACY_STAFF_TOKENS==='true';
const staff=staffConfig(legacy?process.env:{});
const accounts=accountService({pool,transaction,secret:S.jwtSecret(process.env)});
const app=express();
app.disable('x-powered-by');
app.use(cors());
app.use(express.json({limit:'128kb'}));
app.use('/api/orders',(req,res,next)=>{res.set('Cache-Control','no-store');next();});
app.use('/api/payments',(req,res,next)=>{res.set('Cache-Control','no-store');next();});
for(const prefix of ['/api/auth','/api/staff','/api/client','/api/admin'])app.use(prefix,(req,res,next)=>{res.set('Cache-Control','no-store');next();});
const route=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res)).catch(next);
// JWT is validated against the current account and session on every protected request.
app.use('/api',(req,res,next)=>{if(req.method==='POST'&&['/auth/login','/auth/register','/auth/refresh'].includes(req.path))return next();const token=/^Bearer ([^\s]+)$/.exec(req.get('Authorization')||'')?.[1];if(!token||!token.includes('.'))return next();accounts.authenticate(token).then(a=>{if(!a)throw new HttpError(401,'JWT истёк или недействителен');req.account=a;next();}).catch(next);});
function principal(req){return req.account&&req.account.role!=='client'?req.account:(!req.account?staff.authenticate(req.get('Authorization')):null);}
function staffOnly(req,res,next){req.staff=principal(req);if(!req.staff)return next(new HttpError(req.account?403:401,'Требуется авторизация сотрудника'));next();}
function accountOnly(req,res,next){if(!req.account)return next(new HttpError(401,'Требуется вход в аккаунт'));next();}
function owns(req,order){return !!(req.account?.role==='client'&&req.account.id===order.customer_account_id)||ownsOrder(req.get('Authorization'),order);}
function publicOrder({access_token_hash,order_no,...order}){return order;}
function staffOrder(p,o){return {...publicOrder(o),available_actions:availableActions(p,o)};}
async function activeCouriers(db=pool){const r=await db.query("SELECT courier_id AS id,display_name FROM dbo.accounts WHERE role='courier' AND is_active=1 ORDER BY display_name");const byId=new Map(staff.couriers().map(x=>[x.id,x]));for(const x of r.rows)byId.set(x.id,x);return [...byId.values()];}
function requireUuid(id){if(!uuid(id))fail(400,'Некорректный UUID');return id;}
function success(res,data,code=200){return res.status(code).json({success:true,data});}
async function getOrder(db,id,lock=false){
  if(typeof id!=='string'||id.length>50||!id.trim())fail(400,'Некорректный ID заказа');
  const r=await db.query(`SELECT * FROM dbo.orders${lock?' WITH (UPDLOCK,HOLDLOCK)':''} WHERE ${uuid(id)?'id=@p1':'order_number=@p1'}`,[id]);
  if(!r.rowCount)fail(404,'Заказ не найден');return r.rows[0];
}
function requireOwner(req,o){if(!owns(req,o))fail(403,'Нет доступа');}
function requireRead(req,o){const p=principal(req);if(p)requireOrderRead(p,o);else requireOwner(req,o);return p;}
async function history(db,id,from,to,actor){await db.query('INSERT INTO dbo.order_status_history(order_id,from_status,to_status,actor) VALUES(@p1,@p2,@p3,@p4)',[id,from,to,actor]);}
async function updateStatus(c,o,status,actor){const change=changeStatus(o,status,actor);if(!change.changed)return publicOrder(o);const u=await c.query('UPDATE dbo.orders SET status=@p1,payment_status=@p2,updated_at=SYSUTCDATETIME() OUTPUT INSERTED.* WHERE id=@p3',[status,change.payment_status,o.id]);await history(c,o.id,o.status,status,actor);return publicOrder(u.rows[0]);}
const allowAuth=S.throttle({limit:12}),allowLogin=S.throttle({limit:8}),allowRefresh=S.throttle({limit:60});
function limit(check,key){if(!check(key))fail(429,'Слишком много запросов, повторите через минуту');}
app.post('/api/auth/register',route(async(req,res)=>{limit(allowAuth,req.ip);if(req.body?.role!==undefined&&req.body.role!=='client')fail(400,'Саморегистрация только для клиента');success(res,await createAccount(pool,req.body,'client'),201);}));
app.post('/api/auth/login',route(async(req,res)=>{limit(allowAuth,req.ip);limit(allowLogin,String(req.body?.login||'').trim().toLowerCase().slice(0,100));success(res,await accounts.login(req.body));}));
app.post('/api/auth/refresh',route(async(req,res)=>{limit(allowRefresh,req.ip);success(res,await accounts.refresh(req.body?.refresh_token));}));
app.post('/api/auth/logout',accountOnly,route(async(req,res)=>success(res,await accounts.logout(req.account))));
app.get('/api/auth/me',accountOnly,route(async(req,res)=>success(res,S.publicAccount(req.account))));
app.get('/api/admin/staff',accountOnly,route(async(req,res)=>{requireRole(req.account,['admin']);const r=await pool.query(`SELECT ${cols} FROM dbo.accounts WHERE role<>'client' ORDER BY created_at DESC,id DESC`);success(res,r.rows);}));
app.post('/api/admin/staff',accountOnly,route(async(req,res)=>{requireRole(req.account,['admin']);if(!['venue','courier','dispatcher','admin'].includes(req.body?.role))fail(400,'Недопустимая роль сотрудника');success(res,await createAccount(pool,req.body,req.body.role),201);}));
app.patch('/api/admin/staff/:id',accountOnly,route(async(req,res)=>success(res,await accounts.updateAccount(req.account,req.params.id,req.body))));
app.get('/api/admin/clients',accountOnly,route(async(req,res)=>{requireRole(req.account,['admin']);const r=await pool.query(`SELECT ${cols} FROM dbo.accounts WHERE role='client' ORDER BY created_at DESC,id DESC`);success(res,r.rows);}));
app.patch('/api/admin/clients/:id',accountOnly,route(async(req,res)=>{if(typeof req.body?.is_active!=='boolean'||Object.keys(req.body).length!==1)fail(400,'Укажите is_active');success(res,await accounts.updateAccount(req.account,req.params.id,req.body,'client'));}));
app.get('/api/client/me',accountOnly,route(async(req,res)=>{requireRole(req.account,['client']);success(res,S.publicAccount(req.account));}));
app.patch('/api/client/me',accountOnly,route(async(req,res)=>{requireRole(req.account,['client']);const name=field(req.body?.display_name,'display_name',100,true);if(/[\x00-\x1f\x7f]/.test(name))fail(400,'Некорректное имя');const r=await pool.query('UPDATE dbo.accounts SET display_name=@p1,updated_at=SYSUTCDATETIME() OUTPUT INSERTED.* WHERE id=@p2 AND is_active=1',[name,req.account.id]);if(!r.rowCount)fail(401,'Аккаунт недоступен');success(res,S.publicAccount(r.rows[0]));}));
app.get('/api/client/orders',accountOnly,route(async(req,res)=>{requireRole(req.account,['client']);const num=(v,d,min,max)=>{if(v===undefined)return d;if(typeof v!=='string'||!/^\d+$/.test(v)||!Number.isSafeInteger(Number(v))||Number(v)<min||Number(v)>max)fail(400,'Некорректная пагинация');return Number(v);};const limit=num(req.query.limit,50,1,100),offset=num(req.query.offset,0,0,1000000);const r=await pool.query('SELECT * FROM dbo.orders WHERE customer_account_id=@p1 ORDER BY created_at DESC,id DESC OFFSET @p2 ROWS FETCH NEXT @p3 ROWS ONLY',[req.account.id,offset,limit]);res.json({success:true,count:r.rowCount,limit,offset,data:r.rows.map(publicOrder)});}));
app.get('/health',route(async(req,res)=>{await pool.query('SELECT TOP (1) id FROM dbo.venues');res.json({status:'ok',db:'connected',service:'Жылдам'});}));
app.get('/api/venues',route(async(req,res)=>{const p=[];let q='SELECT * FROM dbo.venues WHERE is_active=1';for(const key of ['city','category'])if(req.query[key]!==undefined){p.push(field(req.query[key],key,100,true));q+=` AND ${key}=@p${p.length}`;}q+=' ORDER BY rating DESC,name';const r=await pool.query(q,p);res.json({success:true,count:r.rowCount,data:r.rows});}));
app.get('/api/venues/:id',route(async(req,res)=>{const r=await pool.query('SELECT * FROM dbo.venues WHERE id=@p1 AND is_active=1',[requireUuid(req.params.id)]);if(!r.rowCount)fail(404,'Заведение не найдено');success(res,r.rows[0]);}));
app.get('/api/venues/:venueId/menu',route(async(req,res)=>{const id=requireUuid(req.params.venueId);const v=await pool.query('SELECT * FROM dbo.venues WHERE id=@p1 AND is_active=1',[id]);if(!v.rowCount)fail(404,'Заведение не найдено');const [c,i,s]=await Promise.all([pool.query('SELECT * FROM dbo.menu_categories WHERE venue_id=@p1 AND is_active=1 ORDER BY sort_order,name',[id]),pool.query('SELECT * FROM dbo.menu_items WHERE venue_id=@p1 AND is_active=1 ORDER BY sort_order,name',[id]),pool.query('SELECT item_id FROM dbo.stop_list WHERE venue_id=@p1 AND is_active=1',[id])]);const stop=s.rows.map(x=>x.item_id),stopped=new Set(stop),categoryIds=new Set(c.rows.map(x=>x.id));const categories=c.rows.map(x=>({...x,items:[]}));const byId=new Map(categories.map(x=>[x.id,x]));const uncategorized={id:null,name:'Без категории',items:[]};for(const item of i.rows){const target=categoryIds.has(item.category_id)?byId.get(item.category_id):uncategorized;target.items.push({...item,is_available:!stopped.has(item.id)});}if(uncategorized.items.length)categories.push(uncategorized);res.json({success:true,venue:v.rows[0],stop_list:stop,categories});}));
app.post('/api/orders',route(async(req,res)=>{
  if(req.account&&req.account.role!=='client')fail(403,'Оформление заказа доступно клиенту');
  const b=validateOrder(req.body);
  const [latitude,longitude]=deliveryPoint(req.body);
  const result=await transaction(async c=>{
    await c.query('SELECT COUNT_BIG(*) AS n FROM dbo.stop_list WITH (TABLOCK,HOLDLOCK)');
    const vr=await c.query('SELECT * FROM dbo.venues WITH (HOLDLOCK) WHERE id=@p1 AND is_active=1',[b.venue_id]);if(!vr.rowCount)fail(404,'Заведение не найдено');const venue=vr.rows[0];if(!venue.is_open)fail(409,'Заведение закрыто');
    const ids=b.items.map(x=>x.item_id);
    const placeholders=ids.map((_,i)=>'@p'+(i+2)).join(',');
    const params=[b.venue_id,...ids];
    const ir=await c.query(`SELECT id,name,price FROM dbo.menu_items WITH (HOLDLOCK) WHERE venue_id=@p1 AND is_active=1 AND id IN (${placeholders}) ORDER BY id`,params);
    const sr=await c.query(`SELECT item_id FROM dbo.stop_list WHERE venue_id=@p1 AND is_active=1 AND item_id IN (${placeholders})`,params);
    const byId=new Map(ir.rows.map(x=>[x.id,x])),stopped=new Set(sr.rows.map(x=>x.item_id));
    const items=b.items.map(x=>{const row=byId.get(x.item_id);if(!row)fail(400,'Позиция не найдена: '+x.item_id);if(stopped.has(x.item_id))fail(400,'Позиция в стоп-листе: '+row.name);return {...x,name:row.name,price:row.price};});
    const totals=calculate(venue,items,b.delivery_type),id=crypto.randomUUID(),{token,digest}=issueOrderToken();
    const r=await c.query('INSERT INTO dbo.orders(id,venue_id,customer_name,customer_phone,customer_address,delivery_type,payment_method,payment_status,status,subtotal,delivery_fee,total_amount,comment,access_token_hash,customer_account_id) OUTPUT INSERTED.* VALUES(@p1,@p2,@p3,@p4,@p5,@p6,@p7,@p8,@p9,@p10,@p11,@p12,@p13,@p14,@p15)',[id,b.venue_id,b.customer_name,b.customer_phone,b.customer_address,b.delivery_type,b.payment_method,b.payment_method==='online'?'awaiting':'pending','new',totals.subtotal,totals.delivery_fee,totals.total_amount,b.comment,digest,req.account?.id??null]);
    if(latitude!==null){await c.query('UPDATE dbo.orders SET delivery_latitude=@p1,delivery_longitude=@p2 WHERE id=@p3',[latitude,longitude,id]);r.rows[0].delivery_latitude=Number(latitude);r.rows[0].delivery_longitude=Number(longitude);}
    for(const x of totals.items)await c.query('INSERT INTO dbo.order_items(order_id,menu_item_id,name,price,quantity,total) VALUES(@p1,@p2,@p3,@p4,@p5,@p6)',[id,x.item_id,x.name,x.price,x.quantity,x.total]);
    await history(c,id,null,'new','customer');
    return {...publicOrder(r.rows[0]),items:totals.items,access_token:token,payment_url:b.payment_method==='online'?(process.env.BASE_URL||'http://localhost:3000').replace(/\/$/,'')+'/api/payments/demo?order_id='+id:null};
  });success(res,result,201);
}));
// New additive route for staff dashboards. Never returns token hashes.
app.get('/api/orders',staffOnly,route(async(req,res)=>{
  const {where,params:p}=staffScope(req.staff);let q='SELECT * FROM dbo.orders WHERE 1=1'+where;
  if(req.query.status!==undefined){if(!statuses.includes(req.query.status))fail(400,'Некорректный status');p.push(req.query.status);q+=` AND status=@p${p.length}`;}
  if(req.query.venue_id!==undefined){p.push(requireUuid(req.query.venue_id));q+=` AND venue_id=@p${p.length}`;}
  const parse=(v,d,min,max)=>{if(v===undefined)return d;if(typeof v!=='string'||!/^\d+$/.test(v)||!Number.isSafeInteger(Number(v))||Number(v)<min||Number(v)>max)fail(400,'Некорректная пагинация');return Number(v);};
  const limit=parse(req.query.limit,50,1,100),offset=parse(req.query.offset,0,0,1000000);p.push(limit,offset);q+=` ORDER BY created_at DESC,id DESC OFFSET @p${p.length} ROWS FETCH NEXT @p${p.length-1} ROWS ONLY`;
  const r=await pool.query(q,p);res.json({success:true,count:r.rowCount,limit,offset,data:r.rows.map(o=>staffOrder(req.staff,o))});
}));
app.get('/api/orders/:id',route(async(req,res)=>{const o=await getOrder(pool,req.params.id);const p=requireRead(req,o);const [v,i]=await Promise.all([pool.query('SELECT name FROM dbo.venues WHERE id=@p1',[o.venue_id]),pool.query('SELECT * FROM dbo.order_items WHERE order_id=@p1 ORDER BY id',[o.id])]);success(res,{...(p?staffOrder(p,o):publicOrder(o)),venue_name:v.rows[0]?.name??null,items:i.rows});}));
app.get('/api/orders/:id/history',route(async(req,res)=>{const o=await getOrder(pool,req.params.id);requireRead(req,o);const r=await pool.query('SELECT id,from_status,to_status,actor,created_at FROM dbo.order_status_history WHERE order_id=@p1 ORDER BY id',[o.id]);success(res,r.rows);}));
app.get('/api/staff/me',staffOnly,route(async(req,res)=>{res.set('Cache-Control','no-store');success(res,req.account?S.publicAccount(req.account):req.staff); }));
app.get('/api/staff/couriers',staffOnly,route(async(req,res)=>{requireRole(req.staff,['admin','dispatcher']);res.set('Cache-Control','no-store');success(res,await activeCouriers());}));
app.get('/api/push/key',route(async(req,res)=>{res.set('Cache-Control','no-store');success(res,{enabled:push.enabled(),public_key:push.publicKey()});}));
app.post('/api/orders/:id/push',route(async(req,res)=>{if(!push.enabled())fail(503,'Push не настроен на сервере');const s=parseSubscription(req.body);await transaction(async c=>{const o=await getOrder(c,req.params.id,true);requireOwner(req,o);if(['delivered','cancelled'].includes(o.status))fail(409,'Заказ уже завершён');const h=hash(s.endpoint);const exists=await c.query('SELECT endpoint_hash FROM dbo.order_push_subscriptions WHERE order_id=@p1 AND endpoint_hash=@p2',[o.id,h]);if(exists.rowCount){await c.query('UPDATE dbo.order_push_subscriptions SET endpoint=@p1,p256dh=@p2,auth=@p3 WHERE order_id=@p4 AND endpoint_hash=@p5',[s.endpoint,s.p256dh,s.auth,o.id,h]);}else{const count=await c.query('SELECT COUNT(*) AS n FROM dbo.order_push_subscriptions WHERE order_id=@p1',[o.id]);if(Number(count.rows[0].n)>=5)fail(409,'Достигнут лимит устройств для заказа');await c.query('INSERT INTO dbo.order_push_subscriptions(order_id,endpoint_hash,endpoint,p256dh,auth) VALUES(@p1,@p2,@p3,@p4,@p5)',[o.id,h,s.endpoint,s.p256dh,s.auth]);}});success(res,{subscribed:true});}));
app.post('/api/orders/:id/push/remove',route(async(req,res)=>{if(!endpointValid(req.body?.endpoint))fail(400,'Некорректная подписка');const o=await getOrder(pool,req.params.id);requireOwner(req,o);await pool.query('DELETE FROM dbo.order_push_subscriptions WHERE order_id=@p1 AND endpoint_hash=@p2',[o.id,hash(req.body.endpoint)]);success(res,{subscribed:false});}));
app.post('/api/orders/:id/push/check',route(async(req,res)=>{if(!endpointValid(req.body?.endpoint))fail(400,'Некорректная подписка');const o=await getOrder(pool,req.params.id);requireOwner(req,o);const r=await pool.query('SELECT endpoint_hash FROM dbo.order_push_subscriptions WHERE order_id=@p1 AND endpoint_hash=@p2',[o.id,hash(req.body.endpoint)]);success(res,{subscribed:!!r.rowCount});}));
app.patch('/api/orders/:id/status',staffOnly,route(async(req,res)=>{
  const status=validateStatusPatch(req.body);
  let changed=false;const result=await transaction(async c=>{const o=await getOrder(c,req.params.id,true);authorizeStatus(req.staff,o,status);changed=o.status!==status;return updateStatus(c,o,status,req.staff.role);});success(res,staffOrder(req.staff,result));if(changed)void push.notify(result);
}));
app.patch('/api/orders/:id/courier',staffOnly,route(async(req,res)=>{
  requireRole(req.staff,['admin','dispatcher']);
  const result=await transaction(async c=>{const o=await getOrder(c,req.params.id,true);const id=authorizeAssignment(req.staff,o,req.body?.courier_id,(await activeCouriers(c)).map(x=>x.id));if(o.courier_id===id)return publicOrder(o);const r=await c.query('UPDATE dbo.orders SET courier_id=@p1,updated_at=SYSUTCDATETIME() OUTPUT INSERTED.* WHERE id=@p2',[id,o.id]);return publicOrder(r.rows[0]);});success(res,staffOrder(req.staff,result));
}));
app.put('/api/venues/:venueId/stop-list/:itemId',staffOnly,route(async(req,res)=>{
  const venueId=requireUuid(req.params.venueId),itemId=requireUuid(req.params.itemId);authorizeStopList(req.staff,venueId);
  if(typeof req.body?.is_active!=='boolean')fail(400,'is_active должен быть boolean');
  const active=req.body.is_active;
  const result=await transaction(async c=>{
    await c.query('SELECT COUNT_BIG(*) AS n FROM dbo.stop_list WITH (TABLOCKX,HOLDLOCK)');
    const item=await c.query('SELECT id FROM dbo.menu_items WITH (HOLDLOCK) WHERE id=@p1 AND venue_id=@p2',[itemId,venueId]);if(!item.rowCount)fail(404,'Позиция не найдена в заведении');
    await c.query('IF EXISTS (SELECT 1 FROM dbo.stop_list WHERE venue_id=@p1 AND item_id=@p2) BEGIN UPDATE dbo.stop_list SET is_active=@p3 WHERE venue_id=@p1 AND item_id=@p2; END ELSE BEGIN INSERT INTO dbo.stop_list(venue_id,item_id,is_active) VALUES(@p1,@p2,@p3); END;',[venueId,itemId,active]);return {venue_id:venueId,item_id:itemId,is_active:active};
  });success(res,result);
}));
app.post('/api/orders/:id/cancel',route(async(req,res)=>{let changed=false;const result=await transaction(async c=>{const o=await getOrder(c,req.params.id,true);requireOwner(req,o);changed=o.status!=='cancelled';return updateStatus(c,o,'cancelled','customer');});success(res,result);if(changed)void push.notify(result);}));
app.post('/api/payments/demo',route(async(req,res)=>{const id=requireUuid(req.body?.order_id);const result=await transaction(async c=>{const o=await getOrder(c,id,true);requireOwner(req,o);if(!paymentAction(o))return {id:o.id,payment_status:o.payment_status,status:o.status};const r=await c.query("UPDATE dbo.orders SET payment_status='paid',updated_at=SYSUTCDATETIME() OUTPUT INSERTED.id,INSERTED.payment_status,INSERTED.status WHERE id=@p1",[id]);return r.rows[0];});success(res,result);}));
app.get('/api/payments/demo',route(async(req,res)=>{const id=requireUuid(req.query.order_id);res.type('html').send(`<!doctype html><html lang="ru"><meta charset="utf-8"><title>Демо-оплата</title><h2>Жылдам: демо-оплата</h2><p>Деньги не списываются. Введите access_token заказа.</p><input id="token" type="password" autocomplete="off"><button onclick="pay()">Оплатить</button><p id="result"></p><script>async function pay(){const out=document.getElementById('result');try{const r=await fetch('/api/payments/demo',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+document.getElementById('token').value},body:JSON.stringify({order_id:'${id}'})});const j=await r.json();out.textContent=r.ok?'Демо-оплата успешна':(j.error||'Оплата отклонена');}catch(e){out.textContent='Сервер недоступен';}}</script></html>`);}));
app.use((req,res)=>res.status(404).json({error:'Маршрут не найден'}));
app.use((e,req,res,next)=>{if(res.headersSent)return next(e);let code=500,message='Внутренняя ошибка сервера';if(e instanceof HttpError){code=e.status;message=e.message;}else if(e.type==='entity.parse.failed'||[245,8169].includes(e.number)){code=400;message='Некорректные данные';}else if(e.type==='entity.too.large'){code=413;message='Слишком большой запрос';}else if([2601,2627].includes(e.number)){code=409;message='Такая запись уже существует';}else if([547,8115,8152,2628].includes(e.number)){code=400;message='Данные нарушают ограничения базы';}else if(['ECONNREFUSED','ENOTFOUND','EAI_AGAIN','ESOCKET','ETIMEOUT','ELOGIN','ENOTOPEN','ECONNCLOSED','EINSTLOOKUP','ECONNRESET'].includes(e.code)||[208,1205,1222,4060,18456].includes(e.number)||/timeout|connection.*closed/i.test(e.message||'')){code=503;message='База данных временно недоступна, повторите запрос';}if(code>=500)console.error('Request failed:',e.code||e.name);res.status(code).json({error:message});});
if(require.main===module){const server=app.listen(Number(process.env.PORT||3000),()=>console.log('Жылдам backend: http://localhost:'+Number(process.env.PORT||3000)));const shutdown=()=>server.close(()=>pool.end().then(()=>process.exit(0)));process.once('SIGTERM',shutdown);process.once('SIGINT',shutdown);}
module.exports={app,pool};
