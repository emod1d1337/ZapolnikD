import {defineConfig} from 'vite';
const proxy={'/api':'http://localhost:3000','/health':'http://localhost:3000'};
export default defineConfig({server:{host:'0.0.0.0',proxy},preview:{host:'0.0.0.0',proxy}});
