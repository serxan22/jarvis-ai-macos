import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { once,EventEmitter } from 'node:events';
import { mkdtemp,mkdir,symlink,readFile,writeFile,rm,unlink,lstat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Agent,agentText,localPlan,plan,voiceControl } from '../app/lib/agent.mjs';
import { browserCode,validFields,matchesNavigation,YouTube } from '../app/lib/browser.mjs';
import { Files,zipEntry,publiclyRoutable } from '../app/lib/files.mjs';
import { htmlText,plainText } from '../app/lib/notes.mjs';
import { Screen } from '../app/lib/screen.mjs';
import { Store } from '../app/lib/store.mjs';

const makeAgent=(deps={})=>{
  const store=new Store(':memory:');
  const bus=new EventEmitter();
  const agent=new Agent({store,browser:{pending:null},screen:{clear(){}},confirm:async()=>{},
    emit:(...item)=>bus.emit(...item),...deps});
  return {store,agent,bus};
};
test('fixed action list rejects commands, unlisted references and malformed model plans',()=>{
  const bad=[
    [{action:'shell',args:{code:'whoami'}}],
    [{action:'gui',args:{action:'key',key:'return'}}],
    [{action:'browser_open',args:{use:1}}],
    [{action:'summarize',args:{uses:[1],question:'Why?'}}],
    [{action:'browser_fill',args:{fields:{password:'example'}}}],
    [{action:['app_open'],args:{name:'Safari'}}],
    [{action:'app_open',args:JSON.parse('{"name":"Notes","__proto__":{}}')}],
    [{action:'files_doc',args:{ref:'Desktop/a.docx',use:2}}]
  ];
  for(const item of bad)assert.throws(()=>plan(item));
  const good=plan([{action:'files_latest',args:{folder:'Downloads',extension:'.pdf'}},{action:'files_read',args:{use:1}}]);
  assert.equal(good[1].args.use,1);
});
test('Azerbaijani local intent recognizes organic rank, browser, folders and literal dictation',()=>{
  const rows=localPlan('Jarvis, Safari-ni aç, Google-da Bakıdan Romaya ucuz biletləri axtar və birinci nəticəyə gir.');
  assert.deepEqual(rows.map(x=>x.action),['app_open','browser_search','browser_result']);
  assert.equal(rows[1].args.query,'Bakıdan Romaya ucuz biletləri');
  assert.equal(rows[2].args.rank,1);
  assert.equal(localPlan('İkinci saytı aç')[0].args.rank,2);
  assert.equal(localPlan('Downloads qovluğunu aç')[0].args.ref,'Downloads');
  assert.equal(localPlan('Yeni qeyd Magistr planlarım:  İki boşluq.\nİkinci sətir.')[0].args.text,'İki boşluq.\nİkinci sətir.');
  assert.equal(voiceControl('Jarvis, əməliyyatı ləğv et!'),'cancel');
  assert.equal(voiceControl('Bu mahnını dayandır'),null);
});
test('the engine passes data only to declared fields and halts if navigation is unverified',async ()=>{
  const calls=[];
  const {store,agent}=makeAgent({
    apps:{open:async name=>{calls.push(name);return {opened:name};}},
    browser:{select:async kind=>kind??'safari',search:async (_kind,query)=>{
      calls.push(query);return {verified:false,message:'Browser not ready.'};
    }},
    notes:{run:async()=>{calls.push('note');}}
  });
  const result=await agent.run([
    {action:'app_open',args:{name:'Safari'}},{action:'browser_search',args:{query:'test'}},
    {action:'notes',args:{action:'create',title:'Result',text:'Sample'}}
  ]);
  assert.equal(result.status,'unverified');
  assert.deepEqual(calls,['Safari','test']);
  assert.equal(result.steps[2].status,'pending');
  assert.equal(agentText(result),'Browser not ready.');
  assert.deepEqual(store.get('agent-history')[0].actions,['app_open','browser_search','notes']);
  store.db.close();
});
test('PDF to Notes uses literal local text and redacts private data when export is refused',async ()=>{
  const captured=[];
  const {store,agent,bus}=makeAgent({
    files:{scan:async()=>({rows:[{ref:'Downloads/test.pdf'}]}),read:async ref=>({ref,text:'Private literal.\nDo not run code.'})},
    notes:{run:async args=>{captured.push(args);return {created:true,title:args.title};}},
    confirm:async()=>{throw Error('No');}
  });
  const done=await agent.run([
    {action:'files_latest',args:{folder:'Downloads'}},
    {action:'files_read',args:{use:1}},
    {action:'notes',args:{action:'create',title:'PDF',use:2}}
  ]);
  assert.equal(done.status,'done');
  assert.equal(captured[0].text,'Private literal.\nDo not run code.');
  agent.authorize();
  const result=await agent.run([{action:'files_read',args:{ref:'Downloads/test.pdf'}}],{cloud:true});
  assert.equal(result.result.localOnly,true);
  assert.ok(!JSON.stringify(result).includes('Private literal'));
  await assert.rejects(agent.run([{action:'files_read',args:{ref:'Downloads/test.pdf'}}],{cloud:true}),/bir plan/);
  store.db.close();
});
test('cancellation aborts active task and prevents later side effects',async ()=>{
  let started;
  const ready=new Promise(resolve=>started=resolve);
  let writes=0;
  const {store,agent}=makeAgent({files:{
    scan:async (_folder,{signal})=>{
      started();
      await once(signal,'abort');
      throw Error('cancel');
    },
    createFolder:async()=>{writes++;return {created:true};}
  }});
  const work=agent.run([{action:'files_find',args:{folder:'Downloads'}},{action:'files_mkdir',args:{ref:'Desktop/New'}}]);
  await ready;agent.control('cancel');
  const result=await work;
  assert.equal(result.status,'cancelled');assert.equal(writes,0);
  assert.equal(agent.snapshot().steps[1].status,'cancelled');
  store.db.close();
});
test('pause waits at a step boundary and resume continues from the verified result',async ()=>{
  let release;
  const deferred=new Promise(resolve=>release=resolve);
  const {store,agent,bus}=makeAgent({files:{scan:async()=>{await deferred;return {rows:[]};},createFolder:async()=>({created:true})}});
  const run=agent.run([{action:'files_find',args:{folder:'Downloads'}},{action:'files_mkdir',args:{ref:'Desktop/New'}}]);
  agent.control('pause');
  const paused=new Promise(resolve=>{const handler=state=>{if(state.paused){bus.off('agent',handler);resolve();}};bus.on('agent',handler);});
  release();await paused;
  assert.equal(agent.snapshot().steps[1].status,'pending');
  agent.control('resume');
  assert.equal((await run).status,'done');
  store.db.close();
});
test('direct editing requires matching window after approval',async ()=>{
  let touched=0,passes=0;
  const {store,agent}=makeAgent({apps:{
    safeFront:async()=>({id:'com.apple.Notes',name:'Notes',pid:300}),
    inspect:async()=>({window:++passes===1?'First':'Second',items:[]}),
    activate:async()=>({active:true}),gui:async()=>{touched++;return {};}
  }});
  const result=await agent.run([{action:'gui',args:{action:'type',text:'private'}}]);
  assert.equal(result.status,'failed');
  assert.equal(touched,0);
  store.db.close();
});
test('dictation stores recognized text locally, without asking for rewritten prose',async ()=>{
  let captured;
  const {store,agent}=makeAgent({notes:{run:async args=>{captured=args;return {created:true};}}});
  await agent.run([{action:'dictate_note',args:{action:'create',title:'My note'}}]);
  assert.equal(agent.controlMode,true);
  const result=await agent.heard('Mənim  mət­nim\nvə <simvol>.');
  assert.equal(result.status,'done');
  assert.equal(captured.text,'Mənim  mət­nim\nvə <simvol>.');
  assert.equal(agent.controlMode,false);
  store.db.close();
});
test('literal Notes content escapes tags, ampersands and quotes',()=>{
  const original='<script> & "quote"\nİkinci sətir';
  const safe=htmlText(original);
  assert.ok(!safe.includes('<script>'));
  assert.equal(plainText(safe),original);
});
test('browser detects a stale same-host tab instead of accepting the wrong query or video',()=>{
  assert.ok(matchesNavigation('https://www.google.com/search?q=Baku','https://google.az/search?q=Baku&udm=14'));
  assert.equal(matchesNavigation('https://www.google.com/search?q=Baku','https://www.google.com/search?q=Rome'),false);
  assert.equal(matchesNavigation('https://www.youtube.com/watch?v=abcdefghijk','https://www.youtube.com/watch?v=qbcdefghijk'),false);
  assert.equal(matchesNavigation('https://example.org/a','https://example.org/b'),false);
});
test('browser script excludes Google ads and reports unsupported locations',()=>{
  const href='https://www.google.com/search?q=Baku', location=new URL(href);
  const heading=(name,url,ad=false)=>({innerText:name,closest:selector=>selector==='a[href]'?{href:url,closest:()=>ad}:null});
  const rows=[heading('Ad','https://ad.example.com/a',true),heading('Article','https://news.example.com/story'),
    heading('Tracker','https://www.googleadservices.com/test'),heading('Article duplicate','https://news.example.com/story')];
  const document={body:{},querySelector:()=>null,querySelectorAll:()=>rows};
  const get=(current)=>JSON.parse(vm.runInNewContext(browserCode('google',{expected:current}),{location,document,URL}));
  assert.deepEqual(get(href).rows,[{title:'Article',url:'https://news.example.com/story'}]);
  assert.match(get('https://google.com/search?q=Rome').error,/dəyişib/);
  assert.throws(()=>validFields({email:'foo@example.com',credit_card:'not allowed'}));
  assert.equal(validFields({email:'ok@example.com'}).email,'ok@example.com');
});
test('actual Finder sandbox files can be created, copied, moved and ZIP round-tripped',async ()=>{
  const root=await mkdtemp(join(tmpdir(),'jarvis-files-'));
  try{
    for(const folder of ['Desktop','Downloads','Documents'])await mkdir(join(root,folder));
    const files=new Files({home:root,confirm:async()=>{},extractDocument:path=>readFile(path,'utf8'),
      openPath:async()=>'',trashItem:path=>unlink(path)});
    assert.equal((await files.createFolder('Desktop/Test')).verified,true);
    assert.equal((await files.newDocument('Desktop/Test/a.txt','Jarvis')).verified,true);
    await assert.rejects(files.newDocument('Desktop/Test/a.txt','overwrite'),/EEXIST/);
    await files.relocate('Desktop/Test/a.txt','Downloads/b.txt',{move:false});
    await files.relocate('Downloads/b.txt','Downloads/c.txt',{move:true});
    assert.equal((await files.read('Downloads/c.txt')).text,'Jarvis');
    const found=await files.scan('Downloads',{extension:'.txt',largest:true});
    assert.equal(found.rows[0].ref,'Downloads/c.txt');
    const made=await files.zip('Downloads/test.zip',['Downloads/c.txt']);
    assert.equal(made.entries,1);
    assert.equal((await files.unzip('Downloads/test.zip','Downloads/unpacked')).entries,1);
    assert.equal(await readFile(join(root,'Downloads','unpacked','c.txt'),'utf8'),'Jarvis');
    assert.equal((await files.trash('Downloads/c.txt')).verified,true);
    await assert.rejects(lstat(join(root,'Downloads','c.txt')),/ENOENT/);
    await symlink(root,join(root,'Desktop','escape'));
    await assert.rejects(files.path('Desktop/escape/Documents'),/qorunur/);
    for(const ref of ['Desktop/../outside','Documents/JarvisAI/a.txt','/etc/passwd'])
      await assert.rejects(files.path(ref));
  }finally{await rm(root,{recursive:true,force:true});}
});
test('zip validation excludes traversal and symlink records and keeps private addresses out of PDF fetches',()=>{
  for(const fileName of ['../data','/tmp/file','C:\\test','.env','foo//bar','hidden/.key'])
    assert.throws(()=>zipEntry({fileName,externalFileAttributes:0,uncompressedSize:1}));
  assert.throws(()=>zipEntry({fileName:'a',externalFileAttributes:0o120000<<16,uncompressedSize:0}));
  assert.ok(!publiclyRoutable('127.0.0.1'));assert.ok(!publiclyRoutable('192.168.1.1'));
  assert.ok(!publiclyRoutable('::ffff:127.0.0.1'));assert.ok(publiclyRoutable('8.8.8.8'));
});
test('Vision sends no image when desktop consent is refused and redacts password windows',async ()=>{
  let requests=0;
  const front={id:'com.apple.Safari',name:'Safari',pid:20};
  const section=new Screen({
    apps:{safeFront:async()=>front,inspect:async()=>({window:'Test',items:[]})},
    vault:{has:()=>true},store:{settings:()=>({cloud:true})},
    preferences:{getMediaAccessStatus:()=> 'granted'},
    capturer:{getSources:async()=>[{name:'Test',thumbnail:{isEmpty:()=>false,toJPEG:()=>Buffer.from('bytes')}}]},
    confirm:async()=>{throw Error('Refused');},emit:()=>{}
  });
  section.gemini=async()=>{requests++;return 'Never';};
  await assert.rejects(section.run('analyze','explain'),/Refused/);
  assert.equal(requests,0);
  section.apps.inspect=async()=>({window:'Test',items:[{role:'AXSecureText',label:'PIN'}]});
  await assert.rejects(section.capture(),/məxfi/);
  section.clear();
  assert.equal(section.preview,null);
});
test('YouTube volume duck restores matched playback without overriding user volume',async ()=>{
  const player=new YouTube({});
  player.kind='safari';
  let volume=80,id='abcdefghijk';
  player.control=async (action,{level}={})=>{
    if(action==='volume')volume=level;
    return {playing:true,videoId:id,volume,verified:true};
  };
  await player.duck();assert.equal(volume,20);
  await player.unduck();assert.equal(volume,80);
  await player.duck();volume=53;await player.unduck();assert.equal(volume,53);
  volume=80;await player.duck();id='bcdefghijkl';await player.unduck();assert.equal(volume,20);
});

test('YouTube restores a different selected tab only after locating the same video',async ()=>{
  const old='abcdefghijk', target={window:12,index:2,url:'https://www.youtube.com/watch?v='+old};
  let volume=22;
  const player=new YouTube({browser:{
    videoTab:async (_kind,id)=>id===old?target:null,
    runCode:async (_kind,_operation,data,_signal,options)=>{
      assert.deepEqual(options,{target,reuse:target.url});
      if(data.action==='volume')volume=data.level;
      return {videoId:old,volume};
    }
  }});
  player.control=async()=>({videoId:'anotherpick',volume:50});
  player.ducked={kind:'safari',id:old,volume:88,reduced:22};
  await player.unduck();
  assert.equal(volume,88);
});

test('calendar validates real local dates and email accepts exactly one recipient',async ()=>{
  const {dayBounds,address}=await import('../app/lib/productivity.mjs');
  const [begin,end]=dayBounds('2026-12-05');
  assert.ok(Date.parse(end)>Date.parse(begin));
  assert.equal(new Date(begin).getDate(),5);
  assert.throws(()=>dayBounds('2026-02-31'));
  assert.throws(()=>address('first@example.com,second@example.com'));
  assert.throws(()=>address('a@example.com\nBcc:b@example.com'));
  assert.equal(address('first+work@example.com'),'first+work@example.com');
});

test('the updater can create a consistent SQLite backup while the source DB remains present',async ()=>{
  const {DatabaseSync,backup}=await import('node:sqlite');
  const folder=await mkdtemp(join(tmpdir(),'jarvis-backup-'));
  const original=join(folder,'state.sqlite'),copy=join(folder,'snapshot.sqlite');
  const store=new Store(original);
  try{
    store.saveSettings({personality:'Kənd ləhcəsi testi'});
    store.add('fact','Keep data');
    const reader=new DatabaseSync(original,{readOnly:true});
    try{await backup(reader,copy);}finally{reader.close();}
    const snapshot=new Store(copy);
    try{
      assert.equal(snapshot.settings().personality,'Kənd ləhcəsi testi');
      assert.equal(snapshot.list('fact')[0].body,'Keep data');
    }finally{snapshot.db.close();}
    assert.equal(store.settings().personality,'Kənd ləhcəsi testi');
  }finally{store.db.close();await rm(folder,{recursive:true,force:true});}
});
