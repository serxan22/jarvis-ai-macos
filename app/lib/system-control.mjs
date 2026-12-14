import os from 'node:os';
import {access} from 'node:fs/promises';
import { apple,macRun,native,hasNative } from './native-runner.mjs';
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const focusShortcut={focusOn:'JARVIS Focus On',focusOff:'JARVIS Focus Off'};
const settingsLinks={
  wifi:'x-apple.systempreferences:com.apple.wifi-settings-extension',
  bluetooth:'x-apple.systempreferences:com.apple.BluetoothSettings',
  focus:'x-apple.systempreferences:com.apple.Focus-Settings.extension',
  appearance:'x-apple.systempreferences:com.apple.Appearance-Settings.extension',
  microphone:'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
  accessibility:'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
  screen:'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
  automation:'x-apple.systempreferences:com.apple.preference.security?Privacy_Automation',
  files:'x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders'
};
export class SystemControl{
  constructor(deps){Object.assign(this,deps);}
  async open(which){
    if(!Object.hasOwn(settingsLinks,which))throw Error('Ayar paneli icazəli deyil.');
    await this.shell.openExternal(settingsLinks[which]);return {requested:which};
  }
  async run(action,signal){
    switch(action){
      case 'wifi':{
        const data=await macRun('/usr/sbin/networksetup',['-listallhardwareports'],{signal});
        const device=data.match(/Hardware Port: (?:Wi-Fi|AirPort)\s+Device: (en\d+)/i)?.[1];
        if(!device)throw Error('Wi-Fi interfeysi tapılmadı.');
        const power=await macRun('/usr/sbin/networksetup',['-getairportpower',device],{signal});
        return {wifi:/\bOn\s*$/i.test(power),interface:device};
      }
      case 'jbl':return this.mac.bluetooth();
      case 'reconnectJBL':{
        await this.mac.reconnectJBL();
        const result=await this.mac.bluetooth();
        return {...result,verified:result.jblConnected};
      }
      case 'bluetoothOn':
      case 'bluetoothOff':{
        const options=['/opt/homebrew/bin/blueutil','/usr/local/bin/blueutil'];
        const available=await Promise.all(options.map(p=>access(p).then(()=>p,()=>null)));
        const helper=available.find(Boolean);
        if(!helper){await this.open('bluetooth');throw Error('Bluetooth ayarları açıldı. Avtomatik idarəetmə üçün blueutil lazımdır.');}
        const power=action==='bluetoothOn'?'1':'0';
        if(power==='0')await this.confirm('Bluetooth-u söndür','JBL və digər Bluetooth cihazları ayrılacaq.',signal);
        await macRun(helper,['--power',power],{signal});
        const current=await macRun(helper,['--power'],{signal});
        return {enabled:current==='1',verified:current===power};
      }
      case 'battery':return this.mac.battery();
      case 'disk':return this.files.free();
      case 'apps':return {apps:(await this.apps.running(signal)).map(({name,active})=>({name,active}))};
      case 'stalled':{
        const data=await macRun('/usr/bin/top',['-l','1','-n','100','-stats','pid,command,state'],{signal});
        return {suspected:data.split('\n').filter(line=>/^\s*\d+\s.*\bstuck\s*$/i.test(line)).slice(0,10),
          note:'Yalnız top stuck vəziyyəti. Pəncərə cavabının diaqnozu ayrıca aparılır.'};
      }
      case 'resources':{
        const sample=()=>os.cpus().reduce(([total,idle],cpu)=>[total+Object.values(cpu.times).reduce((a,b)=>a+b,0),idle+cpu.times.idle],[0,0]);
        const [total,idle]=sample();await sleep(300);
        const [later,after]=sample();
        return {cpuPercent:later>total?Math.round((1-(after-idle)/(later-total))*100):null,
          memoryUsedGB:Math.round((os.totalmem()-os.freemem())/107374182.4)/10,memoryTotalGB:Math.round(os.totalmem()/1073741824),
          memoryNote:'Ümumi, o cümlədən sistem keşinin bir hissəsi.'};
      }
      case 'dark':
      case 'light':{
        const want=action==='dark';
        const raw=await apple(`tell application "System Events" to tell appearance preferences
          set dark mode to ${want}
          return dark mode
        end tell`,[],signal);
        return {dark:raw==='true',verified:(raw==='true')===want};
      }
      case 'focusOn':
      case 'focusOff':{
        const list=await macRun('/usr/bin/shortcuts',['list'],{signal});
        const name=focusShortcut[action];
        if(!list.split('\n').includes(name)){
          await this.open('focus');throw Error('Focus ayarları açıldı. Avtomatlaşdırma üçün '+name+' qısayolunu yarat.');
        }
        await macRun('/usr/bin/shortcuts',['run',name],{signal});
        return {requested:name,verified:false};
      }
      case 'lock':
        if(await hasNative())return native('lock',{},signal);
        await apple('tell application "System Events" to key code 12 using {control down, command down}',[],signal);
        return {requested:'lock',verified:false};
      case 'sleep':
        await apple('tell application "System Events" to sleep',[],signal);
        return {requested:'sleep',verified:false};
      case 'restart':
      case 'shutdown':{
        await this.confirm(action==='restart'?'Mac-i yenidən başlat':'Mac-i söndür','Açıq işləri əvvəlcə yadda saxla.',signal);
        await apple('tell application "System Events" to '+(action==='restart'?'restart':'shut down'),[],signal);
        return {requested:action,verified:false};
      }
      default:throw Error('Sistem əməliyyatı icazəli deyil.');
    }
  }
}
