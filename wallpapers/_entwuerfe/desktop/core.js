// Gemeinsame Bausteine der Desktop-Uhr-Entwürfe: Paletten, Testuhr, Heimatort, Sonne/Mond, Feiertage, Beispieltermine.
// Test: ?t=2026-12-06T14:37 oder ?speed=600 ; ?loc=48.16,10.80 ; ?lang=fr
'use strict';
const W=2560,H=1440,TAU=Math.PI*2,D2R=Math.PI/180;
const PAL={
 mocha:{rosewater:'#f5e0dc',flamingo:'#f2cdcd',pink:'#f5c2e7',mauve:'#cba6f7',red:'#f38ba8',maroon:'#eba0ac',peach:'#fab387',
  yellow:'#f9e2af',green:'#a6e3a1',teal:'#94e2d5',sky:'#89dceb',sapphire:'#74c7ec',blue:'#89b4fa',lavender:'#b4befe',text:'#cdd6f4',
  sub1:'#bac2de',sub0:'#a6adc8',ov2:'#9399b2',ov1:'#7f849c',ov0:'#6c7086',s2:'#585b70',s1:'#45475a',s0:'#313244',base:'#1e1e2e',mantle:'#181825',crust:'#11111b'},
 frappe:{rosewater:'#f2d5cf',flamingo:'#eebebe',pink:'#f4b8e4',mauve:'#ca9ee6',red:'#e78284',maroon:'#ea999c',peach:'#ef9f76',
  yellow:'#e5c890',green:'#a6d189',teal:'#81c8be',sky:'#99d1db',sapphire:'#85c1dc',blue:'#8caaee',lavender:'#babbf1',text:'#c6d0f5',
  sub1:'#b5bfe2',sub0:'#a5adce',ov2:'#949cbb',ov1:'#838ba7',ov0:'#737994',s2:'#626880',s1:'#51576d',s0:'#414559',base:'#303446',mantle:'#292c3c',crust:'#232634'}};
const qs=new URLSearchParams(location.search);
const SPEED=+qs.get('speed')||1,T0=qs.get('t')?new Date(qs.get('t')).getTime():Date.now(),R0=performance.now();
// the system clock, so the time stays right after sleep; ?t / ?speed run a test clock from performance.now()
const TEST=qs.has('t')||SPEED!=1,nowMs=()=>TEST?T0+(performance.now()-R0)*SPEED:Date.now();
const LOC=(qs.get('loc')||'48.16,10.80').split(',').map(Number);
const LOCALE=qs.get('lang')||navigator.language||'de';
const SANS='"Segoe UI Variable Display","Segoe UI",sans-serif',TXT='"Segoe UI",sans-serif',SERIF='Georgia,"Times New Roman",serif',MONO='"Cascadia Mono",Consolas,monospace';

// ---------- colour and text ----------
const hex=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
const rgba=(h,a)=>{const A=hex(h);return `rgba(${A[0]},${A[1]},${A[2]},${a})`};
const mix=(a,b,t)=>{const A=hex(a),B=hex(b);return '#'+A.map((v,i)=>Math.round(v+(B[i]-v)*t).toString(16).padStart(2,'0')).join('')};
const F=(w,s,f=SANS)=>`${w} ${s}px ${f}`;
function T(g,s,x,y,font,col,al='left',bl='alphabetic'){g.font=font;g.fillStyle=col;g.textAlign=al;g.textBaseline=bl;g.fillText(s,x,y)}
function spaced(g,s,x,y,font,col,sp,al='left'){g.font=font;g.fillStyle=col;g.textBaseline='alphabetic';g.textAlign='left';
 let w=0;for(const c of s)w+=g.measureText(c).width+sp;w-=sp;let cx=al=='center'?x-w/2:al=='right'?x-w:x;
 for(const c of s){g.fillText(c,cx,y);cx+=g.measureText(c).width+sp}}
const off=(w=W,h=H)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c};
function cached(st,name,key,build){if(st[name+'_k']!==key){st[name]=build();st[name+'_k']=key}return st[name]}
function rrect(g,x,y,w,h,r){g.beginPath();g.roundRect(x,y,w,h,r)}
function bgRadial(g,P,cx=W/2,cy=H/2,a=P.base,b=P.crust){const q=g.createRadialGradient(cx,cy,80,cx,cy,1700);q.addColorStop(0,a);q.addColorStop(1,b);g.fillStyle=q;g.fillRect(0,0,W,H)}
function mulberry(a){return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
const nf=(v,d=0)=>v.toLocaleString(LOCALE,{minimumFractionDigits:d,maximumFractionDigits:d});

// ---------- dates ----------
const fmtHM=new Intl.DateTimeFormat(LOCALE,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const fmtHMutc=new Intl.DateTimeFormat(LOCALE,{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'UTC'});
const fmtHMSutc=new Intl.DateTimeFormat(LOCALE,{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZone:'UTC'});
const fmtDate=new Intl.DateTimeFormat(LOCALE,{weekday:'long',day:'numeric',month:'long'});
const fmtDateY=new Intl.DateTimeFormat(LOCALE,{weekday:'long',day:'numeric',month:'long',year:'numeric'});
const fmtWd=new Intl.DateTimeFormat(LOCALE,{weekday:'short'}),fmtWdL=new Intl.DateTimeFormat(LOCALE,{weekday:'long'});
const fmtDM=new Intl.DateTimeFormat(LOCALE,{day:'numeric',month:'short'}),fmtMon=new Intl.DateTimeFormat(LOCALE,{month:'short'});
const fmtMonL=new Intl.DateTimeFormat(LOCALE,{month:'long'}),fmtWdDM=new Intl.DateTimeFormat(LOCALE,{weekday:'short',day:'numeric',month:'short'});
const hm=ms=>ms==null?'–':fmtHM.format(new Date(ms));
const dayStart=ms=>{const d=new Date(ms);return new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime()};
const nextDay=day=>{const d=new Date(day);return new Date(d.getFullYear(),d.getMonth(),d.getDate()+1).getTime()};
const dayFrac=ms=>{const a=dayStart(ms);return (ms-a)/(nextDay(a)-a)};
const dkey=ms=>{const d=new Date(ms);return d.getFullYear()+'-'+(d.getMonth()+1)+'-'+d.getDate()};
const doy=ms=>{const d=new Date(ms);return Math.round((dayStart(ms)-new Date(d.getFullYear(),0,1).getTime())/864e5)+1};
const yearDays=y=>(y%4==0&&y%100!=0)||y%400==0?366:365;
function isoWeek(ms){const d=new Date(ms),t=new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()));const wd=t.getUTCDay()||7;
 t.setUTCDate(t.getUTCDate()+4-wd);const y0=Date.UTC(t.getUTCFullYear(),0,1);return Math.ceil(((t-y0)/864e5+1)/7)}
function dur(ms){const m=Math.round(ms/6e4);if(m<60)return m+' min';const h=Math.floor(m/60),mm=m%60;
 if(h<48)return h+' h'+(mm?' '+mm+' min':'');return Math.round(ms/864e5)+' Tage'}
function inDays(ms,now){const n=Math.round((dayStart(ms)-dayStart(now))/864e5);return n==0?'heute':n==1?'morgen':'in '+n+' Tagen'}
const roman=n=>{let s='';for(const [v,r] of [[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],[50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']])while(n>=v){s+=r;n-=v}return s};

// ---------- sun and moon (low precision, a minute or so) ----------
const DJ=ms=>ms/864e5-10957.5;
const wrapPi=a=>{a=(a+Math.PI)%TAU;if(a<0)a+=TAU;return a-Math.PI};
function sunEq(ms){const d=DJ(ms),g=(357.529+.98560028*d)*D2R,q=280.459+.98564736*d;
 const L=(q+1.915*Math.sin(g)+.020*Math.sin(2*g))*D2R,e=(23.439-3.6e-7*d)*D2R;
 const ra=Math.atan2(Math.cos(e)*Math.sin(L),Math.cos(L)),dec=Math.asin(Math.sin(e)*Math.sin(L));
 return {ra,dec,lon:((L%TAU)+TAU)%TAU,eqt:wrapPi(q*D2R-ra)/D2R*4,dist:1.00014-.01671*Math.cos(g)-.00014*Math.cos(2*g)}}
const lst=(ms,lon=LOC[1])=>(280.46061837+360.98564736629*DJ(ms))*D2R+lon*D2R;
function altaz(ra,dec,ms){const Hh=lst(ms)-ra,la=LOC[0]*D2R;
 const alt=Math.asin(Math.sin(la)*Math.sin(dec)+Math.cos(la)*Math.cos(dec)*Math.cos(Hh));
 const az=Math.atan2(Math.sin(Hh),Math.cos(Hh)*Math.sin(la)-Math.tan(dec)*Math.cos(la))+Math.PI;return {alt,az:az%TAU}}
const sunAA=ms=>{const s=sunEq(ms);return altaz(s.ra,s.dec,ms)};
function moonEq(ms){const d=DJ(ms),L=(218.316+13.176396*d)*D2R,M=(134.963+13.064993*d)*D2R,Fm=(93.272+13.229350*d)*D2R;
 const D=(297.850+12.190749*d)*D2R;
 const lon=L+(6.289*Math.sin(M)+1.274*Math.sin(2*D-M)+.658*Math.sin(2*D)+.214*Math.sin(2*M)-.186*Math.sin((357.529+.98560028*d)*D2R))*D2R;
 const lat=5.128*D2R*Math.sin(Fm),e=23.439*D2R;
 const ra=Math.atan2(Math.sin(lon)*Math.cos(e)-Math.tan(lat)*Math.sin(e),Math.cos(lon)),dec=Math.asin(Math.sin(lat)*Math.cos(e)+Math.cos(lat)*Math.sin(e)*Math.sin(lon));
 return {ra,dec,lon:((lon%TAU)+TAU)%TAU,dist:385001-20905*Math.cos(M)}}
const moonAA=ms=>{const m=moonEq(ms);return altaz(m.ra,m.dec,ms)};
const elong=ms=>((moonEq(ms).lon-sunEq(ms).lon)%TAU+TAU)%TAU;
function moonInfo(ms){const e=elong(ms);return {e,illum:(1-Math.cos(e))/2,age:e/TAU*29.530588853}}
function nextPhase(ms,target,dir=1){const f=x=>wrapPi(elong(x)-target);let t=ms,a=f(t);
 for(let i=0;i<140;i++){const t2=t+dir*6*36e5,b=f(t2);const up=dir>0?(a<0&&b>=0):(a>=0&&b<0);
  if(up&&Math.abs(b-a)<Math.PI){let lo=Math.min(t,t2),hi=Math.max(t,t2);for(let k=0;k<30;k++){const m=(lo+hi)/2;if(f(m)<0)lo=m;else hi=m}return hi}t=t2;a=b}return null}
function phaseName(e){const f=e/TAU;return f<.03||f>.97?'Neumond':f<.22?'Zunehmende Sichel':f<.28?'Erstes Viertel':f<.47?'Zunehmender Mond':
 f<.53?'Vollmond':f<.72?'Abnehmender Mond':f<.78?'Letztes Viertel':'Abnehmende Sichel'}
const SC={};
// rise, set and twilights of one local day, analytic from the transit (c = civil, n = nautical, a = astronomical)
function sunTimes(day){const k=day+'|'+LOC;if(SC[k])return SC[k];
 let t=day+12*36e5;for(let i=0;i<3;i++){const s=sunEq(t);t-=wrapPi(lst(t)-s.ra)/TAU*864e5}
 const s=sunEq(t),la=LOC[0]*D2R,r={transit:t,dec:s.dec,eqt:s.eqt};
 for(const [n,h] of [['',-.833],['c',-6],['n',-12],['a',-18]]){
  const c=(Math.sin(h*D2R)-Math.sin(la)*Math.sin(s.dec))/(Math.cos(la)*Math.cos(s.dec));
  if(c<-1||c>1){r[n+'rise']=r[n+'set']=null;r[n+'polar']=c<-1?'day':'night'}
  else{const H0=Math.acos(c)/TAU*864e5;r[n+'rise']=t-H0;r[n+'set']=t+H0}}
 r.len=r.rise!=null?r.set-r.rise:(r.polar=='day'?864e5:0);return SC[k]=r}
function moonTimes(day){const k='m'+day;if(SC[k])return SC[k];const h0=.125*D2R,end=nextDay(day);let rise=null,set=null,t0=day,a0=moonAA(day).alt-h0;
 for(let t=day+6e5;t<=end;t+=6e5){const a=moonAA(t).alt-h0;if(a0<0&&a>=0&&rise==null)rise=t-6e5*a/(a-a0);if(a0>=0&&a<0&&set==null)set=t-6e5*a/(a-a0);a0=a}
 return SC[k]={rise,set}}
// next solstice or equinox after ms
function nextSeason(ms){const s0=sunEq(ms).lon,k=Math.floor(s0/(Math.PI/2))+1,tgt=(k%4)*Math.PI/2;
 const f=x=>wrapPi(sunEq(x).lon-tgt);let lo=ms,hi=ms;while(f(hi)<0)hi+=864e5;for(let i=0;i<40;i++){const m=(lo+hi)/2;if(f(m)<0)lo=m;else hi=m}
 return {t:hi,i:k%4,name:['Frühlingsanfang','Sommersonnenwende','Herbstanfang','Wintersonnenwende'][k%4],season:['Winter','Frühling','Sommer','Herbst'][k%4]}}
function prevSeason(ms){let t=ms-100*864e5,s=nextSeason(t);while(true){const n=nextSeason(s.t+36e5);if(n.t>ms)return s;s=n}}
const DIRS=['N','NNO','NO','ONO','O','OSO','SO','SSO','S','SSW','SW','WSW','W','WNW','NW','NNW'];
const dirName=az=>DIRS[Math.round(az/D2R/22.5)%16];
// sky colour for a sun altitude in degrees
function skyCol(P,alt){const S=[[-90,P.crust],[-18,P.crust],[-12,mix(P.crust,P.blue,.2)],[-6,mix(P.base,P.mauve,.42)],[-1,mix(P.peach,P.red,.35)],
 [4,mix(P.peach,P.rosewater,.5)],[12,mix(P.lavender,P.rosewater,.45)],[25,mix(P.sky,P.lavender,.45)],[90,mix(P.sky,P.blue,.25)]];
 for(let i=1;i<S.length;i++)if(alt<=S[i][0]){const [a,c]=S[i-1],[b,d]=S[i];return mix(c,d,(alt-a)/(b-a))}return P.sky}

// ---------- holidays (Bavaria) and special days ----------
function easter(y){const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),
 h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),n=h+l-7*m+114;return new Date(y,Math.floor(n/31)-1,n%31+1)}
const HC={};
function holidays(y){if(HC[y])return HC[y];const H={},E=easter(y),add=(m,d,n,free)=>{H[dkey(new Date(y,m,d).getTime())]={n,free}};
 const ae=(o,n,free)=>add(E.getMonth(),E.getDate()+o,n,free);
 add(0,1,'Neujahr',1);add(0,6,'Heilige Drei Könige',1);ae(-2,'Karfreitag',1);ae(0,'Ostersonntag',0);ae(1,'Ostermontag',1);add(4,1,'Tag der Arbeit',1);
 ae(39,'Christi Himmelfahrt',1);ae(49,'Pfingstsonntag',0);ae(50,'Pfingstmontag',1);ae(60,'Fronleichnam',1);add(7,15,'Mariä Himmelfahrt',1);
 add(9,3,'Tag der Deutschen Einheit',1);add(10,1,'Allerheiligen',1);add(11,6,'Nikolaus',0);add(11,24,'Heiligabend',0);add(11,25,'1. Weihnachtstag',1);
 add(11,26,'2. Weihnachtstag',1);add(11,31,'Silvester',0);
 const x=new Date(y,11,24);const a4=24-x.getDay();for(let i=0;i<4;i++){const k=dkey(new Date(y,11,a4-7*i).getTime());const n=(4-i)+'. Advent';H[k]=H[k]?{n:H[k].n+' · '+n,free:H[k].free}:{n,free:0}}
 return HC[y]=H}
const holiday=ms=>holidays(new Date(ms).getFullYear())[dkey(ms)];
function nextHolidays(ms,n=3,freeOnly=false){const out=[];let d=nextDay(dayStart(ms));for(let i=0;i<400&&out.length<n;i++){const h=holiday(d);if(h&&(!freeOnly||h.free))out.push({t:d,...h});d=nextDay(d)}return out}

// ---------- calendars: sample events (the real ones come from Tray > Calendars…) ----------
const CALS=[{n:'Arbeit',c:'blue'},{n:'Privat',c:'mauve'},{n:'Familie',c:'peach'},{n:'Sport',c:'green'}];
let NOCAL=false;   // true in a finished wallpaper when no calendar is configured
const TITLES=[['Team-Runde','Sprint-Review','Kundentermin','1:1 mit Lea','Planung Q1','Workshop','Architektur-Sync','Budgetrunde'],
 ['Zahnarzt','Friseur','Kino','Essen mit Tom','Werkstatt','Bücherei','Konzert'],['Elternabend','Oma besuchen','Kindergeburtstag','Familienessen','Adventskaffee'],
 ['Laufen','Yoga','Schwimmen','Klettern']];
const EVC={};
function eventsOn(day){const k=dkey(day);if(EVC[k])return EVC[k];const d=new Date(day),r=mulberry(d.getFullYear()*1000+d.getMonth()*40+d.getDate()),wd=d.getDay(),out=[];
 const pick=a=>a[Math.floor(r()*a.length)];
 const mk=(h,min,cal)=>{const s=new Date(d.getFullYear(),d.getMonth(),d.getDate(),Math.floor(h),Math.round(h%1*60)).getTime();out.push({s,e:s+min*6e4,cal,title:pick(TITLES[cal])})};
 if(wd>=1&&wd<=5&&!(holiday(day)||{}).free){let h=8.5+Math.floor(r()*4)*.25;const n=2+Math.floor(r()*2);
  for(let i=0;i<n&&h<17;i++){const m=pick([30,45,60,90]);mk(h,m,0);h+=m/60+.75+Math.floor(r()*8)*.25}
  if(r()<.6)mk(18+Math.floor(r()*5)*.25,pick([60,90]),r()<.5?3:1)}
 else{let h=10+Math.floor(r()*4)*.5;const n=1+Math.floor(r()*2);for(let i=0;i<n;i++){const m=pick([60,90,120]);mk(h,m,pick([1,2,3]));h+=m/60+2+r()*2}}
 return EVC[k]=out.sort((a,b)=>a.s-b.s)}
function eventsBetween(a,b){const out=[];for(let d=dayStart(a);d<b;d=nextDay(d))for(const e of eventsOn(d))if(e.e>a&&e.s<b)out.push(e);return out}
const evCol=(P,e)=>P[CALS[e.cal].c];

// ---------- a small moon disc for any elongation ----------
function moonPoly(g,x,y,r,e){const s=e<Math.PI?1:-1,k=Math.cos(e);g.beginPath();
 for(let i=0;i<=40;i++){const yy=-r+2*r*i/40,w=Math.sqrt(Math.max(0,r*r-yy*yy));g.lineTo(x+s*w,y+yy)}
 for(let i=40;i>=0;i--){const yy=-r+2*r*i/40,w=Math.sqrt(Math.max(0,r*r-yy*yy));g.lineTo(x+s*k*w,y+yy)}g.closePath()}
function miniMoon(g,x,y,r,e,lit,dark){g.beginPath();g.arc(x,y,r,0,TAU);g.fillStyle=dark;g.fill();moonPoly(g,x,y,r,e);g.fillStyle=lit;g.fill()}

// ---------- planets (J2000 mean elements: a, e, i, L, long. of perihelion, node, L rate per century) ----------
const PEL={Merkur:[.38710,.20563,7.005,252.2503,77.4578,48.3308,149472.67411],Venus:[.72333,.00677,3.3947,181.9791,131.6025,76.6799,58517.81539],
 Erde:[1.00000,.01671,0,100.4645,102.9377,0,35999.37245],Mars:[1.52371,.09339,1.8497,355.4533,336.0564,49.5595,19140.30268],
 Jupiter:[5.20289,.04839,1.3044,34.3964,14.7285,100.4739,3034.74612],Saturn:[9.53668,.05386,2.4859,49.9548,92.5989,113.6624,1222.49362]};
function helioXYZ(el,Tc){const [a,e,i,L0,w,O,n]=el,L=(L0+n*Tc)*D2R,Wp=w*D2R,Om=O*D2R,I=i*D2R,M=wrapPi(L-Wp);let E=M;for(let k=0;k<8;k++)E-=(E-e*Math.sin(E)-M)/(1-e*Math.cos(E));
 const xv=a*(Math.cos(E)-e),yv=a*Math.sqrt(1-e*e)*Math.sin(E),r=Math.hypot(xv,yv),u=Math.atan2(yv,xv)+Wp-Om;
 return [r*(Math.cos(Om)*Math.cos(u)-Math.sin(Om)*Math.sin(u)*Math.cos(I)),r*(Math.sin(Om)*Math.cos(u)+Math.cos(Om)*Math.sin(u)*Math.cos(I)),r*Math.sin(u)*Math.sin(I)]}
function planetEq(n,ms){const Tc=DJ(ms)/36525,p=helioXYZ(PEL[n],Tc),e=helioXYZ(PEL.Erde,Tc),x=p[0]-e[0],y=p[1]-e[1],z=p[2]-e[2],ob=23.439*D2R;
 const ye=y*Math.cos(ob)-z*Math.sin(ob),ze=y*Math.sin(ob)+z*Math.cos(ob);return {ra:Math.atan2(ye,x),dec:Math.atan2(ze,Math.hypot(x,ye)),dist:Math.hypot(x,y,z)}}
const planetAA=(n,ms)=>{const p=planetEq(n,ms);return altaz(p.ra,p.dec,ms)};

// ---------- bright stars: name, RA in hours, Dec in degrees, magnitude ----------
const STARS=Object.fromEntries([['Polaris',2.53,89.26,2.0],['Dubhe',11.06,61.75,1.8],['Merak',11.03,56.38,2.3],['Phecda',11.90,53.69,2.4],['Megrez',12.26,57.03,3.3],
 ['Alioth',12.90,55.96,1.8],['Mizar',13.40,54.93,2.2],['Alkaid',13.79,49.31,1.9],['Kochab',14.85,74.16,2.1],['Pherkad',15.35,71.83,3.0],['Yildun',17.54,86.59,4.4],
 ['EpsUMi',16.77,82.04,4.2],['ZetaUMi',15.73,77.79,4.3],['Caph',0.15,59.15,2.3],['Schedar',0.68,56.54,2.2],['GamCas',0.95,60.72,2.2],['Ruchbah',1.43,60.24,2.7],['Segin',1.91,63.67,3.4],
 ['Deneb',20.69,45.28,1.25],['Sadr',20.37,40.26,2.2],['Gienah',20.77,33.97,2.5],['DelCyg',19.75,45.13,2.9],['Albireo',19.51,27.96,3.1],
 ['Wega',18.62,38.78,0.0],['Sheliak',18.83,33.36,3.5],['Sulafat',18.98,32.69,3.3],['Altair',19.85,8.87,0.8],['Tarazed',19.77,10.61,2.7],['Alshain',19.92,6.41,3.7],
 ['Markab',23.08,15.21,2.5],['Scheat',23.06,28.08,2.4],['Algenib',0.22,15.18,2.8],['Alpheratz',0.14,29.09,2.1],['Mirach',1.16,35.62,2.1],['Almach',2.07,42.33,2.1],
 ['Mirfak',3.41,49.86,1.8],['Algol',3.14,40.96,2.1],['DelPer',3.72,47.79,3.0],['EpsPer',3.96,40.01,2.9],
 ['Kapella',5.28,46.00,0.1],['Menkalinan',6.00,44.95,1.9],['ThetaAur',6.00,37.21,2.6],['Elnath',5.44,28.61,1.65],['Hassaleh',4.95,33.17,2.7],
 ['Aldebaran',4.60,16.51,0.85],['Plejaden',3.79,24.11,1.6],['ZetaTau',5.63,21.14,3.0],['Ain',4.48,19.18,3.5],['GamTau',4.33,15.63,3.6],
 ['Beteigeuze',5.92,7.41,0.5],['Rigel',5.24,-8.20,0.1],['Bellatrix',5.42,6.35,1.6],['Mintaka',5.53,-0.30,2.2],['Alnilam',5.60,-1.20,1.7],['Alnitak',5.68,-1.94,1.8],['Saiph',5.80,-9.67,2.1],['Meissa',5.59,9.93,3.4],
 ['Sirius',6.75,-16.72,-1.46],['Mirzam',6.38,-17.96,2.0],['Adhara',6.98,-28.97,1.5],['Wezen',7.14,-26.39,1.8],['Aludra',7.40,-29.30,2.4],['Prokyon',7.66,5.22,0.4],['Gomeisa',7.45,8.29,2.9],
 ['Kastor',7.58,31.89,1.6],['Pollux',7.76,28.03,1.15],['Alhena',6.63,16.40,1.9],['Mebsuta',6.73,25.13,3.0],['Tejat',6.38,22.51,2.9],['Wasat',7.34,21.98,3.5],
 ['Regulus',10.14,11.97,1.35],['Algieba',10.33,19.84,2.0],['Denebola',11.82,14.57,2.1],['Zosma',11.24,20.52,2.6],['Chertan',11.24,15.43,3.3],['Adhafera',10.28,23.42,3.4],['Rasalas',9.88,26.01,3.9],['EtaLeo',10.12,16.76,3.5],
 ['Arktur',14.26,19.18,-0.05],['Izar',14.75,27.07,2.4],['Muphrid',13.91,18.40,2.7],['Seginus',14.53,38.31,3.0],['Nekkar',15.03,40.39,3.5],['DelBoo',15.26,33.31,3.5],
 ['Spica',13.42,-11.16,1.0],['Gemma',15.58,26.71,2.2],['Antares',16.49,-26.43,1.0],['Fomalhaut',22.96,-29.62,1.2],['Diphda',0.73,-17.99,2.0],['Menkar',3.04,4.09,2.5],
 ['Hamal',2.12,23.46,2.0],['Sheratan',1.91,20.81,2.6],['Rasalhague',17.58,12.56,2.1],['Eltanin',17.94,51.49,2.2],['Rastaban',17.51,52.30,2.8],['Thuban',14.07,64.38,3.7]]
 .map(([n,ra,dec,m])=>[n,{n,ra:ra*15*D2R,dec:dec*D2R,m}]));
const NAMED=['Polaris','Dubhe','Wega','Deneb','Altair','Kapella','Aldebaran','Beteigeuze','Rigel','Sirius','Prokyon','Kastor','Pollux','Regulus','Arktur','Spica','Antares','Fomalhaut','Mirfak','Algol','Plejaden','Denebola','Gemma','Hamal'];
const FIG=[['Großer Wagen',[['Dubhe','Merak'],['Merak','Phecda'],['Phecda','Megrez'],['Megrez','Dubhe'],['Megrez','Alioth'],['Alioth','Mizar'],['Mizar','Alkaid']]],
 ['Kleiner Wagen',[['Polaris','Yildun'],['Yildun','EpsUMi'],['EpsUMi','ZetaUMi'],['ZetaUMi','Kochab'],['Kochab','Pherkad']]],
 ['Kassiopeia',[['Caph','Schedar'],['Schedar','GamCas'],['GamCas','Ruchbah'],['Ruchbah','Segin']]],['Schwan',[['Deneb','Sadr'],['Sadr','Albireo'],['DelCyg','Sadr'],['Sadr','Gienah']]],
 ['Leier',[['Wega','Sheliak'],['Sheliak','Sulafat'],['Sulafat','Wega']]],['Adler',[['Tarazed','Altair'],['Altair','Alshain']]],
 ['Pegasus',[['Markab','Scheat'],['Scheat','Alpheratz'],['Alpheratz','Algenib'],['Algenib','Markab']]],['Andromeda',[['Alpheratz','Mirach'],['Mirach','Almach']]],
 ['Perseus',[['Algol','Mirfak'],['Mirfak','DelPer'],['Mirfak','EpsPer']]],['Fuhrmann',[['Kapella','Menkalinan'],['Menkalinan','ThetaAur'],['ThetaAur','Elnath'],['Elnath','Hassaleh'],['Hassaleh','Kapella']]],
 ['Stier',[['ZetaTau','Aldebaran'],['Aldebaran','GamTau'],['GamTau','Ain'],['Ain','Elnath']]],
 ['Orion',[['Beteigeuze','Alnitak'],['Alnitak','Saiph'],['Bellatrix','Mintaka'],['Mintaka','Rigel'],['Mintaka','Alnilam'],['Alnilam','Alnitak'],['Beteigeuze','Meissa'],['Meissa','Bellatrix']]],
 ['Großer Hund',[['Sirius','Mirzam'],['Sirius','Wezen'],['Wezen','Adhara'],['Wezen','Aludra']]],['Kleiner Hund',[['Prokyon','Gomeisa']]],
 ['Zwillinge',[['Kastor','Mebsuta'],['Mebsuta','Tejat'],['Pollux','Wasat'],['Wasat','Alhena'],['Kastor','Pollux']]],
 ['Löwe',[['Regulus','EtaLeo'],['EtaLeo','Algieba'],['Algieba','Adhafera'],['Adhafera','Rasalas'],['Algieba','Zosma'],['Zosma','Denebola'],['Denebola','Chertan'],['Chertan','Regulus'],['Zosma','Chertan']]],
 ['Bärenhüter',[['Arktur','Izar'],['Izar','DelBoo'],['DelBoo','Nekkar'],['Nekkar','Seginus'],['Seginus','Arktur'],['Arktur','Muphrid']]],['Drache',[['Eltanin','Rastaban']]]];
const starAA=(s,ms)=>altaz(s.ra,s.dec,ms);

// ---------- more type and drawing helpers ----------
const HAND='"Segoe Print","Comic Sans MS",cursive',TYPE='"Courier New",Courier,monospace',SCRIPT='"Segoe Script","Segoe Print",cursive';
function wrapText(g,s,x,y,maxW,lh){const words=s.split(' ');let line='',n=0;for(const w of words){const t=line?line+' '+w:w;if(g.measureText(t).width>maxW&&line){g.fillText(line,x,y+n*lh);n++;line=w}else line=t}if(line)g.fillText(line,x,y+n*lh);return n+1}
const SEG7={0:'abcdef',1:'bc',2:'abged',3:'abgcd',4:'fgbc',5:'afgcd',6:'afgedc',7:'abc',8:'abcdefg',9:'abfgcd',' ':'','-':'g'};
// a seven-segment digit in a w x h box; ghost draws the unlit segments faintly
function seg7(g,x,y,w,h,ch,col,ghost,t=w*.16){const on=SEG7[ch]||'',hh=h/2,s=t/2,P_={a:[[x+s,y],[x+w-s,y]],g:[[x+s,y+hh],[x+w-s,y+hh]],d:[[x+s,y+h],[x+w-s,y+h]],
 f:[[x,y+s],[x,y+hh-s]],b:[[x+w,y+s],[x+w,y+hh-s]],e:[[x,y+hh+s],[x,y+h-s]],c:[[x+w,y+hh+s],[x+w,y+h-s]]};
 for(const k of 'abcdefg'){const [[x1,y1],[x2,y2]]=P_[k],hz=y1==y2,lit=on.includes(k);if(!lit&&!ghost)continue;g.beginPath();
  if(hz){g.moveTo(x1+s*.3,y1);g.lineTo(x1+s,y1-s);g.lineTo(x2-s,y2-s);g.lineTo(x2-s*.3,y2);g.lineTo(x2-s,y2+s);g.lineTo(x1+s,y1+s)}
  else{g.moveTo(x1,y1+s*.3);g.lineTo(x1+s,y1+s);g.lineTo(x2+s,y2-s);g.lineTo(x2,y2-s*.3);g.lineTo(x2-s,y2-s);g.lineTo(x1-s,y1+s)}
  g.closePath();g.fillStyle=lit?col:ghost;g.fill()}}
function shadowed(g,blur,dy,fn){g.save();g.shadowColor='rgba(0,0,0,.5)';g.shadowBlur=blur;g.shadowOffsetY=dy;fn();g.restore()}

const DESIGNS=[];const def=o=>DESIGNS.push(o);
