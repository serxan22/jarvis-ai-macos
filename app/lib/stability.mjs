import { randomUUID,createHash } from 'node:crypto';

export class DeadlineError extends Error{
  constructor(message){super(message);this.code='TIMEOUT';}
}
export function limited(action,signal,timeout,task){
  if(signal?.aborted)return Promise.reject(signal.reason);
  const timer=new AbortController();
  const combined=signal?AbortSignal.any([signal,timer.signal]):timer.signal;
  const scheduled=setTimeout(()=>timer.abort(new DeadlineError(action+' · vaxt həddi bitdi.')),timeout);
  let rejectOnAbort;
  const aborted=new Promise((_,reject)=>{
    rejectOnAbort=()=>reject(combined.reason);
    combined.addEventListener('abort',rejectOnAbort,{once:true});
  });
  return Promise.race([aborted,Promise.resolve().then(()=>{combined.throwIfAborted();return task(combined);})])
    .finally(()=>{clearTimeout(scheduled);combined.removeEventListener('abort',rejectOnAbort);});
}
function canonical(value,key=''){
  if(key==='steps'&&typeof value==='string'){
    try{return canonical(JSON.parse(value));}catch{}
  }
  if(Array.isArray(value))return value.map(x=>canonical(x));
  if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k],k)]));
  return value;
}
export const operationKey=(name,args)=>createHash('sha256').update(name+'\n'+JSON.stringify(canonical(args??{}))).digest('hex');
export function toolScope(name,args){
  if(name==='computer_task'){
    try{
      const step=JSON.parse(args.steps)[0];
      const action=step.action;
      return [name,action,step.args?.browser??step.args?.source??''].filter(x=>/^[a-z_]+$/i.test(x)).join(':');
    }catch{}
  }
  return name;
}
const transient=e=>e?.status===429||e?.status>=500||['ECONNRESET','ETIMEDOUT','EAI_AGAIN','ECONNREFUSED','TIMEOUT'].includes(e?.code)||
  e?.cause?.code==='ECONNRESET'||e?.name==='TimeoutError';
const permittedRetry=(name,args)=>name==='weather'||name==='system_info'||name==='music'&&args.action==='status';
const cancelled=e=>e?.name==='AbortError'||/dayandırıldı|icazə verilmədi/i.test(e?.message??'');
const outcome=result=>{
  if(result?.verified===true)return 'verified';
  if(result?.verified===false||result?.manualPlay)return 'unverified';
  if(['done','failed','unverified','cancelled'].includes(result?.status))return result.status;
  if(result?.error)return 'error';
  if(result?.opened)return 'opened';
  if(result?.created)return 'created';
  if(result?.playing===true)return 'playing';
  return 'returned';
};
const unsuccessful=result=>result?.error||['failed','unverified','cancelled'].includes(result?.status)||
  result?.verified===false||result?.manualPlay;
const failureMessage=result=>typeof result?.error==='string'?result.error:result?.message||
  result?.steps?.find(s=>s.status==='failed'||s.status==='unverified')?.detail||result?.result?.message||
  (result?.manualPlay?'Axtarış açıldı. Oynatma təsdiqlənmədi.':'Əməliyyat tamamlanmadı.');
const totalTimeout=(name)=>name==='original_song'?255000:name==='computer_task'?145000:
  ['web_search','document_read','calendar_read','gmail_read','open_site','memory_save','memory_read','memory_forget'].includes(name)?75000:24000;
const wait=(ms,signal)=>limited('Təkrar cəhd',signal,ms+2000,inner=>new Promise((resolve,reject)=>{
  const done=()=>{inner.removeEventListener('abort',abort);resolve();};
  const timer=setTimeout(done,ms);
  const abort=()=>{clearTimeout(timer);reject(inner.reason);};
  inner.addEventListener('abort',abort,{once:true});
}));
export class ToolGuard{
  constructor(record,{timeout=totalTimeout,delay=wait,now=Date.now,limit=6}={}){
    Object.assign(this,{record,timeout,delay,now,limit});this.circuits=new Map();this.turn=0;
  }
  begin(parent){
    this.end();
    const controller=new AbortController();
    this.context={number:++this.turn,controller,signal:parent?AbortSignal.any([controller.signal,parent]):controller.signal,
      calls:new Map(),same:new Map(),blocked:new Set(),chain:Promise.resolve(),count:0};
    return this.context;
  }
  end(){this.context?.controller.abort(new DOMException('Turn ended','AbortError'));this.context=null;}
  cancel(ids){
    const ctx=this.context;
    if(!ctx)return;
    for(const id of ids.slice(0,40)){
      if(ctx.blocked.size<80)ctx.blocked.add(id);
      ctx.calls.get(id)?.controller?.abort(new DOMException('Tool canceled','AbortError'));
    }
  }
  batch(calls,executor){
    const context=this.context;
    if(!context||context.signal.aborted)return Promise.resolve({responses:[]});
    const queued=context.chain.then(()=>this.run(context,calls,executor));
    context.chain=queued.catch(()=>{});
    return queued;
  }
  async run(ctx,calls,executor){
    const responses=[];let failure=null;
    for(const call of calls.slice(0,12)){
      if(ctx.signal.aborted)break;
      const id=call?.id,name=call?.name,args=call?.args??{};
      const safeName=typeof name==='string'&&/^[a-z][a-z_]{0,50}$/.test(name)?name:null;
      if(typeof id!=='string'||!id||id.length>180||!safeName){
        failure??='API alət çağırışında etibarlı ad və ya ID göndərmədi.';continue;
      }
      if(ctx.calls.has(id)||ctx.blocked.has(id))continue;
      if(ctx.calls.size>=32){failure??='Bu əmrdə alət çağırışı həddi doldu.';break;}
      const controller=new AbortController();
      const signal=AbortSignal.any([ctx.signal,controller.signal]);
      const entry={controller};ctx.calls.set(id,entry);
      const key=operationKey(name,args),scope=toolScope(name,args), previous=ctx.same.get(key);
      if(previous){
        failure??='Eyni əməliyyat yenə istəndi. İcra dayandırıldı.';
        this.record({type:'tool',id:previous.id,name,scope,phase:'duplicate',retries:previous.retries,elapsedMs:0});
        responses.push({id,name,result:{error:failure,code:'DUPLICATE',retryable:false}});
        continue;
      }
      const localId=randomUUID(),start=this.now(),state={id:localId,retries:0};ctx.same.set(key,state);
      if(++ctx.count>this.limit)failure??='Bu əmrdə alət çağırışı həddi doldu.';
      const circuit=this.circuits.get(scope);
      if(circuit?.until>start)failure??='Bu alət ardıcıl xətalara görə qısa müddətə dayandırılıb. Sonra yeni əmr ver.';
      if(failure){responses.push({id,name,result:{error:failure,code:'STOPPED',retryable:false}});continue;}
      this.record({type:'tool',id:localId,name,scope,phase:'running',retries:0});
      let result,status='done',code;
      try{
        result=await limited(name,signal,this.timeout(name),async active=>{
          for(;;){
            try{return await executor(name,args,active);}
            catch(e){
              if(active.aborted||!permittedRetry(name,args)||!transient(e)||state.retries>=2)throw e;
              state.retries++;
              this.record({type:'tool',id:localId,name,scope,phase:'retry',retries:state.retries,error:e?.message,code:e?.code});
              await this.delay(state.retries===1?250:650,active);
            }
          }
        });
        if(unsuccessful(result)){
          failure=failureMessage(result);status='unverified';code='UNVERIFIED';
        }
      }catch(e){
        if(signal.aborted||cancelled(e)){status='cancelled';if(!signal.aborted)failure=e?.message;}
        else{
          status='failed';code=e?.code??e?.status;failure=e?.message??'Alət sorğusu tamamlanmadı.';
        }
        result={error:e?.message??'Alət sorğusu tamamlanmadı.',code:status==='cancelled'?'CANCELLED':'TOOL_ERROR',retryable:false};
      }
      this.record({type:'tool',id:localId,name,scope,phase:status,result:outcome(result),retries:state.retries,elapsedMs:this.now()-start,
        ...(failure?{error:failure,code}:{})});
      if(status==='done')this.circuits.delete(scope);
      else if(status!=='cancelled'){
        if(this.circuits.size>=48&&!this.circuits.has(scope))this.circuits.delete(this.circuits.keys().next().value);
        const count=circuit?.since>=start-90000?(circuit.count+1):1;
        this.circuits.set(scope,{count,since:start,until:count>=3?start+30000:0});
      }
      if(!signal.aborted&&!ctx.blocked.has(id))responses.push({id,name,result});
    }
    return {responses,failure};
  }
}

const secretPatterns=[
  /\b(?:Bearer\s+[\w.~-]+|AIza[\w-]{15,}|sk-[\w-]{12,}|gh[pousr]_[\w]{12,})\b/gi,
  /(api[-_ ]?key|token|secret|password|authorization|parol|şifrə)\s*[:=]\s*(?:"[^"]+"|'[^']+'|[^\s,;]+)/giu,
  /\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi,
  /(?:https?|wss?):\/\/[^\s"'<>]+/gi,
  /(?:\/Users\/|\/workspace\/|\/private\/|\/var\/|\/home\/)[^\n"<>]+/gi,
  /\b[A-Za-z0-9_-]{32,}\b/g
];
export function redact(text){
  let safe=String(text??'').replace(/[\u0000-\u001f\u007f]/g,' ').trim();
  for(const pattern of secretPatterns)safe=safe.replace(pattern,'[gizlədildi]');
  return safe.slice(0,1000);
}
export class DebugLog{
  entries=[];
  record(entry){
    const safe={at:new Date().toISOString(),type:entry.type};
    for(const key of ['id','name','scope','phase','code','transport','error','result'])
      if(entry[key]!==undefined)safe[key]=key==='id'&&/^[\da-f-]{36}$/i.test(entry[key])?entry[key]:redact(entry[key]);
    for(const key of ['retries','elapsedMs','closeCode','pending','packets','underruns'])
      if(Number.isFinite(entry[key]))safe[key]=entry[key];
    this.entries.push(safe);
    if(this.entries.length>110)this.entries.shift();
    return safe;
  }
  snapshot(){return [...this.entries];}
}
