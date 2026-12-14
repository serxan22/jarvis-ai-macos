import test from 'node:test';
import assert from 'node:assert/strict';
import { request as httpsRequest } from 'node:https';
import { mkdtemp,writeFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../app/lib/store.mjs';
import { Tools } from '../app/lib/tools.mjs';
import { Lan } from '../app/lib/lan.mjs';

function tinyPdf(text){
  const words='BT /F1 16 Tf 32 100 Td ('+text+') Tj ET\n';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 150] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    '<< /Length '+words.length+' >>\nstream\n'+words+'endstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let pdf='%PDF-1.4\n';
  const offsets=objects.map((item,i)=>{
    const offset=pdf.length;
    pdf+=(i+1)+' 0 obj\n'+item+'\nendobj\n';
    return offset;
  });
  const xref=pdf.length;
  pdf+='xref\n0 6\n0000000000 65535 f \n'+offsets.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('');
  return pdf+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
}
test('text from a selected real PDF is extracted through PDF.js',async ()=>{
  const folder=await mkdtemp(join(tmpdir(),'jarvis-pdf-'));
  const db=new Store(':memory:');
  try{
    const file=join(folder,'doc.pdf');
    await writeFile(file,tinyPdf('JARVIS PDF test'));
    const tools=new Tools({store:db,pickDocument:async ()=>file});
    const result=await tools.run('document_read',{});
    assert.equal(result.name,'doc.pdf');assert.match(result.text,/JARVIS PDF test/);
  }finally{db.db.close();await rm(folder,{recursive:true,force:true});}
});
test('LAN HTTPS serves only authenticated requests and rejects missing CSRF',async ()=>{
  const changes=[];
  const lan=new Lan(()=>({name:'Jarvis'}),async (name,value)=>changes.push([name,value]),()=> '127.0.0.1');
  try{
    const {url,password,fingerprint}=await lan.start();
    assert.match(fingerprint,/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    const auth='Basic '+Buffer.from('jarvis:'+password).toString('base64');
    const get=(path,{headers={},method='GET',body}={})=>new Promise((resolve,reject)=>{
      // The test pins the exact certificate created by the server in this process.
      const req=httpsRequest(url+path,{method,headers,rejectUnauthorized:false,agent:false},res=>{
        if(res.socket.getPeerCertificate().fingerprint256!==fingerprint){reject(Error('Unexpected TLS certificate'));return;}
        let data='';res.setEncoding('utf8');res.on('data',x=>data+=x);res.on('end',()=>resolve({status:res.statusCode,data}));
      });
      req.on('error',reject);req.end(body);
    });
    assert.equal((await get('/state')).status,401);
    const headers={Authorization:auth};
    const state=JSON.parse((await get('/state',{headers})).data);
    assert.equal(state.name,'Jarvis');
    assert.match((await get('/',{headers})).data,/control\.js/);
    const body=JSON.stringify({name:'mute',value:true});
    assert.equal((await get('/action',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body})).status,403);
    assert.equal((await get('/action',{method:'POST',headers:{...headers,'Content-Type':'application/json',
      'X-Jarvis-CSRF':state.csrf},body})).status,200);
    assert.deepEqual(changes,[['mute',true]]);
  }finally{lan.stop();}
});
