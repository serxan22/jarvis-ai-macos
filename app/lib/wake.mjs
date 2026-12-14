import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
export class Wake {
  #worker; #wait; #counter=0;
  constructor(cache){ this.cache=cache; }
  run(type,samples,language){
    if(this.#wait) return Promise.reject(new Error('Lokal səs modeli məşğuldur.'));
    if(!this.#worker){
      const worker=fork(fileURLToPath(new URL('./wake-worker.mjs',import.meta.url)),[this.cache],{
        execArgv:[],serialization:'advanced',stdio:['ignore','ignore','ignore','ipc'],
        env:{...process.env,...(process.versions.electron?{ELECTRON_RUN_AS_NODE:'1'}:{})}
      });
      worker.on('message',message=>{
        const wait=this.#wait;
        if(wait?.id===message.id){
          this.#wait=null;
          clearTimeout(wait.timer);
          if(message.ok)wait.resolve(message.text??true); else wait.reject(new Error(message.message));
        }
      });
      worker.on('error',()=>{if(this.#worker===worker)this.stop('Lokal səs prosesi dayandı.');});
      worker.on('exit',()=>{if(this.#worker===worker)this.stop('Lokal səs prosesi bağlandı.');});
      this.#worker=worker;
    }
    return new Promise((resolve,reject)=>{
      const id=++this.#counter;
      const timer=setTimeout(()=>this.stop('Lokal səs əməliyyatının vaxtı bitdi.'),type==='download'?600000:35000);
      this.#wait={id,resolve,reject,timer};
      this.#worker.send({id,type,samples,language});
    });
  }
  stop(message='Lokal səs əməliyyatı dayandırıldı.'){
    const worker=this.#worker;
    this.#worker=null;
    worker?.kill();
    const wait=this.#wait;
    this.#wait=null;
    if(wait){clearTimeout(wait.timer);wait.reject(new Error(message));}
  }
}
