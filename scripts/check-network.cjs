// Network probe: no account credentials, no signed requests, no HTTP downgrade.
const dns=require('node:dns').promises;
const urls=['https://open-api-drive.quark.cn/','https://api.extscreen.com/quarkdrive/token'];
(async()=>{
  for(const url of urls){
    const host=new URL(url).hostname;
    try{const addresses=await dns.lookup(host,{all:true});console.log(host,'DNS OK',addresses.map(a=>a.address).join(', '));}
    catch(e){console.log(host,'DNS failure',e.code||e.name);}
    const start=Date.now();
    try{
      const response=await fetch(url,{method:'HEAD',redirect:'manual',signal:AbortSignal.timeout(8000)});
      console.log(host,'HTTPS HTTP',response.status,Date.now()-start+'ms','(transport only; not authorization)');
      await response.body?.cancel();
    }catch(e){console.log(host,'HTTPS failed',e.cause?.code||e.name,Date.now()-start+'ms');}
  }
})();
