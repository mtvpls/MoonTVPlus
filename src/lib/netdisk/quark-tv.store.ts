import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { getCloudflareContext } from '@opennextjs/cloudflare';
import type { D1Database } from '@/lib/d1-adapter';

export type TVState = {
  enabled: boolean; clientId: string; signKey: string; deviceId: string;
  accessToken?: string; refreshToken?: string; queryToken?: string;
  pendingUntil?: number; expiresAt?: number; refreshLockUntil?: number;
};
export type Snapshot = { rev:number; state:TVState };
function database():D1Database|null {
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
export function hasTVStorage(){return Boolean(database());}
export async function readTVState():Promise<Snapshot|null>{
  const db=database();if(!db)return null;
  const row=await db.prepare('SELECT revision, payload FROM quark_tv_auth WHERE id=1').first<{revision:number;payload:string}>();
  if(!row)return null;
  return {rev:row.revision,state:decrypt(row.payload)};
}
export async function writeTVState(previous:Snapshot|null,state:TVState):Promise<Snapshot>{
  const db=database();if(!db)throw Error('TV_STORAGE_UNAVAILABLE');
  const payload=encrypt(state);
  const rev=(previous?.rev||0)+1;
  const result=previous
    ?await db.prepare('UPDATE quark_tv_auth SET revision=?,payload=? WHERE id=1 AND revision=?').bind(rev,payload,previous.rev).run()
    :await db.prepare('INSERT OR IGNORE INTO quark_tv_auth (id,revision,payload) VALUES (1,?,?)').bind(rev,payload).run();
  if(!result.success || Number(result.meta?.changes)!==1)throw Error('TV_STATE_CHANGED');
  return {rev,state};
}
