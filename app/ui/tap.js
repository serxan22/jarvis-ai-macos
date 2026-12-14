class JarvisTap extends AudioWorkletProcessor {
  constructor(){
    super();this.phase=0;this.sum=0;this.count=0;this.index=0;this.energy=0;
    this.chunk=new Int16Array(640);this.prior=0;this.hp=0;
  }
  process(inputs){
    const input=inputs[0]?.[0];
    if(!input)return true;
    for(let i=0;i<input.length;i++){
      const v=input[i];
      this.hp=.974*(this.hp+v-this.prior);
      this.prior=v;
      this.sum+=this.hp;this.count++;this.phase+=16000;
      if(this.phase<sampleRate)continue;
      this.phase-=sampleRate;
      const s=this.sum/this.count;
      this.sum=0;this.count=0;
      this.chunk[this.index++]=Math.max(-32768,Math.min(32767,Math.round(s*32768)));
      this.energy+=s*s;
      if(this.index===this.chunk.length){
        const rms=Math.sqrt(this.energy/this.index), buffer=this.chunk.buffer;
        this.port.postMessage({buffer,rms},[buffer]);
        this.chunk=new Int16Array(640);this.energy=0;this.index=0;
      }
    }
    return true;
  }
}
registerProcessor('jarvis-tap',JarvisTap);
