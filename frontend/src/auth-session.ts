import {createAccountApi,type Session} from './account-api.ts';
export function createSessionManager(auth=createAccountApi(),changed:(s:Session|null)=>void=()=>{}){
 let current:Session|null=null; let pending:Promise<Session>|null=null; let generation=0;
 function set(s:Session|null){current=s;changed(s)}
 async function refresh(old:Session,epoch:number){if(epoch!==generation)throw Error('Сессия завершена');if(current!==old){if(!current)throw Error('Войдите снова');return current}if(!pending){pending=auth.refresh(old.refresh_token).then(s=>{if(current!==old||epoch!==generation)throw Error('Сессия завершена');set(s);return s}).catch(e=>{if(current===old)set(null);throw e}).finally(()=>{pending=null})}return pending}
 async function withToken<T>(fn:(token:string)=>Promise<T>):Promise<T>{const old=current,epoch=generation;if(!old)throw Error('Войдите в аккаунт');try{return await fn(old.access_token)}catch(e){if((e as {status?:number}).status!==401)throw e;const s=await refresh(old,epoch);if(epoch!==generation)throw Error('Сессия завершена');return fn(s.access_token)}}
 return {get:()=>current, login:async(l:string,p:string)=>{const s=await auth.login(l,p);generation++;set(s);return s},register:auth.register,withToken,logout:async()=>{try{await withToken(t=>auth.logout(t))}finally{generation++;set(null)}}};
}
export type SessionManager=ReturnType<typeof createSessionManager>;
