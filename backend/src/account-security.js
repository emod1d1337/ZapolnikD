'use strict';
const crypto=require('node:crypto');
const {promisify}=require('node:util');
const {fail,uuid,field}=require('./domain');
const scrypt=promisify(crypto.scrypt);
const roles=['client','venue','courier','dispatcher','admin'];
const accessTTL=900, refreshTTL=30*86400;
const hashToken=t=>crypto.createHash('sha256').update(t).digest('hex');
const randomToken=()=>crypto.randomBytes(32).toString('hex');
function loginName(v){if(typeof v!=='string'||! /^[a-zA-Z0-9_.@-]{3,100}$/.test(v.trim()))fail(400,'Логин: 3–100 латинских букв, цифр или _.@-');return v.trim().toLowerCase();}
function password(v){if(typeof v!=='string'||v.length<10||v.length>128||Buffer.byteLength(v)>512||v.includes('\0'))fail(400,'Пароль: от 10 до 128 символов');return v;}
async function hashPassword(v){password(v);const salt=crypto.randomBytes(16).toString('hex');const key=await scrypt(v,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024});return `scrypt$${salt}$${key.toString('hex')}`;}
async function verifyPassword(v,encoded){if(typeof v!=='string'||v.length>128||Buffer.byteLength(v)>512)return false;const m=/^scrypt\$([a-f0-9]{32})\$([a-f0-9]{128})$/.exec(encoded||'');const salt=m?.[1]||'0'.repeat(32);const key=await scrypt(v,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024});return !!m&&crypto.timingSafeEqual(key,Buffer.from(m[2],'hex'));}
function jwtSecret(env){const s=env.JWT_SECRET||'';if(!/^(?:[a-fA-F0-9]{2}){32,64}$/.test(s))throw Error('JWT_SECRET must be 32–64 random bytes encoded as hex');return Buffer.from(s,'hex');}
const encode=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
function issueAccess(secret,account,sessionId,now=Math.floor(Date.now()/1000)){const header=encode({alg:'HS256',typ:'JWT'}),body=encode({iss:'zhyldam',aud:'zhyldam-api',sub:account.id,sid:sessionId,jti:crypto.randomUUID(),iat:now,exp:now+accessTTL});const data=header+'.'+body;return data+'.'+crypto.createHmac('sha256',secret).update(data).digest('base64url');}
function verifyAccess(secret,token,now=Math.floor(Date.now()/1000)){try{if(typeof token!=='string'||token.length>2048||! /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))return null;const [h,p,s]=token.split('.');const expected=crypto.createHmac('sha256',secret).update(h+'.'+p).digest();const sig=Buffer.from(s,'base64url');if(sig.length!==expected.length||sig.toString('base64url')!==s||!crypto.timingSafeEqual(sig,expected))return null;const header=JSON.parse(Buffer.from(h,'base64url'));const c=JSON.parse(Buffer.from(p,'base64url'));if(header.alg!=='HS256'||header.typ!=='JWT'||c.iss!=='zhyldam'||c.aud!=='zhyldam-api'||!uuid(c.sub)||!uuid(c.sid)||!uuid(c.jti)||!Number.isSafeInteger(c.iat)||!Number.isSafeInteger(c.exp)||c.iat>now||c.exp<=now||c.exp-c.iat!==accessTTL)return null;return c;}catch{return null;}}
function accountInput(b,role){if(!b||typeof b!=='object'||Array.isArray(b)||!roles.includes(role))fail(400,'Некорректная роль или данные');const login=loginName(b.login),pass=password(b.password),display_name=field(b.display_name,'display_name',100,true);if(/[\x00-\x1f\x7f]/.test(display_name))fail(400,'Некорректное имя');if(role==='venue'?!uuid(b.venue_id)||b.courier_id!=null:role==='courier'?b.venue_id!=null||(b.courier_id!=null&&!uuid(b.courier_id)):b.venue_id!=null||b.courier_id!=null)fail(400,'Некорректная привязка роли');return {login,password:pass,display_name,role,venue_id:role==='venue'?b.venue_id.toLowerCase():null,courier_id:role==='courier'?(b.courier_id||crypto.randomUUID()).toLowerCase():null};}
function publicAccount(a){return {id:a.id,login:a.login,display_name:a.display_name,role:a.role,is_active:a.is_active,venue_id:a.venue_id,courier_id:a.courier_id,created_at:a.created_at};}
function accountPrincipal(a){return {...publicAccount(a),session_id:a.session_id};}
// Bounded in-memory throttle, one process. Reverse proxy must add its own distributed rate limits.
function throttle({limit=10,windowMs=60000,maxKeys=10000}={}){const hits=new Map();return (key,now=Date.now())=>{let x=hits.get(key);if(!x||x.until<=now){if(hits.size>=maxKeys){for(const [k,v] of hits)if(v.until<=now)hits.delete(k);if(hits.size>=maxKeys)return false;}x={count:0,until:now+windowMs};hits.set(key,x);}return ++x.count<=limit;};}
module.exports={roles,accessTTL,refreshTTL,hashToken,randomToken,loginName,password,hashPassword,verifyPassword,jwtSecret,issueAccess,verifyAccess,accountInput,publicAccount,accountPrincipal,throttle};
