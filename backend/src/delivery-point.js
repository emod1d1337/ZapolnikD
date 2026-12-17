'use strict';
const {fail}=require('./domain');
function deliveryPoint(body){const a=body?.delivery_latitude,b=body?.delivery_longitude;if(a==null&&b==null)return [null,null];if(typeof a!=='number'||typeof b!=='number'||!Number.isFinite(a)||!Number.isFinite(b)||Math.abs(a)>90||Math.abs(b)>180||body.delivery_type==='pickup')fail(400,'Некорректная точка доставки');return [a.toFixed(6),b.toFixed(6)];}
module.exports={deliveryPoint};
