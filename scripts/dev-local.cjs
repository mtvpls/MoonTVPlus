// Isolated development only; never connects the site's storage to production.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const dir=path.join(root,'.data','local-dev');
fs.mkdirSync(dir,{recursive:true,mode:0o700});
const secretFile=path.join(dir,'owner-password');
if(!fs.existsSync(secretFile))fs.writeFileSync(secretFile,crypto.randomBytes(18).toString('hex'),{mode:0o600,flag:'wx'});
const password=fs.readFileSync(secretFile,'utf8').trim();
if(!/^[a-f0-9]{36}$/.test(password))throw Error('Local password file has unexpected format; restore the original generated password.');
const env={...process.env,NODE_ENV:'development',SAMTV_LOCAL_DEV:'1',NEXT_PUBLIC_STORAGE_TYPE:'d1',SQLITE_DB_PATH:path.join(dir,'samtv.db'),USERNAME:'sam-local',PASSWORD:password,QUARK_TV_STORAGE_KEY:password,HOSTNAME:'127.0.0.1',PORT:'3000',NEXT_PUBLIC_SITE_NAME:'4UTV Local',BUILD_TARGET:'local',CF_PAGES:'0',EDGEONE_PAGES:'0',MOONTV_LITE:'false',UPSTASH_URL:'',UPSTASH_TOKEN:'',QUARK_TV_ENABLED:'false',QUARK_TV_CLIENT_ID:'',QUARK_TV_SIGN_KEY:'',QUARK_TV_DEVICE_ID:'',QUARK_TV_ACCESS_TOKEN:''};
console.log('Local only: http://localhost:3000/admin');
console.log('Username: sam-local');
console.log('Password file: .data/local-dev/owner-password');
if(process.platform==='darwin')console.log('Copy password: pbcopy < .data/local-dev/owner-password');
const result=spawnSync('pnpm',['dev'],{cwd:root,env,stdio:'inherit'});
process.exitCode=result.status??1;
