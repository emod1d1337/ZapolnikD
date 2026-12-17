// Copy with staff-api.ts. Tokens are returned to caller; keep them in memory, never in VITE_*.
export type AccountRole = 'client' | 'venue' | 'courier' | 'dispatcher' | 'admin';
export interface Account { id:string; login:string; display_name:string; role:AccountRole; is_active:boolean; venue_id:string|null; courier_id:string|null; created_at:string }
export interface Session { account:Account; access_token:string; refresh_token:string; token_type:'Bearer'; expires_in:number; refresh_expires_in:number }
export interface StaffInput { login:string; password:string; display_name:string; role:Exclude<AccountRole,'client'>; venue_id?:string; courier_id?:string }
export interface ClientOrder { delivery_latitude?:number|null; delivery_longitude?:number|null; id:string; order_number:string; customer_account_id:string|null; status:string; payment_status:string; total_amount:string|number; created_at:string }
export interface OrderPage { success:true; count:number; limit:number; offset:number; data:ClientOrder[] }
export class AccountApiError extends Error { constructor(readonly status:number,message:string){super(message);this.name='AccountApiError';} }
export function createAccountApi(apiBase='/api',fetcher:typeof fetch=fetch){
  const base=apiBase.replace(/\/$/,'');
  async function request<T>(path:string,method='GET',body?:unknown,token?:string):Promise<T>{if(method!=='GET'&&typeof navigator!=='undefined'&&navigator.onLine===false)throw Error('Нет интернета. Операция недоступна.');const r=await fetcher(base+path,{method,cache:'no-store',headers:{...(body!==undefined?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});const j=await r.json().catch(()=>null);if(!r.ok)throw new AccountApiError(r.status,j?.error||'Ошибка API');if(j?.success!==true)throw new AccountApiError(502,'Некорректный ответ API');return j as T;}
  async function data<T>(path:string,method='GET',body?:unknown,token?:string){return (await request<{success:true;data:T}>(path,method,body,token)).data;}
  return {
    register:(login:string,password:string,display_name:string)=>data<Account>('/auth/register','POST',{login,password,display_name}),
    login:(login:string,password:string)=>data<Session>('/auth/login','POST',{login,password}),
    refresh:(refresh_token:string)=>data<Session>('/auth/refresh','POST',{refresh_token}),
    logout:(access:string)=>data<{logged_out:true}>('/auth/logout','POST',{},access),
    me:(access:string)=>data<Account>('/auth/me','GET',undefined,access),
    staff:(access:string)=>data<Account[]>('/admin/staff','GET',undefined,access),
    createStaff:(access:string,input:StaffInput)=>data<Account>('/admin/staff','POST',input,access),
    updateStaff:(access:string,id:string,patch:{display_name?:string;is_active?:boolean;password?:string})=>data<Account>('/admin/staff/'+encodeURIComponent(id),'PATCH',patch,access),
    clients:(access:string)=>data<Account[]>('/admin/clients','GET',undefined,access),
    blockClient:(access:string,id:string,is_active:boolean)=>data<Account>('/admin/clients/'+encodeURIComponent(id),'PATCH',{is_active},access),
    clientMe:(access:string)=>data<Account>('/client/me','GET',undefined,access),
    updateClient:(access:string,display_name:string)=>data<Account>('/client/me','PATCH',{display_name},access),
    clientOrders:(access:string,limit=50,offset=0)=>request<OrderPage>('/client/orders?'+new URLSearchParams({limit:String(limit),offset:String(offset)}),'GET',undefined,access),
    createOrder:(access:string,body:unknown)=>data<ClientOrder & {access_token:string;payment_url:string|null}>('/orders','POST',body,access),
    order:(access:string,id:string)=>data<ClientOrder>('/orders/'+encodeURIComponent(id),'GET',undefined,access),
    cancel:(access:string,id:string)=>data<ClientOrder>('/orders/'+encodeURIComponent(id)+'/cancel','POST',{},access),
    demoPay:(access:string,order_id:string)=>data<{id:string;payment_status:string;status:string}>('/payments/demo','POST',{order_id},access)
  };
}
