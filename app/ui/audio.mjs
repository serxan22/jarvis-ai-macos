import { PCMQueue,EchoGate } from './pcm-queue.mjs';
export function combine(chunks){
  const buffer=new ArrayBuffer(chunks.reduce((size,c)=>size+c.byteLength,0));
  const merged=new Uint8Array(buffer);
  let offset=0;
  for(const chunk of chunks){merged.set(new Uint8Array(chunk),offset);offset+=chunk.byteLength;}
  return buffer;
}
const unpack=(value)=>Uint8Array.from(atob(value),item=>item.charCodeAt(0));
const jblName=/jbl.*charge\s*5/i;
const builtin=/macbook|built.in|internal|daxili|mac mikrofon/i;
export function chooseDevice(list,kind,selected){
  const devices=list.filter(x=>x.kind===kind);
  const explicit=devices.find(x=>x.id===selected&&selected);
  return (explicit || (kind==='audiooutput'?devices.find(x=>jblName.test(x.label)):null) ||
    devices.find(x=>x.id&&x.id!=='default'&&x.id!=='communications'&&builtin.test(x.label)) ||
    devices.find(x=>x.id==='default') || devices[0])?.id??'';
}
export class AudioDesk{
  constructor(api,settings,state,report,error){
    Object.assign(this,{api,settings,state,report,error});
    this.devices=[];this.sources=new Set();this.noise=.004;this.hold=0;this.chunks=[];
    this.queue=new PCMQueue();this.echo=new EchoGate();this.high=0;this.job=null;this.meter=0;this.suppressed=0;
    this.pre=[];this.hot=0;this.quiet=0;this.scene='';this.generation=0;
    this.level=0;this.outputLevels=new Float32Array(256);
  }
  resetCapture(){this.chunks=[];this.pre=[];this.hot=0;this.quiet=0;this.inSpeech=false;this.scene='';}
  async getContext(){
    if(!this.context){
      const context=this.context=new AudioContext({latencyHint:'interactive'});
      this.analyser=context.createAnalyser();this.analyser.fftSize=256;
      this.analyser.connect(context.destination);
    }
    await this.route();
    if(['suspended','interrupted'].includes(this.context.state)){
      this.resumeAudio??=this.context.resume().finally(()=>{this.resumeAudio=null;});
      await this.resumeAudio;
    }
    return this.context;
  }
  async refresh(){
    if(!navigator.mediaDevices)return;
    const all=await navigator.mediaDevices.enumerateDevices();
    this.devices=all.filter(x=>x.kind==='audioinput'||x.kind==='audiooutput').map(x=>({id:x.deviceId,label:x.label,kind:x.kind}));
    await this.report(this.devices);
    await this.route();
    return this.devices;
  }
  async route(){
    const selected=chooseDevice(this.devices,'audiooutput',this.settings().output);
    if(this.context?.setSinkId && selected!==this.context.sinkId && !this.routing){
      this.routing=true;
      try{await this.context.setSinkId(selected);}
      catch{
        await this.context.setSinkId('').catch(()=>{});
        if(selected&&this.failedOutput!==selected){this.failedOutput=selected;this.error('Seçilmiş audio çıxışı açıla bilmədi. Sistem çıxışı istifadə olunur.');}
      }finally{this.routing=false;}
    }
  }
  async toggle(enabled){
    if(!enabled){
      this.stream?.getTracks().forEach(t=>t.stop());
      this.stream=null;this.input?.disconnect();this.worklet?.disconnect();
      this.input=null;this.worklet=null;
      this.resetCapture();
      await this.api.request('mic',false);return;
    }
    if(this.stream||this.opening)return;
    this.opening=true;
    try{
      const granted=await this.api.request('requestMic');
      if(!granted)throw new Error('Mikrofon icazəsini Sistem ayarları → Privacy & Security → Microphone bölməsində ver.');
      await this.refresh();
      const device=chooseDevice(this.devices,'audioinput',this.settings().mic);
      const audio={channelCount:{ideal:1},echoCancellation:{ideal:this.settings().echoFilter!=='off'},noiseSuppression:{ideal:true},autoGainControl:{ideal:false}};
      if(device&&device!=='default')audio.deviceId={exact:device};
      try{this.stream=await navigator.mediaDevices.getUserMedia({audio,video:false});}
      catch(error){
        if(!audio.deviceId||!['NotFoundError','OverconstrainedError'].includes(error.name))throw error;
        delete audio.deviceId;
        this.stream=await navigator.mediaDevices.getUserMedia({audio,video:false});
      }
      await this.refresh();
      const preferred=chooseDevice(this.devices,'audioinput',this.settings().mic);
      if(preferred&&preferred!=='default'&&preferred!==this.stream.getAudioTracks()[0]?.getSettings().deviceId){
        const candidate=await navigator.mediaDevices.getUserMedia({audio:{...audio,deviceId:{exact:preferred}},video:false}).catch(()=>null);
        if(candidate){this.stream.getTracks().forEach(track=>track.stop());this.stream=candidate;}
      }
      const context=await this.getContext();
      if(!this.tapLoaded){
        await context.audioWorklet.addModule(new URL('./tap.js',import.meta.url));
        this.tapLoaded=true;
      }
      this.input=context.createMediaStreamSource(this.stream);
      this.worklet=new AudioWorkletNode(context,'jarvis-tap');
      this.input.connect(this.worklet);
      this.worklet.connect(context.destination);
      this.worklet.port.onmessage=({data})=>this.capture(data);
      for(const track of this.stream.getTracks())track.addEventListener('ended',()=>this.toggle(false).catch(this.error));
      await this.refresh();
      await this.api.request('mic',true);
    }catch(error){await this.toggle(false).catch(()=>{});throw error;}
    finally{this.opening=false;}
  }
  capture({buffer,rms}){
    const state=this.state(), settings=this.settings();
    this.level=rms;
    if(!state.mic)return;
    const next=state.audioMode==='control'?'control':state.active?(state.audioMode??'local'):'wake';
    if(next!==this.scene){this.resetCapture();this.scene=next;}
    const output=this.outputLevel(), playing=this.sources.size>0||this.synthesizing||performance.now()<this.hold;
    const settingsMode=settings.echoFilter??'strong';
    this.echo.feed(rms, output);
    const echo=playing&&settingsMode!=='off'&&this.echo.matches(settingsMode);
    let threshold=Math.max(settings.sensitivity,this.noise*3.1);
    if(playing&&settingsMode!=='off')threshold=Math.max(threshold*(settingsMode==='strong'?2.7:2),.028,output*.39);
    if(!this.inSpeech&&!playing&&rms<threshold*.92)this.noise=this.noise*.98+rms*.02;
    const canInterrupt=(next==='cloud'||next==='control')&&settings.barge&&!this.synthesizing&&!this.activeSong;
    if(playing&&!canInterrupt||echo&&!this.inSpeech){
      this.suppressed++;this.resetCapture();return;
    }
    const loud=rms>threshold;
    if(!this.inSpeech){
      this.pre.push(buffer);if(this.pre.length>6)this.pre.shift();
      this.hot=loud?this.hot+1:0;
      if(this.hot<(playing&&settingsMode!=='off'?5:3))return;
      this.inSpeech=true;this.quiet=0;
      if(next==='cloud'){
        const played=this.played();
        if(playing)this.stop({id:this.high,barge:true});
        this.api.audio('start',{...played,barge:playing});
        const prefix=playing?this.pre.slice(-this.hot):this.pre;
        prefix.forEach(chunk=>this.api.audio('frame',chunk));
      }else this.chunks=this.pre.slice();
      this.pre=[];this.frameCount=0;return;
    }
    this.frameCount++;
    if(next==='cloud')this.api.audio('frame',echo?new ArrayBuffer(buffer.byteLength):buffer);
    else this.chunks.push(buffer);
    this.quiet=loud?0:this.quiet+1;
    if(this.quiet<(next==='cloud'?18:15) && this.frameCount<(next==='wake'?160:345))return;
    if(next==='cloud')this.api.audio('end');
    else if(this.chunks.length>=8)this.api.audio('wake',combine(this.chunks));
    this.resetCapture();
  }
  latency(){
    const ctx=this.context;
    const selected=this.devices.find(x=>x.id===ctx?.sinkId);
    const jbl=selected&&jblName.test(selected.label)||!selected&&this.devices.some(x=>x.kind==='audiooutput'&&jblName.test(x.label));
    return Math.min(.75,Math.max(jbl ? .32 : .09,(ctx?.outputLatency??0)+(ctx?.baseLatency??0)+.08));
  }
  played(){
    if(!this.context)return {item:'',playedMs:0};
    const timestamp=this.context.getOutputTimestamp?.().contextTime;
    const position=timestamp>0?timestamp:Math.max(0,this.context.currentTime-this.latency());
    return this.queue.playedAt(position);
  }
  printStats(){
    return {...this.queue.stats(this.context?.currentTime??0),kind:this.job?.kind??'idle',
      inputRate:this.context?.sampleRate??null, echoSuppressed:this.suppressed,gate:this.settings().echoFilter,
      hardwareAEC:this.stream?.getAudioTracks()[0]?.getSettings().echoCancellation??null,
      outputLatencyMs:this.context?Math.round(this.latency()*1000):null};
  }
  beginStream({id}){
    if(!Number.isSafeInteger(id)||id<=this.high)return;
    this.stop({id:0});
    this.high=id;
    this.queue.begin(id,this.settings().speed);
    this.job={id,kind:'pcm'};
  }
  async pcm(packet){
    if(packet.id!==this.job?.id||this.job?.kind!=='pcm')return;
    const job=this.job;
    try{
      if(!this.queue.push(packet))return;
      if(!this.context||this.context.state!=='running')await this.getContext();
      if(this.job===job)this.pump();
    }catch(error){if(this.job===job)this.audioFault(job,error);}
  }
  finishStream({id}){
    if(!this.queue.finish(id))return;
    if(!this.queue.rate){this.done(id);return;}
    this.pump();
  }
  pump(){
    if(this.job?.kind!=='pcm'||!this.context)return;
    clearTimeout(this.pumpTimer);
    const job=this.job,ctx=this.context;
    try{
      this.queue.pump(ctx.currentTime,({data,rate,speed,at,id})=>{
        const audio=ctx.createBuffer(1,data.length,rate);
        audio.copyToChannel(data,0);this.schedule(audio,at,speed,id);
      },this.latency()>=.28 ? .22 : .15);
    }catch(error){this.audioFault(job,error);return;}
    if(this.queue.final&&!this.queue.samples&&!this.sources.size){this.done(job.id);return;}
    if(this.queue.samples||this.queue.final)this.pumpTimer=setTimeout(()=>this.pump(),32);
  }
  schedule(audio,at,rate,id){
    const node=this.context.createBufferSource();
    node.buffer=audio;node.playbackRate.value=rate;node.connect(this.analyser);
    this.sources.add(node);
    node.onended=()=>{
      this.sources.delete(node);node.disconnect();
      if(this.sources.size)return;
      this.hold=performance.now()+this.latency()*1000;
      if(this.job?.id!==id||id===0)return;
      if(this.job.kind==='pcm')this.pump();
      else this.done(id);
    };
    node.start(at);
  }
  done(id){
    if(this.job?.id!==id)return;
    this.stop({id,barge:true});
    this.api.audio('drained',{id});
  }
  audioFault(job,error){
    this.stop({id:job.id,barge:true});
    this.api.audio('playbackFault',{id:job.id});
    this.error(error.message??String(error));
  }
  async media({id,data},tag='voice'){
    if(!Number.isSafeInteger(id)||id<=this.high||typeof data!=='string'||data.length>30000000)return;
    this.stop({id:0});this.high=id;this.activeSong=tag==='song';
    const job=this.job={id,kind:tag};
    try{
      const ctx=await this.getContext();
      const audio=await ctx.decodeAudioData(unpack(data).buffer);
      if(this.job===job)this.schedule(audio,ctx.currentTime+.035,1,id);
    }catch(error){if(this.job===job)this.audioFault(job,error);}
  }
  async chime(){
    const generation=this.generation, ctx=await this.getContext();
    if(this.job||this.sources.size||generation!==this.generation)return;
    const length=Math.round(ctx.sampleRate*.16), tone=ctx.createBuffer(1,length,ctx.sampleRate), channel=tone.getChannelData(0);
    for(let i=0;i<length;i++){
      const t=i/ctx.sampleRate,env=Math.sin(Math.PI*i/length)**2;
      channel[i]=.08*env*(Math.sin(2*Math.PI*(420*t+240*t*t))+.46*Math.sin(2*Math.PI*(830*t+140*t*t)));
    }
    this.schedule(tone,ctx.currentTime+.026,1,0);
  }
  stop({id=0,barge=false}={}){
    if(id&&id<this.high)return;
    const skip=!!this.sources.size||this.synthesizing;
    this.high=Math.max(this.high,id);this.generation++;
    clearTimeout(this.pumpTimer);this.queue.clear(this.high);this.job=null;this.activeSong=false;
    if(skip||barge)this.hold=performance.now()+this.latency()*1000;
    for(const source of this.sources){source.onended=null;try{source.stop();source.disconnect();}catch{}}
    this.sources.clear();
    if(this.synthesizing){speechSynthesis.cancel();this.synthesizing=false;}
  }
  nativeSpeech({id,text}){
    if(!Number.isSafeInteger(id)||id<=this.high)return;
    this.stop({id:0});this.high=id;this.job={id,kind:'speech'};
    if(!window.speechSynthesis){this.done(id);return;}
    const speech=new SpeechSynthesisUtterance(text.slice(0,1300));speech.lang=this.settings().language;
    speech.rate=this.settings().speed;this.synthesizing=true;
    speech.onend=speech.onerror=()=>{if(this.job?.id===id){this.synthesizing=false;this.done(id);}};
    speechSynthesis.speak(speech);
  }
  outputLevel(){
    if(!this.analyser||!this.sources.size)return 0;
    this.analyser.getFloatTimeDomainData(this.outputLevels);
    return Math.sqrt(this.outputLevels.reduce((n,value)=>n+value*value,0)/this.outputLevels.length);
  }
}
