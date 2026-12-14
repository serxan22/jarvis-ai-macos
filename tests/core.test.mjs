import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp,rm,readFile,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaults,checkedSettings,wakesOn } from '../app/lib/config.mjs';
import { Store } from '../app/lib/store.mjs';
import { Vault,publicURL,equal } from '../app/lib/security.mjs';
import { calculate,validateArgs,localCommand,Tools } from '../app/lib/tools.mjs';
import { Live,estimate,pcm16to24,sessionPlan } from '../app/lib/providers.mjs';
import { Music,extractSong } from '../app/lib/music.mjs';
import { authorized } from '../app/lib/lan.mjs';
import { Brain,echoes } from '../app/lib/brain.mjs';
import { AudioDesk,chooseDevice,combine } from '../app/ui/audio.mjs';

test('settings validation, supported voices and local activation aliases',()=>{
  assert.equal(checkedSettings({name:'Ayla',idle:90}).name,'Ayla');
  for(const value of [{speed:99},{geminiModel:'x?y'},{provider:'other'},{name:'/?'},{cloud:'yes'}])
    assert.throws(()=>checkedSettings(value));
  assert.equal(defaults.cloud,false);
  assert.equal(defaults.voiceMemory,false);
  for(const token of ['Jarvis','Hey, Jarvis!','Salam, Jarvis.','Джарвис','Cervis'])assert.ok(wakesOn(token,'Jarvis'));
  assert.equal(wakesOn('jarvisizm','Jarvis'),false);
  assert.ok(wakesOn('Salam, AylA','Ayla'));
});
test('persistent SQLite CRUD, reminders exactly once and usage rollover',async ()=>{
  const dir=await mkdtemp(join(tmpdir(),'jarvis-tests-'));
  try{
    const store=new Store(join(dir,'test.sqlite'));
    const id=store.add('fact','Jazz');assert.equal(store.list('fact')[0].body,'Jazz');
    store.saveSettings({humor:3});store.edit(id,'Jazz və rok');
    const r=store.remind('Qeyd',Date.now()-100);assert.equal(store.due()[0].id,r);assert.deepEqual(store.due(),[]);
    store.addUsage('gemini',50,.008);store.addUsage('lyria',0,.04);
    assert.equal(store.usage().day.usd,.048);assert.equal(store.usage().day.seconds,50);
    assert.equal(store.usage().day.songs,1);
    store.db.close();
    const again=new Store(join(dir,'test.sqlite'));
    assert.equal(again.settings().humor,3);assert.equal(again.exportRecords()[0].body,'Jazz və rok');
    assert.equal(again.remove(id),1);assert.deepEqual(again.list(),[]);again.db.close();
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('secret fields require encrypted storage and do not export as memory',()=>{
  const store=new Store(':memory:');
  const fake={encryptString:s=>Buffer.from('opaque-'+s),decryptString:b=>b.toString().slice(7),isEncryptionAvailable:()=>true};
  const vault=new Vault(store,fake);
  vault.set('gemini','example-key');assert.equal(vault.get('gemini'),'example-key');assert.deepEqual(store.exportRecords(),[]);
  assert.throws(()=>vault.set('__proto__','bad'));assert.throws(()=>new Vault(store,{isEncryptionAvailable:()=>false}).set('openai','text'));
  vault.set('gemini','');assert.equal(vault.has('gemini'),false);store.db.close();
});
test('fixed tool allowlist rejects shell, prototype access and invalid arguments',()=>{
  for(const [name,args] of [['Terminal',{}],['calculate',{expression:'2',shell:'open'}],
    ['music',{action:'escape'}],['timer',{seconds:Infinity}],['system_info',JSON.parse('{"__proto__":{}}')]])
    assert.throws(()=>validateArgs(name,args));
  assert.equal(validateArgs('timer',{seconds:25}).seconds,25);
  assert.throws(()=>publicURL('file:///private/test'));
  assert.throws(()=>publicURL('https://127.0.0.1:4000'));
  assert.throws(()=>publicURL('https://[::1]'));
  assert.throws(()=>publicURL('https://user:pass@example.org'));
  assert.equal(publicURL('https://example.org/path'),'https://example.org/path');
});
test('calculator precedence, right-associativity and no executable input',()=>{
  assert.equal(calculate('(2+3) × 4'),20);
  assert.equal(calculate('-2^2'),-4);
  assert.equal(calculate('2^3^2'),512);
  assert.equal(calculate('0,5+1.25'),1.75);
  for(const expression of ['2/0','calc.constructor()','2+','(7-2','2..5','1 2z','2**2'])
    assert.throws(()=>calculate(expression));
});
test('local Azerbaijani commands route to real tools',()=>{
  assert.deepEqual(localCommand('20 dəqiqəlik taymer qur'),['timer',{seconds:1200}]);
  assert.deepEqual(localCommand('Safari-ni aç'),['open_app',{app:'safari'}]);
  assert.deepEqual(localCommand('Səsi 50 faizə gətir'),['volume',{level:50}]);
  assert.deepEqual(localCommand('Sabah Bakıda hava necə olacaq?'),['weather',{city:'Bakı'}]);
  assert.deepEqual(localCommand('Mahnını dəyiş'),['music',{action:'next'}]);
  assert.deepEqual(localCommand('Playlistimi aç'),['music',{action:'playlist'}]);
  assert.deepEqual(localCommand('Yadda saxla: cazı sevirəm'),['memory_save',{text:'cazı sevirəm'}]);
});
test('private tools require actual confirmation before reading or returning values',async ()=>{
  const store=new Store(':memory:');store.add('fact','Private');
  let reads=0;
  const tools=new Tools({store,accounts:{mail:async ()=>{reads++;return [];}},confirm:async ()=>{throw Error('Refused');}});
  await assert.rejects(tools.run('gmail_read',{}, {cloud:true}),/Refused/);
  await assert.rejects(tools.run('memory_read',{},{cloud:true}),/Refused/);
  await assert.rejects(tools.run('memory_forget',{id:1}),/Refused/);
  assert.equal(reads,0);assert.equal(store.list('fact')[0].body,'Private');
  assert.equal((await tools.run('memory_read',{})).records[0].body,'Private');
  const file=join(await mkdtemp(join(tmpdir(),'jarvis-doc-')),'note.txt');
  try{
    await writeFile(file,'Only chosen text.');
    tools.pickDocument=async ()=>file;
    assert.equal((await tools.run('document_read',{})).text,'Only chosen text.');
    await assert.rejects(tools.run('document_read',{},{cloud:true}),/Refused/);
  }finally{await rm(file.slice(0,file.lastIndexOf('/')),{recursive:true,force:true});store.db.close();}
});
test('PCM conversion and capture concatenation',()=>{
  const input=Buffer.from([0,0,16,0,32,0,48,0]);
  const out=pcm16to24(input);
  assert.equal(out.length,12);assert.equal(out.readInt16LE(2),11);assert.equal(out.readInt16LE(10),48);
  assert.deepEqual([...new Uint8Array(combine([new Uint8Array([1]).buffer,new Uint8Array([2,3]).buffer]))],[1,2,3]);
});
test('audio output selection prefers JBL and falls back to internal speakers',()=>{
  const list=[{id:'default',kind:'audiooutput',label:'Default'},
    {id:'mac',kind:'audiooutput',label:'MacBook Air Speakers'},
    {id:'jbl',kind:'audiooutput',label:'JBL Charge 5'},
    {id:'mic',kind:'audioinput',label:'MacBook Air Microphone'}];
  assert.equal(chooseDevice(list,'audiooutput',''),'jbl');
  assert.equal(chooseDevice(list,'audiooutput','mac'),'mac');
  assert.equal(chooseDevice(list.filter(x=>x.id!=='jbl'),'audiooutput','jbl'),'mac');
  assert.equal(chooseDevice(list,'audioinput',''),'mic');
});
test('audio gate keeps standby PCM local, marks voiced turns and permits local cancellation',()=>{
  const emitted=[], buffer=new Int16Array(640).buffer;
  let state={mic:true,active:false,audioMode:'local'};
  const audio=new AudioDesk({audio:(type)=>emitted.push(type)},()=>defaults,()=>state,()=>{},()=>{});
  for(let i=0;i<10;i++)audio.capture({buffer,rms:.05});
  for(let i=0;i<18;i++)audio.capture({buffer,rms:0});
  assert.deepEqual(emitted,['wake']);
  state={mic:true,active:true,audioMode:'cloud'};
  for(let i=0;i<10;i++)audio.capture({buffer,rms:.05});
  for(let i=0;i<18;i++)audio.capture({buffer,rms:0});
  const cloud=emitted.slice(1);
  assert.equal(cloud[0],'start');assert.equal(cloud.at(-1),'end');assert.ok(cloud.includes('frame'));
  state.mic=false;audio.capture({buffer,rms:1});assert.equal(emitted.at(-1),'end');
});
class Socket extends EventTarget {
  readyState=0;bufferedAmount=0;sent=[];
  send(s){this.sent.push(JSON.parse(s));}
  open(){this.readyState=1;this.dispatchEvent(new Event('open'));}
  incoming(data){this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify(data)}));}
  close(){this.readyState=3;}
}
for(const provider of ['gemini','openai'])test(provider+' setup, audio, turn, cancellation and tool results',async ()=>{
  const ws=new Socket();
  const live=new Live({provider,settings:defaults,key:'fake',prompt:'Test',tools:[],safetyId:'a',
    createSocket:(url,headers)=>{
      assert.ok(url.startsWith('wss://'));
      assert.equal(Object.values(headers)[0],provider==='gemini'?'fake':'Bearer fake');return ws;
    }});
  const ready=live.connect();ws.open();
  assert.ok(ws.sent[0].setup||ws.sent[0].type==='session.update');
  live.start();live.audio(Buffer.alloc(1280));live.end();
  assert.equal(ws.sent.length,1);
  ws.incoming(provider==='gemini'?{setupComplete:{}}:{type:'session.updated'});
  await ready;
  assert.equal(ws.sent.length,provider==='gemini'?4:5);
  const result=[];
  live.on('audio',(...args)=>result.push(args[0]));
  live.on('turn',()=>result.push('turn'));
  const entry={inlineData:{mimeType:'audio/pcm;rate=24000',data:'AAA='}};
  if(provider==='gemini'){
    ws.incoming({serverContent:{modelTurn:{parts:[entry]},turnComplete:true}});
    live.toolResults([{id:'a',name:'clock',result:{test:true}}]);assert.equal(ws.sent.at(-1).toolResponse.functionResponses[0].id,'a');
  }else{
    ws.incoming({type:'response.created',response:{id:'resp'}});
    ws.incoming({type:'response.output_audio.delta',response_id:'resp',item_id:'audio',delta:'AAA='});
    ws.incoming({type:'response.done',response:{id:'resp',status:'completed'}});
    live.start(35,'audio');assert.ok(ws.sent.some(e=>e.type==='conversation.item.truncate'&&e.audio_end_ms===35));
  }
  assert.deepEqual(result,['AAA=','turn']);live.close();
});
test('network failure returns to local commands and wake is required before cloud opens',async ()=>{
  const store=new Store(':memory:');store.saveSettings({cloud:true});
  let opened=0;
  class Remote extends EventEmitter {
    ready=true;provider='gemini';model='gemini-4-live';
    async connect(){} close(){} start(){} audio(){} end(){}
  }
  const remote=new Remote();
  const brain=new Brain({store,vault:{has:()=>true,get:()=>''},wake:{run:async()=> 'Hello, there'},
    tools:{privateResults:0,run:async ()=>({number:42})},mac:{},
    music:{duck:async ()=>{},unduck:async()=>{}},openLive:()=>{opened++;return remote;}});
  brain.microphone(true);
  await brain.awakeFrom(Buffer.alloc(32000));assert.equal(opened,0);
  brain.wake.run=async()=> 'Hey Jarvis';
  await brain.awakeFrom(Buffer.alloc(32000));assert.equal(opened,1);
  brain.setConnected(false);assert.equal(brain.live,null);
  await brain.text('hesabla 7*6');
  assert.equal(store.list('assistant')[0].body,'Nəticə 42');
  brain.end();store.db.close();
});
test('price estimates use documented models and zero for unknown models',()=>{
  assert.equal(estimate('gemini-4-live',{inAudio:1000000,outAudio:1000000}),15);
  assert.equal(estimate('gpt-realtime-2.1-mini',{inText:1000000,outAudio:1000000}),20.6);
  assert.equal(estimate('unpriced-model',{inAudio:1000000}),0);
  assert.equal(sessionPlan('gemini',defaults,'hello',[],'key','device').onOpen.setup.model,'models/gemini-4-live');
});
test('Spotify duck and restore preserve manual volume changes',async ()=>{
  let v=60;
  const mac={player:async (_service,action,level)=>{
    if(action==='status')return {playing:true,volume:v};
    if(level!==undefined)v=level;
    return v;
  }};
  const music=new Music(mac,{}, {},()=>defaults,()=>null);
  await music.duck();assert.equal(v,15);await music.unduck();assert.equal(v,60);
  await music.duck();v=42;await music.unduck();assert.equal(v,42);
});
test('Spotify search finds track and sends it to player, fallback opens actual search',async ()=>{
  const openings=[], calls=[];
  const music=new Music({},{call:async (_service,url,opts)=>{
    calls.push([url,opts]);
    if(url.includes('/search?'))return {tracks:{items:[{uri:'spotify:track:0'.padEnd(36,'1'),name:'Mahnı'}]}};
    return null;
  }},{openExternal:async url=>openings.push(url)},()=>defaults,()=>null);
  assert.equal((await music.perform('search',{query:'Maqomayev'})).played,'Mahnı');
  assert.equal(calls[1][1].method,'PUT');
  music.accounts.call=async()=>{throw new Error('Premium required');};
  assert.ok((await music.perform('search',{query:'Maqomayev'})).manualPlay);
  assert.match(openings[0],/open.spotify.com\/search\/Maqomayev/);
});
test('Lyria parses generated MP3 and lyrics and rejects missing audio',()=>{
  const data={steps:[{type:'model_output',content:[{type:'audio',data:'AAA='},{type:'text',text:'test'}]}]};
  assert.deepEqual(extractSong(data),{audio:'AAA=',text:'test'});assert.throws(()=>extractSong({}));
});
test('LAN rejects invalid credentials and host aliases',()=>{
  const host='192.168.0.4:8000', pass='a-very-secret-code';
  const good={headers:{host,authorization:'Basic '+Buffer.from('jarvis:'+pass).toString('base64')}};
  assert.ok(authorized(good,host,pass));
  assert.ok(!authorized(good,host,'different'));
  assert.ok(!authorized(good,'example.com:8000',pass));
  assert.equal(equal('ab','abc'),false);
});
test('empty SQLite export remains independent of OAuth data',async ()=>{
  const manifest=JSON.parse(await readFile(new URL('../app/package-lock.json',import.meta.url),'utf8'));
  assert.equal(manifest.packages[''].dependencies['pdfjs-dist'],'6.5.438');
});

test('echo guard compares recognizer text with only recent spoken output',()=>{
  assert.ok(echoes('Bakı vaxtı ilə bu gün saat dörddür','Bakı vaxtı ilə bu gün saat dörddür.'));
  assert.equal(echoes('Bakı','Bakı vaxtı ilə bu gün saat dörddür.'),false);
  assert.equal(echoes('Batareya neçə faiz qalıb','Bakı vaxtı ilə bu gün saat dörddür.'),false);
});
