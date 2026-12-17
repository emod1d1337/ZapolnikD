'use strict';
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const uuid = x => typeof x === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const statuses = ['new','confirmed','preparing','ready','delivering','delivered','cancelled'];
const transitions = {new:['confirmed','cancelled'],confirmed:['preparing','cancelled'],preparing:['ready'],ready:['delivering','delivered'],delivering:['delivered'],delivered:[],cancelled:[]};
function fail(status,message) { throw new HttpError(status,message); }
function field(value,name,max,required=false) {
  if (typeof value !== 'string' || value.length > max || value.includes('\0') || (required && !value.trim())) fail(400,`Некорректное поле ${name}`);
  return value.trim();
}
function validateOrder(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400,'Ожидается JSON-объект');
  const {venue_id,customer_name,customer_phone,delivery_type='delivery',payment_method,items,comment=''}=body;
  // Accept both the original API field and the alias used in the QA report.
  const customer_address=body.customer_address!==undefined?body.customer_address:(body.delivery_address!==undefined?body.delivery_address:'');
  if(body.customer_address!==undefined&&body.delivery_address!==undefined&&body.customer_address!==body.delivery_address)fail(400,'customer_address и delivery_address не совпадают');
  if (!uuid(venue_id)) fail(400,'Некорректный venue_id');
  if (!['delivery','pickup'].includes(delivery_type)) fail(400,'delivery_type: delivery или pickup');
  if (!['cash','online'].includes(payment_method)) fail(400,'payment_method: cash или online');
  if (!Array.isArray(items)||!items.length||items.length>100) fail(400,'Нужно от 1 до 100 позиций');
  const ids=new Set();
  const normalized=items.map(x=>{
    if (!x||!uuid(x.item_id)||!Number.isSafeInteger(x.quantity)||x.quantity<1||x.quantity>100) fail(400,'Позиция: UUID и целое количество от 1 до 100');
    const item_id=x.item_id.toLowerCase();
    if(ids.has(item_id)) fail(400,'Повторяющиеся позиции'); ids.add(item_id);
    return {item_id,quantity:x.quantity};
  });
  const phone=field(customer_phone,'customer_phone',50,true);
  // Kazakhstan delivery: +7 or 8 followed by 10 digits; allow familiar separators.
  if(!/^[+0-9() -]+$/.test(phone)||! /^(?:\+7|8|7)\d{10}$/.test(phone.replace(/[() -]/g,'')))fail(400,'customer_phone: укажите номер Казахстана (+7 или 8 и 10 цифр)');
  const address=field(customer_address,'customer_address / delivery_address',500,delivery_type==='delivery');
  if((delivery_type==='delivery'||address)&& (address.length<5||! /\p{L}/u.test(address)||! /\d/.test(address)||/[\x00-\x1f\x7f]/.test(address)))fail(400,'customer_address / delivery_address: укажите адрес от 5 символов с названием и номером дома');
  return {venue_id:venue_id.toLowerCase(),customer_name:field(customer_name,'customer_name',255,true),customer_phone:phone,customer_address:address,delivery_type,payment_method,items:normalized,comment:field(comment,'comment',2000)};
}
// NUMERIC(10,2) fits safely in integer hundredths; reject overflow before INSERT.
const MAX_CENTS=9999999999;
function cents(value) {
  const text=String(value);
  if(!/^\d+(\.\d{1,2})?$/.test(text)) fail(500,'Некорректная цена в базе данных');
  const [whole,frac='']=text.split('.'); const result=Number(whole)*100+Number(frac.padEnd(2,'0'));
  if(!Number.isSafeInteger(result)||result>MAX_CENTS) fail(500,'Некорректная цена в базе данных'); return result;
}
function calculate(venue,items,deliveryType) {
  let subtotal=0;
  const checked=items.map(x=>{const price=cents(x.price);const total=price*x.quantity;subtotal+=total;return {...x,price:price/100,total:total/100};});
  if(subtotal<cents(venue.min_order_amount)) fail(400,`Минимальная сумма заказа: ${venue.min_order_amount} ₸`);
  const fee=deliveryType==='delivery'?cents(venue.delivery_fee):0;
  if(subtotal+fee>MAX_CENTS) fail(400,'Сумма заказа превышает допустимый предел');
  return {items:checked,subtotal:subtotal/100,delivery_fee:fee/100,total_amount:(subtotal+fee)/100};
}
function changeStatus(order,status,actor='admin') {
  if(!statuses.includes(status)) fail(400,'Некорректный status');
  if(actor==='customer'&&status!=='cancelled') fail(403,'Клиент может только отменить заказ');
  if(order.status===status) return {changed:false,payment_status:order.payment_status};
  if(!transitions[order.status]?.includes(status)) fail(409,'Недопустимый переход статуса');
  if(status==='delivering'&&order.delivery_type==='pickup') fail(409,'Самовывоз не передаётся курьеру');
  if(status==='delivered'&&order.status==='ready'&&order.delivery_type==='delivery') fail(409,'Сначала передайте заказ в доставку');
  if(status==='confirmed'&&order.payment_method==='online'&&order.payment_status!=='paid') fail(409,'Сначала оплатите заказ');
  if(status==='cancelled'&&order.payment_status==='paid') fail(409,'Оплаченный заказ нельзя отменить без возврата');
  return {changed:true,payment_status:status==='delivered'&&order.payment_method==='cash'?'paid':order.payment_status};
}
function paymentAction(order) {
  if(order.payment_method!=='online') fail(409,'Заказ не предназначен для онлайн-оплаты');
  if(order.payment_status==='paid') return false;
  if(order.payment_status!=='awaiting'||order.status!=='new') fail(409,'Оплата недоступна');
  return true;
}
module.exports={HttpError,uuid,statuses,validateOrder,calculate,changeStatus,paymentAction,field,fail};
