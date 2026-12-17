// Only menu IDs and quantities. No account credentials or contact details.
export type Cart = Record<string,number>;
export type Carts = Record<string,Cart>;
type Reader=Pick<Storage,'getItem'>; type Writer=Pick<Storage,'setItem'>;
const key=(owner:string)=>'zhyldam.carts.v2.'+owner;
const legacyKey=(owner:string)=>'zhyldam.cart.'+owner;
const safeId=(id:string)=>id.length>0&&id.length<=128&&!['__proto__','prototype','constructor'].includes(id);
function clean(cart:unknown):Cart{if(!cart||typeof cart!=='object'||Array.isArray(cart))return {};return Object.fromEntries(Object.entries(cart).filter(([id,q])=>safeId(id)&&typeof q==='number'&&Number.isInteger(q)&&q>=1&&q<=100)) as Cart;}
export function readCarts(storage:Reader,owner:string):Carts{try{const raw=storage.getItem(key(owner));if(raw!==null&&raw!==undefined){const x=JSON.parse(raw);if(!x||typeof x!=='object'||Array.isArray(x))return {};return Object.fromEntries(Object.entries(x).filter(([id])=>safeId(id)).map(([id,c])=>[id,clean(c)]).filter(([,c])=>Object.keys(c).length));}const old=JSON.parse(storage.getItem(legacyKey(owner))||'null');return old&&typeof old.venueId==='string'&&safeId(old.venueId)?setVenueCart({},old.venueId,clean(old.cart)):{};}catch{return {}}}
export function setVenueCart(carts:Carts,id:string|undefined,cart:Cart):Carts{if(!id||!safeId(id))return carts;const next={...carts};const c=clean(cart);if(Object.keys(c).length)next[id]=c;else delete next[id];return next;}
export function saveCarts(storage:Writer,owner:string,carts:Carts){storage.setItem(key(owner),JSON.stringify(carts))}
export function readCart(storage:Reader,owner:string,venueId:string|undefined):Cart{return venueId?readCarts(storage,owner)[venueId]??{}:{}}
export function saveCart(storage:Reader&Writer,owner:string,venueId:string|undefined,cart:Cart){try{saveCarts(storage,owner,setVenueCart(readCarts(storage,owner),venueId,cart))}catch{}}
export const quantity=(cart:Cart)=>Object.values(cart).reduce((a,b)=>a+b,0);
