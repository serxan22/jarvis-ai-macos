import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
export const isMac=process.platform==='darwin';
const exec=promisify(execFile);
const path={osascript:'/usr/bin/osascript',profile:'/usr/sbin/system_profiler',pmset:'/usr/bin/pmset',
  say:'/usr/bin/say',sw:'/usr/bin/sw_vers',open:'/usr/bin/open'};
const run=async (command,args=[],options={})=>(await exec(command,args,{timeout:8000,maxBuffer:1024*1024,...options})).stdout.trim();
function macOnly(){if(!isMac)throw new Error('Bu əməliyyat üçün macOS lazımdır.');}
export const osa=(script,args=[])=>{macOnly();return run(path.osascript,['-e',script,...args]);};
const quoteApp={spotify:'Spotify',apple:'Music'};
const number=(n)=>String(Math.max(0,Math.min(100,Math.round(n))));
const appleScriptError=(e)=>new Error(e.message?.includes('-1743')?
  'Sistem ayarlarında JARVIS üçün Automation icazəsini ver.':'Musiqi proqramını aç və onun işə hazır olduğunu yoxla.');
export class Mac {
  constructor(shell){this.shell=shell;}
  async diagnostics(){
    const version=isMac?await run(path.sw,['-productVersion']).catch(()=>os.release()):os.release();
    const tools=await Promise.all(['/usr/bin/xcode-select','/opt/homebrew/bin/brew','/usr/local/bin/brew',
      '/opt/homebrew/bin/node','/usr/local/bin/node'].map(async file=>{
        const {access}=await import('node:fs/promises');
        try{await access(file);return file;}catch{return null;}
      }));
    const developerPath=isMac?await run('/usr/bin/xcode-select',['-p']).catch(()=>null):null;
    return {os:process.platform,version,arch:os.arch(),cpu:os.cpus()[0]?.model,
      memoryGB:Math.round(os.totalmem()/1073741824),host:os.hostname(),node:process.versions.node,
      electron:process.versions.electron,developerPath,tools:tools.filter(Boolean)};
  }
  async battery(){
    macOnly();const value=await run(path.pmset,['-g','batt']);
    const percent=Number(value.match(/(\d+)%/)?.[1]);
    if(!Number.isFinite(percent))throw new Error('Batareya məlumatı tapılmadı.');
    return {percent,ac:value.includes('AC Power')};
  }
  async bluetooth(){
    macOnly();
    const report=JSON.parse(await run(path.profile,['SPBluetoothDataType','-json'],{timeout:10000}));
    let jblConnected=false,jblKnown=false;
    function walk(value,connected=false){
      if(!value || typeof value!=='object')return;
      for(const [k,v] of Object.entries(value)){
        const state=connected || k==='device_connected';
        if(/jbl.*charge\s*5/i.test(k)){jblKnown=true;if(state)jblConnected=true;}
        walk(v,state);
      }
    }
    walk(report);
    return {jblKnown,jblConnected};
  }
  async reconnectJBL(){
    macOnly();
    const {access}=await import('node:fs/promises');
    let binary;
    for(const file of ['/opt/homebrew/bin/blueutil','/usr/local/bin/blueutil']){
      try{await access(file);binary=file;break;}catch{}
    }
    if(!binary)throw new Error('Avtomatik qoşulma üçün blueutil quraşdırılmalıdır.');
    const paired=JSON.parse(await run(binary,['--paired','--format','json']));
    const device=paired.find(x=>/jbl.*charge\s*5/i.test(x.name??''));
    const address=String(device?.address??'');
    if(!/^(?:[a-fA-F0-9]{2}[:-]){5}[a-fA-F0-9]{2}$|^[a-fA-F0-9]{12}$/.test(address))
      throw new Error('Əvvəlcə JBL-i macOS Bluetooth ayarlarında qoş.');
    await run(binary,['--connect',address],{timeout:12000});
    return true;
  }
  async volume(value){
    if(value!==undefined)await osa('set volume output volume '+number(value));
    return Number(await osa('output volume of (get volume settings)'));
  }
  async brightness(value){
    macOnly();
    for(const file of ['/opt/homebrew/bin/brightness','/usr/local/bin/brightness']){
      try{await run(file,[String(Number(number(value))/100)]);return Number(number(value));}
      catch(error){if(error.code!=='ENOENT')throw new Error('Bu displeydə parlaqlıq aləti işləmədi.');}
    }
    throw new Error('Parlaqlığın idarəsi üçün brightness köməkçi proqramı lazımdır. Ekran ayarlarını aça bilərəm.');
  }
  async openApp(app){
    const names={safari:'Safari',spotify:'Spotify',music:'Music',calendar:'Calendar',mail:'Mail',notes:'Notes',
      finder:'Finder',calculator:'Calculator',settings:'System Settings',chrome:'Google Chrome',reminders:'Reminders'};
    if(!names[app])throw new Error('Proqram icazəli siyahıda deyil.');
    macOnly();await run(path.open,['-a',names[app]]);
    return names[app];
  }
  async audioSettings(which='sound'){
    macOnly();
    const links={sound:'x-apple.systempreferences:com.apple.Sound-Settings.extension',
      bluetooth:'x-apple.systempreferences:com.apple.BluetoothSettings',
      display:'x-apple.systempreferences:com.apple.Displays-Settings.extension'};
    if(!links[which])throw new Error('Naməlum ayar.');
    await this.shell.openExternal(links[which]);
  }
  async player(source,action,value){
    macOnly();
    const app=quoteApp[source];if(!app)throw new Error('Naməlum musiqi proqramı.');
    if(['status','volume','pause','next','previous'].includes(action)){
      const running=await osa('application "'+app+'" is running').catch(()=> 'false');
      if(running!=='true'){
        if(action==='status')return {playing:false,track:'',artist:'',art:'',volume:0};
        throw new Error(app+' hazırda açıq deyil.');
      }
    }
    const commands={play:'play',pause:'pause',toggle:'playpause',next:'next track',previous:'previous track'};
    try {
      if(commands[action]){await osa('tell application "'+app+'" to '+commands[action]);return;}
      if(action==='volume'){
        if(value!==undefined)await osa('tell application "'+app+'" to set sound volume to '+number(value));
        return Number(await osa('tell application "'+app+'" to get sound volume'));
      }
      if(action==='playUri'){
        if(source!=='spotify'||!/^spotify:(track|album|playlist):[A-Za-z0-9]{22}$/.test(value))
          throw new Error('Spotify URI yanlışdır.');
        await osa('tell application "Spotify" to play track "'+value+'"');
        return;
      }
      if(action==='playlist'&&source==='apple'){
        await osa(`on run argv
          tell application "Music" to play (first user playlist whose name is (item 1 of argv))
        end run`,[String(value)]);
        return;
      }
      if(action==='song'&&source==='apple'){
        await osa(`on run argv
          tell application "Music" to play (first track of library playlist 1 whose name contains (item 1 of argv))
        end run`,[String(value)]);
        return;
      }
      if(action==='status'){
        const result=await osa(`tell application "${app}"
          set v to sound volume as string
          set s to player state as string
          if s is "stopped" then return s & linefeed & v
          try
            set t to current track
            set n to name of t
            set a to artist of t
            set art to ""
            ${source==='spotify'?'try\nset art to artwork url of t\nend try':''}
            return s & linefeed & v & linefeed & n & linefeed & a & linefeed & art
          on error
            return s & linefeed & v
          end try
        end tell`);
        const [state,v,track='',artist='',art='']=result.split('\n');
        return {playing:state==='playing',track,artist,art:/^https:\/\/i\.scdn\.co\/[\w/]+$/.test(art)?art:'',volume:Number(v)||0};
      }
    }catch(e){throw appleScriptError(e);}
    throw new Error('Naməlum musiqi əmri.');
  }
  async tts(text,settings,signal){
    macOnly();
    const dir=await mkdtemp(join(os.tmpdir(),'jarvis-voice-'));
    try{
      const file=join(dir,'voice.wav');
      const country={az:'az_AZ',en:'en_US',tr:'tr_TR',ru:'ru_RU'}[settings.language];
      const installed=await run(path.say,['-v','?'],{signal});
      const list=installed.split('\n');
      const line=list.find(line=>line.includes(' '+country+' ')) ??
        (settings.language==='az'?list.find(line=>line.includes(' tr_TR ')):undefined);
      const voice=line?.trim().split(/\s{2,}/)[0];
      const args=['-r',String(Math.round(182*settings.speed)),'--data-format=LEI16@22050','-o',file,...(voice?['-v',voice]:[]),'-f','-'];
      await new Promise((resolve,reject)=>{
        const child=exec(path.say,args,{timeout:30000,signal},(error)=>error?reject(error):resolve());
        child.stdin.on('error',()=>{});child.stdin.end(String(text).slice(0,1500));
      });
      return (await readFile(file)).toString('base64');
    }finally{await rm(dir,{recursive:true,force:true});}
  }
}
