import type {Carts} from './cart-storage.ts';
import {quantity} from './cart-storage.ts';
import type {Venue} from './api.ts';
// Preserve the selected venue when it contains items, otherwise use a nonempty available basket.
export function checkoutVenue(venues:Venue[],carts:Carts,current?:string):Venue|undefined {
 const selected=venues.find(v=>v.id===current);
 return (selected&&quantity(carts[selected.id]??{})>0?selected:undefined)??venues.find(v=>quantity(carts[v.id]??{})>0);
}
