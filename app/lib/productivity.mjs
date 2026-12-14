import { apple,script } from './native-runner.mjs';

export function dayBounds(day,now=new Date()){
  const start=new Date(now);start.setHours(0,0,0,0);
  if(day==='tomorrow')start.setDate(start.getDate()+1);
  else if(day&&day!=='today'){
    const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
    if(!m)throw Error('Tarixi YYYY-MM-DD formatında ver.');
    const [year,month,date]=m.slice(1).map(Number);
    start.setFullYear(year,month-1,date);
    if(start.getFullYear()!==year||start.getMonth()!==month-1||start.getDate()!==date)throw Error('Bu tarix mövcud deyil.');
  }
  const end=new Date(start);end.setDate(end.getDate()+1);
  return [start.toISOString(),end.toISOString()];
}
export function address(value){
  if(typeof value!=='string'||value.length>180||!/^[a-zA-Z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(value))
    throw Error('Bir etibarlı email ünvanı daxil et.');
  return value;
}
const calendarScript=`function run(argv){
  const a=Application('Calendar'), data=JSON.parse(argv[0]);
  const calendars=a.calendars().slice(0,30);
  if(data.action==='create'){
    const matches=calendars.filter(x=>x.name()===data.calendar);
    if(matches.length!==1)throw Error('Select one exact calendar');
    const event=a.Event({summary:data.title,startDate:new Date(data.start),endDate:new Date(data.end)});
    matches[0].events.push(event);
    return JSON.stringify({created:event.summary()===data.title,title:event.summary(),start:event.startDate().toISOString()});
  }
  const events=[];let verifiedCalendars=0;
  for(const c of calendars){
    try{
      const rows=c.events.whose({startDate:{_greaterThanEquals:new Date(data.start)},endDate:{_lessThanEquals:new Date(data.end)}})();
      verifiedCalendars++;
      for(const event of rows.slice(0,18)){
        events.push({title:event.summary(),start:event.startDate().toISOString(),calendar:c.name()});
      }
    }catch(e){
      if(!/operations could not|event wasn.t handled|not authorized/i.test(String(e)))continue;
      throw e;
    }
  }
  if(calendars.length&&!verifiedCalendars)throw Error('Calendar events were not read');
  events.sort((x,y)=>x.start.localeCompare(y.start));
  return JSON.stringify({events:events.slice(0,18)});
}`;
const remindersScript=`function run(argv){
  const a=Application('Reminders'), data=JSON.parse(argv[0]), lists=a.lists();
  if(data.action==='create'){
    const selected=data.list?lists.filter(x=>x.name()===data.list):lists.length===1?lists:[];
    if(selected.length!==1)throw Error('Select one named list');
    const props={name:data.title};
    if(data.date){props.dueDate=new Date(data.date);props.remindMeDate=new Date(data.date);}
    const reminder=a.Reminder(props);
    selected[0].reminders.push(reminder);
    return JSON.stringify({created:reminder.name()===data.title,title:reminder.name(),list:selected[0].name()});
  }
  const result=[];
  for(const list of lists.slice(0,20)){
    if(data.list&&list.name()!==data.list)continue;
    for(const row of list.reminders.whose({completed:false})().slice(0,15)){
      let date;try{date=row.dueDate()?.toISOString();}catch(e){}
      result.push({title:row.name(),list:list.name(),date});
      if(result.length>=25)break;
    }
    if(result.length>=25)break;
  }
  return JSON.stringify({rows:result});
}`;
export class Productivity{
  constructor(confirm){this.confirm=confirm;}
  async calendar(data,signal){
    let args;
    if(data.action==='create'){
      const start=Date.parse(data.start),end=Date.parse(data.end);
      if(!data.calendar||!data.title||data.title.length>180||start<=Date.now()||end<=start||
        !Number.isFinite(start)||!Number.isFinite(end)||!/(Z|[+-]\d{2}:\d{2})$/.test(data.start??'')||!/(Z|[+-]\d{2}:\d{2})$/.test(data.end??''))
        throw Error('Təqvim adı, başlıq və saat qurşağı ilə ISO başlanğıc/son vaxtı lazımdır.');
      args={...data,start:new Date(start).toISOString(),end:new Date(end).toISOString()};
    }else{
      const [start,end]=dayBounds(data.date);
      args={action:'list',start,end};
    }
    const result=JSON.parse(await script('JavaScript',calendarScript,[JSON.stringify(args)],signal));
    if(data.action==='create'&&!result.created)throw Error('Calendar tədbiri təsdiqləmədi.');
    return result;
  }
  async reminders(data,signal){
    if(data.action==='create'){
      if(!data.title||data.title.length>180)throw Error('Xatırlatma adı lazımdır.');
      if(data.date&&(!/(Z|[+-]\d{2}:\d{2})$/.test(data.date)||!(Date.parse(data.date)>Date.now())))
        throw Error('Xatırlatma üçün gələcək tarix və saat qurşağı seç.');
    }
    const result=JSON.parse(await script('JavaScript',remindersScript,[JSON.stringify(data)],signal));
    if(data.action==='create'&&!result.created)throw Error('Reminders yeni xatırlatmanı təsdiqləmədi.');
    return result;
  }
  async mail({action,to,subject,text},signal){
    to=address(to);
    if(!subject||subject.length>130||/[\r\n]/.test(subject)||!text||text.length>1700)throw Error('Mövzu və maksimum 1700 simvolluq məktub mətni ver.');
    if(action==='send')await this.confirm('Bu email-i göndər',to+'\n'+subject+'\n\n'+text,signal);
    if(signal?.aborted)throw Error('Əməliyyat dayandırıldı.');
    const result=await apple(`on run argv
      set dest to item 1 of argv
      set titleText to item 2 of argv
      set bodyText to item 3 of argv
      tell application "Mail"
        set letter to make new outgoing message with properties {subject:titleText, content:bodyText & return, visible:${action==='draft'?'true':'false'}}
        tell letter
          make new to recipient at end of to recipients with properties {address:dest}
        end tell
        ${action==='draft'?'activate\nreturn subject of letter':'return send letter'}
      end tell
    end run`,[to,subject,text],signal);
    if(action==='draft'&&result===subject)return {draft:true,verified:true};
    if(action==='send'&&result==='true')return {requested:true,verified:false,message:'Mail göndərmə sorğusunu qəbul etdi. Qarşı tərəfə çatması təsdiqlənmədi.'};
    throw Error('Mail əməliyyatı təsdiqləmədi.');
  }
}
