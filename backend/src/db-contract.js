'use strict';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const money=new Set(['price','subtotal','delivery_fee','total_amount','total','min_order_amount']);
function normalizeRow(row){return Object.fromEntries(Object.entries(row).map(([key,v])=>[key,typeof v==='number'&&money.has(key)?v.toFixed(2):typeof v==='number'&&key==='rating'?v.toFixed(1):typeof v==='string'&&/^(id|.*_id)$/.test(key)&&uuid.test(v)?v.toLowerCase():v]));}
function bindParams(request,sql,params){params.forEach((v,i)=>{let type;if(typeof v==='number')type=Number.isInteger(v)&&v>=-2147483648&&v<=2147483647?sql.Int:sql.Decimal(10,2);else if(typeof v==='boolean')type=sql.Bit;else type=sql.NVarChar(typeof v==='string'?Math.max(1,v.length):20);request.input('p'+(i+1),type,v);});}
module.exports={normalizeRow,bindParams};
