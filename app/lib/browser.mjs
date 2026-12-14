import { apple } from './native-runner.mjs';
import { publicURL,request } from './security.mjs';

const ids={safari:'com.apple.Safari',chrome:'com.google.Chrome',brave:'com.brave.Browser',edge:'com.microsoft.edgemac',firefox:'org.mozilla.firefox'};
const aliases={Safari:'safari','Google Chrome':'chrome','Brave Browser':'brave','Microsoft Edge':'edge',Firefox:'firefox'};
const safeField=/^(?:first.?name|last.?name|full.?name|name|email|company|city|country|username|ad|soyad|şəhər|ölkə)$/iu;
const idPattern=/^[\w-]{11}$/;
const isGoogle=h=>/^(www\.)?google\.(com|az|it|de|fr|co\.uk)$/i.test(h);
const isYT=h=>/^(www\.|m\.)?youtube\.com$/i.test(h);

export function validFields(fields){
  if(!fields||typeof fields!=='object'||Array.isArray(fields))throw Error('Forma sahələri yanlışdır.');
  const rows=Object.entries(fields);
  if(rows.length<1||rows.length>8)throw Error('Birdən səkkizədək forma sahəsi seç.');
  for(const [label,value] of rows)
    if(!safeField.test(label)||typeof value!=='string'||!value.trim()||value.length>160||/[\r\n]/.test(value))
      throw Error('Yalnız adi qeydiyyat sahələri dəstəklənir.');
  return Object.fromEntries(rows);
}

function browserCode(verb,payload){
  // This function is serialized into the browser as fixed code. Only JSON data varies.
  return '('+function(op,d){
    const current=location.href;
    const norm=s=>String(s??'').toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
    const text=e=>String(e?.innerText??'').trim();
    const output=value=>JSON.stringify(value);
    if(current!==d.expected)return output({error:'Brauzer səhifəsi dəyişib.'});
    const page=document.querySelector('article, main, [role=main]')??document.body;
    const media=document.querySelector('video.html5-main-video')??document.querySelector('video');
    const targetYouTube=/^(www\.|m\.)?youtube\.com$/.test(location.hostname);
    const badField=f=>f.disabled||f.readOnly||!['text','email','url','search',''].includes(f.type)||
      /pass|credit|card|iban|secure|token|cvv|pin|social_security/i.test([f.name,f.id,f.autocomplete].join(' '));
    const risk=val=>/buy|purchase|payment|checkout|subscribe|confirm order|transfer|delete|remove account|publish|post message|sign contract|pay now|ödəniş|satın al|sifariş|kart nömrəsi/i.test(val);
    const fieldTitle=f=>[f.name,f.id,f.getAttribute('aria-label'),f.placeholder,...[...(f.labels??[])].map(x=>x.innerText)].filter(Boolean);
    function matchingForm(fields){
      const look=Object.keys(fields);
      const results=[];
      for(const form of document.forms){
        if(risk([form.action,form.getAttribute('aria-label')].join(' ')))continue;
        const inputs=[...form.querySelectorAll('input')].filter(f=>!badField(f)&&f.getClientRects().length);
        const matches=look.map(key=>inputs.filter(f=>fieldTitle(f).some(name=>norm(name)===norm(key))));
        const dest=new URL(form.action||current,current);
        const buttons=[...form.querySelectorAll('button:not([type]),button[type=submit],input[type=submit]')].filter(b=>!b.disabled&&b.getClientRects().length);
        if(matches.some(m=>m.length!==1)||dest.origin!==location.origin||dest.protocol!=='https:'||buttons.length!==1||
          risk(buttons[0].innerText??buttons[0].value??'')||!/(regist|sign.?up|create account|qeydiyyat)/i.test([buttons[0].textContent,buttons[0].value,form.action,document.title].join(' ')))continue;
        results.push({form,inputs:matches.map(m=>m[0]),button:buttons[0],destination:dest.href});
      }
      return results.length===1?results[0]:null;
    }
    if(op==='google'){
      if(!/^(www\.)?google\.(com|az|it|de|fr|co\.uk)$/.test(location.hostname)||location.pathname!=='/search')return output({error:'Açıq səhifə Google axtarışı deyil.'});
      const rows=[], seen=new Set();
      for(const h of document.querySelectorAll('#search h3,#rso h3')){
        const a=h.closest('a[href]');
        if(!a||a.closest('#tads,#tadsb,#atvcap,[data-text-ad],[data-ad-client],[data-ad-slot],[data-ad-preview],.ads-ad,[aria-label*="Sponsored"],[aria-label*="Reklam"]'))continue;
        const box=h.closest('.MjjYud,.g');
        if(box&&[...box.querySelectorAll('span')].some(s=>/^(sponsored|ad|ads|reklam|реклама)$/i.test(text(s))))continue;
        let url=new URL(a.href,current);
        if(url.origin===location.origin&&url.pathname==='/url'){
          try{url=new URL(url.searchParams.get('q')||url.searchParams.get('url'));}catch{continue;}
        }
        if(url.protocol!=='https:'||url.hostname===location.hostname||/googleadservices|doubleclick/i.test(url.hostname)||seen.has(url.href))continue;
        seen.add(url.href);rows.push({url:url.href,title:text(h).slice(0,140)});
        if(rows.length===15)break;
      }
      return output({rows});
    }
    if(op==='read'){
      const root=page.cloneNode(true);
      root.querySelectorAll('script,style,noscript,input,textarea,select,button,form,[type=password],[contenteditable],[hidden],[aria-hidden=true]').forEach(e=>e.remove());
      return output({title:document.title.slice(0,150),url:current,text:String([...root.childNodes].map(node=>node.textContent??'').join(' ')).replace(/\s+/g,' ').slice(0,12000)});
    }
    if(op==='scroll'){
      const before=scrollY;window.scrollBy(0,d.amount);return output({from:before,to:scrollY});
    }
    if(op==='formFill'||op==='formSubmit'){
      const entry=matchingForm(d.fields);
      if(!entry || (d.destination&&entry.destination!==d.destination))return output({error:'Uyğun və təhlükəsiz qeydiyyat forması müəyyən edilmədi.'});
      if(op==='formSubmit'){
        if(entry.inputs.some((f,i)=>f.value!==Object.values(d.fields)[i]))return output({error:'Forma məlumatları dəyişib. Yenidən doldur.'});
        if(!entry.form.checkValidity())return output({error:'Formada doldurulmamış məcburi sahə var.'});
        entry.form.requestSubmit(entry.button);
        return output({requested:true,destination:entry.destination});
      }
      const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
      Object.values(d.fields).forEach((value,i)=>{
        setter.call(entry.inputs[i],value);
        entry.inputs[i].dispatchEvent(new Event('input',{bubbles:true}));
        entry.inputs[i].dispatchEvent(new Event('change',{bubbles:true}));
      });
      return output({filled:entry.inputs.every((f,i)=>f.value===Object.values(d.fields)[i]),destination:entry.destination});
    }
    if(op==='youtubeResults'){
      if(!targetYouTube||location.pathname!=='/results')return output({error:'YouTube axtarışı açıq deyil.'});
      const ids=[];
      for(const a of document.querySelectorAll('ytd-video-renderer a#video-title, ytd-video-renderer a#thumbnail')){
        if(a.closest('ytd-ad-slot-renderer,ytd-promoted-sparkles-web-renderer'))continue;
        const u=new URL(a.href,current), id=u.searchParams.get('v');
        if(u.origin===location.origin&&u.pathname==='/watch'&&/^[\w-]{11}$/.test(id??'')&&!ids.includes(id))ids.push(id);
      }
      return output({ids:ids.slice(0,12)});
    }
    if(op==='youtubeHistory'){
      const a=[...document.querySelectorAll('ytd-video-renderer a#video-title,#contents a#video-title')].find(el=>{
        const u=new URL(el.href,current);return u.pathname==='/watch'&&u.searchParams.has('v');
      });
      return output({id:a?new URL(a.href,current).searchParams.get('v'):null});
    }
    if(op==='media'){
      if(!targetYouTube||!media||!['/watch','/shorts'].some(p=>location.pathname.startsWith(p)))return output({error:'Aktiv YouTube pleyeri tapılmadı.'});
      const status=()=>({playing:!media.paused&&!media.ended,videoId:new URL(current).searchParams.get('v'),title:document.title.replace(/ - YouTube$/,''),volume:Math.round(media.volume*100),muted:media.muted,time:media.currentTime});
      if(d.action==='play'||(d.action==='toggle'&&media.paused)){const q=media.play();if(q?.catch)q.catch(()=>{});}
      if(d.action==='pause'||(d.action==='toggle'&&!media.paused&&d.wasPlaying))media.pause();
      if(d.action==='volume'){media.volume=d.level/100;}
      if(d.action==='seek'){media.currentTime=Math.max(0,Math.min(media.duration||Infinity,media.currentTime+d.amount));}
      if(d.action==='fullscreenStatus')return output({fullscreen:!!document.fullscreenElement});
      if(d.action==='fullscreen'){
        const promise=(document.getElementById('movie_player')??media).requestFullscreen?.();
        if(promise?.catch)promise.catch(()=>{});
        return output({requested:true,fullscreen:!!document.fullscreenElement});
      }
      if(d.action==='next'||d.action==='previous'){
        const el=document.querySelector(d.action==='next'?'.ytp-next-button':'.ytp-prev-button');
        if(!el||el.getAttribute('aria-disabled')==='true')return output({error:'Pleyerdə keçid düyməsi yoxdur.'});
        el.click();
      }
      return output(status());
    }
    return output({error:'Brauzer əməliyyatı tanınmadı.'});
  }.toString()+')('+JSON.stringify(verb)+','+JSON.stringify(payload)+')';
}
const targetTab=kind=>kind==='safari'?'current tab of front window':'active tab of front window';
const bodyFor=(kind,operation)=>`on run argv
    tell application id "${ids[kind]}"
      if (count of windows) is 0 then error "No window"
      ${operation}
    end tell
  end run`;
const delay=(ms,signal)=>new Promise((resolve,reject)=>{
  if(signal?.aborted){reject(Error('Əməliyyat dayandırıldı.'));return;}
  const done=()=>{signal?.removeEventListener('abort',abort);resolve();};
  const timer=setTimeout(done,ms);
  const abort=()=>{clearTimeout(timer);reject(Error('Əməliyyat dayandırıldı.'));};
  signal?.addEventListener('abort',abort,{once:true});
});
export function matchesNavigation(expected,actual){
  try{
    const a=new URL(expected),b=new URL(actual);
    if(a.href===b.href)return true;
    const comparableHost=a.hostname.replace(/^www\./,'')===b.hostname.replace(/^www\./,'')||(isGoogle(a.hostname)&&isGoogle(b.hostname));
    if(!comparableHost||a.protocol!==b.protocol||a.pathname.replace(/\/$/,'')!==b.pathname.replace(/\/$/,''))return false;
    return [...a.searchParams].every(([key,value])=>b.searchParams.getAll(key).includes(value));
  }catch{return false;}
}
export class Browser {
  constructor({apps,clipboard,confirm}){Object.assign(this,{apps,clipboard,confirm});this.current='safari';}
  async select(kind,signal){
    if(kind==='active'||!kind){
      const front=await this.apps.front(signal).catch(()=>null);
      if(aliases[front?.name])this.current=aliases[front.name];
      return this.current;
    }
    if(!Object.hasOwn(ids,kind))throw Error('Brauzer adı dəstəklənmir.');
    this.current=kind;
    return kind;
  }
  async url(kind,signal){
    if(kind==='firefox')throw Error('Firefox üçün bu əməliyyat Accessibility vasitəsilə mövcuddur.');
    const raw=await apple(bodyFor(kind,'return URL of '+targetTab(kind)),[],signal);
    if(!raw||raw==='missing value')throw Object.assign(Error('Brauzerdə açıq sayt yoxdur.'),{code:'APP_NOT_READY'});
    return raw;
  }
  async open(kind,input,signal){
    const url=publicURL(input);
    await this.apps.launch(kind,signal,url);
    if(kind==='firefox')return {requested:url,verified:false,message:'Firefox-a link verildi. Açıq tab təsdiqlənmədi.'};
    let why;
    for(let attempt=0;attempt<3;attempt++){
      signal?.throwIfAborted();
      try{
        const current=await this.url(kind,signal);
        if(matchesNavigation(url,current))return {opened:current,verified:true};
        if(/^(consent|accounts)\.google\./i.test(new URL(current).hostname)){
          why='Google razılıq və ya giriş səhifəsi göstərir. Brauzerdə həmin addımı tamamla.';break;
        }
      }catch(e){
        if(signal?.aborted)throw e;
        why=e.message;
        if(e.code!=='APP_NOT_READY')break;
      }
      if(attempt<2)await delay(attempt===0?350:650,signal);
    }
    return {requested:url,verified:false,message:why??'Link brauzerə verildi. Açıq tabın ünvanı təsdiqlənmədi.'};
  }
  async runCode(kind,verb,data,signal,{reuse,target}={}){
    if(kind==='firefox')throw Error('Firefox bu birbaşa brauzer əməliyyatını dəstəkləmir.');
    const current=reuse??await this.url(kind,signal);
    publicURL(current);
    if(target&&(!Number.isSafeInteger(target.index)||!Number.isSafeInteger(target.window)))throw Error('Brauzer tabı yanlışdır.');
    const tab=target?'tab '+target.index+' of window id '+target.window:targetTab(kind);
    const line=kind==='safari'?'return do JavaScript (item 1 of argv) in '+tab:
      'tell '+tab+' to return execute javascript (item 1 of argv)';
    let raw;
    try{raw=await apple(bodyFor(kind,line),[browserCode(verb,{...data,expected:current})],signal);}
    catch(e){
      if(signal?.aborted||e.code!=='MAC_OPERATION_FAILED')throw e;
      throw Object.assign(Error('Brauzer daxili əmri qəbul etmədi. Automation və Allow JavaScript from Apple Events seçimlərini yoxla.'),{code:'BROWSER_COMMAND'});
    }
    let value;try{value=JSON.parse(raw);}catch{throw Error('Brauzer nəticəsi oxunmadı.');}
    if(value.error)throw Error(value.error);
    return value;
  }
  async videoTab(kind,id,signal){
    if(kind==='firefox'||!idPattern.test(id??''))return null;
    const raw=await apple(bodyFor(kind,`set matchingTabs to ""
      repeat with w in windows
        set k to 0
        repeat with t in tabs of w
          set k to k + 1
          try
            set u to URL of t as text
            if u contains "youtube.com/watch?" and u contains (item 1 of argv) then
              set matchingTabs to matchingTabs & ((id of w) as text) & tab & (k as text) & tab & u & linefeed
            end if
          end try
        end repeat
      end repeat
      return matchingTabs`),[id],signal);
    const rows=raw.split('\n').map(line=>line.split('\t')).map(([win,index,url])=>{
      try{
        const parsed=new URL(url);
        if(isYT(parsed.hostname)&&parsed.pathname==='/watch'&&parsed.searchParams.get('v')===id)
          return {window:Number(win),index:Number(index),url:parsed.href};
      }catch{}
      return null;
    }).filter(Boolean);
    return rows.length===1?rows[0]:null;
  }
  async search(kind,query,signal){
    const url='https://www.google.com/search?'+new URLSearchParams({q:query});
    const result=await this.open(kind,url,signal);
    if(result.verified&&isGoogle(new URL(result.opened).hostname))return {opened:result.opened,query,verified:true};
    return result;
  }
  async result(kind,rank,signal){
    let rows=[];
    for(let i=0;i<3;i++){
      try{({rows}=await this.runCode(kind,'google',{},signal));}catch(e){if(i===2||e.code!=='APP_NOT_READY')throw e;}
      if(rows.length>=rank)break;
      await delay(420,signal);
    }
    const item=rows[rank-1];
    if(!item)throw Error('Bu sırada təsdiqlənə bilən orqanik nəticə tapılmadı.');
    return {...await this.open(kind,item.url,signal),title:item.title,rank};
  }
  async tab(kind,action,signal){
    if(kind==='firefox')throw Error('Firefox üçün qrafik qısayol əməliyyatından istifadə et.');
    const active=targetTab(kind);
    const command={close:'close '+active,back:'go back',forward:'go forward',
      new:kind==='safari'?'tell front window to set current tab to (make new tab at end of tabs)':
        'tell front window to make new tab at end of tabs',next:kind==='safari'?
        'tell front window to set current tab to tab ((index of current tab) mod (count of tabs) + 1)':
        'tell front window to set active tab index to ((active tab index) mod (count of tabs) + 1)'};
    let line=command[action];
    if(!line)throw Error('Tab əməliyyatı tanınmadı.');
    if(['back','forward'].includes(action)){
      const current=await this.url(kind,signal);
      if(kind==='safari')line=(action==='back'?'go back ':'go forward ')+active;
      else line='tell '+active+' to '+line;
      await apple(bodyFor(kind,line),[],signal);
      for(let i=0;i<9;i++){
        const url=await this.url(kind,signal).catch(()=>current);
        if(url!==current)return {url,verified:true};
        await delay(200,signal);
      }
      return {requested:action,verified:false};
    }
    const n=async()=>Number(await apple(bodyFor(kind,'return count of tabs of front window'),[],signal).catch(()=> '0'));
    const before=await n();
    await apple(bodyFor(kind,line),[],signal);
    const after=await n();
    return {requested:action,verified:action==='new'?after>before:action==='close'?after<before:false};
  }
  async copy(kind,signal){
    const url=await this.url(kind,signal);
    publicURL(url);
    this.clipboard.writeText(url);
    return {copied:this.clipboard.readText()===url};
  }
  async fill(kind,fields,signal){
    const values=validFields(fields), url=publicURL(await this.url(kind,signal));
    await this.confirm('Bu saytda formanı doldur',new URL(url).hostname+' · '+Object.keys(values).join(', ')+'\nSəhifə yazılan dəyərləri görə bilər.',signal);
    const result=await this.runCode(kind,'formFill',{fields:values},signal,{reuse:url});
    if(!result.filled)throw Error('Forma dəyərləri təsdiqlənmədi.');
    this.pending={kind,url,values,destination:result.destination,expires:Date.now()+120000};
    return {filled:true,host:new URL(result.destination).hostname,submitted:false};
  }
  async submit(kind,signal){
    const pending=this.pending;this.pending=null;
    if(!pending||pending.kind!==kind||pending.expires<Date.now())throw Error('Əvvəl formanı doldur.');
    await this.confirm('Qeydiyyat formasını göndər',pending.destination+'\n'+Object.entries(pending.values).map(([k,v])=>k+': '+v).join('\n'),signal);
    const result=await this.runCode(kind,'formSubmit',{fields:pending.values,destination:pending.destination},signal,{reuse:pending.url});
    await delay(500,signal);
    const url=await this.url(kind,signal).catch(()=>null);
    return {...result,verified:false,changedPage:!!url&&url!==pending.url};
  }
}

export class YouTube {
  constructor({browser,vault,store}){Object.assign(this,{browser,vault,store});this.queue=[];this.index=-1;}
  async search(search,preferred,signal){
    const kind=await this.browser.select(preferred,signal), key=this.vault.get('youtube');
    let ids=[];
    if(key){
      try{
        const query=new URLSearchParams({q:search,part:'snippet',type:'video',maxResults:'6',safeSearch:'moderate',key});
        const result=await request('https://www.googleapis.com/youtube/v3/search?'+query,{signal},12000);
        ids=(result.items??[]).map(row=>row.id?.videoId).filter(x=>idPattern.test(x??''));
      }catch(e){if(signal?.aborted)throw e;}
    }
    if(!ids.length){
      const url='https://www.youtube.com/results?'+new URLSearchParams({search_query:search});
      const opened=await this.browser.open(kind,url,signal);
      if(!opened.verified)return {openedSearch:url,verified:false,message:opened.message};
      let why;
      for(let attempt=0;attempt<3;attempt++){
        try{({ids}=await this.browser.runCode(kind,'youtubeResults',{},signal));}
        catch(e){if(signal?.aborted)throw e;why=e.message;if(e.code!=='APP_NOT_READY')break;}
        if(ids.length)break;
        if(attempt<2)await delay(460,signal);
      }
      if(!ids.length)return {openedSearch:url,verified:false,message:why??'YouTube axtarışı açıldı. Başlada biləcəyim video tapılmadı.'};
    }
    this.queue=ids;this.index=0;
    return this.playId(kind,ids[0],signal);
  }
  async playId(kind,id,signal){
    if(!idPattern.test(id??''))throw Error('Video ID etibarlı deyil.');
    this.kind=kind;
    const url='https://www.youtube.com/watch?v='+encodeURIComponent(id);
    const opened=await this.browser.open(kind,url,signal);
    if(!opened.verified)return {requested:url,playing:false,verified:false,message:opened.message};
    let initiated=false, why;
    for(let i=0;i<3;i++){
      try{
        const status=await this.browser.runCode(kind,'media',{action:'status'},signal,{reuse:opened.opened});
        if(status.videoId===id&&status.playing)return {title:status.title,opened:url,playing:true,verified:true};
        if(!initiated&&i<2){
          initiated=true;
          await this.browser.runCode(kind,'media',{action:'play'},signal,{reuse:opened.opened});
        }
      }catch(e){
        if(signal?.aborted)throw e;why=e.message;
        if(e.code&&e.code!=='APP_NOT_READY')break;
      }
      if(i<2)await delay(520,signal);
    }
    return {opened:url,playing:false,verified:false,message:why??'YouTube videosu açıldı. Oynatmanı brauzerdə başlat.'};
  }
  async history(kind,signal){
    await this.browser.open(kind,'https://www.youtube.com/feed/history',signal);
    for(let i=0;i<3;i++){
      try{
        const {id}=await this.browser.runCode(kind,'youtubeHistory',{},signal);
        if(idPattern.test(id??''))return this.playId(kind,id,signal);
      }catch(e){if(signal?.aborted||e.code&&e.code!=='APP_NOT_READY')throw e;}
      if(i<2)await delay(350,signal);
    }
    return {openedHistory:true,verified:false,message:'YouTube tarixçəsi açıldı. Son video təsdiqlənmədi.'};
  }
  async control(action,{kind,level,amount,signal}={}){
    kind=kind??this.kind??await this.browser.select('active',signal);
    if(['next','previous'].includes(action)&&this.queue.length){
      const next=this.index+(action==='next'?1:-1);
      if(this.queue[next]){this.index=next;return this.playId(kind,this.queue[next],signal);}
    }
    const before=await this.browser.runCode(kind,'media',{action:'status'},signal);
    if(action==='status')return before;
    const result=await this.browser.runCode(kind,'media',{action,level,amount,wasPlaying:before.playing},signal);
    await delay(250,signal);
    if(action==='fullscreen'){
      const value=await this.browser.runCode(kind,'media',{action:'fullscreenStatus'},signal).catch(()=>null);
      return {requested:true,verified:!!value?.fullscreen};
    }
    const status=await this.browser.runCode(kind,'media',{action:'status'},signal).catch(()=>null);
    return {...result,...status,verified:!!status&&(action==='volume'?status.volume===level:
      action==='pause'?!status.playing:action==='play'?status.playing:action==='toggle'?status.playing!==before.playing:
      ['next','previous'].includes(action)?status.videoId!==before.videoId:action==='seek'?Math.abs(status.time-before.time)>1:false)};
  }
  async duck(){
    if(!this.kind||this.ducked)return;
    const state=await this.control('status',{kind:this.kind});
    if(!state.playing||state.muted||state.volume<5)return;
    const reduced=Math.ceil(state.volume*.25);
    const result=await this.control('volume',{kind:this.kind,level:reduced});
    if(result.verified)this.ducked={kind:this.kind,id:state.videoId,volume:state.volume,reduced};
  }
  async unduck(){
    if(!this.ducked)return;
    const old=this.ducked;this.ducked=null;
    const now=await this.control('status',{kind:old.kind}).catch(()=>null);
    if(now?.videoId===old.id){
      if(now.volume===old.reduced)await this.control('volume',{kind:old.kind,level:old.volume});
      return;
    }
    const target=await this.browser?.videoTab(old.kind,old.id).catch(()=>null);
    if(!target)return;
    const options={target,reuse:target.url};
    const state=await this.browser.runCode(old.kind,'media',{action:'status'},undefined,options);
    if(state.videoId===old.id&&state.volume===old.reduced)
      await this.browser.runCode(old.kind,'media',{action:'volume',level:old.volume},undefined,options);
  }
}

export { browserCode };
