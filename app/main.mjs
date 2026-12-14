import { app,BrowserWindow,Menu,Tray,nativeImage,ipcMain,dialog,shell,session,systemPreferences,
  powerMonitor,Notification,safeStorage,protocol,globalShortcut,desktopCapturer,clipboard } from 'electron';
import { dirname,join,extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appendFile,mkdir,writeFile,readFile,readdir } from 'node:fs/promises';
import { existsSync,chmodSync,mkdirSync } from 'node:fs';
import { Store } from './lib/store.mjs';
import { Vault,publicURL,secretNames } from './lib/security.mjs';
import { Wake } from './lib/wake.mjs';
import { Accounts } from './lib/accounts.mjs';
import { Mac,isMac } from './lib/mac.mjs';
import { Music } from './lib/music.mjs';
import { Tools,resultText,extractDocument } from './lib/tools.mjs';
import { Lan } from './lib/lan.mjs';
import { Brain } from './lib/brain.mjs';
import { Agent,localPlan } from './lib/agent.mjs';
import { Apps } from './lib/apps.mjs';
import { Files } from './lib/files.mjs';
import { Browser,YouTube } from './lib/browser.mjs';
import { Notes } from './lib/notes.mjs';
import { Screen } from './lib/screen.mjs';
import { Productivity } from './lib/productivity.mjs';
import { SystemControl } from './lib/system-control.mjs';
import { hasNative } from './lib/native-runner.mjs';
import { redact } from './lib/stability.mjs';

const root=dirname(fileURLToPath(import.meta.url));
const ui='jarvis-app://desktop/ui/index.html';
protocol.registerSchemesAsPrivileged([{scheme:'jarvis-app',privileges:{standard:true,secure:true,supportFetchAPI:true,stream:true,codeCache:true}}]);
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.mjs':'text/javascript; charset=utf-8','.png':'image/png'};
async function resource(request){
  const url=new URL(request.url);
  const path=url.pathname;
  if(request.method==='GET'&&url.hostname==='desktop'&&/^\/preview\/[a-f0-9]{48}\.jpg$/.test(path)){
    const bytes=screen?.getPreview(path.slice(9,-4));
    return bytes?new Response(bytes,{headers:{'Content-Type':'image/jpeg','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})
      :new Response(null,{status:404});
  }
  if(request.method!=='GET'||url.hostname!=='desktop'||!/^\/(?:ui|assets)\/[a-z0-9.@_-]+$/i.test(path))return new Response(null,{status:404});
  const type=mime[extname(path)];
  if(!type)return new Response(null,{status:404});
  try{return new Response(await readFile(join(root,path.slice(1))),{headers:{'Content-Type':type,'X-Content-Type-Options':'nosniff'}});}
  catch{return new Response(null,{status:404});}
}
const releaseProbe=process.argv.includes('--jarvis-release-probe');
const smoke=releaseProbe||process.argv.includes('--jarvis-smoke');
const fakeMic=smoke&&process.argv.includes('--jarvis-smoke-mic');
app.setName('JARVIS AI');
if(smoke){
  const probeDir=releaseProbe?process.argv.find(arg=>arg.startsWith('--jarvis-probe-dir='))?.slice(19):process.env.JARVIS_SMOKE_DIR;
  if(!probeDir||!existsSync(probeDir))throw Error('Test profile required.');
  app.setPath('userData',probeDir);
}
else{
  const dataPath=join(app.getPath('appData'),'JARVIS AI');
  mkdirSync(dataPath,{recursive:true,mode:0o700});
  app.setPath('userData',dataPath);
}
let window,tray,brain,store,mac,music,tools,vault,wake,accounts,lan,refresh,tick,pollBluetooth,quitting=false;
let agent,apps,screen,system,files,shortkey='',lastPermissions;
const defaultGui=['Safari','Google Chrome','Firefox','Brave Browser','Microsoft Edge','Finder','Notes','Calendar','Reminders',
  'Preview','Music','Spotify','Microsoft Word','Microsoft Excel','Microsoft PowerPoint','Pages','Numbers','Keynote',
  'Telegram','WhatsApp','Mail','Messages','Calculator','Visual Studio Code'];
let jbl=false,physicalJbl=false,devices=[],lastNotice='',logPath,lastReconnect=0;
const registry=new Map();
function send(type,data){
  if(window&&!window.webContents.isDestroyed())window.webContents.send('jarvis:event',type,data);
}
function log(area,error){
  const tag=(error?.code??error?.name??'Event').toString().replace(/[^\w-]/g,'').slice(0,60);
  if(error)brain?.telemetry({type:'app',phase:'failed',name:area,code:tag,error:redact(error.message)});
  if(logPath)void appendFile(logPath,new Date().toISOString()+' '+area+' '+tag+'\n',{mode:0o600}).catch(()=>{});
}
function show(){
  if(!window||window.isDestroyed())createWindow();
  window.show();window.focus();
}
function createWindow(){
  window=new BrowserWindow({width:1280,height:850,minWidth:790,minHeight:640,show:false,
    backgroundColor:'#07111e',title:'JARVIS AI',titleBarStyle:'hiddenInset',
    webPreferences:{preload:join(root,'preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false,
      backgroundThrottling:false,spellcheck:false,webSecurity:true,devTools:false}});
  window.loadURL(ui).catch(e=>log('load-ui',e));
  window.on('close',event=>{
    if(!quitting&&store.settings().background){event.preventDefault();window.hide();}
    else if(!quitting)app.quit();
  });
  window.webContents.on('render-process-gone',()=>{
    brain.microphone(false);log('renderer',null);
  });
  window.webContents.on('did-start-navigation',(_e,_url,same,mainFrame)=>{
    if(mainFrame&&!same)brain.microphone(false);
  });
  window.webContents.on('will-navigate',e=>e.preventDefault());
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  window.webContents.on('did-finish-load',()=>{
    if(store.settings().autoListen&&!smoke)send('micToggle',true);
  });
}
const allowed=event=>event.sender===window?.webContents&&event.senderFrame?.url===ui&&event.senderFrame?.parent===null;
function button(name,method){registry.set(name,method);}
function positiveID(value){if(!Number.isSafeInteger(value)||value<1)throw new Error('Qeyd nömrəsi yanlışdır.');return value;}
async function confirm(title,detail,signal){
  if(signal?.aborted)throw new Error('Əməliyyat dayandırıldı.');
  show();
  if(title.startsWith('Bu ekran görüntüsünü')){
    send('page','agent');
    await new Promise(resolve=>setTimeout(resolve,240));
    if(signal?.aborted)throw Error('Əməliyyat dayandırıldı.');
  }
  const answer=await dialog.showMessageBox(window,{type:'question',title:'JARVIS · İcazə',message:title,
    detail,buttons:['Ləğv et','Təsdiq et'],defaultId:0,cancelId:0,noLink:true,signal});
  if(answer.response!==1||signal?.aborted)throw new Error('Əməliyyata icazə verilmədi.');
  return true;
}
const notify=(body)=>{
  lastNotice=body.slice(0,300);send('message',lastNotice);
  if(!smoke&&!window?.isVisible()&&Notification.isSupported())new Notification({title:'JARVIS',body:lastNotice}).show();
};
function trayMenu(){
  if(!tray)return;
  const state=brain.snapshot();
  tray.setToolTip('JARVIS · '+state.label);
  tray.setContextMenu(Menu.buildFromTemplate([
    {label:'JARVIS pəncərəsi',click:show},
    {label:state.active?'Söhbəti bitir':'Söhbətə başla',click:()=>state.active?brain.end():brain.activate()},
    {label:state.mic?'Mikrofonu dayandır':'Mikrofonu aktiv et',click:()=>send('micToggle',!state.mic)},
    {label:jbl?'JBL Charge 5 · qoşulub':'Bluetooth ayarları',click:()=>mac.audioSettings('bluetooth').catch(e=>notify(e.message))},
    {type:'separator'},
    ...[['previous','Əvvəlki mahnı'],['toggle','Oynat / fasilə'],['next','Növbəti mahnı']].map(([action,label])=>({label,
      click:()=>music.perform(action).catch(e=>notify(e.message))})),
    {type:'separator'},{label:'Computer Use',click:()=>{show();send('page','agent');}},
    {label:'Computer Use · Dayandır',enabled:!!agent?.controlMode,click:stopAgent},
    {label:'Ayarlar',click:()=>{show();send('page','settings');}},
    {label:'JARVIS-i bağla',click:()=>app.quit()}
  ]));
}
function listChat(){return store.list(null,130).filter(x=>['user','assistant'].includes(x.kind)).slice(0,70).reverse();}
function dashboard(){
  const usage=store.usage();
  if(brain.live){
    const elapsed=(Date.now()-brain.started)/1000;
    usage.day.seconds+=elapsed;usage.month.seconds+=elapsed;
  }
  return {...brain.snapshot(),jbl,devices,usage,reminders:store.reminders(),notice:lastNotice,
    wakeInstalled:existsSync(join(app.getPath('userData'),'models','jarvis-whisper-v1')),
    accounts:{google:vault.has('googleToken'),spotify:vault.has('spotifyToken')},
    keys:Object.fromEntries([...secretNames].filter(x=>!x.endsWith('Token')).map(x=>[x,vault.has(x)]))};
}
function stopAgent(){
  agent.stop();
  if(brain.live||brain.output)brain.end();
  notify('Computer Use dayandırıldı.');
}
async function permissionInfo(probe=false){
  if(!isMac)return {microphone:'macOS',accessibility:'macOS',screen:'macOS',automation:'macOS',files:'macOS',native:false};
  let access='check', folders='check';
  if(probe){
    access=await apps.permission();
    const results=await Promise.all(['Desktop','Downloads','Documents'].map(async folder=>{
      try{await readdir(await files.path(folder));return folder;}
      catch{return '';}
    }));
    folders=results.filter(Boolean).join(', ')||'denied';
  }
  return {microphone:systemPreferences.getMediaAccessStatus('microphone'),
    accessibility:systemPreferences.isTrustedAccessibilityClient(false)?'granted':'check',
    screen:systemPreferences.getMediaAccessStatus('screen'),automation:access,files:folders,native:await hasNative()};
}
function processMetrics(){
  return app.getAppMetrics().map(x=>({type:x.type,cpu:x.cpu.percentCPUUsage,
    memoryMB:Math.round((x.memory?.workingSetSize||0)/1024)}));
}
function boundedAudio(value){
  const output={};
  for(const key of ['rate','packets','pendingMs','scheduledMs','underruns','inputRate','echoSuppressed','outputLatencyMs'])
    if(Number.isFinite(value?.[key]))output[key]=Math.max(0,Math.min(value[key],10000000));
  if(typeof value?.hardwareAEC==='boolean')output.hardwareAEC=value.hardwareAEC;
  if(['idle','pcm','voice','song','speech'].includes(value?.kind))output.kind=value.kind;
  return output;
}
async function diagnosticLive(audio){
  const known=await permissionInfo();
  if(lastPermissions){known.automation=lastPermissions.automation;known.files=lastPermissions.files;}
  const settings=store.settings(), brainStatus=brain.diagnostics();
  return {version:app.getVersion(),provider:settings.provider,connection:brainStatus.connection,setupMs:brainStatus.setupMs,
    firstReplyMs:brainStatus.firstReplyMs,mic:brain.mic,jbl,echoFilter:settings.echoFilter,sensitivity:settings.sensitivity,
    audio:boundedAudio(audio),permissions:known,processes:processMetrics(),events:brainStatus.events};
}
function register(){
  button('init',()=>({settings:store.settings(),status:dashboard(),chat:listChat(),lan:lan.info??null}));
  button('status',dashboard);
  button('agentStatus',async ()=>({state:agent.snapshot(),allow:store.get('agent-gui',defaultGui),shortcut:shortkey,
    permissions:await permissionInfo()}));
  button('agentAllow',names=>{
    if(!Array.isArray(names)||names.length>60||names.some(x=>typeof x!=='string'||!x.trim()||x.length>70))
      throw Error('Proqram siyahısı yanlışdır.');
    const clean=[...new Set(names.map(x=>x.trim()))];
    store.set('agent-gui',clean);return clean;
  });
  button('agentPermission',target=>system.open(target));
  button('agentProbe',async ()=>lastPermissions=await permissionInfo(true));
  button('agentControl',action=>{
    if(action==='cancel'){stopAgent();return;}
    if(!['pause','resume'].includes(action))throw Error('Tapşırıq əmri yanlışdır.');
    return agent.control(action);
  });
  button('agentRun',async text=>{
    if(typeof text!=='string'||text.length>2200||!text.trim())throw Error('Səsli və ya yazılı tapşırıq daxil et.');
    return brain.text(text);
  });
  button('agentQuick',async action=>{
    const table={inspect:[{action:'screen',args:{action:'inspect'}}],preview:[{action:'screen',args:{action:'preview'}}],
      ocr:[{action:'screen',args:{action:'ocr'}}],apps:[{action:'apps_list'}],resources:[{action:'system',args:{action:'resources'}}]};
    if(!Object.hasOwn(table,action))throw Error('Əməliyyat düyməsi yanlışdır.');
    if(['inspect','preview','ocr'].includes(action)){
      window.hide();await new Promise(resolve=>setTimeout(resolve,460));
      try{return await agent.run(table[action]);}finally{show();}
    }
    return agent.run(table[action]);
  });
  button('agentPreviewClear',()=>screen.clear());
  button('settings',async values=>{
    if(!values || typeof values!=='object'||Array.isArray(values))throw new Error('Ayar yanlışdır.');
    const prev=store.settings();
    if(values.cloud&&!prev.cloud)await confirm('Bulud AI-ni aktiv et',
      'Aktiv söhbətdə səs və mətn seçdiyin xidmətə göndərilir. API hesabından ödəniş tutula bilər.');
    if(values.voiceMemory&&!prev.voiceMemory)await confirm('Yaddaş qeydlərini AI ilə paylaş',
      'Aktiv AI sessiyası başlayanda maksimum 6 yaddaş qeydi modellə bölüşülür.');
    if(values.paidMusic&&!prev.paidMusic)await confirm('Lyria musiqi generasiyasını aktiv et',
      'Hər Lyria sorğusu üçün ayrıca təsdiq göstəriləcək.');
    const settings=store.saveSettings(values);
    if(isMac && prev.login!==settings.login){
      try{app.setLoginItemSettings({openAtLogin:settings.login});}
      catch(e){notify('Girişdə işə düşmə macOS tərəfindən qəbul edilmədi.');}
    }
    if(!settings.web)lan.stop();
    if(['provider','geminiModel','openaiModel','cloud','voice','language','voiceMemory','name','tone','style','humor','length','personality']
      .some(key=>prev[key]!==settings[key]))brain.end();
    trayMenu();return settings;
  });
  button('requestMic',async ()=>{
    if(smoke)return fakeMic;
    if(!isMac)return true;
    const status=systemPreferences.getMediaAccessStatus('microphone');
    if(status==='granted')return true;
    return systemPreferences.askForMediaAccess('microphone');
  });
  button('mic',value=>{
    if(typeof value!=='boolean')throw new Error('Mikrofon dəyəri yanlışdır.');
    brain.microphone(value);
  });
  function jblStatus(){
    const next=physicalJbl||devices.some(v=>v.kind==='audiooutput'&&/jbl.*charge\s*5/i.test(v.label));
    if(jbl&&!next)notify('JBL bağlantısı kəsildi. Tətbiq ehtiyat səs çıxışına keçir.');
    jbl=next;trayMenu();
  }
  button('capture',values=>{
    if(!Array.isArray(values)||values.length>64)throw new Error('Audio siyahısı yanlışdır.');
    devices=values.map(v=>({id:String(v.id??'').slice(0,150),label:String(v.label??'').slice(0,150),
      kind:v.kind==='audioinput'?'audioinput':'audiooutput'}));
    jblStatus();return dashboard();
  });
  button('connectJBL',async ()=>{
    await mac.reconnectJBL();
    physicalJbl=(await mac.bluetooth()).jblConnected;
    jblStatus();return dashboard();
  });
  pollBluetooth=async ()=>{
    const result=await mac.bluetooth().catch(()=>null);
    if(!result)return;
    physicalJbl=result.jblConnected;jblStatus();
    if(!jbl&&result.jblKnown&&store.settings().reconnect&&Date.now()-lastReconnect>90000){
      lastReconnect=Date.now();
      await mac.reconnectJBL().catch(error=>log('bluetooth-reconnect',error));
    }
  };
  button('secrets',async ({name,value})=>{
    if(!secretNames.has(name)||name.endsWith('Token'))throw new Error('Açar adı yanlışdır.');
    if((brain.snapshot().provider===name)&&brain.active)brain.end();
    if(name==='spotifyId'&&vault.has('spotifyToken'))accounts.disconnect('spotify');
    if(['googleId','googleSecret'].includes(name)&&vault.has('googleToken'))accounts.disconnect('google');
    vault.set(name,value);return dashboard().keys;
  });
  button('providerTest',provider=>{
    if(!['gemini','openai'].includes(provider))throw new Error('Naməlum provayder.');
    return brain.test(provider);
  });
  button('wakeInstall',()=>wake.run('download'));
  button('start',()=>{brain.activate(false);return brain.snapshot();});
  button('end',()=>brain.end());
  button('text',text=>{
    if(typeof text!=='string')throw new Error('Mesaj yanlışdır.');
    return brain.text(text);
  });
  button('music',({action,query,source,volume})=>tools.run('music',{action,
    ...(typeof query==='string'?{query}:{}),...(source?{source}:{}),...(volume!==undefined?{level:volume}:{})}));
  button('volume',level=>tools.run('volume',level===undefined?{}:{level}));
  button('accounts',({action,service})=>{
    if(!['google','spotify'].includes(service))throw new Error('Naməlum hesab.');
    if(action==='disconnect')return accounts.disconnect(service);
    if(action==='connect')return accounts.connect(service);
    if(action==='test')return accounts.token(service).then(()=> 'OAuth bağlantısı işləyir.');
    throw new Error('Naməlum əməliyyat.');
  });
  button('storage',async ({action,id,body})=>{
    if(action==='list')return store.list(null,500);
    if(action==='add'&&typeof body==='string'&&body.trim())return store.add('fact',body);
    if(action==='edit'&&typeof body==='string'&&body.trim())return store.edit(positiveID(id),body.trim());
    if(action==='remove'){
      await confirm('Yaddaş qeydini sil','Qeyd №'+positiveID(id)+' silinəcək.');
      return store.remove(id);
    }
    if(action==='export'){
      const selected=await dialog.showSaveDialog(window,{title:'Söhbət və yaddaşı ixrac et',defaultPath:'JARVIS-yaddas.json',
        filters:[{name:'JSON',extensions:['json']}]});
      if(selected.canceled)return false;
      await writeFile(selected.filePath,JSON.stringify(store.exportRecords(),null,2),{mode:0o600});
      return true;
    }
    throw new Error('Yaddaş əməliyyatı yanlışdır.');
  });
  button('tool',async ({name,args})=>{
    if(!['calendar_read','gmail_read','document_read','weather','web_search','display','original_song','reminder','stopwatch','timer'].includes(name))
      throw new Error('Əməliyyat icazəli deyil.');
    return resultText(name,await tools.run(name,args??{}));
  });
  button('jump',(which)=>mac.audioSettings(which));
  button('diagnostics',async ()=>{
    const [system,bluetooth,battery]=await Promise.all([mac.diagnostics(),mac.bluetooth().catch(()=>null),mac.battery().catch(()=>null)]);
    return {system,bluetooth,battery,audio:devices,processes:app.getAppMetrics().map(x=>({type:x.type,pid:x.pid,
      cpu:x.cpu.percentCPUUsage,memoryMB:Math.round((x.memory?.workingSetSize||0)/1024)})),login:isMac?app.getLoginItemSettings().openAtLogin:false};
  });
  button('diagnosticLive',diagnosticLive);
  button('exportDebug',async audio=>{
    const selected=await dialog.showSaveDialog(window,{title:'Texniki hesabatı ixrac et',defaultPath:'JARVIS-debug.json',
      filters:[{name:'JSON',extensions:['json']}]});
    if(selected.canceled)return false;
    const details=await diagnosticLive(audio);
    const report={generatedAt:new Date().toISOString(),system:{os:process.platform,arch:process.arch,
      electron:process.versions.electron},...details,devices:{
      microphones:devices.filter(d=>d.kind==='audioinput').length,
      speakers:devices.filter(d=>d.kind==='audiooutput').length,jblCharge5:jbl}};
    await writeFile(selected.filePath,JSON.stringify(report,null,2),{mode:0o600});
    return true;
  });
  button('sound',()=>{send('chime');});
  button('url',url=>shell.openExternal(publicURL(url)));
  button('lan',async action=>{
    if(action==='stop'){lan.stop();return null;}
    if(action==='start'&&store.settings().web){
      await confirm('Lokal paneli aç','Şəbəkədəki panel parolla qorunur. Panelə daxil olan şəxs söhbət tarixçəsini görə və mikrofonu idarə edə biləcək.');
      return lan.start();
    }
    throw new Error('Lokal paneli Ayarlarda aktiv et.');
  });
  ipcMain.handle('jarvis:command',async (event,name,values)=>{
    if(!allowed(event)||!registry.has(name))return {ok:false,error:'Əməliyyat icazəli deyil.'};
    try{return {ok:true,value:await registry.get(name)(values)};}
    catch(error){log('command-'+name,error);return {ok:false,error:error.message?.slice(0,350)??'Xəta'};}
  });
  ipcMain.on('jarvis:audio',(event,type,payload)=>{
    if(!allowed(event))return;
    if(type==='start')brain.startSpeech({playedMs:Math.min(360000,Math.max(0,Number(payload?.playedMs)||0)),
      item:typeof payload?.item==='string'?payload.item.slice(0,120):'',barge:payload?.barge===true});
    if(type==='end')brain.endSpeech();
    if(type==='drained'&&Number.isSafeInteger(payload?.id))brain.playbackDone(payload.id);
    if(type==='playbackFault'&&Number.isSafeInteger(payload?.id))brain.playbackFault(payload.id);
    if(['wake','frame'].includes(type)&&payload instanceof ArrayBuffer&&!(payload.byteLength%2)){
      if(type==='frame'&&payload.byteLength<=6400)brain.frame(Buffer.from(payload));
      if(type==='wake'&&payload.byteLength<=480000)
        void brain.awakeFrom(Buffer.from(payload)).catch(error=>{log('wake',error);notify(error.message);});
    }
  });
}
async function boot(){
  const data=app.getPath('userData');
  await mkdir(data,{recursive:true,mode:0o700});
  chmodSync(data,0o700);
  logPath=join(data,'activity.log');
  store=new Store(join(data,'jarvis.sqlite'));vault=new Vault(store,safeStorage);
  mac=new Mac(shell);wake=new Wake(join(data,'models'));accounts=new Accounts(vault,shell);
  music=new Music(mac,accounts,shell,()=>store.settings(),()=>store.list('music',1)[0]?.body);
  tools=new Tools({store,vault,mac,music,accounts,shell,confirm,emit:(type,value,queue)=>{
    if(type==='song')brain.song(value,queue);else send(type,value);
  },pickDocument:async ()=>{
    show();
    const selected=await dialog.showOpenDialog(window,{properties:['openFile'],filters:[{name:'Sənədlər',extensions:['txt','md','csv','json','pdf']}]});
    return selected.canceled?null:selected.filePaths[0];
  }});
  apps=new Apps();
  apps.allowedGui=()=>store.get('agent-gui',defaultGui);
  files=new Files({home:app.getPath('home'),confirm,extractDocument,openPath:path=>shell.openPath(path),trashItem:path=>shell.trashItem(path)});
  const browser=new Browser({apps,clipboard,confirm});
  const youtube=new YouTube({browser,vault,store});music.youtube=youtube;
  system=new SystemControl({apps,files,mac,shell,confirm});
  screen=new Screen({apps,store,vault,confirm,capturer:desktopCapturer,preferences:systemPreferences,emit:send});
  agent=new Agent({store,apps,files,browser,youtube,notes:new Notes(),productivity:new Productivity(confirm),system,screen,tools,confirm,record:entry=>brain?.telemetry(entry),emit:(type,data)=>{
    send(type,data);
    if(type==='agent')brain?.publish();
  }});
  tools.agent=agent;tools.apps=apps;
  brain=new Brain({store,vault,wake,tools,music,mac,agent,offline:smoke});
  lan=new Lan(()=>({...brain.snapshot(),chat:listChat().slice(-20),length:store.settings().length}),async (name,value)=>{
    if(name==='start'){if(!brain.mic)throw new Error('Mikrofon bağlıdır.');brain.activate();return;}
    if(name==='end'){brain.end();return;}
    if(name==='mute'){send('micToggle',!brain.mic);return;}
    if(name==='length'){store.saveSettings({length:value});brain.end();return;}
    if(name==='volume'&&typeof value==='number'&&Number.isFinite(value)){await music.perform('volume',{volume:value});return;}
    if(['previous','toggle','next'].includes(name)){await music.perform(name);return;}
    throw new Error('Əməliyyat icazəli deyil.');
  });
  brain.on('state',state=>{send('state',state);trayMenu();});
  brain.on('message',notify);
  for(const type of ['audioStart','audio','audioEnd','media','speech','chime','stopAudio','chat','song'])brain.on(type,data=>send(type,data));
  session.defaultSession.protocol.handle('jarvis-app',resource);
  session.defaultSession.setPermissionRequestHandler((contents,perm,callback,details)=>{
    callback((!smoke||fakeMic)&&contents===window?.webContents&&perm==='media'&&details.mediaTypes?.length===1&&details.mediaTypes[0]==='audio'&&details.requestingUrl===ui);
  });
  session.defaultSession.setPermissionCheckHandler((contents,perm,_origin,details)=>{
    return contents===window?.webContents&&((perm==='media'&&details.mediaType!=='video')||
      (perm==='speaker-selection'&&details.isMainFrame));
  });
  session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(details,cb)=>{
    cb({cancel:!(details.resourceType==='image'&&details.url.startsWith('https://i.scdn.co/'))});
  });
  register();
  createWindow();window.once('ready-to-show',()=>{if(!smoke)window.show();});
  if(isMac&&!smoke){
    for(const [accelerator,label] of [['CommandOrControl+Shift+Escape','⌘ ⇧ Esc'],['CommandOrControl+Alt+Shift+X','⌘ ⌥ ⇧ X']]){
      if(globalShortcut.register(accelerator,stopAgent)){shortkey=label;break;}
    }
    const icon=nativeImage.createFromPath(join(root,'assets','trayTemplate.png'));
    icon.setTemplateImage(true);tray=new Tray(icon);trayMenu();
    app.applicationMenu=Menu.buildFromTemplate([{role:'appMenu'},{role:'editMenu'},{role:'windowMenu'}]);
  }
  if(smoke){
    window.webContents.once('did-finish-load',async ()=>{
      try{
        const result=await window.webContents.executeJavaScript('window.jarvisSmoke('+fakeMic+')',true);
        if(releaseProbe){
          const {default:ort}=await import('onnxruntime-node');
          await import('@huggingface/transformers');
          const check=!!ort?.InferenceSession&&result.ok&&app.getVersion()==='2.1.0';
          await writeFile(join(data,'release-result.json'),JSON.stringify({...result,ok:check,nativeModule:!!ort?.InferenceSession}),{mode:0o600});
          app.exit(check?0:1);
          return;
        }
        console.log('JARVIS_SMOKE '+JSON.stringify(result));
        app.exit(result.ok?0:1);
      }catch(e){console.error(e.message);app.exit(1);}
    });
    return;
  }
  void pollBluetooth().catch(()=>{});
  let refreshing=false, netCountdown=0;
  refresh=setInterval(async ()=>{
    if(refreshing || quitting)return;refreshing=true;
    try{
      const checks=[mac.player(store.settings().musicSource,'status').then(value=>{
        const prior=brain.player;brain.player=value;
        if(!brain.active&&brain.mic&&brain.connected&&value.playing!==prior.playing)brain.setState(value.playing?'music':'standby');
        else if(JSON.stringify(prior)!==JSON.stringify(value))brain.publish();
      }).catch(()=>{})];
      if(netCountdown++%4===0)checks.push(
        tools.run('system_info',{kind:'internet'}).then(s=>brain.setConnected(s.connected)).catch(()=>{}),
        pollBluetooth().catch(()=>{}));
      await Promise.all(checks);
    }finally{refreshing=false;}
  },7000);
  tick=setInterval(()=>{
    agent.tick();brain.tick();
    if(screen.preview&&screen.preview.expires<Date.now())screen.clear();
    for(const reminder of store.due()){
      send('reminder',reminder.body);
      if(Notification.isSupported())new Notification({title:'JARVIS · Xatırlatma',body:reminder.body}).show();
      if(!brain.active&&!brain.output&&brain.mic)void brain.speak(reminder.body);
    }
  },1000);
  powerMonitor.on('suspend',()=>{agent.stop();brain.end();});
  powerMonitor.on('resume',()=>{send('refreshDevices');});
}
if(!smoke&&!app.requestSingleInstanceLock())app.quit();
else{
  app.on('second-instance',()=>{if(brain)show();});
  app.on('activate',()=>{if(brain)show();});
  app.on('window-all-closed',()=>{if(quitting||!store?.settings().background)app.quit();});
  app.on('before-quit',event=>{
    if(quitting||!brain)return;
    event.preventDefault();quitting=true;
    clearInterval(refresh);clearInterval(tick);
    agent.stop();brain.end();wake.stop();lan.stop();globalShortcut.unregisterAll();
    void Promise.race([music.unduck().catch(()=>{}),new Promise(resolve=>setTimeout(resolve,2000))]).finally(()=>app.quit());
  });
  app.whenReady().then(boot).catch(e=>{
    log('boot',e);
    if(smoke)console.error(e.message);
    else dialog.showErrorBox('JARVIS açıla bilmədi',e.message);
    app.exit(1);
  });
}
