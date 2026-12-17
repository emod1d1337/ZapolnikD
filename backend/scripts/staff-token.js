'use strict';
const {randomBytes,randomUUID}=require('node:crypto');
const {hash}=require('../src/auth');const {uuid}=require('../src/domain');
const [role,scope]=process.argv.slice(2);
if(!['venue','courier','dispatcher','admin'].includes(role)||(role==='venue'&&!uuid(scope))||(role==='courier'&&scope&&!uuid(scope))||(['dispatcher','admin'].includes(role)&&scope)){
  console.error('Usage: npm run staff:token -- venue <venue UUID> | courier [courier UUID] | dispatcher | admin');process.exit(1);
}
const token=randomBytes(32).toString('hex');const entry={role,token_hash:hash(token),...(role==='venue'?{venue_id:scope.toLowerCase()}:role==='courier'?{courier_id:(scope||randomUUID()).toLowerCase()}:{})};
console.log('Private bearer token (give only to this employee):\n'+token+'\nAdd this object to the server STAFF_TOKENS_JSON array:\n'+JSON.stringify(entry));
