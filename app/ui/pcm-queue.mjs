const MAX_SECONDS=28;
const HORIZON=1.15;
const PACKET_SECONDS=2.4;
const BATCH=.12;

export function decodePCM(data,rate){
  if(!Number.isInteger(rate)||rate<8000||rate>48000||typeof data!=='string'||data.length>310000||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(data)||data.length%4!==0)throw Error('PCM paketi və ya sample rate yanlışdır.');
  const raw=atob(data);
  if(!raw.length||raw.length%2||raw.length/(2*rate)>PACKET_SECONDS)throw Error('PCM paketi ölçü həddini aşır.');
  const samples=new Float32Array(raw.length/2);
  for(let i=0;i<samples.length;i++){
    const word=raw.charCodeAt(i*2)|(raw.charCodeAt(i*2+1)<<8);
    samples[i]=(word<<16>>16)/32768;
  }
  return samples;
}
export class PCMQueue{
  constructor(){this.high=0;this.clear();}
  clear(id=this.high){
    this.high=Math.max(this.high,id);
    this.current=null;this.buffer=[];this.samples=0;this.rate=0;this.tail=0;
    this.final=false;this.starved=false;this.sequence=0;this.underruns=0;this.speed=1;this.item='';this.start=0;this.played=0;
  }
  begin(id,speed){
    if(!Number.isSafeInteger(id)||id<=this.high)return false;
    this.clear(id);this.current=id;this.speed=speed;return true;
  }
  push({id,seq,rate,data,item}){
    if(id!==this.current||this.final||!Number.isSafeInteger(seq)||seq<=this.sequence)return false;
    if(seq!==this.sequence+1)throw Error('Səs paketinin sıra nömrəsi buraxılıb.');
    if(this.rate&&this.rate!==rate)throw Error('Cavab zamanı PCM sample rate dəyişdi.');
    const pcm=decodePCM(data,rate);
    if(this.samples+pcm.length>rate*MAX_SECONDS)throw Error('Səs növbəsi limitə çatdı. Cavab dayandırıldı.');
    this.rate=rate;this.sequence=seq;
    this.buffer.push({pcm,offset:0,item});this.samples+=pcm.length;
    return true;
  }
  finish(id){
    if(id!==this.current)return false;
    this.final=true;return true;
  }
  pull(n){
    const data=new Float32Array(n);let copied=0;
    const item=this.buffer[0].item;
    while(copied<n&&this.buffer[0]?.item===item){
      const frame=this.buffer[0], count=Math.min(n-copied,frame.pcm.length-frame.offset);
      data.set(frame.pcm.subarray(frame.offset,frame.offset+count),copied);
      copied+=count;frame.offset+=count;this.samples-=count;
      if(frame.offset===frame.pcm.length)this.buffer.shift();
    }
    return {data:data.subarray(0,copied),item};
  }
  pump(now,schedule,lead=.15){
    if(this.current===null||!this.rate)return;
    if(this.tail&&now>=this.tail&&this.samples&&!this.starved){
      this.underruns++;this.starved=true;
    }
    const jitter=this.tail===0||this.starved;
    const target=Math.ceil(this.rate*(jitter?lead:BATCH));
    const id=this.current;
    if(jitter&&!this.final&&this.samples<target)return;
    if(this.samples&&(jitter||this.final))this.tail=Math.max(this.tail,now+(this.final&&!jitter ? .012 : lead*.8));
    while(this.samples&&(this.final||this.samples>=this.rate*.075)&&(this.tail-now<HORIZON)){
      const {data,item}=this.pull(Math.min(this.samples,Math.ceil(this.rate*BATCH)));
      const at=this.tail;
      if(item&&this.item!==item){this.item=item;this.start=at;this.played=0;}
      this.played+=data.length/this.rate*1000;
      schedule({data,rate:this.rate,speed:this.speed,at,id});
      this.tail=at+data.length/this.rate/this.speed;
      this.starved=false;
    }
  }
  playedAt(now){
    return {item:this.item,playedMs:this.item?Math.max(0,Math.min(this.played,(now-this.start)*1000*this.speed)):0};
  }
  stats(now=0){
    return {id:this.current,rate:this.rate,packets:this.sequence,pendingMs:this.rate?Math.round(this.samples/this.rate*1000):0,
      scheduledMs:Math.max(0,Math.round((this.tail-now)*1000)),underruns:this.underruns,final:this.final};
  }
}

// Compare changing mic energy to the local output reference over likely Bluetooth delays.
export class EchoGate{
  mic=[];reference=[];
  feed(mic,speaker){
    this.mic.push(mic);this.reference.push(speaker);
    if(this.mic.length>48){this.mic.shift();this.reference.shift();}
  }
  matches(mode){
    const length=this.mic.length, n=8;
    if(length<n+2)return false;
    const target=this.mic.slice(-n);
    const maxDelay=mode==='strong'?21:12;
    const avg=a=>a.reduce((x,y)=>x+y,0)/a.length;
    const a=avg(target);
    if(a<.009)return false;
    for(let lag=1;lag<=maxDelay&&length>=n+lag;lag++){
      const ref=this.reference.slice(length-n-lag,length-lag), b=avg(ref);
      if(b<.008||a/b>2.2)continue;
      let dot=0, x2=0, y2=0;
      for(let i=0;i<n;i++){
        const x=target[i]-a,y=ref[i]-b;
        dot+=x*y;x2+=x*x;y2+=y*y;
      }
      if(x2>1e-6&&y2>1e-5&&dot/Math.sqrt(x2*y2)>=(mode==='strong' ? .79 : .89))return true;
    }
    return false;
  }
}
