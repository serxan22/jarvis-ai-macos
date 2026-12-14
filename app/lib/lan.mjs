import { createServer } from 'node:https';
import { randomBytes,X509Certificate } from 'node:crypto';
import { networkInterfaces,tmpdir } from 'node:os';
import { mkdtemp,readFile,rm } from 'node:fs/promises';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { equal } from './security.mjs';

const legacyUI=`<!doctype html><html lang="az"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>JARVIS</title><style>
body{background:#070f1b;color:#ddf4fc;font:16px -apple-system,BlinkMacSystemFont,Arial;margin:0 auto;padding:24px;max-width:560px}h1{letter-spacing:.18em}
#orb{height:62px;width:62px;border-radius:50%;margin:20px auto;background:#0b5274;box-shadow:0 0 30px #46c4f7;
-webkit-animation:pulse 3s infinite;animation:pulse 3s infinite}@-webkit-keyframes pulse{50%{opacity:.45}}@keyframes pulse{50%{opacity:.45}}
button,input,select{padding:12px;margin:5px;background:#12253a;color:#eaf8ff;border:1px solid #38718c;border-radius:7px;font-size:16px}
pre{white-space:pre-wrap;overflow-wrap:break-word;color:#b5cede}label{display:block;margin-top:14px}#status{color:#7adeff}
</style><script src="/control.js" defer></script></head><body><h1>JARVIS</h1><div id="orb"></div><p id="status" aria-live="polite"></p>
<div><button data-action="start">Söhbət</button><button data-action="end">Gözləmə</button><button data-action="mute">Mikrofon</button></div>
<div><button data-action="previous">Əvvəlki</button><button data-action="toggle">Oynat / fasilə</button><button data-action="next">Növbəti</button></div>
<label>Musiqi səsi <input type="range" id="volume" min="0" max="100" value="45"></label>
<label>Cavab uzunluğu <select id="length"><option value="qısa">Qısa</option><option value="orta">Orta</option><option value="ətraflı">Ətraflı</option></select></label>
<h2>Söhbət</h2><pre id="history"></pre></body></html>`;
const legacyScript=`(function(){
  var csrf='',status=document.getElementById('status'),history=document.getElementById('history'),length=document.getElementById('length'),volume=document.getElementById('volume');
  function req(method,url,data,complete){
    var x=new XMLHttpRequest(); x.open(method,url,true);
    if(data){x.setRequestHeader('Content-Type','application/json'); x.setRequestHeader('X-Jarvis-CSRF',csrf);}
    x.onload=function(){try{var d=JSON.parse(x.responseText);if(x.status>=400){status.textContent=d.error||'Sorğu rədd edildi.';return;}complete(d);}catch(e){status.textContent='Bağlantı xətası';}};
    x.onerror=function(){status.textContent='Bağlantı kəsilib';};x.send(data?JSON.stringify(data):null);
  }
  function update(){req('GET','/state',null,function(s){
    csrf=s.csrf; status.textContent=s.name+' · '+s.state+' · '+(s.mic?'Mikrofon açıq':'Mikrofon bağlı')+(s.track?' · '+s.track:'');
    history.textContent=s.chat.map(function(x){return (x.kind==='user'?'Sən: ':'JARVIS: ')+x.body;}).join('\n\n');
    if(document.activeElement!==length)length.value=s.length;
    if(document.activeElement!==volume&&typeof s.volume==='number')volume.value=s.volume;
  });}
  function action(name,val){req('POST','/action',{name:name,value:val},update);}
  var buttons=document.querySelectorAll('button[data-action]');
  for(var i=0;i<buttons.length;i++)buttons[i].onclick=function(){action(this.getAttribute('data-action'));};
  length.onchange=function(){action('length',this.value);};
  volume.onchange=function(){action('volume',Number(this.value));};
  update();setInterval(update,3000);
})();`;
const privateIPv4=(x)=>/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)[\d.]+$/.test(x);
export function lanAddress(){
  return Object.values(networkInterfaces()).flat().find(x=>x.family==='IPv4'&&!x.internal&&privateIPv4(x.address))?.address;
}
export function authorized(req,host,password){
  return req.headers.host===host && equal(req.headers.authorization??'','Basic '+Buffer.from('jarvis:'+password).toString('base64'));
}
export class Lan {
  constructor(snapshot,action,address=lanAddress){this.snapshot=snapshot;this.action=action;this.address=address;this.server=null;this.starting=false;}
  async start(){
    if(this.info)return this.info;
    if(this.starting)throw new Error('Lokal panel açılır.');
    const host=this.address();
    if(!host)throw new Error('Şəxsi IPv4 Wi‑Fi ünvanı tapılmadı.');
    this.starting=true;
    const dir=await mkdtemp(join(tmpdir(),'jarvis-lan-')).catch(error=>{this.starting=false;throw error;});
    try{
      const key=join(dir,'key.pem'), cert=join(dir,'cert.pem'), config=join(dir,'tls.conf');
      const {writeFile}=await import('node:fs/promises');
      await writeFile(config,'[req]\nprompt=no\ndistinguished_name=dn\nx509_extensions=ext\n[dn]\nCN='+host+'\n[ext]\nsubjectAltName=IP:'+host+'\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n',{mode:0o600});
      await promisify(execFile)('/usr/bin/openssl',['req','-x509','-newkey','rsa:2048','-sha256','-nodes',
        '-days','1','-config',config,'-keyout',key,'-out',cert],{timeout:12000});
      const password=randomBytes(18).toString('base64url'), csrf=randomBytes(24).toString('base64url');
      const certificate=await readFile(cert), privateKey=await readFile(key);
      const server=this.server=createServer({key:privateKey,cert:certificate,minVersion:'TLSv1.2',requestTimeout:7000,headersTimeout:6000,maxHeaderSize:8192},
        (req,res)=>this.handle(req,res,password,csrf).catch(()=>{
          if(!res.headersSent)res.writeHead(400,{'Content-Type':'application/json'});
          if(!res.writableEnded)res.end(JSON.stringify({error:'Əməliyyat icra olunmadı.'}));
        }));
      server.maxConnections=12;
      await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,host,resolve);});
      server.on('error',()=>this.stop());
      return this.info={url:'https://'+host+':'+server.address().port,password,fingerprint:new X509Certificate(certificate).fingerprint256};
    }catch(error){this.stop();throw error;}
    finally{this.starting=false;await rm(dir,{recursive:true,force:true});}
  }
  async handle(req,res,password,csrf){
    const origin=this.info?.url;
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'");
    if(!origin || req.headers.host!==new URL(origin).host){res.writeHead(421).end();return;}
    if(!authorized(req,new URL(origin).host,password)){
      res.writeHead(401,{'WWW-Authenticate':'Basic realm="JARVIS LAN"'}).end('Giriş tələb olunur.');return;
    }
    const respond=(type,data)=>res.writeHead(200,{'Content-Type':type+'; charset=utf-8'}).end(data);
    if(req.method==='GET'){
      if(req.url==='/')return respond('text/html',legacyUI);
      if(req.url==='/control.js')return respond('application/javascript',legacyScript);
      if(req.url==='/state')return respond('application/json',JSON.stringify({...this.snapshot(),csrf}));
    }
    if(req.method==='POST' && req.url==='/action'){
      if(!equal(req.headers['x-jarvis-csrf']??'',csrf)||
        (req.headers.origin && req.headers.origin!==origin)||
        !String(req.headers['content-type']).startsWith('application/json')){res.writeHead(403).end();return;}
      let body='';
      for await(const chunk of req){
        body+=chunk.toString();
        if(body.length>1024){res.writeHead(413).end();return;}
      }
      const {name,value}=JSON.parse(body);
      await this.action(name,value);
      return respond('application/json','{"ok":true}');
    }
    res.writeHead(404).end();
  }
  stop(){this.server?.closeAllConnections();this.server?.close();this.server=null;this.info=null;}
}
