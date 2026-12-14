import { lstat,readdir,stat,realpath,mkdir,link,unlink,rename,rmdir,readFile,writeFile,mkdtemp,rm,copyFile,statfs } from 'node:fs/promises';
import { createWriteStream,constants } from 'node:fs';
import { homedir,tmpdir } from 'node:os';
import { join,dirname,basename,extname,relative,resolve,sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { lookup } from 'node:dns/promises';
import { request as https } from 'node:https';
import { isIP } from 'node:net';
import { promisify } from 'node:util';
import yauzl from 'yauzl';
import yazl from 'yazl';
import { macRun } from './native-runner.mjs';
import { publicURL } from './security.mjs';

const folders=['Desktop','Downloads','Documents'];
const check=signal=>{if(signal?.aborted)throw Error('Əməliyyat dayandırıldı.');};
const normalize=s=>s.normalize('NFC').toLocaleLowerCase('az');
const validName=s=>typeof s==='string'&&s.length<=180&&s.length>0&&!/[\x00-\x1f\\/:]/u.test(s)&&!s.startsWith('.')&&s.trim()===s;
const splitRef=ref=>{
  if(typeof ref!=='string'||ref.length>500||ref.includes('\\'))throw Error('Fayl ünvanı düzgün deyil.');
  const [folder,...names]=ref.split('/');
  if(!folders.includes(folder)||names.some(x=>!validName(x))||names[0]?.toLowerCase().startsWith('jarvisai'))
    throw Error('Yalnız Desktop, Downloads və Documents qovluqlarından istifadə et.');
  return [folder,names];
};
const absoluteLimit=128*1024*1024;
export function zipEntry(entry){
  const p=entry.fileName;
  const parts=p.replace(/\/$/,'').split('/');
  const mode=(entry.externalFileAttributes>>>16)&0o170000;
  if(parts.length>20||parts.some(part=>!validName(part))||![0,0o100000,0o040000].includes(mode)||
    !Number.isSafeInteger(entry.uncompressedSize)||entry.uncompressedSize>absoluteLimit)
    throw Error('ZIP-də qorunan, riskli və ya çox böyük fayl var.');
  return {parts,dir:p.endsWith('/')};
}
export function publiclyRoutable(ip){
  if(isIP(ip)===4){
    const [a,b,c]=ip.split('.').map(Number);
    return a>0&&a<224&&a!==10&&a!==127&&!(a===169&&b===254)&&
      !(a===172&&b>=16&&b<=31)&&!(a===192&&[0,168].includes(b))&&
      !(a===100&&b>=64&&b<=127)&&!(a===198&&[18,19,51].includes(b))&&
      !(a===203&&b===0&&c===113);
  }
  return isIP(ip)===6&&/^[23]/i.test(ip)&&!/^2001:db8:|^2001::|^2002:/i.test(ip);
}
async function pdfFromUrl(input,output,signal,hops=0){
  check(signal);
  if(hops>3)throw Error('PDF keçidlərinin sayı çoxdur.');
  const url=new URL(publicURL(input));
  const addresses=await lookup(url.hostname,{all:true,verbatim:true});
  if(!addresses.length||addresses.some(row=>!publiclyRoutable(row.address)))throw Error('PDF yalnız ictimai HTTPS ünvanından endirilir.');
  const selected=addresses[0];
  const res=await new Promise((resolve,reject)=>{
    const req=https(url,{signal,agent:false,timeout:15000,headers:{Accept:'application/pdf'},
      lookup:(_host,options,done)=>options.all?done(null,[selected]):done(null,selected.address,selected.family)},resolve);
    req.on('timeout',()=>req.destroy(Error('PDF endirmə vaxtı bitdi.')));
    req.on('error',reject);req.end();
  });
  if([301,302,303,307,308].includes(res.statusCode)&&res.headers.location){
    res.resume();return pdfFromUrl(new URL(res.headers.location,url).href,output,signal,hops+1);
  }
  if(res.statusCode!==200 || Number(res.headers['content-length']??0)>30*1024*1024){res.destroy();throw Error('PDF endirilmədi və ya 30 MB həddini aşır.');}
  let bytes=0,head=Buffer.alloc(0);
  const inspect=new Transform({transform(chunk,_enc,callback){
    bytes+=chunk.length;
    if(bytes>30*1024*1024){callback(Error('PDF 30 MB həddini aşır.'));return;}
    if(head.length<5)head=Buffer.concat([head,chunk.subarray(0,5-head.length)]);
    if(head.length>=5&&!head.equals(Buffer.from('%PDF-'))){callback(Error('Ünvan birbaşa PDF faylı qaytarmadı.'));return;}
    callback(null,chunk);
  }});
  await pipeline(res,inspect,createWriteStream(output,{flags:'wx',mode:0o600}),{signal});
  if(head.length!==5)throw Error('PDF faylı boşdur.');
  return bytes;
}
async function extractZip(archive,target,signal){
  const zip=await promisify(yauzl.open)(archive,{lazyEntries:true,validateEntrySizes:true,strictFileNames:true});
  try{
    let size=0,count=0;
    const used=new Set();
    await new Promise((done,fail)=>{
      const end=error=>{signal?.removeEventListener('abort',abort);if(error)fail(error);else done();};
      const abort=()=>end(Error('Əməliyyat dayandırıldı.'));
      zip.on('error',end);zip.on('end',()=>end());
      signal?.addEventListener('abort',abort,{once:true});
      zip.on('entry',async entry=>{
        try{
          check(signal);
          const {parts,dir}=zipEntry(entry), key=parts.join('/').normalize('NFKC').toLowerCase();
          if(used.has(key)||++count>2000||(size+=entry.uncompressedSize)>absoluteLimit)throw Error('ZIP limitdən böyükdür və ya yol təkrarlanır.');
          used.add(key);
          const dest=join(target,...parts);
          if(dir)await mkdir(dest,{recursive:true,mode:0o700});
          else{
            await mkdir(dirname(dest),{recursive:true,mode:0o700});
            const source=await new Promise((ok,err)=>zip.openReadStream(entry,(e,s)=>e?err(e):ok(s)));
            await pipeline(source,createWriteStream(dest,{flags:'wx',mode:0o600}),{signal});
          }
          zip.readEntry();
        }catch(e){end(e);}
      });
      zip.readEntry();
    });
    return count;
  }finally{zip.close();}
}
export class Files{
  constructor({home=homedir(),confirm,extractDocument,openPath,trashItem}){
    Object.assign(this,{home,confirm,extractDocument,openPath,trashItem});
  }
  async path(ref,{missing=false}={}){
    const [folder,names]=splitRef(ref);
    const root=join(this.home,folder);
    if((await lstat(root)).isSymbolicLink())throw Error('Kök qovluq simvolik keçiddir.');
    const actual=await realpath(root);
    const dest=join(actual,...names);
    for(let i=1;i<=names.length;i++){
      const file=join(actual,...names.slice(0,i));
      const item=await lstat(file).catch(e=>{if(e.code==='ENOENT'&&missing&&i===names.length)return null;throw e;});
      if(item?.isSymbolicLink()||item&&i<names.length&&!item.isDirectory())throw Error('Bu fayl yolu qorunur.');
    }
    if(relative(actual,dest).split(sep).includes('..'))throw Error('Qovluq sərhədi aşıldı.');
    return dest;
  }
  async scan(folder,{query='',extension='',largest=false,sort='date',limit=20,signal}={}){
    const root=await this.path(folder);
    const rows=[];
    const todo=[{dir:root,depth:0}];
    let pending=4500;
    while(todo.length&&pending>0){
      check(signal);
      const {dir,depth}=todo.shift();
      for(const it of await readdir(dir,{withFileTypes:true}).catch(error=>{if(depth===0)throw error;return [];})){
        if(--pending<0)break;
        if(!validName(it.name)||/^(jarvisai|node_modules|library)$/i.test(it.name))continue;
        const path=join(dir,it.name);
        if(it.isDirectory()&&depth<3){todo.push({dir:path,depth:depth+1});continue;}
        if(!it.isFile()||extension&&extname(it.name).toLowerCase()!==extension||!normalize(it.name).includes(normalize(query)))continue;
        const s=await lstat(path).catch(()=>null);
        if(!s?.isFile())continue;
        rows.push({ref:folder+'/'+relative(root,path).split(sep).join('/'),bytes:s.size,modified:s.mtime.toISOString()});
      }
    }
    rows.sort((a,b)=>largest?b.bytes-a.bytes:sort==='type'?extname(a.ref).localeCompare(extname(b.ref))||a.ref.localeCompare(b.ref):
      b.modified.localeCompare(a.modified)||a.ref.localeCompare(b.ref));
    return {rows:rows.slice(0,limit),bounded:pending<=0};
  }
  async free(){
    const value=await statfs(this.home);
    return {freeGB:Math.round(value.bavail*value.bsize/1e8)/10,totalGB:Math.round(value.blocks*value.bsize/1e8)/10};
  }
  async open(ref,signal){
    const path=await this.path(ref);
    const item=await lstat(path);
    if(!await this.allowedOpen(path,item))throw Error('Bu fayl növü avtomatik açıla bilməz.');
    check(signal);
    const error=await this.openPath(path);
    if(error)throw Error('Fayl açıla bilmədi.');
    return {opened:ref};
  }
  async allowedOpen(path,item){
    if(item.isDirectory())return !path.endsWith('.app')&&!path.endsWith('.pkg');
    return item.isFile()&&['.pdf','.txt','.md','.docx','.xlsx','.pptx','.pages','.numbers','.key','.jpg','.jpeg','.png','.heic','.mp3','.mp4','.csv'].includes(extname(path).toLowerCase());
  }
  async read(ref,signal){
    const path=await this.path(ref);
    const info=await lstat(path);
    if(!info.isFile()||info.size>10*1024*1024)throw Error('10 MB-dan kiçik sənəd seç.');
    if(extname(path).toLowerCase()==='.docx'){
      const text=await macRun('/usr/bin/textutil',['-convert','txt','-stdout',path],{signal});
      return {ref,text:text.slice(0,12000)};
    }
    return {ref,text:await this.extractDocument(path)};
  }
  async createFolder(ref,signal){
    if(!splitRef(ref)[1].length)throw Error('Yeni qovluğun adını ver.');
    const dest=await this.path(ref,{missing:true});
    check(signal);
    await mkdir(dest,{mode:0o700});
    return {created:ref,verified:(await lstat(dest)).isDirectory()};
  }
  async newDocument(ref,text,signal){
    if(!/\.(txt|md|docx)$/i.test(ref)||!splitRef(ref)[1].length)throw Error('Sənəd .docx, .txt və ya .md olmalıdır.');
    if(typeof text!=='string'||!text.trim()||text.length>20000)throw Error('Sənəd mətni boşdur və ya limitdən böyükdür.');
    check(signal);
    const dest=await this.path(ref,{missing:true});
    if(!/\.docx$/i.test(ref)){
      check(signal);
      await writeFile(dest,text,{mode:0o600,flag:'wx'});
      return {created:ref,verified:await readFile(dest,'utf8')===text};
    }
    const stage=await mkdtemp(join(tmpdir(),'jarvis-docx-'));
    try{
      const txt=join(stage,'body.txt'),out=join(stage,'body.docx');
      await writeFile(txt,text,{mode:0o600});
      await macRun('/usr/bin/textutil',['-convert','docx','-format','txt','-inputencoding','UTF-8','-output',out,txt],{signal});
      if(!(await stat(out)).size)throw Error('Word faylı yaradılmadı.');
      check(signal);
      await copyFile(out,dest,constants.COPYFILE_EXCL);
      return {created:ref,verified:(await stat(dest)).size===(await stat(out)).size};
    }finally{await rm(stage,{recursive:true,force:true});}
  }
  async relocate(from,to,{move,signal}){
    if(!splitRef(from)[1].length||!splitRef(to)[1].length)throw Error('Fayl adlarını göstər.');
    const source=await this.path(from), dest=await this.path(to,{missing:true});
    const item=await lstat(source);
    if(!item.isFile())throw Error('Bu əməliyyat bir adi fayl üçündür.');
    if(extname(source).toLowerCase()!==extname(dest).toLowerCase())throw Error('Köçürmədə fayl uzantısını dəyişmə.');
    if(move)await this.confirm('Bir faylı köçür və ya adını dəyiş',from+' → '+to,signal);
    check(signal);
    const fresh=await lstat(source);
    if(fresh.ino!==item.ino||fresh.dev!==item.dev||fresh.mtimeMs!==item.mtimeMs)throw Error('Mənbə faylı dəyişib.');
    if(!move){await copyFile(source,dest,constants.COPYFILE_EXCL);return {copied:to,verified:(await stat(dest)).size===item.size};}
    let created=false,removed=false;
    try{
      await link(source,dest);
      created=true;
      check(signal);
      await unlink(source);removed=true;
      return {moved:to,verified:(await stat(dest)).ino===item.ino};
    }catch(e){
      if(created&&!removed)await unlink(dest).catch(()=>{});
      if(e.code==='EXDEV')throw Error('Fərqli diskə əvvəl kopyala.');
      throw e;
    }
  }
  async trash(ref,signal){
    if(!splitRef(ref)[1].length)throw Error('Bir adi faylı seç.');
    const path=await this.path(ref), old=await lstat(path);
    if(!old.isFile()||typeof this.trashItem!=='function')throw Error('Səbət əməliyyatı bu obyekt üçün mümkün deyil.');
    await this.confirm('Bu faylı Səbətə at',ref,signal);
    check(signal);
    const fresh=await lstat(path);
    if(fresh.ino!==old.ino||fresh.dev!==old.dev||fresh.mtimeMs!==old.mtimeMs)throw Error('Seçilmiş fayl dəyişib.');
    await this.trashItem(path);
    const still=await lstat(path).then(()=>true,e=>{if(e.code==='ENOENT')return false;throw e;});
    return {trashed:ref,verified:!still};
  }
  async download(url,name,signal){
    const output='Downloads/'+name;
    if(!validName(name)||!/\.pdf$/i.test(name))throw Error('PDF üçün uyğun fayl adı ver.');
    const dest=await this.path(output,{missing:true});
    const stage=await mkdtemp(join(tmpdir(),'jarvis-pdf-'));
    try{
      const temp=join(stage,basename(dest));
      const bytes=await pdfFromUrl(url,temp,AbortSignal.any([AbortSignal.timeout(45000),...(signal?[signal]:[])]));
      check(signal);
      await copyFile(temp,dest,constants.COPYFILE_EXCL);
      return {downloaded:output,bytes,verified:(await stat(dest)).size===bytes};
    }finally{await rm(stage,{recursive:true,force:true});}
  }
  async zip(ref,refs,signal){
    if(!/\.zip$/i.test(ref)||!Array.isArray(refs)||refs.length<1||refs.length>30)throw Error('ZIP üçün 1–30 fayl seç.');
    const dest=await this.path(ref,{missing:true});
    const archive=new yazl.ZipFile();
    const names=new Set();
    let total=0;
    const selected=[];
    for(const label of refs){
      check(signal);
      const file=await this.path(label),s=await lstat(file),name=basename(file);
      if(!s.isFile()||!validName(name)||names.has(normalize(name))||(total+=s.size)>absoluteLimit)throw Error('Arxivdə təkrarlanan ad və ya böyük fayl var.');
      selected.push({file,name});names.add(normalize(name));
    }
    const stage=await mkdtemp(join(tmpdir(),'jarvis-zip-')), temp=join(stage,'bundle.zip');
    try{
      archive.on('error',e=>archive.outputStream.destroy(e));
      const writing=pipeline(archive.outputStream,createWriteStream(temp,{flags:'wx',mode:0o600}),{signal});
      for(const x of selected)archive.addFile(x.file,x.name);
      archive.end();
      await writing;
      check(signal);await copyFile(temp,dest,constants.COPYFILE_EXCL);
      return {created:ref,entries:names.size,verified:(await stat(dest)).size>0};
    }finally{await rm(stage,{recursive:true,force:true});}
  }
  async unzip(ref,output,signal){
    if(!/\.zip$/i.test(ref)||!splitRef(output)[1].length)throw Error('ZIP və ayrıca çıxarış qovluğunu göstər.');
    const source=await this.path(ref),dest=await this.path(output,{missing:true});
    const stage=await mkdtemp(join(dirname(dest),'.jarvis-extract-'));
    let ownDirectory;
    try{
      const entries=await extractZip(source,stage,signal);
      check(signal);
      await mkdir(dest,{mode:0o700});
      ownDirectory=await lstat(dest);
      await rename(stage,dest);
      return {created:output,entries,verified:true};
    }catch(e){
      if(ownDirectory){
        const current=await lstat(dest).catch(()=>null);
        if(current?.ino===ownDirectory.ino)await rmdir(dest).catch(()=>{});
      }
      throw e;
    }finally{await rm(stage,{recursive:true,force:true});}
  }
}
