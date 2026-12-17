'use strict';
require('dotenv').config();
const {pool,transaction}=require('../src/db');
const {createAccount}=require('../src/accounts');
async function main(){const b={login:process.env.BOOTSTRAP_ADMIN_LOGIN,password:process.env.BOOTSTRAP_ADMIN_PASSWORD,display_name:'Администратор'};try{const a=await transaction(async c=>{const r=await c.query("SELECT id FROM dbo.accounts WITH (TABLOCKX,HOLDLOCK) WHERE role='admin'");if(r.rowCount)throw Error('Администратор уже существует. Используйте API управления сотрудниками.');return createAccount(c,b,'admin');});console.log('Администратор создан:',a.login);}finally{await pool.end();}}
main().catch(e=>{console.error('Bootstrap failed:',e.message);process.exitCode=1;});
