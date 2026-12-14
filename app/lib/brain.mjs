import { EventEmitter } from 'node:events';
import { createHash,randomBytes } from 'node:crypto';
import { Live,estimate } from './providers.mjs';
import { instruction,wakesOn } from './config.mjs';
import { localPlan,voiceControl,agentText } from './agent.mjs';
import { declarations,localCommand,localModel,resultText } from './tools.mjs';
import { isMac } from './mac.mjs';
import { ToolGuard,DebugLog,redact } from './stability.mjs';
const errorText=(err)=>err?.message?.slice(0,300)||'Gözlənilməz xəta.';
const floatAudio=(bytes)=>Float32Array.from({length:bytes.length/2},(_,i)=>bytes.readInt16LE(i*2)/32768);
const echoWords=text=>text.toLocaleLowerCase('az').match(/\p{L}+/gu)??[];
export function echoes(input,output){
  const heard=echoWords(input), spoken=new Set(echoWords(output));
  return heard.length>=4&&heard.filter(word=>spoken.has(word)).length/heard.length>=.86;
}
export function mergeTranscript(previous,fragment){
  const next=String(fragment??'');
  if(!next)return previous;
  if(next.length>=previous.length&&next.startsWith(previous))return next.slice(0,12000);
  if(next.trim().split(/\s+/).length>=4&&previous.endsWith(next))return previous;
  return (previous+next).slice(0,12000);
}
const stateNames={standby:'Gözləyir',listening:'Dinləyir',thinking:'Düşünür',speaking:'Danışır',
  searching:'Axtarır',music:'Musiqi',offline:'Bağlantı yoxdur',error:'Xəta',paused:'Fasilə'};
export class Brain extends EventEmitter {
  constructor({store,vault,wake,tools,music,mac,agent,offline=false,openLive}){
    super();
    Object.assign(this,{store,vault,wake,tools,music,mac,agent,offline,openLive});
    this.state='paused';this.mic=false;this.connected=!offline;this.active=false;
    this.player={};this.token=0;this.live=null;this.last=0;this.busy=false;this.output=false;
    this.seq=0;this.started=0;this.segments={};this.privacy=false;
    this.debug=new DebugLog();this.guard=new ToolGuard(entry=>this.telemetry(entry));
    this.playId=0;this.audioId=null;this.connectionStatus='idle';this.repliedAt=0;this.noticeTimes=new Map();
    this.firstReplyMs=null;this.setupMs=null;this.failoverAt=0;
    let id=store.get('deviceID');
    if(!id){id=randomBytes(32).toString('hex');store.set('deviceID',id);}
    this.safetyID=createHash('sha256').update(id).digest('hex');
  }
  snapshot(){
    const s=this.store.settings();
    const local=s.provider==='local';
    return {name:s.name,state:this.state,label:stateNames[this.state],mic:this.mic,active:this.active,
      online:this.connected,connection:this.connectionStatus,model:local?s.localModel:s.provider==='gemini'?s.geminiModel:s.openaiModel,
      provider:s.provider,cloud:s.cloud,configured:local||this.vault.has(s.provider),
      live:!!this.live?.ready,audioMode:this.agent?.controlMode?'control':this.live?'cloud':'local',playing:this.player.playing||false,track:this.player.track??'',
      artist:this.player.artist??'',art:this.player.art??'',volume:this.player.volume??0,output:this.output};
  }
  publish(){this.emit('state',this.snapshot());}
  setState(state){this.state=state;this.publish();}
  message(message){this.emit('message',message);}
  telemetry(entry){this.debug.record(entry);}
  diagnostics(){return {connection:this.connectionStatus,setupMs:this.setupMs,firstReplyMs:this.firstReplyMs,events:this.debug.snapshot()};}
  noticeOnce(message){
    const clean=redact(message), now=Date.now();
    if(!clean||this.noticeTimes.has(clean)&&now-this.noticeTimes.get(clean)<14000)return null;
    if(this.noticeTimes.size>=25)this.noticeTimes.delete(this.noticeTimes.keys().next().value);
    this.noticeTimes.set(clean,now);this.message(clean);return clean;
  }
  history(role,text,persist=true){
    text=String(text??'').trim();
    if(!text)return;
    if(persist&&this.store.settings().remember)this.store.add(role,text);
    this.emit('chat',{kind:role,body:text,created:Date.now()});
  }
  setConnected(yes){
    if(this.connected===!!yes)return;
    this.connected=!!yes;
    if(!yes&&this.live){
      this.end();
      this.connectionStatus='offline';
      this.noticeOnce('Bağlantı kəsildi. Lokal əmrlər işləyə bilər.');
    }
    if(!this.active)this.setState(!this.mic?'paused':!yes?'offline':this.player.playing?'music':'standby');
    else this.publish();
  }
  microphone(enabled){
    this.mic=!!enabled;
    if(!enabled){this.end();this.wake.stop?.();}
    this.setState(this.active?'listening':!this.mic?'paused':!this.connected?'offline':this.player.playing?'music':'standby');
  }
  allowedCloud(s){
    const usage=this.store.usage();
    return s.provider!=='local'&&s.cloud&&this.connected&&this.vault.has(s.provider)&&
      s.daily*60>usage.day.seconds&&s.monthly*60>usage.month.seconds;
  }
  prompt(s){
    const facts=s.voiceMemory?this.store.list('fact',6).map(f=>f.body.slice(0,250)).join(' | '):'';
    return instruction(s,facts);
  }
  async test(provider){
    const s=this.store.settings();
    const key=this.vault.get(provider);
    if(!key)throw new Error('Əvvəlcə API açarını saxla.');
    const live=new Live({provider,settings:s,key,prompt:'Answer briefly.',tools:[],safetyId:this.safetyID});
    try{await live.connect();this.setupMs=live.latencyMs;return 'Realtime API sessiyası açıldı.';}
    finally{live.close();}
  }
  activate(withSound=true){
    if(this.active){this.last=Date.now();return;}
    this.active=true;this.token++;this.last=Date.now();this.privacy=false;this.lastSpoken=null;
    this.scope=new AbortController();
    this.setState('listening');
    if(withSound)this.emit('chime');
    this.music.duck().catch(()=>{});
    this.openSession();
  }
  openSession(){
    const s=this.store.settings();
    if(this.live)return this.live;
    try{
      if(!this.allowedCloud(s)){this.connectionStatus=this.connected?'local':'offline';this.publish();return null;}
      const live=this.live=this.openLive?.(s)??new Live({provider:s.provider,settings:s,key:this.vault.get(s.provider),
        prompt:this.prompt(s),tools:declarations,safetyId:this.safetyID});
      this.started=Date.now();this.connectionStatus='connecting';this.firstReplyMs=null;this.publish();
      const current=()=>this.live===live;
      live.on('audio',(data,rate,item)=>{
        if(!current()||this.micSpeech||!this.guard.context||this.livePlayback?.final)return;
        if(typeof data!=='string'||data.length>310000||!Number.isInteger(rate)||rate<8000||rate>48000){
          this.onLiveFault(live,'Provayder düzgün PCM paketi göndərmədi.','INVALID_PCM');return;
        }
        if(!this.livePlayback){
          const id=this.beginOutput('pcm');
          this.livePlayback={id,seq:0};this.emit('audioStart',{id});
        }
        const msg={data,rate,item,id:this.livePlayback.id,seq:++this.livePlayback.seq};
        this.last=Date.now();this.emit('audio',msg);
      });
      live.on('transcript',(role,text,final)=>{
        if(!current()||!this.guard.context||!['user','assistant'].includes(role))return;
        if((role==='user'&&this.inputKind==='text')||(role==='assistant'&&this.micSpeech))return;
        this.segments[role]=mergeTranscript(this.segments[role]??'',text);
        if(role==='user')this.turnIntent=this.segments[role];
        if(final)this.flush(role);
      });
      live.on('generation',()=>{
        if(!current()||this.micSpeech)return;
        this.finishStream();
      });
      live.on('turn',()=>{
        if(!current()||this.micSpeech)return;
        this.flush('user');if(!current())return;
        this.flush('assistant');this.last=Date.now();
        this.waitingReply=false;this.workSince=0;this.finishStream();
        if(!this.output){this.playQueuedSong();if(!this.output)this.setState('listening');}
      });
      live.on('interrupt',()=>{
        if(current()&&!this.micSpeech){this.stopPlayback();this.guard.end();this.waitingReply=false;}
      });
      live.on('tools',calls=>{if(current())void this.cloudTools(live,calls);});
      live.on('cancelTools',ids=>{if(current())this.guard.cancel(ids);});
      live.on('usage',usage=>{if(current())this.store.addUsage(live.provider,0,estimate(live.model,usage));});
      live.on('goAway',()=>{if(current())this.deprecatedSocket=true;});
      live.on('latency',ms=>{if(current())this.firstReplyMs=ms;});
      live.on('fault',(msg,code)=>this.onLiveFault(live,msg,code));
      void live.connect().then(()=>{
        if(!current())return;
        this.setupMs=live.latencyMs??Date.now()-this.started;
        this.connectionStatus='ready';this.telemetry({type:'api',phase:'ready',transport:s.provider,elapsedMs:this.setupMs});this.publish();
      },e=>this.onLiveFault(live,errorText(e),e?.code));
      return live;
    }catch(e){
      this.stopLive();this.connectionStatus='error';this.telemetry({type:'api',phase:'failed',error:errorText(e)});
      this.setState('error');this.noticeOnce(errorText(e));return null;
    }
  }
  onLiveFault(live,message,code){
    if(this.live!==live)return;
    const processing=this.waitingReply||this.micSpeech||!!this.livePlayback&&!this.livePlayback.final;
    this.stopLive();this.stopPlayback();this.connectionStatus='error';this.failoverAt=Date.now();
    this.telemetry({type:'api',phase:'failed',transport:live.provider,code,error:message});
    this.setState('error');
    const detail=this.noticeOnce(message+(processing?' Əmri yenidən ver.':''));
    if(processing&&detail){this.history('assistant',detail,false);if(this.mic)void this.speak(detail);}
  }
  beginTurn(kind,barge=false){
    if(this.segments.assistant)this.flush('assistant');
    this.livePlayback=null;this.segments={};this.turnIntent='';this.inputKind=kind;this.inputFinal=kind==='text';this.bargeTurn=barge;
    this.privacy=false;this.sentAudioFrames=0;this.guard.begin(this.scope?.signal);
  }
  setStateIf(state){if(this.state!==state)this.setState(state);}
  flush(role){
    const text=this.segments[role];
    delete this.segments[role];
    if(!text)return;
    if(role==='assistant')this.lastSpoken={text,at:Date.now()};
    if(role==='user'){
      this.inputFinal=true;
      if(this.active&&this.bargeTurn&&this.lastSpoken&&Date.now()-this.lastSpoken.at<8500&&echoes(text,this.lastSpoken.text)){
        this.telemetry({type:'audio',phase:'echo_rejected'});
        this.stopLive();this.stopPlayback();this.waitingReply=false;this.setState('listening');
        this.noticeOnce('Dinamikdən qayıdan səs filtrləndi.');return;
      }
    }
    if(!this.privacy||role!=='assistant')this.history(role,text);
  }
  async cloudTools(live,calls){
    const turn=this.guard.context;
    if(live!==this.live||!turn||this.micSpeech)return;
    if(this.bargeTurn&&!this.inputFinal){
      const ceiling=Date.now()+750;
      while(this.guard.context===turn&&live===this.live&&!this.inputFinal&&Date.now()<ceiling)
        await new Promise(resolve=>setTimeout(resolve,45));
    }
    if(live!==this.live||turn!==this.guard.context)return;
    this.runningTools=(this.runningTools??0)+1;
    try{
      const {responses,failure}=await this.guard.batch(calls,async (name,args,signal)=>{
        if(['web_search','weather','original_song','computer_task'].includes(name))this.setState('searching');
        const privateBefore=this.tools.privateResults;
        const result=await this.tools.run(name,args,{cloud:true,signal,intent:this.turnIntent??''});
        if(this.tools.privateResults!==privateBefore)this.privacy=true;
        return result;
      });
      if(live!==this.live||turn!==this.guard.context)return;
      if(responses.length)live.toolResults(responses,{generate:!failure});
      this.last=Date.now();
      if(failure){
        this.stopLive();this.stopPlayback();this.pendingSong=null;this.setState('listening');
        const detail=this.noticeOnce(failure);
        if(detail){this.history('assistant',detail,false);if(this.mic)await this.speak(detail);}
        return;
      }
      if(responses.length){this.waitingReply=true;this.workSince=Date.now();this.setStateIf('thinking');}
    }catch(e){if(live===this.live)this.onLiveFault(live,errorText(e),'TOOL_PIPELINE');}
    finally{this.runningTools=Math.max(0,this.runningTools-1);}
  }
  async awakeFrom(buffer){
    if(!this.mic||this.awakeBusy||!Buffer.isBuffer(buffer)||buffer.length<8000||buffer.length>480000)return;
    const wasActive=this.active;
    const token=this.token;
    this.awakeBusy=true;
    let text;
    const settings=this.store.settings();
    const hint=this.agent?.controlMode?(this.agent.dictation?undefined:settings.language):wasActive?undefined:settings.name.toLowerCase()==='jarvis'?'en':settings.language;
    try{text=await this.wake.run('recognize',floatAudio(buffer),hint);}
    catch(e){if(this.mic&&this.token===token&&this.lastWakeError!==e.message){this.lastWakeError=e.message;this.message(errorText(e));}return;}
    finally{this.awakeBusy=false;}
    if(!this.mic||token!==this.token||!text)return;
    if(this.agent?.controlMode){
      const state=await this.agent.heard(text);
      if(voiceControl(text)==='cancel'){this.message('Əməliyyat dayandırıldı.');return;}
      if(state?.steps)await this.showAgentResult(state,true);
      return;
    }
    if(!wasActive){
      if(!wakesOn(text,this.store.settings().name))return;
      this.activate();
      if(this.live){
        this.sendVoiceBuffer(buffer);
        if(this.live)this.setState('thinking');
        return;
      }
      const s=this.store.settings();
      const name=s.name.toLowerCase()==='jarvis'?'(?:Jarvis|Jarviz|Jardis|Carvis|Cervis|Джарвис|Жарвис)':s.name.replace(/[^\p{L}\p{N} '-]/gu,'');
      // Re-decode the triggering utterance without an English language bias in local mode.
      this.busy=true;
      try{
        const detected=await this.wake.run('recognize',floatAudio(buffer));
        text=detected||text;
      }catch{}finally{this.busy=false;}
      if(!this.active || token+1!==this.token)return;
      const clean=text.replace(new RegExp('^\\s*(?:(?:hey|salam|hello|hi|ey)[,\\s]+)?'+name+'[,.:!?\\s]*','iu'),'').trim();
      return clean&&clean!==text?this.text(clean,true):this.speak('Buyur, səni dinləyirəm.');
    }
    if(!this.live){
      const local=this.agent&&localPlan(text);
      if(!local&&!localCommand(text)&&Date.now()-this.failoverAt>600&&this.openSession()){
        this.sendVoiceBuffer(buffer);this.setState('thinking');return;
      }
      return this.text(text,true);
    }
  }
  sendVoiceBuffer(buffer){
    const live=this.live;if(!live)return;
    this.beginTurn('voice');
    this.agent?.authorize();this.waitingReply=true;this.workSince=Date.now();
    live.start();
    for(let i=0;i<buffer.length&&this.live===live;i+=3200)live.audio(buffer.subarray(i,i+3200));
    if(this.live===live)live.end();
  }
  startSpeech({playedMs=0,item='',barge=false}={}){
    if(!this.mic||!this.active||!this.live||this.micSpeech||this.agent?.controlMode)return;
    const interrupt=barge||this.output;
    this.last=Date.now();this.micSpeech=true;this.waitingReply=false;
    if(interrupt)this.stopPlayback();
    this.beginTurn('voice',interrupt);
    this.setState('listening');this.live.start(playedMs,item);
  }
  frame(buffer){
    if(this.mic&&this.micSpeech&&this.active&&this.live&&buffer.length>0&&buffer.length<=6400&&buffer.length%2===0){
      this.sentAudioFrames++;
      this.live.audio(buffer);
    }
  }
  endSpeech(){
    if(!this.micSpeech)return;
    this.micSpeech=false;
    if(!this.mic||!this.active||!this.live)return;
    if(!this.sentAudioFrames){
      this.stopLive();this.setState('listening');return;
    }
    this.last=Date.now();this.waitingReply=true;this.workSince=Date.now();this.agent?.authorize();this.live.end();
    this.setState('thinking');
  }
  async text(input,voice=false){
    const text=String(input??'').trim().slice(0,3000);
    if(!text)return;
    const control=this.agent&&voiceControl(text);
    if(control&&this.agent.controlMode){
      this.agent.control(control);this.message(control==='cancel'?'Əməliyyat dayandırıldı.':'Tapşırığın vəziyyəti dəyişdi.');
      return;
    }
    if(this.agent?.dictation){
      const result=await this.agent.commitDictation(text);
      return this.showAgentResult(result,voice);
    }
    if(this.agent?.job?.active)throw Error('Cari Computer Use əməliyyatını bitir və ya dayandır.');
    if(this.busy || this.micSpeech || this.waitingReply || this.output)throw new Error('Cari cavab bitəndə yenidən cəhd et.');
    const devicePlan=this.agent?localPlan(text):null;
    if(devicePlan){
      this.history('user',text,false);
      this.setState('thinking');
      const result=await this.agent.run(devicePlan,{signal:this.scope?.signal,intent:text});
      return this.showAgentResult(result,voice);
    }
    if(!this.active)this.activate(false);
    else if(!this.live&&!localCommand(text)&&Date.now()-this.failoverAt>600)this.openSession();
    this.last=Date.now();
    this.history('user',text);
    if(this.live){
      this.beginTurn('text');this.turnIntent=text;this.agent?.authorize();
      this.waitingReply=true;this.workSince=Date.now();this.live.text(text);
      this.setState('thinking');return;
    }
    const token=this.token;
    this.busy=true;this.setState('thinking');
    try{
      const s=this.store.settings();
      const local=localCommand(text);
      const privateBefore=this.tools.privateResults;
      let reply;
      if(local)reply=resultText(local[0],await this.tools.run(...local,{signal:this.scope?.signal}));
      else if(s.provider==='local')reply=await localModel(s,text,this.prompt(s),this.scope?.signal);
      else reply='Lokal əmrlər üçün saat, taymer, musiqi, batareya və ya hava barədə soruş. Sərbəst söhbət üçün AI bağlantısını yoxla.';
      if(token!==this.token)return;
      const persist=this.tools.privateResults===privateBefore;
      this.history('assistant',reply,persist);
      if((voice||this.mic)&&persist)await this.speak(reply);
    }catch(e){
      if(token!==this.token)return;
      this.history('assistant',errorText(e),false);
      this.message(errorText(e));
      if(voice)await this.speak(errorText(e));
    }finally{
      if(token===this.token){
        this.busy=false;this.last=Date.now();
        if(!this.output)this.setState('listening');
      }
    }
  }
  async showAgentResult(result,voice){
    const reply=agentText(result);
    this.history('assistant',reply,false);
    this.last=Date.now();
    if(result.status==='failed')this.message(reply);
    if(voice||this.mic)await this.speak(reply);
    else this.setState(this.active?'listening':!this.mic?'paused':'standby');
    return result;
  }
  beginOutput(kind){
    if(this.audioId!==null)this.stopPlayback();
    const id=++this.playId;
    this.audioId=id;this.output=true;this.outputKind=kind;this.setStateIf('speaking');
    return id;
  }
  async speak(text){
    if(!text)return;
    const id=this.beginOutput('voice');
    if(!isMac){this.emit('speech',{id,text});return;}
    try{
      const data=await this.mac.tts(text,this.store.settings(),this.scope?.signal);
      if(this.audioId===id)this.emit('media',{id,data,mime:'audio/wav'});
    }catch{
      if(this.audioId===id)this.emit('speech',{id,text});
    }
  }
  song(song,queue){
    if((queue&&this.live)||this.output){this.pendingSong=song;return;}
    const id=this.beginOutput('song');this.emit('song',{...song,id});
  }
  playQueuedSong(){
    if(!this.pendingSong||this.waitingReply||this.output)return;
    const song=this.pendingSong;this.pendingSong=null;this.song(song,false);
  }
  finishStream(){
    const id=this.livePlayback?.id;
    if(id===undefined||this.livePlayback.final)return;
    this.livePlayback.final=true;this.emit('audioEnd',{id});
  }
  playbackDone(id){
    if(id!==this.audioId)return;
    this.audioId=null;this.output=false;this.last=Date.now();
    this.playQueuedSong();if(this.output)return;
    this.setState(this.waitingReply?'thinking':this.active?'listening':!this.mic?'paused':!this.connected?'offline':this.player.playing?'music':'standby');
  }
  playbackFault(id){
    if(id!==this.audioId)return;
    if(this.live&&this.livePlayback?.id===id){this.onLiveFault(this.live,'Oxutma növbəsi dayandı.','PLAYBACK');return;}
    this.stopPlayback();this.setState('error');
  }
  stopPlayback(){
    const id=++this.playId;this.audioId=null;this.output=false;this.livePlayback=null;this.emit('stopAudio',{id});
  }
  tick(now=Date.now()){
    if(!this.active)return;
    const s=this.store.settings();
    if(this.live && (now-this.started>=480000 ||
      this.store.usage().day.seconds+(now-this.started)/1000>=s.daily*60 ||
      this.store.usage().month.seconds+(now-this.started)/1000>=s.monthly*60)){
      if(this.waitingReply||this.runningTools||this.output||this.micSpeech){
        if(now-this.started<510000)return;
      }
      this.noticeOnce('API sessiyasının vaxt həddi bitdi.');this.end();return;
    }
    const limit=this.runningTools?258000:45000;
    if(this.waitingReply&&now-this.workSince>limit&&!this.output){
      if(this.live)this.onLiveFault(this.live,'Model cavabının vaxt həddi bitdi.','MODEL_TIMEOUT');
      else this.end();
      return;
    }
    if(this.agent?.controlMode)return;
    if(!this.busy&&!this.waitingReply&&!this.micSpeech&&!this.output && (this.deprecatedSocket||now-this.last>=s.idle*1000))this.end();
  }
  stopLive(){
    const live=this.live;this.live=null;
    if(live){
      this.store.addUsage(live.provider,(Date.now()-this.started)/1000,0);
      live.close();
    }
    this.started=0;this.waitingReply=false;this.micSpeech=false;this.deprecatedSocket=false;
    this.guard.end();this.connectionStatus=this.connected?'idle':'offline';
  }
  end(){
    this.token++;this.pendingSong=null;this.scope?.abort();this.scope=null;this.active=false;this.busy=false;
    this.flush('user');this.flush('assistant');this.segments={};
    this.stopLive();this.stopPlayback();
    this.music.unduck().catch(()=>{});this.setState(!this.mic?'paused':!this.connected?'offline':this.player.playing?'music':'standby');
  }
}
