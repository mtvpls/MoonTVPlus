const fs=require('node:fs');
const path=require('node:path');
(async()=>{
  const base='http://127.0.0.1:3000';
  const password=fs.readFileSync(path.join(__dirname,'../.data/local-dev/owner-password'),'utf8').trim();
  const config=await fetch(base+'/api/server-config',{redirect:'error',signal:AbortSignal.timeout(15000)});
  const site=await config.json();
  if(!config.ok||site.SiteName!=='4UTV Local'||site.StorageType!=='d1')throw Error('Expected local SamTV instance not found; no password submitted.');
  const res=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'sam-local',password}),redirect:'manual',signal:AbortSignal.timeout(60000)});
  const data=await res.json().catch(()=>({}));
  if(res.ok&&data.ok===true){console.log('Local login OK (HTTP '+res.status+'). Password file matches running server.');return;}
  console.log('Local login failed: HTTP '+res.status);
  if(res.status===429)console.log('Local in-memory login ban: stop and restart pnpm dev:local once before retrying.');
  else if(res.status===401)console.log('Running server rejected the generated password. Check process and local launcher.');
  else console.log('Check the local terminal server logs.');
  process.exitCode=1;
})().catch(e=>{console.error('Local login test failed:',e.message);process.exitCode=1;});
