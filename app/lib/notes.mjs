import { script } from './native-runner.mjs';
export const htmlText=text=>String(text).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
  .replace(/"/g,'&quot;').replace(/'/g,'&#39;').replace(/\r\n|\r|\n/g,'<br>');
export const plainText=html=>String(html)
  .replace(/<\/?(?:div|p|br|li|h[1-6])\b[^>]*>/gi,'\n').replace(/<[^>]+>/g,'')
  .replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,(_m,v)=>{
    const lower=v.toLowerCase();
    if(lower.startsWith('#')){
      const n=lower.startsWith('#x')?parseInt(lower.slice(2),16):Number(lower.slice(1));
      if(n>=0&&n<=0x10ffff)return String.fromCodePoint(n);
      return '';
    }
    return {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '}[lower];
  }).replace(/\n{3,}/g,'\n\n').trim();
const code=`function run(argv){
  const input=JSON.parse(argv[0]);
  const a=Application('Notes');
  const respond=r=>JSON.stringify(r);
  function select(){
    const candidates=a.notes.whose({name:input.title})();
    if(candidates.length!==1)throw Error('Note title must match exactly once');
    return candidates[0];
  }
  if(input.action==='create'){
    let account;try{account=a.defaultAccount();}catch(e){}
    if(!account||!account.exists())account=a.accounts()[0];
    const folder=account.defaultFolder();
    const note=a.Note({name:input.title,body:input.html});
    folder.notes.push(note);
    return respond({created:note.name()===input.title,id:note.id(),title:note.name()});
  }
  if(input.action==='append'){
    const n=select();
    const before=n.body();
    if(/<(img|object|attachment|en-media)\\b/i.test(before))throw Error('Note contains attachments');
    const after=before+'<div><br></div><div>'+input.html+'</div>';
    n.body=after;
    return respond({appended:true,body:n.body(),title:n.name()});
  }
  if(input.action==='read'||input.action==='show'){
    const n=select();
    if(input.action==='show'){a.activate();a.show(n);return respond({requested:true,title:n.name()});}
    return respond({title:n.name(),body:n.body()});
  }
  if(input.action==='search'){
    const all=a.notes().slice(0,200),result=[];
    const q=(input.query||'').toLocaleLowerCase();
    for(const note of all){
      try{
        const when=input.before?note.creationDate():note.modificationDate();
        if(input.before&&(when>=new Date(input.before)||when<new Date(input.after)))continue;
        const title=note.name();
        if(q&&!title.toLocaleLowerCase().includes(q)){
          if(!note.body().replace(/<[^>]*>/g,' ').toLocaleLowerCase().includes(q))continue;
        }
        result.push({title,modified:when.toISOString()});
        if(result.length>=15)break;
      }catch(e){}
    }
    return respond({rows:result});
  }
}`;
export class Notes{
  async run(input,signal){
    const data={action:input.action};
    if(['read','show','append','create'].includes(input.action)){
      if(!input.title?.trim()||input.title.length>140||/[\r\n]/.test(input.title))throw Error('Qeydin dəqiq başlığını yaz.');
      data.title=input.title;
    }
    if(['create','append'].includes(input.action)){
      if(typeof input.text!=='string'||!input.text.trim()||input.text.length>16000)throw Error('Qeyd mətni yanlışdır.');
      data.html=htmlText(input.text);
      if(input.action==='create')data.html='<h1>'+htmlText(input.title)+'</h1><div>'+data.html+'</div>';
    }
    if(input.action==='search'){
      data.query=input.query??'';
      if(input.when==='yesterday'){
        const today=new Date();today.setHours(0,0,0,0);
        const past=new Date(today);past.setDate(past.getDate()-1);
        data.before=today.toISOString();data.after=past.toISOString();
      }
    }
    const result=JSON.parse(await script('JavaScript',code,[JSON.stringify(data)],signal));
    if(input.action==='append'){
      if(!plainText(result.body).includes(input.text.replace(/\r\n|\r/g,'\n').trim()))
        throw Error('Notes əlavəni tam təsdiqləmədi.');
      return {appended:true,title:result.title};
    }
    if(input.action==='create'&&!result.created)throw Error('Notes yeni qeydin başlığını təsdiqləmədi.');
    if(input.action==='read')return {title:result.title,text:plainText(result.body).slice(0,12000)};
    return result;
  }
}
