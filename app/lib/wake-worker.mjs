
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

let transcriber;
const model='Xenova/whisper-tiny';
const revision='5332fcc35e32a33b86612b9a57a89be7906102b1';
const cache=process.argv[2];
const marker=join(cache,'jarvis-whisper-v1');
async function prepare(allowDownload) {
  if(transcriber)return;
  if(!allowDownload && !existsSync(marker)) throw new Error('Lokal səs modelini Ayarlardan endir.');
  const {env,pipeline}=await import('@huggingface/transformers');
  env.cacheDir=cache;
  env.allowLocalModels=true;
  env.allowRemoteModels=allowDownload;
  transcriber=await pipeline('automatic-speech-recognition',model,{
    revision,device:'cpu',dtype:'q8',session_options:{intraOpNumThreads:2,interOpNumThreads:1}
  });
  if(allowDownload)writeFileSync(marker, revision,{mode:0o600});
}
process.on('message',async ({id, type, samples, language})=>{
  try{
    await prepare(type==='download');
    if(type==='download' || type==='prepare')process.send({id,ok:true});
    else{
      const result=await transcriber(samples,{task:'transcribe',...(language?{language}:{}),max_new_tokens: samples.length<64000?22:100});
      process.send({id,ok:true,text:result.text.trim()});
    }
  }catch(error){
    process.send({id,ok:false,message:type==='download'?
      'Lokal səs modeli endirilmədi. Hugging Face bağlantısını və diskdə boş yeri yoxla.':
      'Lokal səs modeli açılmadı. Ayarlarda modeli yenidən endir.'});
  }
});

process.on('disconnect',()=>process.exit(0));
