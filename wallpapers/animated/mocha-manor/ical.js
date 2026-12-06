(function(){
const dim=(y,m)=>new Date(y,m+1,0).getDate();
const dayKey=d=>d.getFullYear()*10000+(d.getMonth()+1)*100+d.getDate();
// ---------- iCal: parse VEVENTs and expand repeating ones ----------
function tzOffset(tz,ms){const o={};new Intl.DateTimeFormat('en-US',{timeZone:tz,hourCycle:'h23',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',second:'numeric'})
 .formatToParts(new Date(ms)).forEach(p=>o[p.type]=+p.value);return Date.UTC(o.year,o.month-1,o.day,o.hour%24,o.minute,o.second)-Math.floor(ms/1000)*1000}
function zoned(y,mo,d,h,mi,s,tz){const g=Date.UTC(y,mo,d,h,mi,s);try{const o1=tzOffset(tz,g),o2=tzOffset(tz,g-o1);return new Date(g-o2)}catch(e){return new Date(y,mo,d,h,mi,s)}}
// -> {date, allDay}
function icsDate(v,params){const m=v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?/);if(!m)return null;const [,y,mo,d,h,mi,s,z]=m;
 if(!h||/VALUE=DATE(?!-)/.test(params))return {date:new Date(+y,mo-1,+d),allDay:true};
 if(z)return {date:new Date(Date.UTC(+y,mo-1,+d,+h,+mi,+s)),allDay:false};
 const tz=(params.match(/TZID=("?)([^;:"]+)\1/)||[])[2];return {date:tz?zoned(+y,mo-1,+d,+h,+mi,+s,tz):new Date(+y,mo-1,+d,+h,+mi,+s),allDay:false}}
function durMs(v){const m=v.match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?/);if(!m)return 0;
 return (m[1]=='-'?-1:1)*((+m[2]||0)*6048e5+(+m[3]||0)*864e5+(+m[4]||0)*36e5+(+m[5]||0)*6e4+(+m[6]||0)*1e3)}
const unesc=s=>s.replace(/\\n/gi,' ').replace(/\\([,;\\])/g,'$1');
function parseICS(text,cal){const out=[];let ev=null;
 for(const line of text.replace(/\r?\n[ \t]/g,'').split(/\r?\n/)){
  if(line=='BEGIN:VEVENT'){ev={cal,ex:new Set(),summary:''};continue}
  if(line=='END:VEVENT'){if(ev&&ev.start&&ev.status!='CANCELLED'){const s=ev.start.date;ev.dur=ev.end?ev.end.date-s:ev.durMs!=null?ev.durMs:ev.start.allDay?864e5:0;out.push(ev)}ev=null;continue}
  if(!ev)continue;const i=line.indexOf(':');if(i<0)continue;const head=line.slice(0,i),val=line.slice(i+1),k=head.split(';')[0].toUpperCase(),params=head.slice(k.length);
  if(k=='DTSTART')ev.start=icsDate(val,params);else if(k=='DTEND')ev.end=icsDate(val,params);else if(k=='DURATION')ev.durMs=durMs(val);
  else if(k=='SUMMARY')ev.summary=unesc(val);else if(k=='UID')ev.uid=val;else if(k=='STATUS')ev.status=val.toUpperCase();
  else if(k=='RRULE')ev.rrule=Object.fromEntries(val.split(';').map(p=>p.split('=')));
  else if(k=='EXDATE')val.split(',').forEach(v=>{const d=icsDate(v,params);if(d)ev.ex.add(d.allDay?dayKey(d.date):d.date.getTime())});
  else if(k=='RECURRENCE-ID'){const d=icsDate(val,params);if(d)ev.rid=d.allDay?dayKey(d.date):d.date.getTime()}}
 return out}
const WDN={MO:1,TU:2,WE:3,TH:4,FR:5,SA:6,SU:0};
function nthWeekday(y,m,wd,n){if(n>0){const f=new Date(y,m,1),d=1+((wd-f.getDay()+7)%7)+(n-1)*7;return d<=dim(y,m)?d:null}
 const l=dim(y,m),ld=new Date(y,m,l).getDay(),d=l-((ld-wd+7)%7)+(n+1)*7;return d>=1?d:null}
// instances overlapping [from,to): {start,end,allDay,summary,cal}
function expand(evs,from,to){const res=[],over=new Set();
 for(const e of evs)if(e.rid!=null&&e.uid)over.add(e.uid+'|'+e.rid);
 const push=(e,s)=>{const key=e.start.allDay?dayKey(s):s.getTime();if(e.ex.has(key))return;if(e.rrule&&e.uid&&over.has(e.uid+'|'+key))return;
  const en=new Date(s.getTime()+e.dur);if(en>from&&s<to||+s==+en&&s>=from&&s<to)res.push({start:s,end:en,allDay:e.start.allDay,summary:e.summary,cal:e.cal})};
 for(const e of evs){const s0=e.start.date;
  if(!e.rrule||e.rid!=null){push(e,s0);continue}
  const r=e.rrule,fq=r.FREQ,iv=+(r.INTERVAL||1),count=r.COUNT?+r.COUNT:Infinity,until=r.UNTIL?icsDate(r.UNTIL,'').date:null,end=until&&until<to?until:to;
  const byday=r.BYDAY?r.BYDAY.split(',').map(x=>{const m=x.match(/^([+-]?\d+)?([A-Z]{2})$/);return m?[m[1]?+m[1]:0,WDN[m[2]]]:null}).filter(Boolean):null;
  const bymd=r.BYMONTHDAY?r.BYMONTHDAY.split(',').map(Number):null;
  const at=(y,m,d)=>new Date(y,m,d,s0.getHours(),s0.getMinutes(),s0.getSeconds());
  let n=0,guard=0;const take=d=>{if(d<s0)return true;if(until&&d>until)return false;if(n>=count)return false;n++;if(d>=new Date(from.getTime()-e.dur-864e5))push(e,d);return d<=end};
  if(fq=='DAILY'){for(let k=0;guard++<20000;k+=iv){if(!take(at(s0.getFullYear(),s0.getMonth(),s0.getDate()+k)))break}}
  else if(fq=='WEEKLY'){const days=byday&&byday.length?byday.map(b=>b[1]):[s0.getDay()],mon=s0.getDate()-((s0.getDay()+6)%7);
   outer:for(let w=0;guard++<5000;w+=iv)for(const wd of days.slice().sort((a,b)=>((a+6)%7)-((b+6)%7))){if(!take(at(s0.getFullYear(),s0.getMonth(),mon+w*7+((wd+6)%7))))break outer}}
  else if(fq=='MONTHLY'){outer:for(let k=0;guard++<2400;k+=iv){const y=s0.getFullYear()+Math.floor((s0.getMonth()+k)/12),m=(s0.getMonth()+k)%12;
    let ds=bymd?bymd.map(d=>d<0?dim(y,m)+d+1:d):byday&&byday.length?byday.map(([o,wd])=>o?nthWeekday(y,m,wd,o):null):[s0.getDate()];
    for(const d of ds.filter(d=>d&&d<=dim(y,m)).sort((a,b)=>a-b))if(!take(at(y,m,d)))break outer;if(at(y,m,1)>end)break}}
  else if(fq=='YEARLY'){for(let k=0;guard++<300;k+=iv){const y=s0.getFullYear()+k;if(s0.getMonth()==1&&s0.getDate()==29&&dim(y,1)<29)continue;if(!take(at(y,s0.getMonth(),s0.getDate())))break}}
  else push(e,s0)}
 return res.sort((a,b)=>a.start-b.start||b.allDay-a.allDay)}

window.ICAL={parseICS,expand};
})();
