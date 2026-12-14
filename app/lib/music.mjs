import { request } from './security.mjs';
export class Music {
  constructor(mac,accounts,shell,settings,trackRef){
    Object.assign(this,{mac,accounts,shell,settings,trackRef});
    this.ducked=null;
    this.volumeQueue=Promise.resolve();
  }
  spotify(path,method='GET',body,signal){
    return this.accounts.call('spotify','https://api.spotify.com/v1'+path,{method,signal,
      ...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  }
  async perform(action,{query='',source=this.settings().musicSource,volume,signal}={}){
    if(!['spotify','apple','youtube'].includes(source))throw new Error('Musiqi xidməti tanınmadı.');
    signal?.throwIfAborted();
    const clean=query.trim().slice(0,150);
    const kind=action==='playlist'?'playlist':'track';
    if(source==='youtube'&&this.youtube){
      if(action==='search'||action==='playlist'||(action==='play'&&clean))
        return this.youtube.search(clean||'Azərbaycan musiqisi','active',signal);
      if(action==='volume')return this.youtube.control(action,{level:volume,signal});
      return this.youtube.control(action,{signal});
    }
    if(source==='youtube'){
      if(!['search','playlist','play'].includes(action))throw new Error('YouTube üçün axtarış dəstəklənir.');
      await this.shell.openExternal('https://www.youtube.com/results?search_query='+encodeURIComponent(clean||'Azərbaycan musiqisi'));
      return {opened:'YouTube',manualPlay:true};
    }
    if(action==='status')return this.mac.player(source,'status');
    if(action==='volume'){await this.unduck();return {volume:await this.mac.player(source,'volume',volume)};}
    if(!['play','pause','next','previous','toggle','playlist','search','recommend'].includes(action))throw new Error('Musiqi əmri tanınmadı.');
    if(['play','pause','next','previous','toggle'].includes(action) && !clean){
      await this.mac.player(source,action);return {action,source};
    }
    if(source==='apple'){
      if(action==='playlist' || clean){
        try{await this.mac.player(source,action==='playlist'?'playlist':'song',clean);return {played:clean,source};}
        catch{
          await this.shell.openExternal('https://music.apple.com/search?term='+encodeURIComponent(clean));
          return {opened:'Apple Music',query:clean,manualPlay:true};
        }
      }
      await this.mac.player(source,'play');return {action:'play',source};
    }
    const term=clean || (this.trackRef()??'Azərbaycan musiqisi');
    let item;
    try{
      if(action==='recommend'){
        const top=await this.spotify('/me/top/tracks?limit=10','GET',undefined,signal);
        item=(top.items??[]).filter(i=>i.uri)[Math.floor(Math.random()*Math.min(10,top.items?.length??0))];
      }else if(kind==='playlist'){
        const playlists=await this.spotify('/me/playlists?limit=50','GET',undefined,signal).catch(()=>null);
        item=playlists?.items?.find(p=>p?.name && (!clean || p.name.toLocaleLowerCase().includes(clean.toLocaleLowerCase())));
      }
      if(!item){
        const result=await this.spotify('/search?'+new URLSearchParams({q:term,type:kind,limit:'5'}),'GET',undefined,signal);
        item=result[kind+'s']?.items?.find(i=>i?.uri);
      }
    }catch(e){if(signal?.aborted)throw e;}
    signal?.throwIfAborted();
    if(item?.uri){
      try{
        await this.spotify('/me/player/play','PUT',kind==='playlist'?{context_uri:item.uri}:{uris:[item.uri]},signal);
      }catch(e){
        if(signal?.aborted)throw e;
        if(![401,403,404].includes(e.status))throw Error('Spotify oynatma sorğusunun nəticəsi məlum deyil. Pleyeri yoxla.');
        await this.mac.player('spotify','playUri',item.uri);
      }
      return {played:item.name,artist:item.artists?.[0]?.name,source:'Spotify'};
    }
    if(action==='playlist' && !clean){
      await this.shell.openExternal('https://open.spotify.com/collection/playlists');
      return {opened:'Spotify',manualPlay:true};
    }
    await this.shell.openExternal('https://open.spotify.com/search/'+encodeURIComponent(term));
    return {opened:'Spotify',query:term,manualPlay:true};
  }
  duck(){
    return this.volumeQueue=this.volumeQueue.catch(()=>{}).then(async ()=>{
      if(!this.settings().duck)return;
      await this.youtube?.duck().catch(()=>{});
      if(this.ducked)return;
      const source=this.settings().musicSource;
      const state=await this.mac.player(source,'status').catch(()=>null);
      if(!state?.playing||!state.volume)return;
      const lowered=Math.max(2,Math.round(state.volume*.25));
      if(lowered>=state.volume)return;
      await this.mac.player(source,'volume',lowered);
      this.ducked={source,volume:state.volume,lowered};
    });
  }
  unduck(){
    return this.volumeQueue=this.volumeQueue.catch(()=>{}).then(async ()=>{
      await this.youtube?.unduck().catch(()=>{});
      if(!this.ducked)return;
      const {source,volume,lowered}=this.ducked;
      const current=await this.mac.player(source,'volume');
      if(current===lowered)await this.mac.player(source,'volume',volume);
      this.ducked=null;
    });
  }
}
export function extractSong(data){
  const parts=(data.steps??[]).filter(s=>s.type==='model_output').flatMap(s=>s.content??[]);
  const audio=parts.find(part=>part.type==='audio'&&typeof part.data==='string');
  if(!audio || audio.data.length>30000000)throw new Error('Lyria səsləndirilə bilən fayl qaytarmadı.');
  return {audio:audio.data,text:parts.filter(p=>p.type==='text').map(p=>p.text).join('\n').slice(0,8000)};
}
export async function generateSong(key,{prompt,genre,full,language},onSubmit,signal){
  if(!key)throw new Error('Gemini API açarı lazımdır.');
  const model=full?'lyria-3.5':'lyria-3-clip-preview';
  onSubmit(full?.08:.04);
  const result=await request('https://generativelanguage.googleapis.com/v1beta/interactions',{
    method:'POST',headers:{'x-goog-api-key':key,'Content-Type':'application/json','Api-Revision':'2026-05-20'},
    body:JSON.stringify({model,input:`Create an original ${genre} song. Instructions: ${prompt}. Lyrics and singing language: ${language}. Write fresh lyrics and melody; include vocals unless instrumental. Do not imitate an existing song or artist.`}),signal
  },240000);
  return extractSong(result);
}
