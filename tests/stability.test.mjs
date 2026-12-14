import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import { mkdtemp,mkdir,symlink,writeFile,rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Live } from '../app/lib/providers.mjs';
import { defaults } from '../app/lib/config.mjs';
import { Brain,mergeTranscript } from '../app/lib/brain.mjs';
import { Store } from '../app/lib/store.mjs';
import { DebugLog,ToolGuard,operationKey } from '../app/lib/stability.mjs';
import { PCMQueue,decodePCM,EchoGate } from '../app/ui/pcm-queue.mjs';
import { Apps,identityFor } from '../app/lib/apps.mjs';
import { macFailure } from '../app/lib/native-runner.mjs';
import { Music } from '../app/lib/music.mjs';
import { Browser,YouTube } from '../app/lib/browser.mjs';
import { declarations,validateArgs } from '../app/lib/tools.mjs';
import { sessionPlan } from '../app/lib/providers.mjs';

const pcm=(ms=40)=>Buffer.alloc(Math.round(24000*ms/1000)*2,1).toString('base64');
const packet=(id,seq,ms)=>({id,seq,rate:24000,data:pcm(ms),item:'track'});
const condition=async fn=>{
  for(let i=0;i<100;i++){const value=fn();if(value)return value;await wait(12);}
  throw Error('Condition not reached');
};
// A local RFC 6455 mock. The application still uses Node's real WebSocket client.
async function mockPeer(){
  const connections=[],received=[],sockets=new Set();
  const server=createServer();
  server.on('upgrade',(request,socket)=>{
    sockets.add(socket);
    socket.once('close',()=>sockets.delete(socket));
    const key=createHash('sha1').update(request.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+key+'\r\n\r\n');
    const messages=[];let bytes=Buffer.alloc(0);
    const peer={messages,send(message){
      const data=Buffer.from(JSON.stringify(message)), len=data.length;
      const header=len<126?Buffer.from([129,len]):Buffer.from([129,126,len>>8,len&255]);
      socket.write(Buffer.concat([header,data]));
    },disconnect(){socket.destroy();}};
    connections.push(peer);
    socket.on('error',()=>{});
    socket.on('data',chunk=>{
      bytes=Buffer.concat([bytes,chunk]);
      while(bytes.length>=2){
        let len=bytes[1]&127, cursor=2;
        if(len===126){if(bytes.length<4)return;len=bytes.readUInt16BE(2);cursor=4;}
        if(len===127){if(bytes.length<10)return;len=Number(bytes.readBigUInt64BE(2));cursor=10;}
        const masked=Boolean(bytes[1]&128), code=bytes[0]&15, start=cursor+(masked?4:0);
        if(bytes.length<start+len)return;
        const data=Buffer.from(bytes.subarray(start,start+len));
        if(masked)for(let i=0;i<len;i++)data[i]^=bytes[cursor+i%4];
        bytes=bytes.subarray(start+len);
        if(code===8){socket.end(Buffer.from([136,2,3,232]));return;}
        if(code!==1)continue;
        const message=JSON.parse(data.toString());messages.push(message);received.push(message);
        if(message.setup)peer.send({setupComplete:{}});
      }
    });
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  return {connections,received,url:'ws://127.0.0.1:'+server.address().port,close(){
    for(const socket of sockets)socket.destroy();
    return new Promise(resolve=>server.close(resolve));
  }};
}

test('real WebSocket reconnect, interrupted audio, exact duplicate event and late playback acknowledgment',
  {timeout:8000},async ()=>{
    const peer=await mockPeer(), store=new Store(':memory:');
    store.saveSettings({cloud:true});
    const messages=[],stream=[],finished=[],transport=[];
    const brain=new Brain({store,vault:{has:()=>true,get:()=> 'synthetic'},music:{duck:async()=>{},unduck:async()=>{}},
      wake:{stop(){}},tools:{},mac:{},openLive:settings=>{
        const live=new Live({provider:'gemini',settings,key:'synthetic',tools:[],prompt:'test',createSocket:()=>new WebSocket(peer.url)});
        transport.push(live);return live;
      }});
    brain.on('message',m=>messages.push(m));
    brain.on('audio',data=>stream.push(data));brain.on('audioEnd',data=>finished.push(data));
    try{
      await brain.text('first');
      const first=await condition(()=>peer.connections[0]?.messages.some(x=>x.clientContent)&&peer.connections[0]);
      const audio={serverContent:{modelTurn:{parts:[{inlineData:{mimeType:'audio/pcm;rate=24000',data:pcm()}}]}}};
      first.send({...audio,eventId:'one'});first.send({...audio,eventId:'one'});first.send({...audio,eventId:'two'});
      await condition(()=>stream.length===2);
      const old=stream[0].id;
      assert.equal(stream[1].seq,2);
      brain.microphone(true);
      brain.startSpeech({barge:true});brain.frame(Buffer.alloc(1280));brain.endSpeech();
      first.send(audio);first.send({serverContent:{interrupted:true}});first.send({serverContent:{turnComplete:true}});
      first.send(audio);first.send({serverContent:{generationComplete:true}});first.send({serverContent:{turnComplete:true}});
      await condition(()=>finished.length);
      assert.equal(stream.length,3);assert.ok(stream[2].id>old);
      assert.equal(finished[0].id,stream[2].id);
      brain.playbackDone(old);assert.equal(brain.output,true);
      brain.playbackDone(stream[2].id);assert.equal(brain.output,false);
      await condition(()=>!brain.waitingReply);
      first.disconnect();
      await condition(()=>brain.live===null);
      assert.equal(transport[0].closed,true);
      assert.equal(messages.filter(m=>m.includes('sessiyası bağlandı')||m.includes('bağlantısı alınmadı')).length,1);
      brain.failoverAt=0;await brain.text('new request');
      const second=await condition(()=>peer.connections[1]?.messages.some(x=>x.clientContent)&&peer.connections[1]);
      second.send(audio);second.send(audio);second.send({serverContent:{generationComplete:true,turnComplete:true}});
      await condition(()=>finished.length===2);
      assert.equal(stream.length,5);
      assert.ok(stream[3].id>stream[2].id);
      assert.equal(stream[4].seq,2);
      assert.equal(transport.length,2);
    }finally{brain.end();store.db.close();await peer.close();}
  });

test('real WebSocket tool requests keep response IDs and close on one exact, actionable failure',
  {timeout:7000},async ()=>{
    const peer=await mockPeer(),store=new Store(':memory:');
    store.saveSettings({cloud:true,personality:'Mənim kənd üslubum'});
    let calls=0;
    const notices=[],answers=[];
    const brain=new Brain({store,vault:{has:()=>true,get:()=> 'fake'},wake:{},mac:{},
      music:{duck:async()=>{},unduck:async()=>{}},tools:{run:async()=>{calls++;throw Error('Safari Automation icazəsi verilməyib.');}},
      openLive:settings=>new Live({provider:'gemini',settings,key:'fake',tools:declarations,prompt:'fixture',createSocket:()=>new WebSocket(peer.url)})});
    brain.on('message',m=>notices.push(m));brain.on('chat',m=>answers.push(m));
    try{
      await brain.text('open Safari');
      const client=await condition(()=>peer.connections[0]?.messages.some(x=>x.clientContent)&&peer.connections[0]);
      const blocked={id:'call-1',name:'open_app',args:{app:'safari'}};
      client.send({toolCall:{functionCalls:[blocked,blocked]}});
      client.send({toolCall:{functionCalls:[{...blocked,id:'call-2'}]}});
      await condition(()=>brain.live===null);
      await condition(()=>peer.received.some(x=>x.toolResponse));
      assert.equal(calls,1);
      assert.equal(peer.received.find(x=>x.toolResponse).toolResponse.functionResponses[0].id,'call-1');
      assert.deepEqual(notices,['Safari Automation icazəsi verilməyib.']);
      assert.equal(answers.filter(m=>m.kind==='assistant').length,1);
      assert.equal(store.settings().personality,'Mənim kənd üslubum');
    }finally{brain.end();store.db.close();await peer.close();}
  });

test('serialized tool batches execute the same ID once and block equivalent reordered plans',async ()=>{
  const events=[],guard=new ToolGuard(entry=>events.push(entry));let calls=0;
  const execute=async()=>{calls++;await wait(20);return {ok:true};};
  const one={name:'computer_task',id:'1',args:{steps:'[{"action":"app_open","args":{"name":"Safari"}}]'}};
  const two={...one,id:'2',args:{steps:'[{ "args": { "name": "Safari" }, "action": "app_open" }]'}};
  guard.begin();
  const [first,second]=await Promise.all([guard.batch([one,one],execute),guard.batch([two],execute)]);
  assert.equal(calls,1);
  assert.deepEqual(first.responses.map(x=>x.id),['1']);
  assert.equal(second.responses[0].result.code,'DUPLICATE');
  assert.ok(second.failure);
  assert.match(events[0].id,/^[a-f0-9-]{36}$/);
  assert.equal(operationKey(one.name,one.args),operationKey(two.name,two.args));
  guard.end();
});

test('retry budget and circuit breaker are shared across commands, with new commands after cooldown',async ()=>{
  let now=0,attempts=0,writes=0;
  const events=[],guard=new ToolGuard(e=>events.push(e),{now:()=>now,delay:async()=>{}});
  const tool={id:'query',name:'weather',args:{city:'Bakı'}};
  const failing=async()=>{attempts++;throw Object.assign(Error('HTTP 503'),{status:503});};
  for(let i=0;i<3;i++){guard.begin();assert.ok((await guard.batch([tool],failing)).failure);now+=10;}
  assert.equal(attempts,9);
  guard.begin();assert.match((await guard.batch([tool],failing)).failure,/ardıcıl/);assert.equal(attempts,9);
  now+=31000;guard.begin();
  assert.equal((await guard.batch([tool],async()=>({ok:true}))).failure,null);
  guard.begin();
  await guard.batch([{id:'write',name:'timer',args:{seconds:60}}],async()=>{writes++;throw Object.assign(Error('transient'),{status:503});});
  assert.equal(writes,1);
  assert.ok(!events.some(event=>event.retries>2));
  guard.end();
});

test('timeout and server-side tool cancellation abort execution and discard canceled responses',async ()=>{
  const events=[],guard=new ToolGuard(e=>events.push(e),{timeout:()=>35});
  guard.begin();
  const timeout=await guard.batch([{id:'hang',name:'timer',args:{seconds:10}}],(_n,_a,signal)=>new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true})));
  assert.match(timeout.failure,/vaxt həddi/);
  assert.equal(events.at(-1).code,'TIMEOUT');
  guard.begin();let began=false;
  const pending=guard.batch([{id:'cancel',name:'computer_task'}],(_n,_a,signal)=>new Promise(resolve=>{
    began=true;signal.addEventListener('abort',resolve,{once:true});
  }));
  await condition(()=>began);guard.cancel(['cancel']);
  assert.deepEqual((await pending).responses,[]);
  guard.end();
});

test('PCM jitter buffer keeps contiguous timestamps, deduplicates sequence and waits for explicit end',()=>{
  const q=new PCMQueue(), played=[];
  assert.equal(q.begin(1,1),true);
  for(let i=1;i<=4;i++)q.push(packet(1,i,60));
  assert.equal(q.push(packet(1,4,60)),false);
  q.pump(0,x=>played.push(x));
  q.pump(.11,x=>played.push(x));
  assert.equal(q.stats().final,false);
  for(let i=5;i<=8;i++)q.push(packet(1,i,60));
  q.pump(.16,x=>played.push(x));
  q.finish(1);q.pump(.18,x=>played.push(x));
  for(let i=1;i<played.length;i++)assert.ok(Math.abs(played[i].at-played[i-1].at-played[i-1].data.length/24000)<1e-9);
  assert.equal(played.reduce((n,p)=>n+p.data.length,0),8*1440);
  assert.equal(q.push(packet(1,9,60)),false);
  q.clear(2);assert.equal(q.begin(1,1),false);
  assert.throws(()=>decodePCM('YWI=',96000));
});

test('long-run PCM queue stays bounded through eight simulated hours and many resets',()=>{
  const q=new PCMQueue();
  let samples=0, maxPending=0;
  for(let t=0;t<8*60*60;t+=12){
    const id=t+1;
    q.begin(id,1);
    for(let i=1;i<=16;i++){
      q.push(packet(id,i,40));
      q.pump(t+i*.04,entry=>{samples+=entry.data.length;});
      maxPending=Math.max(maxPending,q.stats(t+i*.04).pendingMs);
    }
    q.finish(id);q.pump(t+1.2,entry=>{samples+=entry.data.length;});
    assert.equal(q.samples,0);
    q.clear(id);
  }
  assert.equal(samples,2400*16*960);
  assert.ok(maxPending<=260);
});

test('bounded queue rejects sequence gaps, invalid encoding and excess buffering',()=>{
  const q=new PCMQueue();q.begin(1,1);
  assert.throws(()=>q.push(packet(1,5,40)),/sıra nömrəsi/);
  assert.throws(()=>q.push({...packet(1,1,40),data:'????'}),/yanlışdır/);
  for(let i=1;i<=14;i++)q.push(packet(1,i,2000));
  assert.throws(()=>q.push(packet(1,15,80)),/limit/);
  assert.equal(q.stats().pendingMs,28000);
});
test('echo reference detects a delayed speaker envelope and leaves independent input alone',()=>{
  const seq=[.06,.11,.06,.035,.08,.13,.04,.17,.025,.04,.12,.15,.081,.17,.071,.04,.03,.048,.12,.08,.05,.062,.12,.057,.07];
  const matching=new EchoGate(),independent=new EchoGate();
  for(let i=0;i<seq.length;i++){
    const speaker=seq[i], echo=seq[i-6]??0;
    matching.feed(echo*.62,speaker);
    independent.feed(i%2?.32:.26,speaker);
  }
  assert.equal(matching.matches('strong'),true);assert.equal(independent.matches('strong'),false);
  assert.equal(mergeTranscript('Bu gün hava yaxşıdır.','Bu gün hava yaxşıdır.'),'Bu gün hava yaxşıdır.');
  assert.equal(mergeTranscript('Bakı',' şəhəri'),'Bakı şəhəri');
});

test('Safari opens by bundle ID before folder discovery and follows a verified symlink fallback',async ()=>{
  const root=await mkdtemp(join(tmpdir(),'jarvis-alias-'));
  const other=await mkdtemp(join(tmpdir(),'jarvis-app-'));
  try{
    await mkdir(join(other,'Contents'));await writeFile(join(other,'Contents','Info.plist'),'fixture');
    await symlink(other,join(root,'Safari.app'));
    const called=[], apps=new Apps([root],async (_exe,args)=>{called.push(args);});
    apps.running=async()=>[{name:'Safari',id:'com.apple.Safari'}];
    assert.equal(identityFor('com.apple.Safari').key,'safari');
    assert.equal((await apps.open('Safari')).verified,true);
    assert.deepEqual(called,[['-b','com.apple.Safari']]);
    apps.run=async (_exe,args)=>{
      called.push(args);
      if(args[0]==='-b')throw Object.assign(Error('No app'),{code:'APP_NOT_FOUND'});
    };
    await apps.open('Safari');
    assert.equal(called.at(-1)[0],'-a');
  }finally{await rm(root,{recursive:true,force:true});await rm(other,{recursive:true,force:true});}
});
test('browser permission errors are actionable and do not repeat navigation',async ()=>{
  let launches=0,inspections=0;
  const browser=new Browser({apps:{launch:async()=>{launches++;}}});
  browser.url=async()=>{inspections++;throw macFailure({stderr:'Not authorized to send Apple events (-1743)'});};
  const result=await browser.open('safari','https://www.youtube.com/watch?v=abcdefghijk');
  assert.equal(result.verified,false);assert.match(result.message,/Automation/);
  assert.equal(launches,1);assert.equal(inspections,1);
});

test('Spotify never repeats an ambiguous playing request and YouTube only starts once',async ()=>{
  let fallbacks=0,attempts=0,commands=0;
  const music=new Music({player:async()=>{fallbacks++;}},{call:async(_service,url)=>{
    if(url.includes('/search'))return {tracks:{items:[{uri:'spotify:track:abcdefghijk',name:'x'}]}};
    attempts++;throw Object.assign(Error('Connection lost'),{code:'ECONNRESET'});
  }},{openExternal:async()=>{fallbacks++;}},()=>defaults,()=>null);
  await assert.rejects(music.perform('search',{query:'fixture'}),/məlum deyil/);
  assert.equal(attempts,1);assert.equal(fallbacks,0);
  const youtube=new YouTube({browser:{
    open:async()=>({opened:'https://www.youtube.com/watch?v=abcdefghijk',verified:true}),
    runCode:async(_kind,_verb,input)=>{
      if(input.action==='play')commands++;
      return {videoId:'abcdefghijk',playing:false};
    }
  }});
  assert.equal((await youtube.playId('safari','abcdefghijk')).verified,false);
  assert.equal(commands,1);
});

test('Live declaration validation uses the same callable backend names and keeps debug data narrow',()=>{
  const setup=sessionPlan('gemini',defaults,'fixture',declarations,'test','device').onOpen.setup;
  const names=setup.tools[0].functionDeclarations.map(d=>d.name);
  assert.equal(names.length,new Set(names).size);
  assert.deepEqual(names,declarations.map(x=>x.name));
  assert.equal(validateArgs('computer_task',{steps:'[{"action":"apps_list"}]'}).steps,'[{"action":"apps_list"}]');
  assert.throws(()=>validateArgs('computer_task',{plan:'unexpected'}));
  const log=new DebugLog();
  for(let i=0;i<125;i++)log.record({type:'tool',name:'open_app',args:{secret:'never'},error:'user@example.com Bearer abcdefghij https://example.com/?key=very-secret'});
  assert.equal(log.snapshot().length,110);
  assert.ok(!JSON.stringify(log.snapshot()).includes('very-secret'));
  assert.ok(!JSON.stringify(log.snapshot()).includes('user@example.com'));
  assert.ok(!JSON.stringify(log.snapshot()).includes('never'));
});
