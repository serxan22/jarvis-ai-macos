import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
export const secretNames=new Set(['gemini','openai','youtube','spotifyId','googleId','googleSecret','spotifyToken','googleToken']);
export class Vault {
  constructor(store, safeStorage) { this.store=store; this.crypto=safeStorage; }
  get(name) {
    if(!secretNames.has(name)) throw new Error('Naməlum açar.');
    const encoded=this.store.get('encrypted.'+name);
    if(!encoded) return '';
    try { return this.crypto.decryptString(Buffer.from(encoded,'base64')); }
    catch { throw new Error('Keychain məlumatı oxuna bilmədi. Açarı yenidən daxil et.'); }
  }
  set(name, value) {
    if(!secretNames.has(name) || typeof value!=='string' || value.length>20000) throw new Error('Açar yanlışdır.');
    if(!value){this.store.set('encrypted.'+name,null);return;}
    if(!this.crypto.isEncryptionAvailable() || this.crypto.getSelectedStorageBackend?.()==='basic_text')
      throw new Error('Keychain əlçatan deyil.');
    this.store.set('encrypted.'+name,this.crypto.encryptString(value.trim()).toString('base64'));
  }
  has(name){return !!this.store.get('encrypted.'+name);}
}
export function equal(a,b){
  const one=Buffer.from(String(a)); const two=Buffer.from(String(b));
  return one.length===two.length && timingSafeEqual(one,two);
}
export function publicURL(input) {
  const url=new URL(input);
  const host=url.hostname.replace(/\.$/,'');
  if(url.protocol!=='https:' || url.port || url.username || url.password || isIP(host.replace(/^\[|\]$/g,'')) ||
    !host.includes('.') || /(?:^|\.)(?:local|localhost|internal|test|lan)$/.test(host)) throw new Error('Yalnız açıq HTTPS ünvanı qəbul olunur.');
  return url.href;
}
export async function request(url,options={},ms=15000){
  const signals=[AbortSignal.timeout(ms)];
  if(options.signal) signals.push(options.signal);
  const response=await fetch(url,{...options,signal:AbortSignal.any(signals),redirect:'error'});
  if(!response.ok) {
    const error=new Error('Xidmət sorğunu qəbul etmədi (HTTP '+response.status+').');
    error.status=response.status;throw error;
  }
  return response.status===204?null:response.json();
}
