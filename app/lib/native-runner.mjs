import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const exec=promisify(execFile);
export const nativePath=fileURLToPath(new URL('../native/JarvisNative',import.meta.url));
export const hasNative=()=>access(nativePath).then(()=>true,()=>false);
export function macFailure(error){
  const detail=String(error.stderr??'');
  const appleEvent=detail.match(/\((-\d{3,5})\)\s*$/)?.[1];
  const code=error.killed?'TIMEOUT':
    /-1743|not authorized to send apple events/i.test(detail)?'AUTOMATION_PERMISSION':
    /not allowed assistive|accessibility permission|(-1719)/i.test(detail)?'ACCESSIBILITY_PERMISSION':
    /javascript from apple events|javascript via apple events/i.test(detail)?'BROWSER_JS_DISABLED':
    /could not find application|unable to find application|kLSApplicationNotFoundErr|error=-10814|application cannot be found/i.test(detail)?'APP_NOT_FOUND':
    /no window|-1712|-600/i.test(detail)?'APP_NOT_READY':
    /Note title must match exactly once/i.test(detail)?'NOTE_TITLE':
    /Note contains attachments/i.test(detail)?'NOTE_ATTACHMENTS':
    /Select one named list/i.test(detail)?'LIST_TITLE':
    /(-2741|-2740)|syntax error/i.test(detail)?'APPLE_SCRIPT_SYNTAX':
    /-1728/i.test(detail)?'APPLE_EVENT_TARGET':
    error.code==='ENOENT'?'NATIVE_NOT_FOUND':'MAC_OPERATION_FAILED';
  const descriptions={
    TIMEOUT:'macOS əməliyyatının vaxtı bitdi.',
    AUTOMATION_PERMISSION:'macOS Automation icazəsi verilməyib. Computer Use → macOS icazələri bölməsini aç.',
    ACCESSIBILITY_PERMISSION:'macOS Accessibility icazəsi verilməyib.',
    BROWSER_JS_DISABLED:'Brauzerdə Allow JavaScript from Apple Events deaktivdir.',
    APP_NOT_FOUND:'LaunchServices proqramı tapa bilmədi.',
    APP_NOT_READY:'Proqramın pəncərəsi hələ hazır deyil və ya açıq tab yoxdur.',
    NATIVE_NOT_FOUND:'macOS köməkçi proqramı tapılmadı.',
    NOTE_TITLE:'Notes-da həmin başlıqla bir qeyd seçilə bilmədi. Dəqiq başlığı de.',
    NOTE_ATTACHMENTS:'Qeyddə əlavə və ya şəkil var. Mətn bütöv dəyişdirilmədi.',
    LIST_TITLE:'Xatırlatmalar üçün dəqiq siyahı adını de.',
    APPLE_SCRIPT_SYNTAX:'macOS proqramı bu AppleScript formasını qəbul etmədi.',
    APPLE_EVENT_TARGET:'macOS proqramında həmin pəncərə və ya element tapılmadı.',
    MAC_OPERATION_FAILED:'macOS əməliyyatı tamamlanmadı.'
  };
  return Object.assign(new Error(descriptions[code]+(appleEvent?' Apple Events: '+appleEvent+'.':'')),{code});
}
export async function macRun(executable,args,{signal,timeout=12000,allowError=false}={}){
  if(process.platform!=='darwin')throw Error('Bu əməliyyat macOS tələb edir.');
  try{return (await exec(executable,args,{signal,timeout,maxBuffer:2*1024*1024,encoding:'utf8'})).stdout.trim();}
  catch(e){
    if(signal?.aborted)throw Error('Əməliyyat dayandırıldı.');
    if(allowError&&e.code!==undefined)return {code:e.code};
    throw macFailure(e);
  }
}
export const script=(language,body,args=[],signal)=>macRun('/usr/bin/osascript',['-l',language,'-e',body,'--',...args],{signal});
export const apple=(body,args=[],signal)=>script('AppleScript',body,args,signal);
export async function native(name,data={},signal){
  if(!await hasNative())throw Error('Bu əməliyyat üçün JARVIS Native köməkçisi lazımdır. Yeniləmə paketinin təlimatına bax.');
  const reply=JSON.parse(await macRun(nativePath,[name,JSON.stringify(data)],{signal}));
  if(reply.error)throw Error(reply.error);
  return reply;
}
