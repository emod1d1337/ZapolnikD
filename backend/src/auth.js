'use strict';
const crypto=require('node:crypto');
const {uuid,fail,statuses,changeStatus,HttpError}=require('./domain');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const hex=/^[a-f0-9]{64}$/;
function equal(a,b){const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&crypto.timingSafeEqual(x,y);}
function bearer(header){return typeof header==='string'?(/^Bearer ([^\s]+)$/.exec(header)?.[1]||null):null;}
function issueOrderToken(){const token=crypto.randomBytes(32).toString('hex');return {token,digest:hash(token)};}
function ownsOrder(header,order){const token=bearer(header);return !!(token&&hex.test(token)&&hex.test(order.access_token_hash||'')&&equal(hash(token),order.access_token_hash));}
// Staff credentials are provisioned server-side, one hash per identity. No role is trusted from the request body.
function staffConfig(env){
  const admin=env.ADMIN_SECRET||'';
  if(admin&&(admin.length<32||/\s/.test(admin)))throw Error('ADMIN_SECRET must contain at least 32 non-whitespace characters');
  const raw=JSON.parse(env.STAFF_TOKENS_JSON||'[]');
  if(!Array.isArray(raw))throw Error('STAFF_TOKENS_JSON must be an array');
  const seen=new Set(admin?[hash(admin)]:[]);
  const entries=raw.map(x=>{
    if(!x||!['venue','courier','dispatcher','admin'].includes(x.role)||typeof x.token_hash!=='string'||!hex.test(x.token_hash)||seen.has(x.token_hash))throw Error('Invalid or duplicate staff credential');
    if(x.role==='venue'?!uuid(x.venue_id)||x.courier_id!=null:x.role==='courier'?!uuid(x.courier_id)||x.venue_id!=null:x.venue_id!=null||x.courier_id!=null)throw Error('Invalid staff scope');
    if(x.display_name!==undefined&&(typeof x.display_name!=='string'||!x.display_name.trim()||x.display_name.length>100||/[\x00-\x1f\x7f]/.test(x.display_name)))throw Error('Invalid staff display_name');
    seen.add(x.token_hash);
    return {role:x.role,token_hash:x.token_hash,...(x.display_name?{display_name:x.display_name.trim()}:{}),...(x.role==='venue'?{venue_id:x.venue_id.toLowerCase()}:x.role==='courier'?{courier_id:x.courier_id.toLowerCase()}:{})};
  });
  if(admin)entries.push({role:'admin',token_hash:hash(admin)});
  return {
    authenticate(header){const token=bearer(header);if(!token||token.length<32||token.length>1024)return null;const digest=hash(token);const entry=entries.find(x=>equal(x.token_hash,digest));if(!entry)return null;const {token_hash,...principal}=entry;return principal;},
    couriers(){const byId=new Map();for(const x of entries.filter(x=>x.role==='courier'))if(!byId.has(x.courier_id))byId.set(x.courier_id,{id:x.courier_id,...(x.display_name?{display_name:x.display_name}:{})});return [...byId.values()];},
    configured:entries.length>0
  };
}
function requireRole(principal,roles){if(!principal)fail(401,'Требуется токен сотрудника');if(!roles.includes(principal.role))fail(403,'Недостаточно прав');}
function canRead(p,o){return !!p&&(p.role==='admin'||p.role==='dispatcher'||(p.role==='venue'&&p.venue_id===o.venue_id)||(p.role==='courier'&&o.delivery_type==='delivery'&&p.courier_id===o.courier_id));}
function requireOrderRead(p,o){if(!canRead(p,o))fail(403,'Нет доступа к заказу');}
function authorizeStatus(p,o,status){requireOrderRead(p,o);if(p.role==='admin')return;if(p.role==='venue'&&(['confirmed','preparing','ready','cancelled'].includes(status)||(status==='delivered'&&o.delivery_type==='pickup')))return;if(p.role==='courier'&&['delivering','delivered'].includes(status))return;fail(403,'Роль не может установить этот статус');}
function validateStatusPatch(body){if(!body||typeof body!=='object'||Array.isArray(body)||!statuses.includes(body.status)||body.payment_status!=null)fail(400,'Укажите допустимый status; оплата отдельным маршрутом');return body.status;}
function canAssign(p,o){return !!p&&['admin','dispatcher'].includes(p.role)&&o.delivery_type==='delivery'&&o.status==='ready';}
function authorizeAssignment(p,o,courierId,known){requireRole(p,['admin','dispatcher']);if(!uuid(courierId)||!known.includes(courierId.toLowerCase()))fail(400,'Курьер не найден');if(!canAssign(p,o))fail(409,'Назначение доступно только для готового заказа с доставкой');return courierId.toLowerCase();}
function authorizeStopList(p,venueId){requireRole(p,['admin','venue']);if(p.role==='venue'&&p.venue_id!==venueId.toLowerCase())fail(403,'Нет доступа к заведению');}
// UI hints are computed from the same authorization and state-transition functions as PATCH.
function availableActions(p,o){
  requireOrderRead(p,o);
  const next_statuses=statuses.filter(status=>{
    if(status===o.status)return false;
    try{authorizeStatus(p,o,status);return changeStatus(o,status,p.role).changed;}catch(e){if(e instanceof HttpError&&[403,409].includes(e.status))return false;throw e;}
  });
  return {next_statuses,can_assign_courier:canAssign(p,o)};
}
function staffScope(p){
  requireRole(p,['venue','courier','dispatcher','admin']);
  if(p.role==='venue')return {where:' AND venue_id=@p1',params:[p.venue_id]};
  if(p.role==='courier')return {where:" AND courier_id=@p1 AND delivery_type='delivery'",params:[p.courier_id]};
  return {where:'',params:[]};
}
module.exports={availableActions,staffScope,hash,issueOrderToken,ownsOrder,staffConfig,requireRole,canRead,requireOrderRead,authorizeStatus,validateStatusPatch,authorizeAssignment,authorizeStopList};
