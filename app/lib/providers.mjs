import { EventEmitter } from 'node:events';
import { voices } from './config.mjs';
export const pricing = {
  'gemini-4-live':{inText:.75,outText:4.5,inAudio:3,outAudio:12},
  'gpt-realtime-2.1-mini':{inText:.60,outText:2.4,inAudio:10,outAudio:20},
  'gpt-realtime-2.1':{inText:4,outText:24,inAudio:32,outAudio:64}
};
export function estimate(model,u={}){
  const p=pricing[model];
  if(!p)return 0;
  return ((u.inText||0)*p.inText+(u.outText||0)*p.outText+(u.inAudio||0)*p.inAudio+(u.outAudio||0)*p.outAudio)/1e6;
}
function gemTokens(u){
  const count=(items=[],mode)=>items.filter(x=>x.modality===mode).reduce((a,x)=>a+x.tokenCount,0);
  return {inAudio:count(u.promptTokensDetails,'AUDIO'),inText:count(u.promptTokensDetails,'TEXT'),
    outAudio:count(u.responseTokensDetails,'AUDIO'),outText:count(u.responseTokensDetails,'TEXT')+(u.thoughtsTokenCount||0)};
}
export function pcm16to24(input){
  const length=Math.floor(input.length/2), out=Buffer.alloc(Math.floor(length*1.5)*2);
  for(let i=0;i<out.length/2;i++){
    const x=i/1.5, j=Math.floor(x), weight=x-j;
    out.writeInt16LE(Math.round(input.readInt16LE(j*2)*(1-weight)+input.readInt16LE(Math.min(j+1,length-1)*2)*weight),i*2);
  }
  return out;
}
function geminiSchema(schema){
  return {...schema,type:schema.type.toUpperCase(),...(schema.properties?{
    properties:Object.fromEntries(Object.entries(schema.properties).map(([key,value])=>[key,geminiSchema(value)]))
  }:{})};
}
export function sessionPlan(provider,settings,prompt,tools,key,safetyId){
  if(provider==='gemini'){
    const url='wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
    const toolDeclarations=tools.map(({name,description,parameters})=>({name,description,parameters:geminiSchema(parameters),
      ...(settings.geminiModel==='gemini-4-live'?{behavior:'BLOCKING'}:{})}));
    return {url,headers:{'x-goog-api-key':key},onOpen:{setup:{
      model:'models/'+settings.geminiModel,
      generationConfig:{responseModalities:['AUDIO'],speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:voices.gemini[settings.voice]}},
        ...(/^gemini-(?:4|3\.8)/.test(settings.geminiModel)?{languageCode:{az:'az-AZ',en:'en-US',tr:'tr-TR',ru:'ru-RU'}[settings.language]}:{})}},
      systemInstruction:{parts:[{text:prompt}]},inputAudioTranscription:settings.geminiModel==='gemini-4-live'?{customVocabulary:[settings.name,'JBL Charge 5']}:{},outputAudioTranscription:{},
      realtimeInputConfig:{automaticActivityDetection:{disabled:true},activityHandling:'START_OF_ACTIVITY_INTERRUPTS'},
      ...(tools.length?{tools:[{functionDeclarations:toolDeclarations}]}:{})
    }}};
  }
  return {url:'wss://api.openai.com/v1/realtime?model='+encodeURIComponent(settings.openaiModel),
    headers:{Authorization:'Bearer '+key,'OpenAI-Safety-Identifier':safetyId},
    onOpen:{type:'session.update',session:{type:'realtime',instructions:prompt,
      output_modalities:['audio'],audio:{
        input:{format:{type:'audio/pcm',rate:24000},noise_reduction:{type:'far_field'},
          transcription:{model:'gpt-4o-mini-transcribe'},turn_detection:null},
        output:{format:{type:'audio/pcm',rate:24000},voice:voices.openai[settings.voice]}},
      tools:tools.map(t=>({type:'function',...t})),
      ...(tools.length?{tool_choice:'auto'}:{})
    }}};
}
export class Live extends EventEmitter {
  constructor({provider,settings,key,prompt,tools,safetyId,createSocket=(url,headers)=>new WebSocket(url,{headers})}){
    super();
    this.provider=provider;this.model=provider==='gemini'?settings.geminiModel:settings.openaiModel;
    this.plan=sessionPlan(provider,settings,prompt,tools,key,safetyId);
    this.createSocket=createSocket;this.pending=[];this.ready=false;this.closed=false;this.activeResponse=false;
    this.lastItem='';this.responseId='';this.ignored=new Set();this.eventIds=new Set();
    this.gemOutstanding=false;this.gemGenerating=false;this.gemDrop=false;this.gemInput=false;
    this.latencyMs=null;this.waitingSince=0;this.failOnce=false;this.pendingBytes=0;
  }
  connect(){
    if(this.connection)return this.connection;
    this.connection=new Promise((resolve,reject)=>{
      if(this.closed){reject(new Error('Sessiya dayandırıldı.'));return;}
      const ws=this.ws=this.createSocket(this.plan.url,this.plan.headers), started=Date.now();
      ws.binaryType='arraybuffer';
      const timer=setTimeout(()=>fail('API bağlantısının vaxtı bitdi.','SETUP_TIMEOUT'),12000);
      let settled=false;
      const fail=(message,code)=>{
        if(this.closed||this.failOnce)return;
        this.failOnce=true;clearTimeout(timer);
        const error=Object.assign(new Error(message),{code});
        if(!settled){settled=true;reject(error);}
        else this.emit('fault',message,code);
        this.close();
      };
      this.fault=fail;
      this.cancelConnect=()=>{
        clearTimeout(timer);
        if(!settled){settled=true;reject(new Error('Sessiya dayandırıldı.'));}
      };
      const onOpen=()=>this.send(this.plan.onOpen);
      const onMessage=({data})=>{
        if(this.closed)return;
        if((typeof data==='string'?data.length:data?.byteLength??Infinity)>2*1024*1024){
          fail('API-dən gələn paket həddi aşdı.','PACKET_LIMIT');return;
        }
        let event;
        try{event=JSON.parse(typeof data==='string'?data:Buffer.from(data).toString());}
        catch{return;}
        if(!event||typeof event!=='object')return;
        const id=event.eventId??event.event_id;
        if(typeof id==='string'&&id.length<=180){
          if(this.eventIds.has(id))return;
          this.eventIds.add(id);
          if(this.eventIds.size>2048)this.eventIds.delete(this.eventIds.values().next().value);
        }
        if(event.error || event.type==='error'){
          const code=String(event.error?.code??event.error?.status??'').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,70);
          if(code==='response_cancel_not_active')return;
          fail('API xətası'+(code?' ('+code+')':'')+'. Model, API açarı və kvotanı yoxla.',code||'PROVIDER_ERROR');return;
        }
        if(event.setupComplete || event.type==='session.updated'){
          if(this.ready)return;
          clearTimeout(timer);this.ready=true;this.latencyMs=Date.now()-started;
          const pending=this.pending;this.pending=[];this.pendingBytes=0;
          for(const queued of pending)if(!this.send(queued))break;
          if(!this.closed){settled=true;resolve();}
          return;
        }
        if(this.ready)this.receive(event);
      };
      const onError=()=>fail('API bağlantısı alınmadı. İnterneti, açarı və hesabın API icazəsini yoxla.','WS_ERROR');
      const onClose=({code})=>fail('API sessiyası bağlandı (WS '+code+').','WS_CLOSE_'+code);
      const listeners=[['open',onOpen],['message',onMessage],['error',onError],['close',onClose]];
      for(const [name,fn] of listeners)ws.addEventListener(name,fn);
      this.detach=()=>{for(const [name,fn] of listeners)ws.removeEventListener(name,fn);};
    });
    return this.connection;
  }
  send(payload){
    if(this.closed)return false;
    const data=typeof payload==='string'?payload:JSON.stringify(payload);
    if(this.ws?.readyState!==1||this.ws.bufferedAmount+data.length>720000){
      this.fault?.('Bağlantı səs axınını vaxtında ötürmədi. Əmri yenidən ver.','SEND_BACKPRESSURE');return false;
    }
    try{this.ws.send(data);return true;}
    catch{this.fault?.('API bağlantısı ötürmə zamanı kəsildi.','WS_SEND');return false;}
  }
  enqueue(payload){
    if(this.closed)return false;
    if(this.ready)return this.send(payload);
    const data=JSON.stringify(payload);
    if(this.pendingBytes+data.length>640000||this.pending.length>=400){
      this.fault?.('API açılana qədər səs növbəsi doldu. Əmri yenidən ver.','SETUP_QUEUE_LIMIT');return false;
    }
    this.pending.push(data);this.pendingBytes+=data.length;
    return true;
  }
  measureResponse(){
    if(!this.waitingSince)return;
    this.firstReplyMs=Date.now()-this.waitingSince;
    this.waitingSince=0;
    this.emit('latency',this.firstReplyMs);
  }
  start(playedMs=0,playedItem=''){
    if(this.provider==='gemini'){
      if(this.gemOutstanding)this.gemDrop=true;
      this.gemInput=true;
      this.enqueue({realtimeInput:{activityStart:{}}});return;
    }
    if(this.activeResponse){
      if(this.responseId){this.ignored.add(this.responseId);if(this.ignored.size>32)this.ignored.delete(this.ignored.values().next().value);}
      this.enqueue({type:'response.cancel'});
      this.activeResponse=false;
    }
    if(this.lastItem && playedItem===this.lastItem)
      this.enqueue({type:'conversation.item.truncate',item_id:this.lastItem,content_index:0,audio_end_ms:Math.max(0,Math.floor(playedMs))});
    this.lastItem='';
    this.enqueue({type:'input_audio_buffer.clear'});
  }
  audio(bytes){
    if(this.provider==='gemini')this.enqueue({realtimeInput:{audio:{mimeType:'audio/pcm;rate=16000',data:bytes.toString('base64')}}});
    else this.enqueue({type:'input_audio_buffer.append',audio:pcm16to24(bytes).toString('base64')});
  }
  end(){
    this.waitingSince=Date.now();
    if(this.provider==='gemini'){
      this.gemInput=false;
      if(this.gemDrop)this.gemNext=true;
      this.gemOutstanding=true;
      this.enqueue({realtimeInput:{activityEnd:{}}});
    }
    else{
      this.enqueue({type:'input_audio_buffer.commit'});
      this.enqueue({type:'response.create'});
    }
  }
  text(text){
    this.waitingSince=Date.now();
    if(this.provider==='gemini')this.gemOutstanding=true;
    if(this.provider==='gemini')this.enqueue({clientContent:{turns:[{role:'user',parts:[{text}]}],turnComplete:true}});
    else{
      this.enqueue({type:'conversation.item.create',item:{type:'message',role:'user',content:[{type:'input_text',text}]}});
      this.enqueue({type:'response.create'});
    }
  }
  toolResults(results,{generate=true}={}){
    if(!results.length||this.closed)return;
    this.waitingSince=Date.now();
    if(this.provider==='gemini')this.enqueue({toolResponse:{functionResponses:results.map(({id,name,result})=>({id,name,response:result}))}});
    else{
      results.forEach(({id,result})=>this.enqueue({type:'conversation.item.create',item:{type:'function_call_output',call_id:id,output:JSON.stringify(result)}}));
      if(generate)this.enqueue({type:'response.create'});
    }
  }
  receive(m){
    if(this.provider==='gemini'){
      const c=m.serverContent;
      if(c?.interrupted){
        if(!this.gemDrop)this.emit('interrupt');
        this.gemDrop=true;this.gemGenerating=false;
      }
      if(!this.gemDrop&&!this.gemInput){
        for(const part of c?.modelTurn?.parts??[]){
          if(part.thought)continue;
          if(/^audio\/pcm(?:;|$)/i.test(part.inlineData?.mimeType??'')){
            this.gemGenerating=true;this.measureResponse();
            this.emit('audio',part.inlineData.data,Number(part.inlineData.mimeType.match(/rate=(\d+)/i)?.[1]??24000),'');
          }
        }
        if(c?.outputTranscription?.text)this.emit('transcript','assistant',c.outputTranscription.text,!!c.outputTranscription.finished);
        if(c?.generationComplete&&!c?.toolCall){this.gemGenerating=false;this.emit('generation');}
        if(m.toolCall?.functionCalls?.length){
          this.gemOutstanding=true;this.measureResponse();this.emit('tools',m.toolCall.functionCalls);
        }
      }
      if(c?.inputTranscription?.text)this.emit('transcript','user',c.inputTranscription.text,!!c.inputTranscription.finished);
      if(c?.turnComplete){
        const dropped=this.gemDrop;
        this.gemDrop=false;this.gemOutstanding=!!this.gemNext;this.gemNext=false;this.gemGenerating=false;
        if(!dropped)this.emit('turn');
      }
      if(m.toolCallCancellation?.ids)this.emit('cancelTools',m.toolCallCancellation.ids);
      if(m.usageMetadata)this.emit('usage',gemTokens(m.usageMetadata));
      if(m.goAway)this.emit('goAway');
      return;
    }
    if(m.type==='response.created'){
      this.responseId=m.response?.id??'';
      this.activeResponse=true;this.lastItem='';
    }
    if(m.type==='conversation.item.input_audio_transcription.completed')
      this.emit('transcript','user',m.transcript??'',true);
    const ignored=this.ignored.has(m.response_id??m.response?.id);
    if(!ignored && m.type==='response.output_audio.delta'){
      this.measureResponse();
      this.lastItem=m.item_id??'';
      this.emit('audio',m.delta,24000,this.lastItem);
    }
    if(!ignored && m.type==='response.output_audio_transcript.done')
      this.emit('transcript','assistant',m.transcript??'',true);
    if(m.type==='response.done'){
      if(m.response?.id===this.responseId)this.activeResponse=false;
      const usage=m.response?.usage;
      if(usage)this.emit('usage',{inText:usage.input_token_details?.text_tokens||0,
        inAudio:usage.input_token_details?.audio_tokens||0,outText:usage.output_token_details?.text_tokens||0,
        outAudio:usage.output_token_details?.audio_tokens||0});
      if(ignored)return;
      const tools=m.response?.status==='completed'?(m.response?.output??[]).filter(item=>item.type==='function_call'):[];
      if(tools.length){this.measureResponse();this.emit('tools',tools.map(item=>{
        let args={};try{args=JSON.parse(item.arguments);}catch{}
        return {name:item.name,id:item.call_id,args};
      }));}
      else{
        if(m.response?.status==='failed'){this.fault?.('OpenAI cavabı tamamlaya bilmədi.','RESPONSE_FAILED');return;}
        this.emit('generation');this.emit('turn');
      }
    }
  }
  close(){
    if(this.closed)return;
    this.closed=true;this.ready=false;this.pending=[];this.pendingBytes=0;
    this.cancelConnect?.();this.detach?.();
    try{this.ws?.close();}catch{}
    this.ws=null;
  }
}
