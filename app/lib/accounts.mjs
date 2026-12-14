import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { equal, request } from './security.mjs';
const GOOGLE_SCOPE=['https://www.googleapis.com/auth/calendar.events.readonly','https://www.googleapis.com/auth/gmail.readonly'];
const SPOTIFY_SCOPE='user-read-playback-state user-modify-playback-state user-top-read playlist-read-private playlist-read-collaborative';
export const spotifyRedirect='http://127.0.0.1:43826/oauth/callback';
export class Accounts {
  constructor(vault,shell){this.vault=vault;this.shell=shell;this.refreshes=new Map();this.connecting=new Set();this.access=new Map();}
  config(service){
    if(service==='spotify')return {id:this.vault.get('spotifyId'),secret:'',
      auth:'https://accounts.spotify.com/authorize',token:'https://accounts.spotify.com/api/token',
      scope:SPOTIFY_SCOPE,port:43826};
    if(service==='google')return {id:this.vault.get('googleId'),secret:this.vault.get('googleSecret'),
      auth:'https://accounts.google.com/o/oauth2/v2/auth',token:'https://oauth2.googleapis.com/token',
      scope:GOOGLE_SCOPE.join(' '),port:0};
    throw new Error('Xidmət tanınmadı.');
  }
  async connect(service){
    const cfg=this.config(service);
    if(!cfg.id || (service==='google'&&!cfg.secret))throw new Error('OAuth məlumatlarını Ayarlardan saxla.');
    if(this.connecting.has(service))throw new Error('Bu xidmət üçün giriş artıq başlayıb.');
    this.connecting.add(service);
    const codeVerifier=randomBytes(48).toString('base64url');
    const state=randomBytes(32).toString('base64url');
    let timer,redirect,server;
    try{
      const code=await new Promise((resolve,reject)=>{
        const finish=(error,value)=>{
          clearTimeout(timer);server.close();
          if(error)reject(error);else resolve(value);
        };
        server=createServer((req,res)=>{
          let url;
          try{url=new URL(req.url,'http://127.0.0.1');}
          catch{res.writeHead(400).end();return;}
          res.setHeader('Content-Type','text/plain; charset=utf-8');
          res.setHeader('Cache-Control','no-store');
          res.setHeader('Referrer-Policy','no-referrer');
          if(req.method!=='GET'||url.pathname!=='/oauth/callback'||!equal(url.searchParams.get('state'),state)){
            res.writeHead(400).end('Sorğu rədd edildi.');return;
          }
          const value=url.searchParams.get('code');
          res.end(value?'Sorğu alındı. JARVIS pəncərəsinə qayıt.':'İcazə verilmədi.');
          finish(value?null:new Error('Giriş ləğv edildi.'),value);
        });
        server.on('error',()=>finish(new Error('Lokal giriş portu açıla bilmədi.')));
        server.listen(cfg.port,'127.0.0.1',()=>{
          redirect='http://127.0.0.1:'+server.address().port+'/oauth/callback';
          const params=new URLSearchParams({client_id:cfg.id,response_type:'code',redirect_uri:redirect,
            scope:cfg.scope,state,code_challenge_method:'S256',
            code_challenge:createHash('sha256').update(codeVerifier).digest('base64url')});
          if(service==='google'){params.set('access_type','offline');params.set('prompt','consent');}
          this.shell.openExternal(cfg.auth+'?'+params).catch(()=>finish(new Error('Brauzer açıla bilmədi.')));
        });
        timer=setTimeout(()=>finish(new Error('OAuth girişinin vaxtı bitdi.')),150000);
      });
      const token=await this.exchange(cfg,{grant_type:'authorization_code',code,redirect_uri:redirect,code_verifier:codeVerifier});
      this.keep(service,token);
      return {connected:true};
    }finally{this.connecting.delete(service);}
  }
  exchange(cfg,params){
    return request(cfg.token,{method:'POST',body:new URLSearchParams({client_id:cfg.id,...params,
      ...(cfg.secret?{client_secret:cfg.secret}:{})})});
  }
  keep(service,response,oldRefresh=''){
    const refresh=response.refresh_token||oldRefresh;
    if(!refresh || !response.access_token)throw new Error('Daimi giriş icazəsi alınmadı.');
    if(refresh!==oldRefresh)this.vault.set(service+'Token',refresh);
    const row={token:response.access_token,expires:Date.now()+Number(response.expires_in||3600)*1000};
    this.access.set(service,row);
    return row.token;
  }
  disconnect(service){
    if(!['google','spotify'].includes(service)||this.connecting.has(service)||this.refreshes.has(service))
      throw new Error('Aktiv sorğu bitənədək gözlə.');
    this.access.delete(service);this.vault.set(service+'Token','');
  }
  async token(service){
    const row=this.access.get(service);
    if(row && row.expires>Date.now()+60000)return row.token;
    if(!this.refreshes.has(service)){
      const refresh=this.vault.get(service+'Token');
      if(!refresh)throw new Error(service==='google'?'Google hesabını Ayarlarda qoş.':'Spotify hesabını Ayarlarda qoş.');
      const promise=this.exchange(this.config(service),{grant_type:'refresh_token',refresh_token:refresh})
        .then(result=>this.keep(service,result,refresh)).finally(()=>this.refreshes.delete(service));
      this.refreshes.set(service,promise);
    }
    return this.refreshes.get(service);
  }
  async call(service,url,options={}){
    const origin=service==='spotify'?'https://api.spotify.com':'https://www.googleapis.com';
    if(new URL(url).origin!==origin)throw new Error('OAuth ünvanı qəbul edilmədi.');
    const token=await this.token(service);
    return request(url,{...options,headers:{Authorization:'Bearer '+token,...options.headers}});
  }
  async events(begin,end){
    const params=new URLSearchParams({timeMin:begin,timeMax:end,singleEvents:'true',orderBy:'startTime',maxResults:'12'});
    const data=await this.call('google','https://www.googleapis.com/calendar/v3/calendars/primary/events?'+params);
    return (data.items??[]).map(e=>({title:e.summary??'Adsız tədbir',start:e.start?.dateTime??e.start?.date}));
  }
  async mail(limit){
    const endpoint='https://www.googleapis.com/gmail/v1/users/me/messages';
    const data=await this.call('google',endpoint+'?maxResults='+limit+'&labelIds=INBOX');
    return Promise.all((data.messages??[]).slice(0,limit).map(async ({id})=>{
      const message=await this.call('google',endpoint+'/'+encodeURIComponent(id)+'?format=full');
      const get=(name)=>message.payload?.headers?.find(h=>h.name.toLowerCase()===name)?.value;
      function plain(part){
        if(!part)return '';
        if(part.mimeType==='text/plain' && part.body?.data)return Buffer.from(part.body.data,'base64url').toString();
        return (part.parts??[]).map(plain).find(Boolean)??'';
      }
      return {from:get('from'),subject:get('subject'),text:(plain(message.payload)||message.snippet||'').slice(0,1300)};
    }));
  }
}
