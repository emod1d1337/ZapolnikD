'use strict';
const crypto=require('node:crypto');
const {fail}=require('./domain');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
function endpointValid(s){try{if(typeof s!=='string'||s.length>2048)return false;const u=new URL(s);return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&!u.hash&&(u.hostname==='fcm.googleapis.com'||u.hostname==='updates.push.services.mozilla.com'||u.hostname==='web.push.apple.com'||u.hostname.endsWith('.push.apple.com')||u.hostname.endsWith('.notify.windows.com'));}catch{return false;}}
function parseSubscription(s){if(!endpointValid(s?.endpoint)||typeof s?.keys?.p256dh!=='string'||typeof s?.keys?.auth!=='string'||! /^[A-Za-z0-9_-]{87}$/.test(s.keys.p256dh)||! /^[A-Za-z0-9_-]{22}$/.test(s.keys.auth)||Buffer.from(s.keys.p256dh,'base64url')[0]!==4)fail(400,'Некорректная подписка Web Push');return {endpoint:s.endpoint,p256dh:s.keys.p256dh,auth:s.keys.auth};}
const labels={confirmed:'Заказ принят',preparing:'Заказ готовится',ready:'Заказ готов',delivering:'Курьер в пути',delivered:'Заказ доставлен',cancelled:'Заказ отменён'};
function makePush({pool,env=process.env,transport}){
 const configured=!!(env.VAPID_PUBLIC_KEY&&env.VAPID_PRIVATE_KEY&&env.VAPID_SUBJECT);let sender=transport;
 if(configured&&!sender){try{sender=require('web-push');sender.setVapidDetails(env.VAPID_SUBJECT,env.VAPID_PUBLIC_KEY,env.VAPID_PRIVATE_KEY);}catch{sender=null;console.error('Web Push configuration invalid');}}
 const enabled=()=>configured&&!!sender;
 async function notify(o){if(!enabled()||!labels[o.status])return;try{const r=await pool.query('SELECT endpoint_hash,endpoint,p256dh,auth FROM dbo.order_push_subscriptions WHERE order_id=@p1',[o.id]);await Promise.allSettled(r.rows.map(async s=>{if(!endpointValid(s.endpoint))return;try{await sender.sendNotification({endpoint:s.endpoint,keys:{p256dh:s.p256dh,auth:s.auth}},JSON.stringify({title:'Жылдам',body:labels[o.status],orderId:o.id}),{TTL:300,timeout:5000,topic:hash(o.id).slice(0,32)});}catch(e){if([404,410].includes(e.statusCode))await pool.query('DELETE FROM dbo.order_push_subscriptions WHERE order_id=@p1 AND endpoint_hash=@p2',[o.id,s.endpoint_hash]);else console.warn('Web Push delivery failed:',e.statusCode||e.code||'unknown');}}));}catch{console.warn('Web Push subscription lookup failed');}}
 return {enabled,publicKey:()=>enabled()?env.VAPID_PUBLIC_KEY:null,notify};
}
module.exports={makePush,parseSubscription,endpointValid,hash};
