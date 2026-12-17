export type Dish = {id:string; name:string; price:number; description:string; image?:string; category?:string; is_available?:boolean; is_popular?:boolean};
export type Venue = {id:string; name:string; address:string; category?:string; delivery_fee:number; min_order_amount?:number; is_open?:boolean; delivery_time_min?:number; delivery_time_max?:number; working_hours?:string; description?:string; rating?:number};
export type Order = {delivery_latitude?:number|null;delivery_longitude?:number|null;id:string; order_number:string; venue_name?:string|null; status:string; payment_status:string; payment_method?:string; total_amount:number|string; subtotal?:number|string; delivery_fee?:number|string; items?:unknown[]; access_token?:string};
export type OrderInput = {delivery_latitude?:number;delivery_longitude?:number;venue_id:string; customer_name:string; customer_phone:string; customer_address:string; delivery_type:'delivery'; payment_method:string; comment:string; items:{item_id:string;quantity:number}[]};
let staleCatalog=false;
export const isCatalogStale=()=>staleCatalog;
export async function request(path:string,method='GET',body?:unknown,token?:string){
 if(method!=='GET' && typeof navigator!=='undefined' && navigator.onLine===false)throw Error('Нет интернета. Операция недоступна.');
 const r=await fetch('/api'+path,{method,cache:'no-store',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 if(r.headers.get('X-Zhyldam-Offline')==='1'){staleCatalog=true;if(typeof window!=='undefined')window.dispatchEvent(new Event('zhyldam:cached-catalog'));}
 const j=await r.json().catch(()=>null); if(!r.ok||!j||j.success===false)throw Error(j?.error||`API: HTTP ${r.status}`);return j;
}
export const normalizeMenu=(j:any):Dish[]=>{const m=j.data??j; const stop=new Set<string>((m.stop_list??[]).map((x:any)=>typeof x==='string'?x:x.item_id)); if(!Array.isArray(m.categories))throw Error('API: отсутствует массив categories');return m.categories.flatMap((c:any)=>(c.items??[]).map((d:any)=>({...d,price:Number(d.price),description:d.description??'',category:c.name,is_available:d.is_available!==false&&!stop.has(d.id)})));};
export const normalizeVenue=(v:any):Venue=>({...v,delivery_fee:Number(v.delivery_fee),min_order_amount:Number(v.min_order_amount??0)});
export const getVenues=async()=>{const j=await request('/venues');if(!Array.isArray(j.data))throw Error('API: некорректный список заведений');return j.data.map(normalizeVenue) as Venue[]};
export const getMenu=async(id:string)=>normalizeMenu(await request('/venues/'+encodeURIComponent(id)+'/menu'));
export const getVenue=async(id:string)=>normalizeVenue((await request('/venues/'+encodeURIComponent(id))).data);
export const createOrder=async(data:OrderInput):Promise<Order>=>{const j=await request('/orders','POST',data);return {...j.data,access_token:j.data?.access_token??j.access_token}};
export const getOrder=async(id:string,token?:string):Promise<Order>=>(await request('/orders/'+encodeURIComponent(id),'GET',undefined,token)).data;
export const patchOrder=async(id:string,patch:Record<string,string>,token?:string):Promise<Order>=>(await request('/orders/'+encodeURIComponent(id)+'/status','PATCH',patch,token)).data;
export function changeCart(cart:Record<string,number>,dish:Dish,delta:number){if(delta>0&&dish.is_available===false)return cart;const next={...cart};const q=Math.min(100,Math.max(0,(next[dish.id]??0)+delta));if(q)next[dish.id]=q;else delete next[dish.id];return next;}
export function cartTotals(menu:Dish[],cart:Record<string,number>,fee:number){const rows=menu.filter(d=>(cart[d.id]??0)>0);const count=rows.reduce((s,d)=>s+cart[d.id],0);const subtotal=rows.reduce((s,d)=>s+Math.round(d.price*100)*cart[d.id],0)/100;return {count,subtotal,total:count?(Math.round(subtotal*100)+Math.round(fee*100))/100:0,items:rows.map(d=>({item_id:d.id,quantity:cart[d.id]})),unavailable:rows.some(d=>d.is_available===false)};}

export const payDemo=async(id:string,token:string):Promise<Partial<Order>>=>(await request('/payments/demo','POST',{order_id:id},token)).data;
export const cancelOrder=async(id:string,token:string):Promise<Partial<Order>>=>(await request('/orders/'+encodeURIComponent(id)+'/cancel','POST',{},token)).data;
