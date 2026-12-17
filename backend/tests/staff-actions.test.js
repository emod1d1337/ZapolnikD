'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const {availableActions,staffScope}=require('../src/auth');
const venue={role:'venue',venue_id:'11111111-1111-1111-1111-111111111111'},courier={role:'courier',courier_id:'22222222-2222-2222-2222-222222222222'},dispatcher={role:'dispatcher'},admin={role:'admin'};
const order={venue_id:venue.venue_id,courier_id:courier.courier_id,delivery_type:'delivery',payment_method:'cash',payment_status:'pending',status:'new'};
const actions=(p,changes={})=>availableActions(p,{...order,...changes});
test('venue sees only valid next actions, including payment restrictions',()=>{
  assert.deepEqual(actions(venue),{next_statuses:['confirmed','cancelled'],can_assign_courier:false});
  assert.deepEqual(actions(venue,{payment_method:'online',payment_status:'awaiting'}).next_statuses,['cancelled']);
  assert.deepEqual(actions(venue,{payment_method:'online',payment_status:'paid'}).next_statuses,['confirmed']);
  assert.deepEqual(actions(venue,{status:'confirmed'}).next_statuses,['preparing','cancelled']);
  assert.deepEqual(actions(venue,{status:'preparing'}).next_statuses,['ready']);
  assert.deepEqual(actions(venue,{status:'ready'}).next_statuses,[]);
  assert.deepEqual(actions(venue,{status:'ready',delivery_type:'pickup'}).next_statuses,['delivered']);
});
test('courier actions only for assigned delivery, no access to other orders',()=>{
  assert.deepEqual(actions(courier,{status:'ready'}).next_statuses,['delivering']);
  assert.deepEqual(actions(courier,{status:'delivering'}).next_statuses,['delivered']);
  assert.deepEqual(actions(courier,{status:'delivered'}).next_statuses,[]);
  for(const changes of [{courier_id:null},{courier_id:'other'},{delivery_type:'pickup'}])assert.throws(()=>actions(courier,changes),e=>e.status===403);
  assert.throws(()=>actions(venue,{venue_id:'other'}),e=>e.status===403);
});
test('dispatcher assignment is limited to ready delivery; no status buttons',()=>{
  assert.deepEqual(actions(dispatcher,{status:'ready'}),{next_statuses:[],can_assign_courier:true});
  for(const changes of [{status:'new'},{status:'delivering'},{status:'ready',delivery_type:'pickup'}])assert.deepEqual(actions(dispatcher,changes),{next_statuses:[],can_assign_courier:false});
  assert.deepEqual(actions(admin,{status:'ready'}),{next_statuses:['delivering'],can_assign_courier:true});
});
test('SQL scope is derived from authenticated identity, not query parameters',()=>{
  assert.deepEqual(staffScope(venue),{where:' AND venue_id=@p1',params:[venue.venue_id]});
  assert.deepEqual(staffScope(courier),{where:" AND courier_id=@p1 AND delivery_type='delivery'",params:[courier.courier_id]});
  for(const p of [admin,dispatcher])assert.deepEqual(staffScope(p),{where:'',params:[]});
  assert.throws(()=>staffScope(null),e=>e.status===401);
  assert.throws(()=>staffScope({role:'customer'}),e=>e.status===403);
});
