import { AudioDesk } from './audio.mjs';
const $=id=>document.getElementById(id);
const api=window.jarvis;
const query=(name,value)=>api.request(name,value);
const button=(id)=>$(id);
const defaultState={name:'Jarvis',state:'standby',label:'Gözləyir',mic:false,online:true};
let state={...defaultState}, settings={}, status={}, page='home', sound, toastTimer, pendingDevices=[];
const labels={standby:['Səni dinləməyə hazıram','“{name}” de və sualını ver.'],
  paused:['Mikrofon bağlıdır','Mikrofonu aç və “{name}” de.'],listening:['Dinləyirəm','Sualını və ya əmri de.'],
  thinking:['Cavabı hazırlayıram',''],speaking:['Danışıram',''],searching:['Məlumatı yoxlayıram',''],
  offline:['İnternet bağlantısı yoxdur','Lokal əmrlərdən istifadə edə bilərsən.'],music:['Musiqi səslənir','Müraciət etmək üçün “{name}” de.'],
  error:['Bağlantıda xəta oldu','Ayrıntı aşağıda göstərilir.']};
function toast(text){
  if(!text)return;
  $('toast').textContent=text;$('toast').hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,5000);
}
const present=(e)=>toast(e?.message??String(e));
function listen(element,event,callback){
  element.addEventListener(event,async e=>{
    try{await callback(e);}catch(error){present(error);}
  });
}
const bind=(id,callback)=>listen($(id),'click',callback);
function elem(tag,options={}){
  const node=document.createElement(tag);
  if(options.class)node.className=options.class;
  if(options.text)node.textContent=options.text;
  return node;
}
function formatUsage(){
  const usage=status.usage;
  if(!usage)return;
  $('usage-min').textContent=(usage.day.seconds/60).toFixed(usage.day.seconds<60?1:0)+' dəq';
  $('usage-cost').textContent='$'+usage.month.usd.toFixed(3);
  $('usage-progress').max=settings.daily||1;
  $('usage-progress').value=usage.day.seconds/60;
}
function update(){
  document.body.dataset.state=state.state;
  $('brand').textContent=state.name.toLocaleUpperCase('az');
  $('state').textContent=state.label;
  $('net-label').textContent=state.online?'İnternet aktivdir':'İnternet bağlantısı yoxdur';
  $('net-dot').classList.toggle('off',!state.online);
  $('mic').setAttribute('aria-pressed',String(state.mic));
  $('mic').querySelector('span').textContent=state.mic?'Mikrofon açıqdır':'Mikrofonu aç';
  $('start').querySelector('span').textContent=state.active?'Söhbəti bitir':state.output?'Səsi dayandır':'Söhbətə başla';
  const [title,desc]=labels[state.state]??labels.standby;
  $('orb-label').textContent=title;
  $('orb-note').textContent=desc.replace('{name}',state.name);
  $('model-tag').textContent=state.live?state.model:state.configured&&state.cloud?state.model+' · hazır':'Lokal əmrlər';
  const output=status.devices?.find(x=>x.id===sound?.context?.sinkId);
  $('jbl-line').textContent=status.jbl?(output&&/jbl/i.test(output.label)?'Qoşulub · bu tətbiqin çıxışı':'Qoşulub'):
    (output?.label||'Qoşulu deyil · ehtiyat çıxış');
  $('track').textContent=state.track||'Musiqi səslənmir';
  const musicLabel=settings.musicSource==='apple'?'Apple Music':'Spotify';
  $('music-app').textContent=musicLabel;
  $('artist').textContent=state.artist||musicLabel;
  $('play-icon').setAttribute('href',state.playing?'#ic-pause':'#ic-play');
  const cover=$('cover');
  cover.hidden=!state.art;
  if(state.art&&cover.src!==state.art)cover.src=state.art;
  if(!state.art)cover.removeAttribute('src');
  if(status.notice)$('notice').textContent=status.notice;
  $('wake-install').textContent=status.wakeInstalled?'Lokal səs modelini yenilə':'Lokal səs modelini endir';
  formatUsage();
}
function chat(record){
  const list=$('chat');
  list.querySelector('.empty')?.remove();
  const message=elem('div',{class:'message '+(record.kind==='user'?'user':'assistant')});
  message.append(elem('span',{class:'role',text:record.kind==='user'?'Sən':state.name}),
    document.createTextNode(record.body));
  list.append(message);
  if(list.children.length>90)list.firstChild.remove();
  list.scrollTop=list.scrollHeight;
}
function sources(results){
  const list=$('sources');
  list.replaceChildren();
  for(const r of results){
    const b=elem('button',{text:r.title||'Mənbə'});
    b.title=r.url;
    listen(b,'click',()=>query('url',r.url));
    list.append(b);
  }
  list.hidden=!results.length;
}
async function selectPage(next){
  page=next;
  for(const block of document.querySelectorAll('.page'))block.hidden=block.id!==next;
  for(const b of document.querySelectorAll('.rail nav button'))b.classList.toggle('active',b.dataset.page===next);
  if(next==='agent')await loadAgent();
  if(next==='memory')await memory();
  if(next==='diagnostics')await Promise.all([diagnostics(),liveDiagnostics()]);
  if(next==='settings'){renderSettings();renderSecrets();await refresh();}
}
const setDefs={
  'profile-fields':[
    ['name','Assistentin adı'],['language','Əsas danışıq dili',{az:'Azərbaycan',en:'İngilis',tr:'Türk',ru:'Rus'}],
    ['voice','Səs',{low:'Kişi · qalın',high:'Qadın · incə'}],['speed','Danışıq sürəti (0.75–1.35×)',[.75,1.35,.05]],
    ['style','Danışıq üslubu',{'gündəlik':'Gündəlik','rəsmi':'Rəsmi'}],['length','Cavabın uzunluğu',{'qısa':'Qısa','orta':'Orta','ətraflı':'Ətraflı'}],
    ['tone','Səs tonu'],['humor','Yumor səviyyəsi',[0,5,1]],['personality','Şəxsiyyət','long']
  ],
  'audio-fields':[
    ['mic','Mikrofon','audioinput'],['output','Səs çıxışı','audiooutput'],['sensitivity','Mikrofon həddi (aşağı = daha həssas)',[.003,.12,.001]],
    ['echoFilter','Əks-səda filtri',{strong:'Güclü · JBL üçün',balanced:'Balanslı',off:'Sönülü'}],
    ['idle','Gözləmə rejiminə qayıt (san)',[15,180,1]],['musicSource','Musiqi proqramı',{spotify:'Spotify',apple:'Apple Music'}],
    ['barge','Danışıq zamanı sözünü kəs','bool'],['duck','Danışıqda musiqinin səsini azalt','bool'],
    ['reconnect','JBL-ə avtomatik qoşulmağa çalış','bool']
  ],
  'ai-fields':[
    ['provider','Provayder',{gemini:'Gemini Live',openai:'OpenAI Realtime',local:'Lokal Ollama'}],
    ['geminiModel','Gemini Live modeli'],['openaiModel','OpenAI Realtime modeli'],['localModel','Ollama modeli'],
    ['searchModel','Axtarış modeli'],['daily','Gündəlik sessiya limiti (dəq)',[0,1440,1]],
    ['monthly','Aylıq sessiya limiti (dəq)',[0,43200,1]],['searchDaily','Gündəlik axtarış limiti',[0,100,1]],['songDaily','Gündəlik mahnı limiti',[0,20,1]],
    ['cloud','Bulud AI və axtarışa icazə ver','bool'],['paidMusic','Ödənişli Lyria-ya icazə ver','bool']
  ],
  'privacy-fields':[
    ['background','Pəncərə bağlananda işləsin','bool'],['autoListen','Açılanda mikrofonu avtomatik başlat','bool'],
    ['login','Mac-ə daxil olanda tətbiqi aç','bool'],['remember','Söhbəti və musiqi seçimlərini saxla','bool'],
    ['voiceMemory','Yaddaş qeydlərini provayderə ötür','bool'],['web','Lokal şəbəkə panelinə icazə ver','bool']
  ]
};
function audioOptions(input,kind,current,list){
  if(input.dataset.devices===JSON.stringify(list)&&[...input.options].some(x=>x.value===current))return;
  input.replaceChildren(new Option(kind==='audioinput'?'Avtomatik · daxili mikrofon':'Avtomatik · JBL', ''));
  for(const x of list.filter(d=>d.kind===kind&&d.id&&d.id!=='communications')){
    input.append(new Option(x.label||'Adı görünməyən cihaz',x.id));
  }
  if(current&&![...input.options].some(x=>x.value===current))input.append(new Option('Əvvəl seçilmiş cihaz',current));
  input.value=current;input.dataset.devices=JSON.stringify(list);
}
function renderSettings(){
  for(const [group,defs] of Object.entries(setDefs)){
    $(group).replaceChildren();
    for(const [name,title,type] of defs){
      const value=settings[name];
      const label=elem('label');
      const caption=elem('span',{text:title});
      let input;
      if(type==='bool'){input=elem('input');input.type='checkbox';input.checked=value;label.className='bool';label.append(input,caption);}
      else{
        if(type==='long'){input=elem('textarea');label.className='wide';}
        else if(type==='audioinput'||type==='audiooutput'){
          input=elem('select');audioOptions(input,type,value??'',pendingDevices);
        }else if(Array.isArray(type)){
          input=elem('input');input.type='number';[input.min,input.max,input.step]=type;
        }else if(type&&typeof type==='object'){
          input=elem('select');
          for(const [v,t] of Object.entries(type))input.append(new Option(t,v));
        }else{input=elem('input');input.type='text';input.maxLength=150;}
        input.value=value??'';label.append(caption,input);
      }
      input.name=name;input.id='setting-'+name;
      $(group).append(label);
    }
  }
}
function renderSecrets(){
  const parent=$('secret-fields');
  parent.replaceChildren();
  for(const [name,title] of Object.entries({gemini:'Gemini API açarı',openai:'OpenAI API açarı',spotifyId:'Spotify Client ID',
    youtube:'YouTube Data API açarı',googleId:'Google Desktop Client ID',googleSecret:'Google Desktop Client Secret'})){
    const row=elem('label',{class:'secret'}), input=elem('input');
    input.type='password';input.maxLength=1300;input.autocomplete='off';
    input.placeholder=status.keys?.[name]?'Saxlanıb':'Daxil et';
    const save=elem('button',{text:'Saxla'}), clear=elem('button',{text:'Sil'});
    listen(save,'click',async ()=>{
      if(!input.value.trim())return;
      status.keys=await query('secrets',{name,value:input.value});input.value='';input.placeholder='Saxlanıb';
      await refresh();toast('Saxlanıldı.');
    });
    listen(clear,'click',async ()=>{
      status.keys=await query('secrets',{name,value:''});input.value='';input.placeholder='Daxil et';
      await refresh();toast('Açar silindi.');
    });
    row.append(elem('span',{text:title}),input,save,clear);parent.append(row);
  }
  const tests=elem('div',{class:'button-row'});
  for(const provider of ['gemini','openai']){
    const b=elem('button',{text:provider==='gemini'?'Gemini bağlantısını yoxla':'OpenAI bağlantısını yoxla'});
    listen(b,'click',async ()=>{b.disabled=true;try{toast(await query('providerTest',provider));}finally{b.disabled=false;}});
    tests.append(b);
  }
  parent.append(tests);
  for(const service of ['spotify','google']){
    const row=elem('div',{class:'button-row account-row'}), label=service==='spotify'?'Spotify':'Google Calendar və Gmail';
    const connect=elem('button',{text:label+' · qoş'}), test=elem('button',{text:'Bağlantını yoxla'}), disconnect=elem('button',{text:'Bağlantını sil'});
    test.disabled=disconnect.disabled=!status.accounts?.[service];
    for(const [b,action] of [[connect,'connect'],[test,'test'],[disconnect,'disconnect']]){
      listen(b,'click',async ()=>{
        b.disabled=true;
        try{
          const result=await query('accounts',{service,action});
          await refresh();renderSecrets();toast(typeof result==='string'?result:action==='connect'?'Hesab qoşuldu.':'Lokal giriş məlumatı silindi.');
        }finally{b.disabled=false;}
      });
    }
    row.append(connect,test,disconnect);parent.append(row);
  }
}
async function memory(){
  const records=await query('storage',{action:'list'}), list=$('memory-list');
  list.replaceChildren();
  if(!records.length){list.append(elem('p',{class:'empty',text:'Hələ qeyd yoxdur.'}));return;}
  const kinds={fact:'Yaddaş',user:'Sən',assistant:state.name,music:'Musiqi seçimi'};
  for(const r of records){
    const row=elem('article',{class:'record'});
    const time=new Date(r.created).toLocaleString('az-AZ');
    const area=elem('textarea');area.value=r.body;area.maxLength=8000;
    area.setAttribute('aria-label','Qeyd '+r.id);
    const actions=elem('div',{class:'memory-buttons'}), edit=elem('button',{text:'Saxla'}), remove=elem('button',{text:'Sil'});
    listen(edit,'click',async ()=>{await query('storage',{action:'edit',id:r.id,body:area.value});toast('Qeyd yeniləndi.');});
    listen(remove,'click',async ()=>{await query('storage',{action:'remove',id:r.id});await memory();toast('Qeyd silindi.');});
    actions.append(edit,remove);
    row.append(elem('small',{text:'#'+r.id+' · '+(kinds[r.kind]||r.kind)+' · '+time}),area,actions);
    list.append(row);
  }
}
let diagBusy=false;
async function liveDiagnostics(){
  if(diagBusy)return;
  diagBusy=true;
  try{
    const d=await query('diagnosticLive',sound?.printStats());
    const available=kind=>pendingDevices.filter(x=>x.kind===kind).map(x=>x.label).filter(Boolean).slice(0,4).join(', ')||'—';
    const connection={idle:'Gözləyir',ready:'Qoşulub',offline:'İnternet yoxdur',connecting:'Qoşulur',local:'Lokal',error:'Xəta'};
    $('diag-live').textContent=[
      d.provider+' · '+(connection[d.connection]??d.connection),
      'API qoşulması '+(d.setupMs??'—')+' ms · İlk cavab '+(d.firstReplyMs??'—')+' ms',
      'Giriş '+(sound?.stream?.getAudioTracks()[0]?.label||available('audioinput')),
      'Çıxış '+(pendingDevices.find(x=>x.id===sound?.context?.sinkId)?.label||available('audiooutput')),
      'PCM '+(d.audio.rate??'—')+' Hz · Mikrofon qrafiki '+(d.audio.inputRate??'—')+' Hz',
      'Növbə '+(d.audio.pendingMs??0)+' ms · Planlanmış '+(d.audio.scheduledMs??0)+' ms · Paket '+(d.audio.packets??0),
      'Bufer boşalmaları '+(d.audio.underruns??0)+' · Çıxış gecikməsi üçün qoruma '+(d.audio.outputLatencyMs??'—')+' ms',
      'Mikrofon həddi '+d.sensitivity+' · Əks-səda '+d.echoFilter+' · Filtrlənmiş kadr '+(d.audio.echoSuppressed??0),
      'Chromium AEC '+(d.audio.hardwareAEC===undefined?'—':d.audio.hardwareAEC?'aktiv':'deaktiv'),
      ...Object.entries(d.permissions).map(([key,value])=>key+' · '+String(value)),
      ...d.processes.map(p=>p.type+' · CPU '+p.cpu.toFixed(1)+'% · RAM '+p.memoryMB+' MB')
    ].join('\n');
    const entries=d.events.filter(e=>e.type==='tool'||e.type==='step'||e.phase==='failed').slice(-6).reverse();
    $('diag-tools').textContent=entries.length?entries.map(e=>[
      e.name??e.transport??e.type,e.phase,e.result??'',e.id??'',e.elapsedMs===undefined?'':e.elapsedMs+' ms',
      e.retries===undefined?'':'təkrar '+e.retries,e.code??'',e.error??''
    ].filter(Boolean).join(' · ')).join('\n\n'):'Hələ alət çağırışı yoxdur.';
  }finally{diagBusy=false;}
}
async function diagnostics(){
  const d=await query('diagnostics');
  const s=d.system;
  $('diag-output').textContent=[
    s.os+' '+s.version+' · '+s.arch+' · '+s.memoryGB+' GB RAM',
    s.cpu??'', 'Node '+s.node+' · Electron '+s.electron,
    'Xcode alətləri: '+(s.developerPath??'tapılmadı'),
    'Proqramlaşdırma vasitələri: '+(s.tools.join(', ')||'tapılmadı'),
    'Batareya: '+(d.battery?d.battery.percent+'%':'məlumat yoxdur'),
    'JBL: '+(d.bluetooth?.jblConnected||status.jbl?'qoşulub':'qoşulu görünmür'),
    'Girişdə işə düşmə: '+(d.login?'aktivdir':'deaktivdir'),
    '', ...d.audio.map(device=>device.kind+' · '+(device.label||'ad görünmür')),
    '', ...d.processes.map(p=>p.type+' · CPU '+p.cpu.toFixed(1)+'% · RAM '+p.memoryMB+' MB')
  ].join('\n');
}
function lanText(value){
  const output=$('lan-output');
  output.hidden=!value;
  output.textContent=value?value.url+'\nİstifadəçi: jarvis\nŞifrə: '+value.password+'\nSHA-256: '+value.fingerprint:'';
}
async function refresh(){
  status=await query('status');Object.assign(state,status);update();
}
async function deviceReport(list){
  pendingDevices=list;
  status=await query('capture',list);Object.assign(state,status);
  if(page==='settings'){
    for(const [name,kind] of [['mic','audioinput'],['output','audiooutput']]){
      const input=$('setting-'+name);
      if(input)audioOptions(input,kind,input.value,list);
    }
  }
  update();
}
async function toggleMic(enabled){await sound.toggle(enabled);await refresh();}
function setupEvents(){
  for(const b of document.querySelectorAll('[data-page]'))listen(b,'click',()=>selectPage(b.dataset.page));
  bind('start',async ()=>{await sound.getContext();await query(state.active||state.output?'end':'start');});
  bind('mic',()=>toggleMic(!state.mic));
  bind('bluetooth',()=>query('jump','bluetooth'));
  bind('music-app',()=>query('url',settings.musicSource==='apple'?'https://music.apple.com/':'https://open.spotify.com/'));
  bind('diag-refresh',()=>Promise.all([diagnostics(),liveDiagnostics()]));
  bind('diag-export',async ()=>{if(await query('exportDebug',sound.printStats()))toast('Texniki hesabat saxlanıldı.');});
  bind('wake-install',async ()=>{
    const b=button('wake-install');b.disabled=true;b.textContent='Lokal model endirilir…';
    try{await query('wakeInstall');await refresh();toast('Lokal səs modeli hazırdır.');}
    finally{b.disabled=false;update();}
  });
  bind('test-sound',async ()=>{await sound.getContext();await sound.refresh();await query('sound');});
  bind('refresh-audio',()=>sound.refresh());
  bind('connect-jbl',async ()=>{await query('connectJBL');await sound.refresh();toast('JBL qoşulma sorğusu göndərildi.');});
  listen($('song-form'),'submit',async event=>{
    event.preventDefault();
    const b=$('song-generate');b.disabled=true;
    try{
      await sound.getContext();
      await query('tool',{name:'original_song',args:{prompt:$('song-prompt').value,genre:$('song-genre').value,full:$('song-full').checked}});
      toast('Mahnı hazırdır.');
    }finally{b.disabled=false;}
  });
  bind('lan-start',async ()=>lanText(await query('lan','start')));
  bind('lan-stop',async ()=>lanText(await query('lan','stop')));
  bind('export',async ()=>{if(await query('storage',{action:'export'}))toast('Yaddaş ixrac edildi.');});
  for(const b of document.querySelectorAll('[data-music]'))listen(b,'click',()=>query('music',{action:b.dataset.music}));
  for(const b of document.querySelectorAll('[data-tool]'))listen(b,'click',async ()=>{
    const name=b.dataset.tool, args={calendar_read:{date:'tomorrow'},reminder:{action:'list'},display:{open:true}}[name]??{};
    const result=await query('tool',{name,args});
    $('tool-output').hidden=false;$('tool-output').textContent=result;
  });
  listen($('settings-form'),'submit',async event=>{
    event.preventDefault();
    const values={};
    for(const input of event.currentTarget.querySelectorAll('[name]')){
      values[input.name]=input.type==='checkbox'?input.checked:input.type==='number'?input.valueAsNumber:input.value;
    }
    const prev=settings.mic,previousEcho=settings.echoFilter;
    settings=await query('settings',values);
    if(!settings.web)lanText(null);
    if((prev!==settings.mic||previousEcho!==settings.echoFilter)&&state.mic){await toggleMic(false);await toggleMic(true);}
    await sound.refresh().catch(()=>{});
    update();toast('Ayarlar saxlanıldı.');
  });
  listen($('composer'),'submit',async event=>{
    event.preventDefault();
    const input=$('input'), text=input.value.trim();
    if(!text)return;
    await sound.getContext();await query('text',text);input.value='';
  });
  listen($('new-memory'),'submit',async event=>{
    event.preventDefault();
    const input=$('memory-input');
    if(!input.value.trim())return;
    await query('storage',{action:'add',body:input.value});
    input.value='';await memory();
  });
  const volume=$('system-volume'), showVolume=()=>$('system-value').value=volume.value+'%';
  listen(volume,'input',showVolume);
  listen(volume,'change',async ()=>{
    const result=await query('volume',Number(volume.value));volume.value=result.level;showVolume();
  });
  query('volume').then(result=>{volume.value=result.level;showVolume();}).catch(()=>{});
  navigator.mediaDevices?.addEventListener('devicechange',()=>sound.refresh().catch(present));
}
function animate(){
  const canvas=$('wave'), ctx=canvas.getContext('2d');
  let last=0, energy=0;
  const colors={speaking:'#73efcb',thinking:'#bca9ff',searching:'#a9adff',offline:'#9eb0c7',error:'#ee9c92'};
  const paint=(time)=>{
    requestAnimationFrame(paint);
    if(document.hidden||page!=='home'||time-last<40)return;
    last=time;
    const volume=state.state==='speaking'?sound.outputLevel():state.mic?sound.level:0;
    energy=energy*.75+Math.min(volume*7,1)*.25;
    ctx.clearRect(0,0,canvas.width,canvas.height);
    const count=71, gap=canvas.width/count;
    for(let i=0;i<count;i++){
      const falloff=Math.sin(Math.PI*(i+.5)/count)**1.55;
      const oscillation=Math.abs(Math.sin(i*.39-time*.007)*Math.cos(i*.12+time*.011));
      const length=2+falloff*(3+oscillation*(10+energy*61))*(energy+.14);
      ctx.fillStyle=colors[state.state]||'#79dff8';
      ctx.globalAlpha=(.25+.42*falloff+energy*.27);
      ctx.fillRect(gap*i+2,(canvas.height-length)/2,2,length);
    }
  };
  requestAnimationFrame(paint);
}
const agentStates={idle:'Gözləyir',running:'İcra olunur',paused:'Fasilədə',done:'Tamamlandı',
  failed:'Uğursuz',cancelled:'Dayandırıldı',unverified:'Təsdiqlənmədi',pending:'Gözləyir'};
const permissionNames={microphone:'Microphone',accessibility:'Accessibility',screen:'Screen Recording',
  automation:'Automation',files:'Files and Folders',native:'JARVIS Native'};
let agentView=null;
function renderAgent(value){
  agentView=value;
  $('agent-state').textContent=value.dictation&&!value.active?'Diktə gözlənilir':agentStates[value.state]??value.state;
  $('agent-app').textContent='Aktiv proqram: '+(value.front||'—');
  $('agent-pause').disabled=!value.active||value.paused;
  $('agent-resume').disabled=!value.paused;
  $('agent-banner').hidden=!value.active&&!value.dictation;
  $('agent-banner-label').textContent=value.steps.find(step=>step.status==='running')?.label??(value.dictation?'Diktə gözlənilir':'Tapşırıq icra olunur');
  const list=$('agent-steps');
  list.replaceChildren(...value.steps.map(step=>{
    const li=elem('li');li.dataset.status=step.status;
    const name=elem('div',{text:step.label});
    if(step.detail)name.append(elem('small',{text:step.detail}));
    li.append(name,elem('span',{text:agentStates[step.status]??step.status}));
    return li;
  }));
  $('agent-history').replaceChildren(...value.history.slice(0,12).map(row=>{
    const item=elem('div',{class:'agent-history-row'});
    item.append(elem('strong',{text:agentStates[row.state]??row.state}),
      elem('span',{text:new Date(row.at).toLocaleString('az-AZ')+' · '+row.actions.join(', ')}));
    return item;
  }));
}
function renderPermissions(status){
  $('agent-permissions').replaceChildren(...Object.entries(permissionNames).map(([key,name])=>{
    const row=elem('div',{class:'permit-row'}),left=elem('div',{text:name});
    const labels={granted:'İcazə verilib',denied:'İcazə verilməyib','not-determined':'Soruşulmayıb',
      restricted:'Məhdudlaşdırılıb',check:'Yoxlama tələb edir',ok:'System Events işləyir',
      true:'Hazırdır',false:'Köməkçi əlçatan deyil',macOS:'macOS-da yoxlanır'};
    const actual=status[key];
    left.append(elem('small',{text:labels[actual]??actual??'—'}));row.append(left);
    if(key!=='native'){
      const button=elem('button',{text:'Ayarları aç'});button.disabled=actual==='macOS';
      listen(button,'click',()=>query('agentPermission',key));row.append(button);
    }
    return row;
  }));
}
async function loadAgent(){
  const result=await query('agentStatus');
  renderAgent(result.state);renderPermissions(result.permissions);
  $('agent-shortkey').textContent=result.shortcut?'Təcili dayandırma · '+result.shortcut:'';
  if(document.activeElement!==$('agent-allowed'))$('agent-allowed').value=result.allow.join(', ');
}
function screenPreview(data){
  const img=$('agent-preview'), label=$('agent-preview-label');
  label.hidden=!!data;img.hidden=!data;
  if(data)img.src='jarvis-app://desktop/preview/'+data.id+'.jpg';
  else img.removeAttribute('src');
}
function printAgent(result){
  const box=$('agent-result');
  box.hidden=!result;
  if(result?.items)box.textContent=[result.window,...result.items.map(r=>r.label).filter(Boolean)].join('\n');
  else if(result?.text)box.textContent=result.text;
  else if(result?.rows)box.textContent=result.rows.map(row=>row.ref??row.title).join('\n')||'Nəticə yoxdur.';
  else box.textContent=result?JSON.stringify(result,null,2):'';
}
function setupAgent(){
  bind('agent-stop',()=>query('agentControl','cancel'));
  bind('agent-pause',()=>query('agentControl','pause'));
  bind('agent-resume',()=>query('agentControl','resume'));
  bind('clear-preview',()=>query('agentPreviewClear'));
  bind('agent-probe',async ()=>renderPermissions(await query('agentProbe')));
  listen($('agent-form'),'submit',async event=>{
    event.preventDefault();const input=$('agent-input'), text=input.value.trim();
    if(!text)return;
    await sound.getContext();
    await query('agentRun',text);input.value='';
  });
  listen($('agent-apps-form'),'submit',async event=>{
    event.preventDefault();const field=$('agent-allowed');
    const names=field.value.split(/[,\n]/).map(x=>x.trim()).filter(Boolean);
    const result=await query('agentAllow',names);field.value=result.join(', ');toast('İcazə siyahısı saxlanıldı.');
  });
  for(const b of document.querySelectorAll('[data-agent-quick]'))listen(b,'click',async ()=>{
    b.disabled=true;
    try{
      const result=await query('agentQuick',b.dataset.agentQuick);
      if(result?.status==='failed')toast(result.steps.find(s=>s.status==='failed')?.detail);
    }finally{b.disabled=false;}
  });
}
async function init(){
  const data=await query('init');
  settings=data.settings;status=data.status;Object.assign(state,status);
  sound=new AudioDesk(api,()=>settings,()=>state,deviceReport,text=>toast(text));
  for(const record of data.chat)chat(record);
  setupEvents();setupAgent();update();animate();lanText(data.lan);
  api.subscribe((type,data)=>{
    if(type==='agent')renderAgent(data);
    if(type==='agentResult')printAgent(data);
    if(type==='screenPreview')screenPreview(data);
    if(type==='state'){Object.assign(state,data);update();}
    if(type==='chat')chat(data);
    if(type==='sources')sources(data);
    if(type==='message'||type==='reminder'){status.notice=data;update();toast(data);}
    if(type==='micToggle')toggleMic(data).catch(present);
    if(type==='refreshDevices')sound.refresh().catch(present);
    if(type==='page')selectPage(data).catch(present);
    if(type==='audioStart')sound.beginStream(data);
    if(type==='audio')sound.pcm(data).catch(present);
    if(type==='audioEnd')sound.finishStream(data);
    if(type==='media')sound.media(data);
    if(type==='song')sound.media({id:data.id,data:data.audio},'song');
    if(type==='speech')sound.nativeSpeech(data);
    if(type==='stopAudio')sound.stop(data);
    if(type==='chime')sound.chime().catch(present);
  });
  if(settings.autoListen)toggleMic(true).catch(present);
  sound.refresh().catch(()=>{});
  setInterval(()=>refresh().catch(()=>{}),3000);
  setInterval(()=>{if(page==='diagnostics'&&!document.hidden)void liveDiagnostics().catch(()=>{});},1400);
}
const ready=init().catch(error=>{present(error);throw error;});
window.jarvisSmoke=async (testMic=false)=>{
  await ready;
  await query('text','hesabla (2+3)*4');
  await new Promise(resolve=>setTimeout(resolve,50));
  const current=$('chat').textContent;
  let microphone=null;
  if(testMic){
    await toggleMic(true);
    microphone=state.mic&&sound.stream.getAudioTracks().length===1&&!!sound.worklet;
    await toggleMic(false);
  }
  await query('storage',{action:'add',body:'Diaqnostika testi'});
  await selectPage('memory');
  const memoryOK=[...document.querySelectorAll('#memory-list textarea')].some(el=>el.value==='Diaqnostika testi');
  await selectPage('settings');
  const settingsOK=$('setting-provider').value==='gemini'&&$('secret-fields').children.length>=5;
  await selectPage('diagnostics');
  const diagnosisOK=$('diag-output').textContent.includes('Electron');
  await selectPage('agent');
  await query('agentQuick','resources');
  const agentOK=$('agent-steps').querySelector('[data-status="done"]')!==null&&$('agent-result').textContent.includes('cpuPercent');
  const streamId=1000000, silence='A'.repeat(3840);
  await sound.getContext();
  sound.beginStream({id:streamId});
  for(let seq=1;seq<=6;seq++){
    await sound.pcm({id:streamId,seq,rate:24000,data:silence,item:''});
    if(seq===3)await sound.pcm({id:streamId,seq,rate:24000,data:silence,item:''});
  }
  const packetsOK=sound.printStats().packets===6;
  sound.finishStream({id:streamId});
  for(let i=0;i<65&&sound.job;i++)await new Promise(resolve=>setTimeout(resolve,25));
  const pcmOK=packetsOK&&!sound.job&&!sound.sources.size;
  await selectPage('home');
  return {ok:pcmOK&&agentOK&&current.includes('Nəticə 20')&&memoryOK&&settingsOK&&diagnosisOK&&(microphone!==false),microphone,
    calculation:current.includes('Nəticə 20'),memory:memoryOK,settings:settingsOK,diagnostics:diagnosisOK,agent:agentOK,pcm:pcmOK};
};
