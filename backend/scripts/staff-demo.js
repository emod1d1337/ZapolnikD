'use strict';
const {randomBytes,randomUUID}=require('node:crypto');
const {hash}=require('../src/auth');
// Local demo only. No files are written and no existing credentials are replaced.
function createDemo(){
  const accounts=[
    {role:'venue',venue_id:'11111111-1111-1111-1111-111111111111',display_name:'Burger House'},
    {role:'venue',venue_id:'22222222-2222-2222-2222-222222222222',display_name:'Pizza Roma'},
    {role:'courier',courier_id:randomUUID(),display_name:'Курьер 1'},
    {role:'courier',courier_id:randomUUID(),display_name:'Курьер 2'},
    {role:'dispatcher',display_name:'Диспетчер'},
    {role:'admin',display_name:'Администратор'}
  ].map(account=>({...account,token:randomBytes(32).toString('hex')}));
  const config=accounts.map(({token,...account})=>({...account,token_hash:hash(token)}));
  return {accounts,config};
}
if(require.main===module){
  const {accounts,config}=createDemo();
  console.log('LOCAL DEMO ONLY. Keep tokens private. Merge these entries into STAFF_TOKENS_JSON if it already contains staff. Do not replace existing courier IDs.');
  console.log('STAFF_TOKENS_JSON='+JSON.stringify(config));
  console.log('\nPrivate tokens (enter in the matching cabinet):');
  for(const {display_name,role,token} of accounts)console.log(`${display_name} (${role}): ${token}`);
}
module.exports={createDemo};
