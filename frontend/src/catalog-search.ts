import type {Dish,Venue} from './api.ts';
const matches=(value:string,q:string)=>value.toLocaleLowerCase('ru-RU').includes(q.trim().toLocaleLowerCase('ru-RU'));
export const matchDish=(d:Dish,q:string)=>matches([d.name,d.description,d.category].filter(Boolean).join(' '),q);
export const matchVenue=(v:Venue,q:string)=>matches([v.name,v.category,v.address,v.description].filter(Boolean).join(' '),q);
export function filterVenues(venues:Venue[],menus:Record<string,Dish[]>,query:string,filter:string){return venues.filter(v=>(matchVenue(v,query)||(menus[v.id]??[]).some(d=>matchDish(d,query)))&&(filter==='Все'||filter==='Открыто'&&v.is_open!==false||filter==='Бесплатная доставка'&&Number(v.delivery_fee)===0||filter===v.category));}
