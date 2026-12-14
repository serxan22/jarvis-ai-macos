import { readdir,realpath,stat } from 'node:fs/promises';
import { join,basename } from 'node:path';
import { homedir } from 'node:os';
import { macRun,script,native,hasNative,apple } from './native-runner.mjs';
const appAliases={
  safari:['Safari'], chrome:['Google Chrome'], firefox:['Firefox'], brave:['Brave Browser'], edge:['Microsoft Edge'],
  finder:['Finder'], notes:['Notes','Qeydlər'], calendar:['Calendar','Təqvim'], reminders:['Reminders','Xatırlatmalar'],
  mail:['Mail'], messages:['Messages','Mesajlar'], music:['Music','Apple Music'], spotify:['Spotify'], preview:['Preview'],
  word:['Microsoft Word'], excel:['Microsoft Excel'], powerpoint:['Microsoft PowerPoint'], pages:['Pages'], numbers:['Numbers'],
  keynote:['Keynote'], telegram:['Telegram','Telegram Desktop'], whatsapp:['WhatsApp'], settings:['System Settings','System Preferences'],
  calculator:['Calculator','Kalkulyator'], terminal:['Terminal'], vscode:['Visual Studio Code','VS Code']
};
const identities={
  safari:'com.apple.Safari',chrome:'com.google.Chrome',firefox:'org.mozilla.firefox',brave:'com.brave.Browser',
  edge:'com.microsoft.edgemac',finder:'com.apple.finder',notes:'com.apple.Notes',calendar:'com.apple.iCal',
  reminders:'com.apple.reminders',mail:'com.apple.mail',messages:'com.apple.iChat',music:'com.apple.Music',
  spotify:'com.spotify.client',preview:'com.apple.Preview',word:'com.microsoft.Word',excel:'com.microsoft.Excel',
  powerpoint:'com.microsoft.Powerpoint',pages:'com.apple.iWork.Pages',numbers:'com.apple.iWork.Numbers',
  keynote:'com.apple.iWork.Keynote',settings:'com.apple.systempreferences',calculator:'com.apple.calculator',
  terminal:'com.apple.Terminal',vscode:'com.microsoft.VSCode',whatsapp:'net.whatsapp.WhatsApp'
};
const knownPaths={safari:['/Applications/Safari.app','/System/Applications/Safari.app',
  '/System/Cryptexes/App/System/Applications/Safari.app']};
const allowRoots=['/Applications','/System/Applications','/System/Library/CoreServices',join(homedir(),'Applications')];
const forbidden=/terminal|iterm|password|keychain|bitwarden|1password|loginwindow|securityagent|systempreferences|activitymonitor|jarvisai|scripteditor/i;
const norm=s=>s.trim().toLocaleLowerCase('az').replace(/[^\p{L}\p{N}]/gu,'');
export function identityFor(name){
  const key=Object.keys(appAliases).find(id=>id===norm(name)||appAliases[id].some(label=>norm(label)===norm(name))||
    identities[id]?.toLowerCase()===name.toLowerCase());
  return key?{key,bundle:identities[key],name:appAliases[key][0],paths:knownPaths[key]??[]}:null;
}
export class Apps {
  constructor(roots=allowRoots,run=macRun){this.roots=roots;this.run=run;}
  async installed(refresh=false){
    if(this.cache&&!refresh&&Date.now()-this.cache.at<60000)return this.cache.rows;
    const result=[];
    let budget=1100;
    const scan=async (dir,depth)=>{
      if(depth>2||budget<1)return;
      for(const item of await readdir(dir,{withFileTypes:true}).catch(()=>[])){
        if(--budget<0)break;
        if(item.name.startsWith('.')||!item.isDirectory()&&!(item.isSymbolicLink()&&item.name.endsWith('.app')))continue;
        const path=join(dir,item.name);
        if(item.name.endsWith('.app')){
          const actual=await realpath(path).catch(()=>null);
          if(actual && await stat(join(actual,'Contents','Info.plist')).catch(()=>null))
            result.push({name:basename(path,'.app'),path:actual});
        }else await scan(path,depth+1);
      }
    };
    for(const root of this.roots)await scan(root,0);
    this.cache={rows:result,at:Date.now()};
    return result;
  }
  async find(name,signal){
    const q=norm(name), identity=identityFor(name);
    if(identity?.bundle){
      if(await hasNative()){
        const registered=(await native('resolveApp',{id:identity.bundle},signal).catch(()=>null))?.path;
        if(registered&&await stat(join(registered,'Contents','Info.plist')).catch(()=>null))
          return {...identity,path:registered};
      }
      for(const path of identity.paths){
        const actual=await realpath(path).catch(()=>null);
        if(actual&&await stat(join(actual,'Contents','Info.plist')).catch(()=>null))return {...identity,path:actual};
      }
    }
    const labels=[q,...(identity?appAliases[identity.key].map(norm):[])];
    const rows=await this.installed();
    const result=rows.find(x=>labels.includes(norm(x.name)));
    if(!result)throw Object.assign(Error((identity?.name??'Proqram')+' LaunchServices və standart qovluqlarda tapılmadı.'),{code:'APP_NOT_FOUND'});
    return {...identity,...result};
  }
  async launch(name,signal,url){
    const identity=identityFor(name), link=url?[url]:[];
    if(identity?.bundle){
      try{
        await this.run('/usr/bin/open',['-b',identity.bundle,...link],{signal});return identity;
      }catch(e){
        if(signal?.aborted||!['APP_NOT_FOUND','NATIVE_NOT_FOUND'].includes(e.code))throw e;
      }
    }
    const target=await this.find(name,signal);
    await this.run('/usr/bin/open',['-a',target.path,...link],{signal});
    if(!target.bundle)
      target.bundle=await this.run('/usr/bin/plutil',['-extract','CFBundleIdentifier','raw',join(target.path,'Contents','Info.plist')],{signal}).catch(()=>null);
    return target;
  }
  async open(name,signal){
    const target=await this.launch(name,signal);
    for(let i=0;i<4;i++){
      signal?.throwIfAborted();
      const active=await this.running(signal).catch(()=>null);
      if(active?.some(x=>x.id===target.bundle||norm(x.name??'')===norm(target.name)))
        return {opened:target.name,verified:true};
      if(!active)break;
      await new Promise(resolve=>setTimeout(resolve,350));
    }
    return {requested:target.name,verified:false,message:target.name+' üçün açılış sorğusu verildi. Prosesin başladığı təsdiqlənmədi.'};
  }
  async running(signal){
    if(await hasNative()){
      const result=await native('apps',{},signal).catch(()=>null);
      if(result?.apps)return result.apps;
      signal?.throwIfAborted();
    }
    return JSON.parse(await script('JavaScript',`ObjC.import('AppKit');
      function run(){const ws=$.NSWorkspace.sharedWorkspace; const a=ws.runningApplications;
      const out=[]; for(let i=0;i<a.count;i++){const p=a.objectAtIndex(i);if(Number(p.activationPolicy)!==0)continue;
      out.push({name:ObjC.unwrap(p.localizedName)||'',id:ObjC.unwrap(p.bundleIdentifier)||'',pid:Number(p.processIdentifier),active:Boolean(p.isActive)});}
      return JSON.stringify(out);}`,[],signal));
  }
  async front(signal){
    if(await hasNative())return native('front',{},signal);
    const target=(await this.running(signal)).find(x=>x.active);
    if(!target)throw Error('Aktiv proqram müəyyən edilmədi.');
    return target;
  }
  async safeFront(expected,signal){
    const front=await this.front(signal);
    if(!front.id||!front.pid||forbidden.test(front.id))throw Error('Bu proqramda qrafik idarəetmə məhdudlaşdırılıb.');
    if(this.allowedGui&&!this.allowedGui().some(x=>norm(x)===norm(front.name)||x===front.id))
      throw Error('Bu proqramı Computer Use icazə siyahısına əlavə et.');
    if(expected && norm(front.name)!==norm(expected) && front.id!==expected)throw Error('Aktiv proqram dəyişib.');
    return front;
  }
  async activate(target,signal){
    if(await hasNative())return native('activate',target,signal);
    await script('JavaScript',`ObjC.import('AppKit');
      function run(argv){
        const app=$.NSRunningApplication.runningApplicationWithProcessIdentifier(Number(argv[0]));
        if(ObjC.unwrap(app.bundleIdentifier)!==argv[1])throw Error('Target app changed');
        app.activateWithOptions(2);
      }`,[String(target.pid),target.id],signal);
    for(let i=0;i<10;i++){
      if((await this.front(signal)).pid===target.pid)return {active:true};
      await new Promise(resolve=>setTimeout(resolve,150));
    }
    throw Error('İcazədən sonra həmin pəncərə aktivləşmədi.');
  }
  async gui(target,step,signal){
    if(await hasNative())return native(step.action,{...step,pid:target.pid},signal);
    if(!['press','type','scroll','key'].includes(step.action))
      throw Error('Siçan koordinatları üçün JARVIS Native köməkçisi lazımdır.');
    const keys={nextWindow:50,newTab:17,closeTab:13,back:33,forward:30,find:3,undo:6,escape:53,dismiss:53};
    let body='', arg='';
    if(step.action==='press'){
      body=`set rows to {}
        try
          set rows to entire contents of front window of selectedProcess
        end try
        try
          set rows to rows & (entire contents of menu bar 1 of selectedProcess)
        end try
        set chosen to {}
        repeat with rowElement in rows
          try
            set r to role of rowElement as text
            if r is in {"AXButton", "AXMenuItem", "AXMenuBarItem", "AXCheckBox", "AXRadioButton", "AXPopUpButton", "AXLink"} then
              if (name of rowElement as text) is valueArg then set end of chosen to contents of rowElement
            end if
          end try
        end repeat
        if (count of chosen) is not 1 then error "Ambiguous target"
        perform action "AXPress" of item 1 of chosen`;
      arg=step.label;
    }
    if(step.action==='type'){
      body=`set t to value of attribute "AXFocusedUIElement" of selectedProcess
        set whatRole to role of t as text
        if whatRole is not in {"AXTextField", "AXTextArea", "AXComboBox"} then error "Not a text field"
        set subRole to ""
        try
          set subRole to subrole of t as text
        end try
        if subRole contains "Secure" then error "Secure field"
        try
          if (name of t as text) contains "password" then return "protected"
        end try
        set value of attribute "AXSelectedText" of t to valueArg`;
      arg=step.text;
    }
    if(step.action==='scroll')body='key code '+(step.amount<0?116:121);
    if(step.action==='key'){
      const code=keys[step.key];
      if(!Number.isInteger(code))throw Error('Qısayol tanınmadı.');
      body='key code '+code+(code===53?'':' using {command down}');
    }
    const result=await apple(`on run argv
      set targetPid to (item 1 of argv) as integer
      set valueArg to item 2 of argv
      tell application "System Events"
        set selectedProcess to first application process whose unix id is targetPid
        if frontmost of selectedProcess is false then error "Front application changed"
        ${body}
      end tell
      return "ok"
    end run`,[String(target.pid),arg],signal);
    if(result!=='ok')throw Error('macOS giriş əməliyyatını təsdiqləmədi.');
    return {requested:step.action,verified:false};
  }
  async close(name,force,confirm,signal){
    const q=norm(name);
    const labels=[name,...(appAliases[q]??[])].map(norm);
    const target=(await this.running(signal)).find(p=>labels.includes(norm(p.name))||p.id===name);
    if(!target||target.id==='com.serxan.jarvisai'||!target.id)throw Error('Bağlanacaq işlək proqram tapılmadı.');
    if(force){
      await confirm('Proqramı məcburi bağla',target.name+' · saxlanmamış məlumat itə bilər.',signal);
      return native('terminate',{...target,force:true},signal);
    }
    if(await hasNative())return native('terminate',target,signal);
    if(!/^[a-zA-Z0-9.-]+$/.test(target.id))throw Error('Proqram identifikatoru yanlışdır.');
    await apple('tell application id "'+target.id+'" to quit',[],signal);
    if((await this.running(signal)).some(p=>p.pid===target.pid))throw Error('Proqram açıq qalıb. Ekranda yadda saxlama dialoqunu yoxla.');
    return {closed:true};
  }
  async inspect(front,signal){
    if(await hasNative())return native('inspect',{pid:front.pid},signal);
    const raw=await apple(`on run argv
      set targetPID to (item 1 of argv) as integer
      tell application "System Events"
        set p to first application process whose unix id is targetPID
        if frontmost of p is false then error "Front application changed"
        if (count of windows of p) is 0 then return ""
        set w to front window of p
        set output to name of w as text
        set elements to entire contents of w
        repeat with i from 1 to (count of elements)
          if i > 100 then exit repeat
          set u to item i of elements
          try
            set r to role of u as text
            set subRole to ""
            try
              set subRole to subrole of u as text
            end try
            if subRole contains "Secure" then
              set output to output & linefeed & "JARVIS_AX_SECURE_FIELD"
            else if r is "AXStaticText" then
              set output to output & linefeed & ((value of u) as text)
            else if r is "AXButton" or r is "AXMenuButton" or r is "AXTextField" then
              set output to output & linefeed & (name of u as text)
            end if
          end try
        end repeat
        return output
      end tell
    end run`,[String(front.pid)],signal);
    return {app:front,window:raw.split('\n')[0],items:raw.split('\n').slice(1,101).map(label=>label==='JARVIS_AX_SECURE_FIELD'?{role:'AXSecure',label:''}:{role:'AX',label:label.slice(0,240)})};
  }
  async permission(signal){
    try{await apple('tell application "System Events" to count application processes',[],signal);return 'ok';}
    catch{return 'check';}
  }
}
