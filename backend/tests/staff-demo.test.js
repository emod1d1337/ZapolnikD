'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const {createDemo}=require('../scripts/staff-demo');const {staffConfig}=require('../src/auth');
test('demo generator provisions six independent credentials with server-only hashes',()=>{
  const {accounts,config}=createDemo();assert.equal(accounts.length,6);assert.equal(new Set(accounts.map(a=>a.token)).size,6);
  assert.ok(config.every(x=>!('token' in x)));const auth=staffConfig({STAFF_TOKENS_JSON:JSON.stringify(config)});
  for(const {token,...p} of accounts)assert.deepEqual(auth.authenticate('Bearer '+token),p);
  assert.deepEqual(auth.couriers(),accounts.filter(x=>x.role==='courier').map(x=>({id:x.courier_id,display_name:x.display_name})));
  assert.notEqual(accounts[2].courier_id,accounts[3].courier_id);
});
