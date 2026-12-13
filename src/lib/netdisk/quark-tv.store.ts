import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { getCloudflareContext } from '@opennextjs/cloudflare';
import { Redis } from '@upstash/redis';
import type { D1Database } from '@/lib/d1-adapter';

export type TVState = {
  enabled: boolean; clientId: string; signKey: string; deviceId: string;
  accessToken?: string; refreshToken?: string; queryToken?: string;
  pendingUntil?: number; expiresAt?: number; refreshLockUntil?: number;
  allowHttpBroker?: boolean; lastBrokerProtocol?: 'https' | 'http';
};
export type Snapshot = { rev:number; state:TVState };
function localDevelopment(){
  return process.env.NODE_ENV==='development'&&process.env.SAMTV_LOCAL_DEV==='1'&&process.env.NEXT_PUBLIC_STORAGE_TYPE==='d1'&&process.env.BUILD_TARGET!=='cloudflare'&&process.env.CF_PAGES!=='1';
}
let localAdapter:Pick<D1Database,'prepare'>|undefined;
function localDatabase():Pick<D1Database,'prepare'>{
  if(localAdapter)return localAdapter;
  const path=process.env.SQLITE_DB_PATH;
  if(!path)throw Error('TV_STORAGE_UNAVAILABLE');
  const Database=require('better-sqlite3');
  const {SQLiteAdapter}=require('@/lib/d1-adapter');
  const db=new Database(path,{fileMustExist:true});
  db.pragma('busy_timeout = 5000');
  const adapter:Pick<D1Database,'prepare'>=new SQLiteAdapter(db);
  localAdapter=adapter;return adapter;
}
function database():Pick<D1Database,'prepare'>|null {
  if(localDevelopment())return localDatabase();
  try {return (getCloudflareContext().env as unknown as {DB?:D1Database}).DB || null;}
  catch{return null;}
}
function key() {
  const secret=process.env.QUARK_TV_STORAGE_KEY || process.env.PASSWORD;
  if(!secret)throw Error('TV_STORAGE_KEY_MISSING');
  return createHash('sha256').update('samtv-quark-tv-v1\0'+secret).digest();
}
function encrypt(state:TVState) {
  const iv=randomBytes(12);
  const c=createCipheriv('aes-256-gcm',key(),iv);
  const data=Buffer.concat([c.update(JSON.stringify(state),'utf8'),c.final()]);
  return [iv,c.getAuthTag(),data].map(x=>x.toString('base64')).join('.');
}
function decrypt(blob:string):TVState {
  const [iv,tag,data]=blob.split('.').map(x=>Buffer.from(x,'base64'));
  const d=createDecipheriv('aes-256-gcm',key(),iv);d.setAuthTag(tag);
  return JSON.parse(Buffer.concat([d.update(data),d.final()]).toString('utf8')) as TVState;
}
// Dedicated key, separate from public/admin config and normal user settings.
const REDIS_KEY='samtv:private:quark-tv-auth:v1';
function redisClient():Redis|null{
  const url=process.env.UPSTASH_URL,token=process.env.UPSTASH_TOKEN;
  if(!url||!token)return null;
  try{if(new URL(url).protocol!=='https:')return null;}catch{return null;}
  return new Redis({url,token,signal:()=>AbortSignal.timeout(8000)});
}
export function hasTVStorage(){return Boolean(database()||redisClient());}
export function tvStorageKind(){return localDevelopment()?'SQLite (local)':database()?'D1':redisClient()?'Upstash Redis':'unavailable';}

async function readState():Promise<Snapshot|null>{
  const db=database();
  if(!db){
    const redis=redisClient();if(!redis)return null;
    const raw=await redis.get<string>(REDIS_KEY);
    if(raw===null)return null;
    if(typeof raw!=='string')throw Error('TV_STORAGE_INVALID');
    const separator=raw.indexOf(':');
    const rev=Number(raw.slice(0,separator));
    if(separator<1||!Number.isSafeInteger(rev)||rev<1)throw Error('TV_STORAGE_INVALID');
    return {rev,state:decrypt(raw.slice(separator+1))};
  }
  const row=await db.prepare('SELECT revision, payload FROM quark_tv_auth WHERE id=1').first<{revision:number;payload:string}>();
  if(!row)return null;
  return {rev:row.revision,state:decrypt(row.payload)};
}
async function writeState(previous:Snapshot|null,state:TVState):Promise<Snapshot>{
  const db=database();
  const payload=encrypt(state);
  const rev=(previous?.rev||0)+1;
  if(!db){
    const redis=redisClient();if(!redis)throw Error('TV_STORAGE_UNAVAILABLE');
    // Atomic revision check and write across Worker instances.
    const script="local old=redis.call('GET',KEYS[1]); if not old then if ARGV[1]~='0' then return 0 end else local revision=string.match(old,'^(%d+):'); if revision~=ARGV[1] then return 0 end end; redis.call('SET',KEYS[1],ARGV[2]); return 1";
    const result=await redis.eval(script,[REDIS_KEY],[String(previous?.rev||0),String(rev)+':'+payload]);
    if(Number(result)!==1)throw Error('TV_STATE_CHANGED');
    return {rev,state};
  }
  const result=previous
    ?await db.prepare('UPDATE quark_tv_auth SET revision=?,payload=? WHERE id=1 AND revision=?').bind(rev,payload,previous.rev).run()
    :await db.prepare('INSERT OR IGNORE INTO quark_tv_auth (id,revision,payload) VALUES (1,?,?)').bind(rev,payload).run();
  if(!result.success || Number(result.meta?.changes)!==1)throw Error('TV_STATE_CHANGED');
  return {rev,state};
}

function safeStorageError(error:unknown,fallback:string){
  const code=error instanceof Error?error.message:'';
  return Error(['TV_STORAGE_KEY_MISSING','TV_STORAGE_INVALID','TV_STORAGE_UNAVAILABLE','TV_STATE_CHANGED'].includes(code)?code:fallback);
}
export async function readTVState():Promise<Snapshot|null>{
  try{return await readState();}catch(error){throw safeStorageError(error,'TV_STORAGE_READ_FAILED');}
}
export async function writeTVState(previous:Snapshot|null,state:TVState):Promise<Snapshot>{
  try{return await writeState(previous,state);}catch(error){throw safeStorageError(error,'TV_STORAGE_WRITE_FAILED');}
}
