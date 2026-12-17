import type {Order} from './api';
export type Session = {live:boolean;venueId?:string;order:Order|null};
const key='zhyldam.session.v1';
export function readSession(storage:Pick<Storage,'getItem'>):Session {
 try {const raw=storage.getItem(key);if(!raw)return {live:false,order:null};const s=JSON.parse(raw);if(typeof s.live!=='boolean')throw Error();const o=s.order;return {live:s.live,venueId:typeof s.venueId==='string'?s.venueId:undefined,order:o&&typeof o.id==='string'&&(!s.live||typeof o.access_token==='string'&&o.access_token.length>0)?o:null};}catch{return {live:false,order:null};}
}
export function saveSession(storage:Pick<Storage,'setItem'>,s:Session){
 const o=s.order;const order=o?{id:o.id,order_number:o.order_number,status:o.status,payment_status:o.payment_status,payment_method:o.payment_method,total_amount:o.total_amount,subtotal:o.subtotal,delivery_fee:o.delivery_fee,delivery_latitude:o.delivery_latitude,delivery_longitude:o.delivery_longitude,access_token:o.access_token}:null;
 storage.setItem(key,JSON.stringify({...s,order}));
}
export function contactError(name:string,phone:string,address:string,comment=''):string|null {
 if(!name.trim()||name.trim().length>255)return 'Укажите имя (до 255 символов)';
 const p=phone.trim();if(!/^\+?[\d ()-]+$/.test(p)||! /^(?:7|8)\d{10}$/.test(p.replace(/\D/g,'')))return 'Введите телефон в формате +7 700 123 45 67 или 8 700 123 45 67';
 const a=address.trim();if(a.length<5||a.length>500||/[\u0000-\u001f\u007f]/.test(a)||!/\p{L}/u.test(a)||!/\d/.test(a))return 'Укажите адрес доставки: улицу и номер дома (до 500 символов)';
 if(comment.length>2000)return 'Комментарий не должен превышать 2000 символов';return null;
}
export const canCancel=(o:Order|null)=>!!o&&['new','confirmed'].includes(o.status)&&o.payment_status!=='paid';
export const mergeOrder=(old:Order,update:Partial<Order>):Order=>({...old,...update,access_token:old.access_token??update.access_token});
// Guest tracking stays tab-scoped. Each order keeps its own token; no contact data.
const guestKey='zhyldam.guest-orders.v1';
export function readGuestOrders(storage:Pick<Storage,'getItem'>):Order[]{try{const a=JSON.parse(storage.getItem(guestKey)||'[]');return Array.isArray(a)?a.filter(o=>o&&typeof o.id==='string'&&typeof o.access_token==='string'&&o.access_token):[]}catch{return []}}
export function saveGuestOrder(storage:Pick<Storage,'getItem'|'setItem'>,o:Order){if(!o.access_token)return;const safe:Order={id:o.id,order_number:o.order_number,venue_name:o.venue_name,status:o.status,payment_method:o.payment_method,payment_status:o.payment_status,total_amount:o.total_amount,subtotal:o.subtotal,delivery_fee:o.delivery_fee,delivery_latitude:o.delivery_latitude,delivery_longitude:o.delivery_longitude,access_token:o.access_token};storage.setItem(guestKey,JSON.stringify([safe,...readGuestOrders(storage).filter(x=>x.id!==o.id)]));}
