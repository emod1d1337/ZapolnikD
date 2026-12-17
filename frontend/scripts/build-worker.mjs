import {readdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join,relative} from 'node:path';
import {createHash} from 'node:crypto';
const root=resolve(process.argv[2]||'dist');
async function walk(dir){const entries=await readdir(dir,{withFileTypes:true});return (await Promise.all(entries.map(e=>e.isDirectory()?walk(join(dir,e.name)):join(dir,e.name)))).flat();}
const files=(await walk(root)).filter(f=>!f.endsWith('/sw.js')&&!f.endsWith('.map')).sort();
if(!files.some(f=>relative(root,f)==='index.html'))throw Error('Missing production index.html');
const template=await readFile(new URL('./sw-template.js',import.meta.url),'utf8');
const hash=createHash('sha256').update(template);
for(const file of files){hash.update(relative(root,file));hash.update(await readFile(file));}
const paths=files.map(f=>'/'+relative(root,f).replaceAll('\\','/'));
await writeFile(join(root,'sw.js'),template.replace('__BUILD_VERSION__',hash.digest('hex').slice(0,16)).replace('__PRECACHE_FILES__',JSON.stringify(paths)));
console.log(`Service worker: ${paths.length} precached files`);
