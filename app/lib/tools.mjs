import { fileURLToPath } from 'node:url';
import { basename, extname } from 'node:path';
import { stat,readFile } from 'node:fs/promises';
import { isMac } from './mac.mjs';
import { publicURL,request } from './security.mjs';
import { generateSong } from './music.mjs';
import { AZ } from './config.mjs';
import { agentToolDescription } from './agent.mjs';
const str=(description)=>({type:'string',description});
const n=(description)=>({type:'number',description});
const pick=(...items)=>({type:'string',enum:items});
const bool={type:'boolean'};
const define=(name,description,properties={},required=[])=>({name,description,
  parameters:{type:'object',properties,required}});
export const declarations=[
  define('computer_task',agentToolDescription,{steps:str('Validated action plan as a JSON array')},['steps']),
  define('clock','Real local date and time, optionally an IANA timezone.',{timezone:str('Example: Asia/Baku')}),
  define('calculate','Calculate a numeric expression. Supports + - * / % ^ and parentheses.',{expression:str('Expression')},['expression']),
  define('timer','Set a countdown timer in seconds, up to one day.',{seconds:n('1 to 86400'),title:str('Timer name')},['seconds']),
  define('stopwatch','Start, stop, read or reset stopwatch.',{action:pick('start','stop','status','reset')},['action']),
  define('reminder','Set or list reminders and local daily plans.',{action:pick('set','list'),title:str('Reminder text'),at:str('Future ISO 8601 with timezone offset')},['action']),
  define('weather','Get weather forecast for one city.',{city:str('City'),days:n('1 to 7')},['city']),
  define('web_search','Search authoritative online sources for current or uncertain facts or news.',{query:str('Search query')},['query']),
  define('system_info','Read Mac system, battery, Bluetooth or Internet status.',{kind:pick('system','battery','bluetooth','internet')},['kind']),
  define('open_app','Open an allowlisted macOS application.',{app:pick('safari','spotify','music','calendar','mail','notes','finder','calculator','settings','chrome','reminders')},['app']),
  define('open_site','Open a public HTTPS website after desktop approval.',{url:str('HTTPS URL')},['url']),
  define('volume','Set the Mac volume or change it by a signed step; omit both to read.',{level:n('0 to 100'),change:n('−100 to 100')}),
  define('display','Set brightness if helper exists, or open Displays Settings.',{level:n('0 to 100'),open:bool}),
  define('music','Control music. Use search for a named track, artist or genre. Use recommend for personal taste.',{
    action:pick('play','pause','next','previous','playlist','search','recommend','status','volume','toggle'),
    source:pick('spotify','apple','youtube'),query:str('Artist, track, playlist or genre'),level:n('0 to 100')},['action']),
  define('original_song','Generate and sing an original song with optional paid Lyria and separate desktop confirmation.',{
    prompt:str('Topic, mood, lyrics or performance style'),genre:pick('pop','rep','rok','Azərbaycan','meyxana','instrumental','klassik'),
    full:bool},['prompt','genre']),
  define('calendar_read','Read events for today, tomorrow or a specific date; requires desktop approval.',{date:str('YYYY-MM-DD, today or tomorrow')}),
  define('gmail_read','Read latest inbox messages with desktop confirmation.',{limit:n('1 to 5')}),
  define('document_read','Read one document selected by the owner in the desktop picker. Cloud transfer requires confirmation.'),
  define('memory_save','Save an explicitly requested personal fact; asks for desktop confirmation during cloud use.',{
    text:str('What the user explicitly asked to remember')},['text']),
  define('memory_read','Read local notes and previous conversation. Returning private content to a cloud model requires desktop confirmation.',{
    query:str('Optional filter'),kind:pick('fact','chat','music','any')}),
  define('memory_forget','Delete a single local note by its numerical ID after desktop confirmation.',{id:n('Note ID')},['id'])
];
const defByName=new Map(declarations.map(d=>[d.name,d]));
export function validateArgs(name,args){
  const spec=defByName.get(name);
  if(!spec || !args || typeof args!=='object' || Array.isArray(args))throw new Error('Əməliyyat icazəli deyil.');
  const values=Object.create(null);
  for(const [key,v] of Object.entries(args)){
    if(!Object.hasOwn(spec.parameters.properties,key))throw new Error('Parametr icazəli deyil.');
    const rule=spec.parameters.properties[key];
    if(typeof v!==rule.type || (rule.enum&&!rule.enum.includes(v)) ||
      (rule.type==='number'&&!Number.isFinite(v)) || (rule.type==='string'&&v.length>(name==='computer_task'?28000:3000)))
      throw new Error('Parametr yanlışdır: '+key);
    values[key]=v;
  }
  for(const key of spec.parameters.required)if(!(key in values))throw new Error('Parametr çatışmır: '+key);
  return values;
}
export function calculate(input){
  const source=input.replace(/\s+/g,'').replace(/,/g,'.').replace(/[×·]/g,'*').replace(/÷/g,'/');
  const tokens=source.match(/(?:\d+(?:\.\d*)?|\.\d+)|[+*/^%()-]/g)||[];
  if(!tokens.length||tokens.length>160||tokens.join('')!==source)throw new Error('Riyazi ifadə yanlışdır.');
  let i=0;
  const ops={'+':1,'-':1,'*':2,'/':2,'%':2,'^':3};
  function expression(min=0){
    let next=tokens[i++], left;
    if(next==='('){left=expression();if(tokens[i++]!==')')throw new Error('Mötərizə bağlanmayıb.');}
    else if(next==='+'||next==='-')left=(next==='-'?-1:1)*expression(3);
    else if(next!==undefined&&/^\d|^\./.test(next))left=Number(next);
    else throw new Error('Rəqəm gözlənilirdi.');
    while((ops[tokens[i]]??-1)>=min){
      const op=tokens[i++], right=expression(ops[op]+(op==='^'?0:1));
      switch(op){
        case '+':left+=right;break;
        case '-':left-=right;break;
        case '*':left*=right;break;
        case '/':left/=right;break;
        case '%':left%=right;break;
        case '^':left**=right;break;
      }
    }
    return left;
  }
  const result=expression();
  if(i!==tokens.length||!Number.isFinite(result))throw new Error('İfadənin etibarlı sonlu nəticəsi yoxdur.');
  return result;
}
const clamp=(x,min,max)=>Math.min(max,Math.max(min,Math.round(x)));
const weatherCodes={0:'Açıq',1:'Əsasən açıq',2:'Qismən buludlu',3:'Buludlu',45:'Duman',48:'Duman',51:'Çiskin',
  53:'Çiskin',55:'Çiskin',61:'Yağış',63:'Yağış',65:'Güclü yağış',71:'Qar',73:'Qar',75:'Güclü qar',80:'Leysan',
  81:'Leysan',82:'Güclü leysan',95:'Tufan',96:'Tufan və dolu',99:'Tufan və dolu'};
async function weather(city,days,signal){
  const names={'bakı':'Baku','gəncə':'Ganja','şəki':'Sheki','sumqayıt':'Sumqayit'};
  const q=names[city.trim().toLocaleLowerCase('az')]??city.trim();
  const list=await request('https://geocoding-api.open-meteo.com/v1/search?'+new URLSearchParams({name:q,count:'1',language:'en'}),{signal},9000);
  const x=list.results?.[0];
  if(!x)throw new Error('Şəhər tapılmadı.');
  const data=await request('https://api.open-meteo.com/v1/forecast?'+new URLSearchParams({
    latitude:x.latitude,longitude:x.longitude,forecast_days:clamp(days,1,7),timezone:'auto',
    daily:'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max'}),{signal},9000);
  return {city:x.name,country:x.country,timezone:data.timezone,source:'https://open-meteo.com/',
    forecast:data.daily.time.map((date,i)=>({date,condition:weatherCodes[data.daily.weather_code[i]]??'Kod '+data.daily.weather_code[i],
      minC:data.daily.temperature_2m_min[i],maxC:data.daily.temperature_2m_max[i],rainPercent:data.daily.precipitation_probability_max[i]}))};
}
async function grounded(vault,settings,query,signal){
  if(!settings.cloud)throw new Error('Bulud axtarışı deaktivdir.');
  const key=vault.get('gemini');
  if(key){
    const data=await request('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(settings.searchModel)+':generateContent',{
      method:'POST',headers:{'x-goog-api-key':key,'Content-Type':'application/json'},signal,
      body:JSON.stringify({contents:[{parts:[{text:`Research objectively, consult primary sources, date the findings and respond in the query language. Query: ${query}`}]}],
        tools:[{googleSearch:{}}],generationConfig:{maxOutputTokens:1300}})},45000);
    const answer=data.candidates?.[0];
    const sources=(answer?.groundingMetadata?.groundingChunks??[]).flatMap(x=>x.web?.uri?[{title:x.web.title,url:x.web.uri}]:[]).slice(0,8);
    if(!sources.length)throw new Error('Axtarış yoxlana bilən istinad qaytarmadı.');
    return {text:(answer.content?.parts??[]).filter(p=>!p.thought).map(p=>p.text).join('\n').slice(0,4500),sources};
  }
  const openai=vault.get('openai');
  if(!openai)throw new Error('İnternet axtarışı üçün Gemini və ya OpenAI API açarı lazımdır.');
  const data=await request('https://api.openai.com/v1/responses',{
    method:'POST',headers:{Authorization:'Bearer '+openai,'Content-Type':'application/json'},signal,
    body:JSON.stringify({model:'gpt-5-mini',tools:[{type:'web_search'}],tool_choice:'required',max_output_tokens:1800,
      input:'Search authoritative sources. Include dates and answer in query language. Query: '+query})},45000);
  const output=(data.output??[]).filter(x=>x.type==='message').flatMap(x=>x.content??[]).filter(x=>x.type==='output_text');
  const sources=output.flatMap(x=>x.annotations??[]).filter(x=>x.type==='url_citation').map(x=>({title:x.title,url:x.url})).slice(0,8);
  if(!sources.length)throw new Error('Axtarış yoxlana bilən istinad qaytarmadı.');
  return {text:output.map(x=>x.text).join('\n').slice(0,4500),sources};
}
function calendarBounds(day,now=new Date()){
  const d=new Date(now);d.setHours(0,0,0,0);
  if(day==='tomorrow')d.setDate(d.getDate()+1);
  else if(day && day!=='today'){
    const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
    if(!match)throw new Error('Tarixi YYYY-MM-DD formatında ver.');
    const [_,year,month,date]=match.map(Number);
    d.setFullYear(year,month-1,date);
    if(d.getFullYear()!==year || d.getMonth()!==month-1 || d.getDate()!==date)throw new Error('Tarix yanlışdır.');
  }
  const end=new Date(d);end.setDate(d.getDate()+1);
  return [d.toISOString(),end.toISOString()];
}
export async function extractDocument(path){
  const extension=extname(path).toLowerCase();
  if(!['.txt','.md','.csv','.json','.pdf'].includes(extension))throw new Error('Fayl formatı dəstəklənmir.');
  if((await stat(path)).size>10*1024*1024)throw new Error('Sənəd 10 MB limitini keçir.');
  const data=await readFile(path);
  if(extension!=='.pdf')return data.toString('utf8').slice(0,10000);
  const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');
  const standardFontDataUrl=fileURLToPath(new URL('../../standard_fonts/',import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs')));
  const task=getDocument({data:new Uint8Array(data),disableFontFace:true,useSystemFonts:false,standardFontDataUrl});
  try{
    const pdf=await task.promise;
    let text='';
    for(let i=1;i<=Math.min(pdf.numPages,25)&&text.length<10000;i++){
      const page=await pdf.getPage(i);
      const content=await page.getTextContent();
      text+=content.items.map(x=>x.str??'').join(' ')+'\n';
    }
    if(!text.trim())throw new Error('PDF-də mətn qatı yoxdur. Skan edilmiş sənəd üçün OCR lazımdır.');
    return text.slice(0,10000);
  }finally{await task.destroy();}
}
export class Tools {
  constructor(deps){Object.assign(this,deps);this.stopwatch={elapsed:0,since:0};this.privateResults=0;}
  async run(name,input,{cloud=false,signal,intent=''}={}){
    const args=validateArgs(name,input);
    const s=this.store.settings();
    if(signal?.aborted)throw new Error('Əməliyyat dayandırıldı.');
    const consent=(title,detail)=>this.confirm(title,detail,signal);
    switch(name){
      case 'computer_task':
        if(!this.agent)throw Error('Mac idarəetmə modulu hazır deyil.');
        this.privateResults++;
        return this.agent.run(args.steps,{cloud,signal,intent});
      case 'clock':return {time:new Intl.DateTimeFormat('az-AZ',{dateStyle:'full',timeStyle:'short',timeZone:args.timezone}).format(new Date())};
      case 'calculate':return {number:calculate(args.expression)};
      case 'timer':{
        const due=Date.now()+clamp(args.seconds,1,86400)*1000;
        return {id:this.store.remind(args.title||'Taymer bitdi',due),due:new Date(due).toISOString()};
      }
      case 'stopwatch':{
        const w=this.stopwatch,now=Date.now();
        if(args.action==='start'&&!w.since)w.since=now;
        if(args.action==='stop'&&w.since){w.elapsed+=now-w.since;w.since=0;}
        if(args.action==='reset')this.stopwatch={elapsed:0,since:0};
        return {seconds:args.action==='reset'?0:(w.elapsed+(w.since?now-w.since:0))/1000,running:!!this.stopwatch.since};
      }
      case 'reminder':{
        if(args.action==='list')return {items:this.store.reminders()};
        const due=Date.parse(args.at);
        if(!args.title || !/(?:Z|[+-]\d{2}:\d{2})$/.test(args.at??'')||!Number.isFinite(due)||due<=Date.now())
          throw new Error('Xatırlatma üçün gələcək tarix, saat və saat qurşağı lazımdır.');
        return {id:this.store.remind(args.title,due),due:args.at};
      }
      case 'weather':return weather(args.city||s.climateCity,args.days??3,signal);
      case 'web_search':{
        if(!s.cloud||!(this.vault.has('gemini')||this.vault.has('openai')))throw new Error('Axtarış üçün bulud AI və API açarı lazımdır.');
        if(this.store.usage().day.searches>=s.searchDaily)throw new Error('Gündəlik axtarış limiti dolub.');
        this.store.addUsage('search');
        const result=await grounded(this.vault,s,args.query,signal);
        this.emit('sources',result.sources);
        return result;
      }
      case 'system_info':
        if(args.kind==='battery')return this.mac.battery();
        if(args.kind==='bluetooth')return this.mac.bluetooth();
        if(args.kind==='internet'){
          const r=await fetch('https://www.apple.com/library/test/success.html',{signal:AbortSignal.timeout(4000)}).catch(()=>null);
          return {connected:!!r?.ok};
        }
        if(cloud){
          const {os,version,arch,cpu,memoryGB}=await this.mac.diagnostics();
          return {os,version,arch,cpu,memoryGB};
        }
        return this.mac.diagnostics();
      case 'open_app':return this.apps?this.apps.open(args.app,signal):{opened:await this.mac.openApp(args.app)};
      case 'open_site':{
        const url=publicURL(args.url);
        await consent('Saytı aç',url);
        await this.shell.openExternal(url);return {opened:url};
      }
      case 'volume': {
        const current=args.change===undefined?0:await this.mac.volume();
        const level=args.level??(args.change===undefined?undefined:current+args.change);
        return {level:await this.mac.volume(level)};
      }
      case 'display':
        if(args.open || args.level===undefined){await this.mac.audioSettings('display');return {opened:true};}
        return {level:await this.mac.brightness(args.level)};
      case 'music':{
        if(args.action==='volume'&&args.level===undefined)throw new Error('Səs səviyyəsini rəqəmlə ver.');
        const result=await this.music.perform(args.action,{query:args.query,source:args.source,volume:args.level,signal});
        if(s.remember&&['search','playlist'].includes(args.action)&&args.query)this.store.add('music',args.query);
        return result;
      }
      case 'original_song':{
        if(!s.paidMusic||!s.cloud)throw new Error('Ödənişli Lyria Ayarlarda aktiv edilməlidir.');
        if(this.store.usage().day.songs>=s.songDaily)throw new Error('Bu gün üçün mahnı limiti dolub.');
        await consent('Ödənişli Lyria sorğusu',args.genre+' · '+(args.full?'$0.08':'$0.04')+' · '+args.prompt.slice(0,300));
        if(this.store.usage().day.songs>=s.songDaily)throw new Error('Bu gün üçün mahnı limiti dolub.');
        const song=await generateSong(this.vault.get('gemini'),{...args,language:AZ[s.language]},
          price=>this.store.addUsage('lyria',0,price),signal);
        this.emit('song',song,cloud);
        return {generated:true,playback:'queued',lyrics:song.text.slice(0,2400)};
      }
      case 'calendar_read':
        await consent('Təqvimi oxu',cloud?'Tədbir adları və vaxtlar seçilmiş AI provayderinə göndəriləcək.':'Tədbirlər bu Mac-də göstəriləcək.');
        this.privateResults++;
        return {events:await this.accounts.events(...calendarBounds(args.date))};
      case 'gmail_read':
        await consent('Gmail məktublarını oxu',cloud?'Məktub mətnləri seçilmiş AI provayderinə göndəriləcək.':'Məktublar bu Mac-də göstəriləcək.');
        this.privateResults++;
        return {messages:await this.accounts.mail(clamp(args.limit??3,1,5))};
      case 'document_read':{
        const file=await this.pickDocument();
        if(!file)throw new Error('Sənəd seçilmədi.');
        if(cloud)await consent('Sənədi AI ilə paylaş',basename(file)+' · ilk 10 000 simvol göndəriləcək.');
        if(signal?.aborted)throw new Error('Əməliyyat dayandırıldı.');
        this.privateResults++;
        return {name:basename(file),text:await extractDocument(file)};
      }
      case 'memory_save':
        if(cloud)await consent('Yaddaşa yaz',args.text.slice(0,300));
        return {id:this.store.add('fact',args.text)};
      case 'memory_read':{
        if(cloud)await consent('Yaddaşı AI ilə paylaş','Uyğun maksimal 8 yerli qeyd göndəriləcək.');
        this.privateResults++;
        const result=this.store.list(null,250).filter(x=>!args.kind||args.kind==='any'||x.kind===args.kind||
          (args.kind==='chat'&&['user','assistant'].includes(x.kind)))
          .filter(x=>!args.query||x.body.toLocaleLowerCase('az').includes(args.query.toLocaleLowerCase('az'))).slice(0,8);
        return {records:result.map(x=>({id:x.id,kind:x.kind,body:x.body.slice(0,800)}))};
      }
      case 'memory_forget':
        await consent('Yaddaş qeydini sil','Qeyd №'+args.id+' silinəcək.');
        return {deleted:!!this.store.remove(args.id)};
      default:throw new Error('Əməliyyat icazəli deyil.');
    }
  }
}
export function localCommand(text){
  const clean=text.trim(), lower=clean.toLocaleLowerCase('az');
  const match=(r)=>lower.match(r);
  if(match(/(saat neçə|what time|tarix nə|bugünün tarixi)/u))return ['clock',{}];
  if(match(/(batareya|battery|şarj neçə)/u))return ['system_info',{kind:'battery'}];
  if(match(/(bluetooth|jbl bağlan)/u))return ['system_info',{kind:'bluetooth'}];
  if(match(/(internet var|internet bağlan|online am|am i online)/u))return ['system_info',{kind:'internet'}];
  if(match(/(sistem məlumat|system info)/u))return ['system_info',{kind:'system'}];
  if(match(/(saniyəölçən|stopwatch)/u))return ['stopwatch',{action:match(/(dayan|stop)/u)?'stop':
    match(/(sıfırla|reset)/u)?'reset':match(/(göstər|neçə|status)/u)?'status':'start'}];
  const timer=match(/(\d+)\s*(saniyə|dəqiqə|saat|seconds?|minutes?|hours?).{0,22}(taymer|timer)|(taymer|timer).{0,22}?(\d+)\s*(saniyə|dəqiqə|saat|seconds?|minutes?|hours?)/u);
  if(timer){const unit=timer[2]??timer[6];return ['timer',{seconds:Number(timer[1]??timer[5])*(/saat|hour/.test(unit)?3600:/dəqiqə|minute/.test(unit)?60:1)}];}
  const vol=match(/(?:səsi|volume)\D{0,16}(\d{1,3})/u);
  if(vol)return ['volume',{level:Number(vol[1])}];
  if(match(/səsi (artır|azalt)/u))return ['volume',{change:lower.includes('artır')?10:-10}];
  const app=match(/(safari|spotify|music|calendar|mail|notes|finder|calculator|settings|chrome|reminders)(?:[-–][\p{L}]+)?\s+(aç|open)|open\s+(safari|spotify|music|calendar|mail|notes|finder|calculator|settings|chrome|reminders)/u);
  if(app)return ['open_app',{app:app[1]??app[3]}];
  if(match(/^(?:gündəlik xəbər|son xəbər|latest news|bugünkü xəbər)/u))
    return ['web_search',{query:'Bu günün əsas beynəlxalq xəbərlərini tarix və mənbələrlə Azərbaycan dilində xülasə et.'}];
  const find=clean.match(/^(?:axtar|search)\s*[: ]\s*(.+)$/iu);
  if(find)return ['web_search',{query:find[1]}];
  const reminder=clean.match(/^(?:xatırlat|remind)\s+(\d{4}-\d{2}-\d{2}T\S+)\s+(.+)$/iu);
  if(reminder)return ['reminder',{action:'set',at:reminder[1],title:reminder[2]}];
  if(match(/(?:^| )(hesabla|calculate) /u)){
    const expression=lower.replace(/^.*?(?:hesabla|calculate) /u,'').trim();
    if(/^[0-9 .,+*/^%()×·÷-]+$/u.test(expression))return ['calculate',{expression}];
  }
  if(match(/(növbəti|mahnını dəyiş|next track)/u))return ['music',{action:'next'}];
  if(match(/(əvvəlki mahnı|previous track)/u))return ['music',{action:'previous'}];
  if(match(/(musiqiyə davam|resume music)/u))return ['music',{action:'play'}];
  if(match(/(mahnını dayandır|musiqini dayandır|pause music)/u))return ['music',{action:'pause'}];
  if(match(/(hansı mahnı|what song)/u))return ['music',{action:'status'}];
  if(match(/(playlistimi aç|open my playlist)/u))return ['music',{action:'playlist'}];
  if(match(/(mənim zövqümə|recommend (music|a song))/u))return ['music',{action:'recommend'}];
  const memory=clean.match(/^(?:yadda saxla|bunu yadında saxla)\s*[:,-]?\s*(.+)$/iu);
  if(memory)return ['memory_save',{text:memory[1]}];
  if(match(/(xatırlatmalar|reminders)/u))return ['reminder',{action:'list'}];
  if(match(/(sabahkı görüş|tomorrow.*meeting)/u))return ['calendar_read',{date:'tomorrow'}];
  if(match(/(son e.?mail|son məktub|latest email)/u))return ['gmail_read',{}];
  if(match(/(sənədi oxu|read (a|the) document)/u))return ['document_read',{}];
  if(match(/(nə barədə danışmışdıq|yaddaşımı oxu)/u))return ['memory_read',{kind:'chat'}];
  if(match(/hava.*(?:necə|proqnoz)|weather/u)){
    const city=clean.match(/([\p{L}]+?)(?:da|də)\s+hava/iu)?.[1];
    return ['weather',{city:city??(/weather/i.test(clean)?clean.match(/weather in ([\p{L} ]+)/iu)?.[1]:null)??'Bakı'}];
  }
  if(match(/(mahnı aç|musiqi aç|mahnı səsləndir|instrumental musiqi)/u)){
    const query=clean.replace(/(?:mənə\s+)?(?:bir\s+)?(?:mahnı|musiqi)\s+(?:aç|səsləndir).*$/iu,'').trim();
    return ['music',{action:'search',query:query||'Azərbaycan musiqisi'}];
  }
  return null;
}
export function resultText(name,value){
  if(name==='clock')return value.time;
  if(name==='calculate')return 'Nəticə '+value.number;
  if(name==='timer'||name==='reminder'&&value.due)return 'Qurdum. '+new Date(value.due).toLocaleString('az-AZ')+' vaxtında xəbər verəcəyəm.';
  if(name==='system_info'&&value.percent!==undefined)return 'Batareya '+value.percent+' faizdir.';
  if(name==='system_info'&&value.jblConnected!==undefined)return value.jblConnected?'JBL qoşulub.':'JBL qoşulu görünmür.';
  if(name==='system_info'&&value.connected!==undefined)return value.connected?'İnternet işləyir.':'İnternet bağlantısı yoxlanmadı.';
  if(name==='open_app')return value.message??(value.opened+' açıldı.');
  if(name==='volume')return 'Səs '+value.level+' faizdir.';
  if(name==='stopwatch')return 'Saniyəölçən '+value.seconds.toFixed(1)+' saniyə göstərir.';
  if(name==='memory_save')return 'Yaddaşa yazdım.';
  if(name==='music')return value.message??(value.played?'Səslənir: '+value.played:value.manualPlay?'Axtarışı açdım. Mahnını oradan başlada bilərsən.':
    value.track?'Mahnı '+value.track+', '+value.artist: value.action?'Musiqi əmri göndərildi.' :'Səslənən mahnı tapılmadı.');
  if(name==='weather')return value.city+'. '+value.forecast.map(d=>d.date+', '+d.condition+', '+d.minC+'–'+d.maxC+' dərəcə.').join(' ');
  if(name==='web_search')return value.text;
  if(name==='calendar_read')return value.events.map(x=>x.start+' '+x.title).join('. ')||'Görüş görünmür.';
  if(name==='gmail_read')return value.messages.map(x=>[x.from,x.subject,x.text].filter(Boolean).join('. ')).join('\n\n')||'Məktub görünmür.';
  if(name==='document_read')return value.name+'\n'+value.text;
  return JSON.stringify(value,null,2);
}
export async function localModel(settings,text,prompt,signal){
  const result=await request('http://127.0.0.1:11434/api/chat',{method:'POST',signal,
    headers:{'Content-Type':'application/json'},body:JSON.stringify({model:settings.localModel,stream:false,
      messages:[{role:'system',content:prompt},{role:'user',content:text}],options:{num_predict:500}})},55000)
    .catch(()=>{throw new Error('Lokal model cavab vermədi. Ollama işləməlidir və Ayarlardakı model endirilmiş olmalıdır.');});
  return result.message?.content||'Lokal model boş cavab qaytardı.';
}
