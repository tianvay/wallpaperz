// Vorgemerkt: Mocha Abfahrt (Runde 1), Kreidetafel (Runde 2), Bücherregal, Diorama, Terminal, Zeithimmel (Runde 3).
'use strict';

// ===== M3 Abfahrt =====
const flapSprites={};
function flapSprite(w,h,bg,line){const k=w+'x'+h+bg+line;if(flapSprites[k])return flapSprites[k];const c=off(w+8,h+14),b=c.getContext('2d');
 b.save();b.shadowColor='rgba(0,0,0,.6)';b.shadowBlur=9;b.shadowOffsetY=5;rrect(b,4,2,w,h,6);b.fillStyle=bg;b.fill();b.restore();
 b.save();rrect(b,4,2,w,h,6);b.clip();let q=b.createLinearGradient(0,2,0,2+h/2);q.addColorStop(0,'rgba(255,255,255,.08)');q.addColorStop(1,'rgba(255,255,255,0)');b.fillStyle=q;b.fillRect(4,2,w,h/2);
 q=b.createLinearGradient(0,2+h/2,0,2+h);q.addColorStop(0,'rgba(0,0,0,.22)');q.addColorStop(1,'rgba(0,0,0,.03)');b.fillStyle=q;b.fillRect(4,2+h/2,w,h/2);b.restore();
 b.fillStyle=line;b.fillRect(4,2+h/2-1.5,w,3);b.fillStyle='rgba(0,0,0,.7)';b.fillRect(4,2+h/2-6,3,12);b.fillRect(w+1,2+h/2-6,3,12);
 return flapSprites[k]=c}
const flapCell=(g,x,y,w,h,ch,prev,p,col,fs)=>{g.drawImage(flapSprite(w,h,g._flapBg,g._flapLine),x-4,y-2);
 const half=(c,top,sc=1)=>{g.save();g.beginPath();g.rect(x,top?y:y+h/2,w,h/2);g.clip();if(sc!=1){g.translate(0,y+h/2);g.scale(1,sc);g.translate(0,-(y+h/2));rrect(g,x,y,w,h,6);g.fillStyle=g._flapBg2;g.fill()}
  T(g,c,x+w/2,y+h/2+fs*.04,F(600,fs,MONO),col,'center','middle');if(sc!=1){g.fillStyle=`rgba(0,0,0,${(1-sc)*.45})`;g.fillRect(x,y,w,h)}g.restore()};
 if(p<1){half(ch,1);half(prev,0);if(p<.5)half(prev,1,1-p*2);else half(ch,0,(p-.5)*2);g.fillStyle=g._flapLine;g.fillRect(x,y+h/2-1.5,w,3)}
 else{half(ch,1);half(ch,0)}};
def({id:'m3',keep:1,flavor:'mocha',name:'Abfahrt',fps:12,
 idea:'Eine Fallblatt-Anzeigetafel wie im Bahnhof, nur fahren hier deine Termine ab: Tag, Zeit, Ziel, Gleis (der Kalender) und ein Hinweis wie „in 25 min“. Die Blätter klappern nur, wenn sich etwas ändert – also höchstens einmal pro Minute. Unten läuft ein Hinweisband wie am Bahnsteig.',
 shows:'Uhrzeit als Fallblatt mit Sekundenleiste · die nächsten acht Termine der Woche · Countdown, laufende Termine mit Ende · Hinweise: Feiertag, Tageslicht, Mond, nächster Feiertag',
 draw(g,ms,P,st,tt){const d=new Date(ms);g._flapBg=P.s0;g._flapBg2=mix(P.s0,P.s1,.45);g._flapLine=P.crust;
  bgRadial(g,P,W/2,H/2,P.mantle,P.crust);
  shadowed(g,50,18,()=>{rrect(g,100,70,2360,1300,30);g.fillStyle=mix(P.mantle,P.crust,.4);g.fill()});rrect(g,100,70,2360,1300,30);g.strokeStyle=P.s0;g.lineWidth=3;g.stroke();
  rrect(g,118,88,2324,1264,22);g.strokeStyle=rgba(P.crust,.9);g.lineWidth=4;g.stroke();
  // header: pictogram, title, clock
  g.beginPath();g.arc(214,186,46,0,TAU);g.fillStyle=P.yellow;g.fill();g.strokeStyle=P.crust;g.lineWidth=7;g.lineCap='round';g.beginPath();g.moveTo(214,186);g.lineTo(214,158);g.moveTo(214,186);g.lineTo(236,198);g.stroke();
  T(g,'Abfahrt',290,215,F(300,84),P.text);T(g,'Termine der nächsten sieben Tage',296,268,F(400,28,TXT),P.ov2);
  if(!st.cells){st.cells={}}const C=st.cells;
  const put=(k,ch,x,y,w,h,col,fs,delay)=>{let c=C[k];if(!c)c=C[k]={ch,prev:ch,t0:-9};else if(c.ch!==ch){c.prev=c.ch;c.ch=ch;c.t0=tt+delay}
   flapCell(g,x,y,w,h,c.ch,c.prev,Math.max(0,Math.min(1,(tt-c.t0)/.32)),col,fs)};
  const clk=fmtHM.format(d);for(let i=0;i<5;i++)put('c'+i,clk[i]||' ',1820+i*122,104,112,170,P.yellow,120,i*.05);
  const sec=d.getSeconds();for(let i=0;i<60;i++){g.fillStyle=i==sec?P.yellow:i<sec?P.s2:P.s0;g.fillRect(1822+i*10.03,292,i%5?5:7,i%5?10:16)}
  T(g,fmtWdL.format(d)+', '+fmtDM.format(d),2418,345,F(400,26,TXT),P.ov2,'right');
  const cw=42,chh=68,pitch=44,x0=(W-50*pitch)/2,y0=440,rh=94;
  const heads=[[0,'TAG'],[7,'ZEIT'],[13,'TERMIN'],[32,'GLEIS'],[40,'HINWEIS']];for(const [c,s] of heads)spaced(g,s,x0+c*pitch,y0-30,F(600,20,TXT),P.ov1,4);
  g.fillStyle=P.s0;g.fillRect(x0-20,y0-16,50*pitch+36,2);
  const evs=eventsBetween(ms,ms+7*864e5).filter(e=>e.e>ms).slice(0,8),nextI=evs.findIndex(e=>e.s>ms);
  const pad=(s,n)=>(s.toUpperCase()+' '.repeat(n)).slice(0,n);
  for(let r=0;r<8;r++){const y=y0+r*rh;if(r%2){g.fillStyle=rgba(P.crust,.28);g.fillRect(x0-20,y-12,50*pitch+36,chh+24)}
   if(r==nextI){rrect(g,x0-24,y-14,50*pitch+44,chh+28,10);g.strokeStyle=rgba(P.yellow,.35+.15*Math.sin(tt*2));g.lineWidth=2;g.stroke();
    g.beginPath();g.moveTo(x0-56,y+chh/2-14);g.lineTo(x0-36,y+chh/2);g.lineTo(x0-56,y+chh/2+14);g.fillStyle=P.yellow;g.fill()}}
  for(let r=0;r<8;r++){const e=evs[r],y=y0+r*rh;let segs;
   if(e){const n=Math.round((dayStart(e.s)-dayStart(ms))/864e5),day=n==0?'HEUTE':n==1?'MORGEN':wdShort(e.s).toUpperCase()+' '+String(new Date(e.s).getDate()).padStart(2,'0');
    const dt=e.s-ms,note=e.allDay?(n<=0?'GANZTÄGIG':'IN '+n+' TAGEN'):dt<=0?'BIS '+hm(e.e):dt<36e5?'IN '+Math.ceil(dt/6e4)+' MIN':n<=1?'IN '+Math.round(dt/36e5)+' STD':'IN '+n+' TAGEN';
    segs=[[0,pad(day,6),n==0?P.text:P.sub1],[7,e.allDay?'  -  ':fmtHM.format(new Date(e.s)),P.text],[13,pad(e.title,18),P.text],[32,pad(CALS[e.cal].n,7),evCol(P,e)],[40,pad(note,10),dt<=0?P.green:dt<36e5?P.peach:n==0?P.sub1:P.ov2]]}
   else segs=[[0,' '.repeat(6),P.text],[7,'     ',P.text],[13,' '.repeat(18),P.text],[32,' '.repeat(7),P.text],[40,' '.repeat(10),P.text]];
   for(const [c0,s,col] of segs)for(let i=0;i<s.length;i++)put(r+'_'+(c0+i),s[i],x0+(c0+i)*pitch,y,cw,chh,col,44,(c0+i)*.015+r*.04)}
  // platform band: legend left, rotating notices right
  rrect(g,140,1216,2280,110,14);g.fillStyle=rgba(P.crust,.55);g.fill();
  let lx=180;spaced(g,'GLEIS',lx,1281,F(600,20,TXT),P.ov1,4);lx+=120;for(const c of CALS){g.fillStyle=P[c.c];g.fillRect(lx,1262,18,18);T(g,c.n,lx+28,1280,F(400,24,TXT),P.sub0);lx+=Math.max(170,g.measureText(c.n).width+70);if(lx>1000)break}
  const hd=holiday(ms),mi=moonInfo(ms),nh=nextHolidays(ms,1,true)[0],notes=[];
  if(hd)notes.push(['Heute: '+hd.n,P.peach]);const dl=daylightTxt(ms);if(dl)notes.push([dl[0].toUpperCase()+dl.slice(1),P.yellow]);
  if(NOCAL)notes.unshift(['Termine: Kalender im Tray unter „Calendars…“ eintragen',P.sub0]);notes.push([phaseName(mi.e)+', '+nf(mi.illum*100)+' % beleuchtet',P.lavender]);if(nh)notes.push([nh.n+' '+inDays(nh.t,ms),P.peach]);notes.push(['KW '+isoWeek(ms)+' · Tag '+doy(ms)+' des Jahres',P.sub0]);
  const ph=ms/9000,ni=Math.floor(ph)%notes.length,fr=ph%1,al=Math.min(1,fr*8,(1-fr)*8);
  g.save();g.beginPath();g.rect(1100,1222,1300,100);g.clip();g.globalAlpha=al;T(g,notes[ni][0],2390,1284+(1-Math.min(1,fr*8))*30,F(500,32,TXT),notes[ni][1],'right');g.restore()}});

// ===== Kreidetafel (Runde 2) =====
def({id:'m15',keep:1,flavor:'mocha',name:'Kreidetafel',fps:1,
 idea:'Eine Schiefertafel wie in einem kleinen Café, beschrieben mit Kreide: „Heute“, die Uhrzeit groß, die Termine mit bunter Kreide in den Kalenderfarben (Erledigtes durchgestrichen), rechts Sonne und Mond mit einer kleinen Mondskizze und eine Vorschau auf morgen. Wischspuren und Kreidestücke auf der Ablage.',
 shows:'Uhrzeit · Datum und Feiertag · Termine heute, erledigte durchgestrichen · Sonne und Mond · Termine morgen',
 draw(g,ms,P,st){const d=new Date(ms),day=dayStart(ms);
  const board=cached(st,'b',Math.floor(ms/6e4)+P.base,()=>{const c=off(),b=c.getContext('2d');b.fillStyle=P.crust;b.fillRect(0,0,W,H);
   rrect(b,110,70,2340,1250,26);b.fillStyle=mix(P.peach,P.crust,.62);b.fill();rrect(b,160,120,2240,1150,10);b.fillStyle=mix(P.crust,P.green,.1);b.fill();
   const r=mulberry(4);b.save();rrect(b,160,120,2240,1150,10);b.clip();b.filter='blur(30px)';for(let i=0;i<14;i++){b.beginPath();b.ellipse(200+r()*2160,160+r()*1100,120+r()*260,40+r()*90,r()*3,0,TAU);b.fillStyle=rgba(P.text,.035);b.fill()}b.filter='none';b.restore();
   const ch=mix(P.text,'#ffffff',.3),t=(s,x,y,sz,col=ch,al='left')=>T(b,s,x,y,F(400,sz,HAND),col,al);
   t('Heute',240,280,96);b.beginPath();for(let x=240;x<560;x+=10)b.lineTo(x,305+Math.sin(x/18)*4);b.strokeStyle=ch;b.lineWidth=4;b.stroke();
   t(fmtDate.format(d),590,280,48,mix(ch,P.base,.15));const hd=holiday(ms);if(hd)t(hd.n,590,340,36,P.peach);
   t(fmtHM.format(d),2320,330,200,ch,'right');
   const evs=eventsOn(day);if(!evs.length)t('heute nichts vor',260,460,48,mix(ch,P.base,.3));
   evs.slice(0,6).forEach((e,i)=>{const y=470+i*96,col=mix(evCol(P,e),'#ffffff',.25);b.beginPath();b.arc(262,y-16,12,0,TAU);b.fillStyle=col;b.fill();
    e.allDay?t('ganztags',300,y-4,36,ch):t(hm(e.s),300,y,52,ch);const tt_=fitT(b,e.title,F(400,52,HAND),900);t(tt_,510,y,52,col);if(e.e<ms){b.font=F(400,52,HAND);const w=b.measureText(tt_).width+230;b.beginPath();b.moveTo(290,y-18);b.lineTo(290+w,y-24);b.strokeStyle=ch;b.lineWidth=4;b.stroke()}});
   const s=sunTimes(day),mt=moonTimes(day),mi=moonInfo(ms),X=1500;t('draußen',X,520,40,mix(ch,P.base,.3));
   t('Sonne  ↑ '+hm(s.rise)+'   ↓ '+hm(s.set),X,600,44);t('Mond   ↑ '+hm(mt.rise)+'   ↓ '+hm(mt.set),X,676,44);t(phaseName(mi.e)+', '+nf(mi.illum*100)+' %',X,748,36,mix(ch,P.base,.2));const dlt=daylightTxt(ms);if(dlt)t(dlt,X,812,34,mix(P.yellow,'#ffffff',.35));
   b.beginPath();b.arc(2230,640,64,0,TAU);b.strokeStyle=ch;b.lineWidth=3;b.stroke();b.save();moonPoly(b,2230,640,64,mi.e);b.clip();for(let k=-80;k<80;k+=9){b.beginPath();b.moveTo(2150+k,560);b.lineTo(2310+k,720);b.strokeStyle=ch;b.lineWidth=3;b.stroke()}b.restore();for(const [sx,sy,ss] of [[2120,560,14],[2338,590,10],[2316,742,12],[2140,730,8]]){b.beginPath();b.moveTo(sx-ss,sy);b.lineTo(sx+ss,sy);b.moveTo(sx,sy-ss);b.lineTo(sx,sy+ss);b.strokeStyle=mix(ch,P.base,.25);b.lineWidth=3;b.stroke()}
   const tm=eventsOn(nextDay(day));t('morgen',X,912,40,mix(ch,P.base,.3));tm.slice(0,3).forEach((e,i)=>t(evTime(e)+'  '+e.title,X,982+i*62,40,mix(evCol(P,e),'#ffffff',.3)));if(!tm.length)t('frei',X,982,40);
   {const wd=(d.getDay()+6)%7,mon=day-wd*864e5;t('diese Woche',240,1020,38,mix(ch,P.base,.3));for(let i=0;i<7;i++){const dd=dayStart(mon+i*864e5+36e5*3),n=eventsOn(dd).length,x=250+i*150,isT=i==wd,past=i<wd,cc=past?mix(ch,P.base,.45):ch;t(wdShort(dd),x,1086,40,isT?mix(P.peach,'#ffffff',.3):cc);if(holiday(dd))t('*',x+56,1070,34,P.peach);for(let k=0;k<Math.min(n,5);k++){const tx=x+4+(k%5)*14,ty=1110+Math.floor(k/5)*0;if(k%5==4){b.beginPath();b.moveTo(x-4,1140);b.lineTo(x+62,1112);b.strokeStyle=cc;b.lineWidth=3;b.stroke()}else{b.beginPath();b.moveTo(tx+r()*3,1108);b.lineTo(tx+r()*3,1142);b.strokeStyle=cc;b.lineWidth=3;b.stroke()}}if(!n)t('–',x+8,1138,36,mix(ch,P.base,.5));if(isT){b.beginPath();b.ellipse(x+36,1100,64,56,-.08,.3,TAU+.1);b.strokeStyle=mix(P.peach,'#ffffff',.3);b.lineWidth=3;b.stroke()}}}const nh=nextHolidays(ms,1,true)[0];if(nh)t(nh.n+' '+inDays(nh.t,ms),240,1222,36,mix(ch,P.base,.25));
   b.save();b.globalCompositeOperation='destination-out';for(let i=0;i<60000;i++){b.fillStyle=`rgba(0,0,0,${.3+r()*.5})`;b.fillRect(160+r()*2240,120+r()*1150,1.6,1.6)}b.restore();
   b.globalCompositeOperation='destination-over';b.fillStyle=mix(P.crust,P.green,.1);b.fillRect(160,120,2240,1150);b.globalCompositeOperation='source-over';
   rrect(b,110,1300,2340,56,10);b.fillStyle=mix(P.peach,P.crust,.55);b.fill();
   [[700,P.text],[780,P.pink],[1640,P.yellow],[1700,P.sky]].forEach(([x,c],i)=>{rrect(b,x,1306,i%2?60:90,22,10);b.fillStyle=c;b.fill()});rrect(b,1900,1296,190,44,8);b.fillStyle=P.s2;b.fill();
   return c});
  g.drawImage(board,0,0)}});

// ===== Hilfen für Runde 3 =====
const nextEvt=(ms,days=4)=>eventsBetween(ms,ms+days*864e5).find(e=>e.e>ms&&!e.allDay);
const upcoming=(ms,n,days=7)=>eventsBetween(ms,ms+days*864e5).filter(e=>e.e>ms&&!e.allDay).slice(0,n);
const untilTxt=(e,ms)=>e.s<=ms?'läuft gerade':inDays(e.s,ms)=='heute'?'in '+dur(e.s-ms):inDays(e.s,ms)+' um '+hm(e.s);
const sunAltAt=t=>sunAA(t).alt/D2R;
function partOfDay(ms){const d=new Date(ms),h=d.getHours()+d.getMinutes()/60;return h<5?'nacht':h<9?'morgen':h<11.5?'vormittag':h<13.5?'mittag':h<17.5?'nachmittag':h<22?'abend':'nacht'}
const wdName=ms=>fmtWdL.format(new Date(ms));
const wdShort=ms=>fmtWd.format(new Date(ms)).replace('.','');
const evTime=e=>e.allDay?'ganztags':hm(e.s);
function fitT(g,s,font,max){g.font=font;if(g.measureText(s).width<=max)return s;while(s.length>1&&g.measureText(s+'…').width>max)s=s.slice(0,-1);return s.trimEnd()+'…'}
function daylightTxt(ms){const s=sunTimes(dayStart(ms));if(!s.rise)return '';if(ms<s.rise)return 'Sonnenaufgang in '+dur(s.rise-ms);if(ms<s.set)return 'noch '+dur(s.set-ms)+' Tageslicht';return 'Sonne seit '+dur(ms-s.set)+' unter'}

// ===== Bücherregal =====
// a triangle of an image, mapped affinely onto a screen triangle (for pages laid into perspective)
function texTri(g,img,p0,p1,p2,t0,t1,t2){const det=(t1[0]-t0[0])*(t2[1]-t0[1])-(t2[0]-t0[0])*(t1[1]-t0[1]);if(Math.abs(det)<1e-9)return;
 const cx=(p0[0]+p1[0]+p2[0])/3,cy=(p0[1]+p1[1]+p2[1])/3,inf=p=>{const dx=p[0]-cx,dy=p[1]-cy,l=Math.hypot(dx,dy)||1;return [p[0]+dx/l*.8,p[1]+dy/l*.8]};
 g.save();g.beginPath();[inf(p0),inf(p1),inf(p2)].forEach((p,i)=>i?g.lineTo(p[0],p[1]):g.moveTo(p[0],p[1]));g.closePath();g.clip();
 const du1=t1[0]-t0[0],dv1=t1[1]-t0[1],du2=t2[0]-t0[0],dv2=t2[1]-t0[1],dx1=p1[0]-p0[0],dy1=p1[1]-p0[1],dx2=p2[0]-p0[0],dy2=p2[1]-p0[1];
 const a=(dx1*dv2-dx2*dv1)/det,c=(dx2*du1-dx1*du2)/det,b=(dy1*dv2-dy2*dv1)/det,d=(dy2*du1-dy1*du2)/det;
 g.transform(a,b,c,d,p0[0]-a*t0[0]-c*t0[1],p0[1]-b*t0[0]-d*t0[1]);
 const x0=Math.max(0,Math.floor(Math.min(t0[0],t1[0],t2[0])-2)),y0=Math.max(0,Math.floor(Math.min(t0[1],t1[1],t2[1])-2)),x1=Math.min(img.width,Math.ceil(Math.max(t0[0],t1[0],t2[0])+2)),y1=Math.min(img.height,Math.ceil(Math.max(t0[1],t1[1],t2[1])+2));
 if(x1>x0&&y1>y0)g.drawImage(img,x0,y0,x1-x0,y1-y0,x0,y0,x1-x0,y1-y0);g.restore()}
// the table camera: world in cm, table top y=0, z away from the viewer
const DESK={camY:75,th:45*D2R,F:2400,cx:W/2,cy:640};
function p3(X,Y,Z){const s=Math.sin(DESK.th),c=Math.cos(DESK.th),py=Y-DESK.camY,yc=py*c+Z*s,zc=-py*s+Z*c;return [DESK.cx+DESK.F*X/zc,DESK.cy-DESK.F*yc/zc,zc]}
const deskZ=sy=>{const s=Math.sin(DESK.th),c=Math.cos(DESK.th),k=(DESK.cy-sy)/DESK.F;return DESK.camY*(c+k*s)/(s-k*c)};
const WC={x:2340,y:380,r:135},PLANT={X:-36,Z:62,h:8.5,rb:3.2,rt:4.2};
def({id:'n04',keep:1,flavor:'mocha',name:'Bücherregal',fps:4,
 idea:'Der Monat als Bücherregal: Jeder Tag ist ein Band, umso dicker, je mehr Termine er hat, gefärbt nach dem Kalender, der ihn bestimmt. Feiertage tragen Goldschnitt. Der Band von heute fehlt im Regal – er liegt aufgeschlagen auf dem Holztisch darunter, mit den Terminen und dem, was draußen passiert. Die Uhrzeit zeigt die Wanduhr, neben dem Regal steht ein Bogenhanf.',
 shows:'Uhrzeit · Datum · Tag des Jahres · Termine heute und morgen · Sonne und Mond · Monat auf einen Blick: wie voll jeder Tag ist · Feiertage',
 draw(g,ms,P,st,tt){const d=new Date(ms),day=dayStart(ms),DY=770;
  g.drawImage(cached(st,'s',Math.floor(ms/6e4)+P.base,()=>{const c=off(),b=c.getContext('2d');
   let q=b.createRadialGradient(500,0,100,500,0,2200);q.addColorStop(0,mix(P.peach,P.base,.86));q.addColorStop(1,P.crust);b.fillStyle=q;b.fillRect(0,0,W,H);
   // the shelf with the month
   const n=new Date(d.getFullYear(),d.getMonth()+1,0).getDate(),SY=640;
   const books=[];let tot=0;for(let i=1;i<=n;i++){const t=new Date(d.getFullYear(),d.getMonth(),i).getTime(),ev=eventsOn(t),th=36+Math.min(5,ev.length)*8;books.push({t,ev,th});tot+=th+3}
   const shr=Math.min(1,1560/tot);tot=0;for(const o of books){o.th=Math.round(o.th*shr);tot+=o.th+3}
   let x=(W-tot)/2-30;b.fillStyle=mix(P.peach,P.crust,.6);b.fillRect(x-80,SY,tot+160,26);b.fillStyle=mix(P.peach,P.crust,.75);b.fillRect(x-80,SY+26,tot+160,14);
   const r=mulberry(d.getMonth()+7);for(const [ex,dir] of [[x-62,1],[x+tot+6,-1]]){b.fillStyle=mix(P.s2,P.crust,.2);b.fillRect(ex,SY-230,56,230);b.fillStyle=mix(P.s2,P.crust,.45);b.fillRect(dir>0?ex+46:ex,SY-230,10,230);b.fillStyle=rgba(P.text,.08);b.fillRect(ex,SY-230,56,4)}
   for(const o of books){const h=300+r()*110,isT=o.t==day,past=o.t<day,wd=new Date(o.t).getDay(),hd=holiday(o.t);
    if(isT){b.fillStyle=rgba(P.crust,.5);b.fillRect(x,SY-h,o.th,h);T(b,'heute',x+o.th/2,SY-h-20,'italic 400 24px '+SERIF,P.peach,'center');x+=o.th+3;continue}
    let col=o.ev.length?evCol(P,o.ev[0]):P.ov0;col=mix(col,P.base,past?.68:.42);if(wd==0||wd==6)col=mix(col,P.mauve,.15);
    q=b.createLinearGradient(x,0,x+o.th,0);q.addColorStop(0,mix(col,P.crust,.3));q.addColorStop(.35,col);q.addColorStop(1,mix(col,P.crust,.45));b.fillStyle=q;b.fillRect(x,SY-h,o.th,h);
    b.fillStyle=rgba(P.crust,.35);b.fillRect(x,SY-h+30,o.th,3);b.fillRect(x,SY-40,o.th,3);if(o.ev.length&&!past){b.fillStyle=rgba(P.yellow,.32);b.fillRect(x+4,SY-h+40,o.th-8,2);b.fillRect(x+4,SY-h+46,o.th-8,1)}if(hd&&hd.free){b.fillStyle=P.yellow;b.fillRect(x,SY-h,o.th,8);b.fillRect(x,SY-34,o.th,6)}
    T(b,String(new Date(o.t).getDate()),x+o.th/2,SY-h+76,F(700,Math.min(30,o.th*.8),SERIF),past?P.ov1:P.text,'center');
    b.save();b.translate(x+o.th/2+8,SY-60);b.rotate(-Math.PI/2);T(b,fmtWdL.format(new Date(o.t))+(o.ev.length?'  ·  '+o.ev.length+(o.ev.length==1?' Termin':' Termine'):''),0,0,F(500,20,TXT),past?P.ov0:P.sub1);b.restore();x+=o.th+3}
   spaced(b,fmtMonL.format(d).toUpperCase()+' '+d.getFullYear(),W/2,140,F(600,24,TXT),P.ov1,10,'center');
   // the wall clock right of the shelf: shadow, wooden rim, face with ticks and numerals (the hands are drawn per frame)
   {const {x:CX,y:CY,r:R}=WC,cir=(x,y,r)=>{b.beginPath();b.arc(x,y,r,0,TAU)},fc=mix(P.rosewater,P.s1,.55),ink2=mix(P.crust,P.base,.35);
    b.save();b.filter='blur(20px)';b.fillStyle='rgba(0,0,0,.5)';cir(CX+16,CY+22,R+4);b.fill();b.restore();
    q=b.createLinearGradient(CX-R,CY-R,CX+R,CY+R);q.addColorStop(0,mix(P.peach,P.crust,.42));q.addColorStop(1,mix(P.peach,P.crust,.8));b.fillStyle=q;cir(CX,CY,R);b.fill();
    q=b.createLinearGradient(CX-R,CY-R,CX+R,CY+R);q.addColorStop(0,mix(P.peach,P.crust,.82));q.addColorStop(1,mix(P.peach,P.crust,.5));b.fillStyle=q;cir(CX,CY,R-13);b.fill();
    q=b.createRadialGradient(CX-R*.3,CY-R*.35,10,CX,CY,R);q.addColorStop(0,mix(fc,'#ffffff',.1));q.addColorStop(1,mix(fc,P.crust,.22));b.fillStyle=q;cir(CX,CY,R-19);b.fill();
    q=b.createRadialGradient(CX,CY,R-40,CX,CY,R-19);q.addColorStop(0,'rgba(0,0,0,0)');q.addColorStop(1,'rgba(0,0,0,.18)');b.fillStyle=q;cir(CX,CY,R-19);b.fill();
    for(let i=0;i<60;i++){const big=i%5==0,r0=R-29,r1=r0-(big?15:7);b.save();b.translate(CX,CY);b.rotate(i/60*TAU);b.fillStyle=big?ink2:rgba(ink2,.6);b.fillRect(-(big?2.5:1),-r0,big?5:2,r0-r1);b.restore()}
    for(let i=1;i<=12;i++){const a=i/12*TAU;T(b,String(i),CX+Math.sin(a)*(R-64),CY-Math.cos(a)*(R-64)+10,F(500,28,SERIF),ink2,'center')}}
   // the table, seen through the same camera as the book: boards along z, grain, knots
   const Zf=deskZ(DY),Zn=deskZ(H+60),wood=mix(P.peach,P.crust,.6),rw=mulberry(31),PL=13;
   for(let X0=-160;X0<160;X0+=PL){const col=mix(wood,rw()<.5?P.maroon:P.yellow,rw()*.13),A=p3(X0,0,Zn),B=p3(X0+PL,0,Zn),C=p3(X0+PL,0,Zf),D=p3(X0,0,Zf);
    b.beginPath();b.moveTo(A[0],A[1]);b.lineTo(B[0],B[1]);b.lineTo(C[0],C[1]);b.lineTo(D[0],D[1]);b.closePath();b.fillStyle=col;b.fill();b.save();b.clip();
    for(let k=0;k<22;k++){const u=rw(),ph=rw()*TAU,amp=.12+rw()*.3,fr=.08+rw()*.12;b.beginPath();for(let i=0;i<=30;i++){const Z=Zn+(Zf-Zn)*i/30,p=p3(X0+u*PL+Math.sin(Z*fr+ph)*amp,0,Z);i?b.lineTo(p[0],p[1]):b.moveTo(p[0],p[1])}
     b.strokeStyle=rw()<.55?rgba(P.crust,.10+rw()*.12):rgba(P.rosewater,.03+rw()*.04);b.lineWidth=1+rw()*2;b.stroke()}
    if(rw()<.45){const kp=p3(X0+2+rw()*(PL-4),0,Zn+4+rw()*(Zf-Zn-8)),s=DESK.F/kp[2];b.beginPath();b.ellipse(kp[0],kp[1],.5*s,.95*s,0,0,TAU);b.strokeStyle=rgba(P.crust,.28);b.lineWidth=2;b.stroke();b.beginPath();b.ellipse(kp[0],kp[1],.9*s,1.7*s,0,0,TAU);b.strokeStyle=rgba(P.crust,.12);b.stroke()}
    b.restore();b.beginPath();b.moveTo(A[0],A[1]);b.lineTo(D[0],D[1]);b.strokeStyle=rgba(P.crust,.5);b.lineWidth=2.5;b.stroke()}
   q=b.createLinearGradient(0,DY,0,H);q.addColorStop(0,'rgba(0,0,0,.5)');q.addColorStop(.3,'rgba(0,0,0,.14)');q.addColorStop(1,'rgba(0,0,0,0)');b.fillStyle=q;b.fillRect(0,DY,W,H-DY);
   q=b.createRadialGradient(W/2,1080,60,W/2,1080,1500);q.addColorStop(0,rgba(P.yellow,.15));q.addColorStop(1,rgba(P.yellow,0));b.fillStyle=q;b.fillRect(0,DY,W,H-DY);
   b.fillStyle=rgba(P.crust,.6);b.fillRect(0,DY-4,W,8);
   // a snake plant in a clay pot on the back left of the table, beside the shelf
   {const {X:PX,Z:PZ,h:ph,rb,rt}=PLANT,ry=(y,r)=>(p3(PX,y,PZ-r)[1]-p3(PX,y,PZ+r)[1])/2,E=(y,r)=>{const c=p3(PX,y,PZ);return [p3(PX,0,PZ)[0],c[1],r*DESK.F/c[2],ry(y,r)]};
    const cone=(y0,y1,r0,r1)=>{const [x0,yb,ax,ay]=E(y0,r0),[x1,yt,bx,by]=E(y1,r1);b.beginPath();b.moveTo(x1-bx,yt);b.lineTo(x0-ax,yb);b.ellipse(x0,yb,ax,ay,0,Math.PI,0,true);b.lineTo(x1+bx,yt);b.ellipse(x1,yt,bx,by,0,0,Math.PI,false);b.closePath()};
    const clay=mix(mix(P.peach,P.maroon,.35),P.base,.2),side=(x,w)=>{const q=b.createLinearGradient(x-w,0,x+w,0);q.addColorStop(0,mix(clay,P.crust,.3));q.addColorStop(.22,mix(clay,'#ffffff',.08));q.addColorStop(.5,clay);q.addColorStop(1,mix(clay,P.crust,.6));return q};
    const [BX,BY,rxb,ryb]=E(0,rb),[TX,TY,rxt,ryt]=E(ph+.3,rt+.5),[,,rxi,ryi]=E(ph+.3,rt-.1),[SX,SY2,rxs,rys]=E(ph-1.2,rt-.4);
    b.save();b.filter='blur(14px)';b.fillStyle='rgba(0,0,0,.5)';b.beginPath();b.ellipse(BX+rxb*.5,BY,rxb*1.35,ryb*1.35,0,0,TAU);b.fill();b.filter='blur(4px)';b.fillStyle='rgba(0,0,0,.55)';b.beginPath();b.ellipse(BX+rxb*.1,BY,rxb*1.02,ryb,0,0,TAU);b.fill();b.restore();
    cone(0,ph-2.2,rb,rt);b.fillStyle=side(BX,rxt);b.fill();
    const lip=()=>{cone(ph-2.4,ph+.3,rt+.5,rt+.5);b.fillStyle=side(TX,rxt);b.fill();b.beginPath();b.ellipse(TX,TY,rxt,ryt,0,0,Math.PI);b.strokeStyle=rgba('#ffffff',.08);b.lineWidth=2;b.stroke()};
    lip();b.beginPath();b.ellipse(TX,TY,rxt,ryt,0,0,TAU);b.fillStyle=mix(clay,'#ffffff',.06);b.fill();
    b.save();b.beginPath();b.ellipse(TX,TY,rxi,ryi,0,0,TAU);b.clip();b.fillStyle=mix(clay,P.crust,.62);b.fill();b.beginPath();b.ellipse(SX,SY2,rxs,rys,0,0,TAU);b.fillStyle=mix(P.peach,P.crust,.86);b.fill();
    const rs=mulberry(9);for(let i=0;i<120;i++){b.fillStyle=rs()<.5?rgba(P.crust,.5):rgba(P.peach,.12);b.fillRect(SX+(rs()-.5)*2*rxs,SY2+(rs()-.5)*2*rys,3,2)}b.restore();
    // blades: tall and pointed, dark green with lighter cross bands and a yellow margin; back ones first
    const rp=mulberry(77),bl=[];for(let i=0;i<9;i++){const f=(i+.5)/9,bx=SX+(f-.5)*rxs*1.3+(rp()-.5)*12,by=SY2+(rp()-.5)*rys*1.1,mid=1-Math.abs(f-.5)*1.1;bl.push({bx,by,h:240+mid*230+rp()*80,lean:(f-.5)*.5+(rp()-.5)*.12,curl:(rp()-.5)*.18,w:13+rp()*7,s:rp()*99})}
    bl.sort((a,c)=>a.by-c.by);
    const blade=o=>{const pts=[];for(let i=0;i<=26;i++){const u=i/26,x=o.bx+o.h*(o.lean*u*.8+o.curl*u*u),y=o.by-o.h*u,wp=o.w*(u<.18?.6+.4*u/.18:Math.max(0,1-Math.pow((u-.18)/.82,1.6)));pts.push([x,y,wp])}
     b.beginPath();pts.forEach(([x,y,wp],i)=>i?b.lineTo(x-wp,y):b.moveTo(x-wp,y));for(let i=pts.length-1;i>=0;i--)b.lineTo(pts[i][0]+pts[i][2],pts[i][1]);b.closePath();return pts};
    b.save();b.filter='blur(14px)';b.translate(46,18);b.fillStyle='rgba(0,0,0,.3)';for(const o of bl){blade(o);b.fill()}b.restore();
    for(const o of bl){const pts=blade(o),xs=pts.map(p=>p[0]),x0=Math.min(...xs)-o.w,x1=Math.max(...xs)+o.w,dep=(o.by-SY2+rys)/(2*rys),gb=mix(P.green,P.crust,.62-.12*dep);
     let q=b.createLinearGradient(x0,0,x1,0);q.addColorStop(0,mix(gb,'#ffffff',.07));q.addColorStop(.45,gb);q.addColorStop(1,mix(gb,P.crust,.4));b.fillStyle=q;b.fill();
     b.save();b.clip();const rb2=mulberry(Math.floor(o.s*1e3));for(let y=o.by-10;y>o.by-o.h;y-=12+rb2()*16){b.beginPath();for(let x=x0;x<=x1;x+=5){const yy=y+Math.sin(x*.16+o.s+y*.05)*3.5-(x-x0)*.12;x==x0?b.moveTo(x,yy):b.lineTo(x,yy)}
      b.strokeStyle=rb2()<.6?rgba(mix(P.green,P.text,.3),.10+rb2()*.08):rgba(P.crust,.25);b.lineWidth=3+rb2()*5;b.stroke()}
      q=b.createLinearGradient(0,o.by,0,o.by-60);q.addColorStop(0,'rgba(0,0,0,.45)');q.addColorStop(1,'rgba(0,0,0,0)');b.fillStyle=q;b.fillRect(x0,o.by-60,x1-x0,62);b.restore();
     blade(o);b.strokeStyle=mix(mix(P.yellow,P.green,.35),P.crust,.38);b.lineWidth=3;b.stroke();
     b.beginPath();pts.slice(2,20).forEach(([x,y],i)=>i?b.lineTo(x,y):b.moveTo(x,y));b.strokeStyle=rgba(P.crust,.22);b.lineWidth=1.5;b.stroke()}
    // the front half of the rim goes over the bases of the blades
    b.save();b.beginPath();b.rect(TX-rxt-4,TY,2*rxt+8,ryt+400);b.clip();lip();b.beginPath();b.ellipse(TX,TY,rxt,ryt,0,0,Math.PI);b.ellipse(TX,TY,rxi,ryi,0,Math.PI,0,true);b.closePath();b.fillStyle=mix(clay,'#ffffff',.06);b.fill();b.restore()}
   // the two pages, drawn flat (720 x 560 each)
   const PGW=720,PGH=560,pc=mix(P.s1,P.rosewater,.2),ink=P.text,soft=P.sub1,page=()=>{const c=off(PGW,PGH),k=c.getContext('2d');k.fillStyle=pc;k.fillRect(0,0,PGW,PGH);const rp=mulberry(5);
    for(let i=0;i<2500;i++){k.fillStyle=rp()<.5?rgba(P.crust,.05):rgba(P.text,.03);k.fillRect(rp()*PGW,rp()*PGH,1.5,1.5)}return [c,k]};
   const [lp,L]=page(),[rpg,R]=page();
   spaced(L,'KAPITEL '+doy(ms),90,80,F(600,18,TXT),P.ov2,6);T(L,fmtWdL.format(d),90,170,F(400,64,SERIF),ink);T(L,d.getDate()+'. '+fmtMonL.format(d)+' '+d.getFullYear(),90,220,'italic 400 30px '+SERIF,soft);
   const hd=holiday(ms);if(hd)T(L,hd.n,90,268,'italic 400 28px '+SERIF,P.peach);
   const s=sunTimes(day),mi=moonInfo(ms),y0=hd?330:300;T(L,'❦',PGW/2,y0,F(400,30,SERIF),P.ov2,'center');
   L.font='italic 400 25px '+SERIF;L.fillStyle=soft;L.textAlign='left';wrapText(L,`Die Sonne geht um ${hm(s.rise)} auf und um ${hm(s.set)} unter. Der Mond: ${phaseName(mi.e).toLowerCase()}, ${nf(mi.illum*100)} % beleuchtet.`,90,y0+56,560,36);
   const dl=Math.round((new Date(d.getFullYear(),11,31).getTime()-day)/864e5);T(L,dl?`Noch ${dl} ${dl==1?'Tag':'Tage'} bis Silvester.`:'Heute ist Silvester.',90,PGH-70,'italic 400 24px '+SERIF,P.sub0);
   T(L,String(doy(ms)),PGW/2,PGH-30,F(400,20,SERIF),P.ov1,'center');
   T(R,'Heute',90,110,'italic 400 40px '+SERIF,ink);const ev=eventsOn(day);
   ev.slice(0,6).forEach((e,i)=>{const y=170+i*50,past=e.e<ms,tl=fitT(R,e.title,F(400,30,SERIF),440);T(R,evTime(e),90,y,F(400,28,SERIF),past?P.ov1:evCol(P,e));T(R,tl,220,y,F(400,30,SERIF),past?P.ov1:ink);
    if(past){R.font=F(400,30,SERIF);R.fillStyle=P.ov1;R.fillRect(220,y-9,R.measureText(tl).width,2)}});
   if(!ev.length)T(R,'Ein freier Tag.',90,170,'italic 400 30px '+SERIF,soft);
   const tm=eventsOn(nextDay(day));T(R,fitT(R,'Morgen'+(tm.length?': '+tm.slice(0,2).map(e=>evTime(e)+' '+e.title).join(', '):' nichts geplant'),'italic 400 24px '+SERIF,580),90,PGH-70,'italic 400 24px '+SERIF,P.sub0);
   T(R,String(doy(ms)+1),PGW/2,PGH-30,F(400,20,SERIF),P.ov1,'center');
   // the open book in 3D: cover board, page blocks that curve down into the gutter, ribbon
   const PW=25,PD=PW*PGH/PGW,Z0=41,CT=.35,M=.7,G=.06,hgt=u=>CT+.08+3.1*(1-Math.exp(-u*5.5))*(1-.24*u),Xof=(u,sd)=>sd*(G+u*(PW-G));
   const poly=(pts,fill)=>{b.beginPath();pts.forEach((p,i)=>{const q=p3(...p);i?b.lineTo(q[0],q[1]):b.moveTo(q[0],q[1])});b.closePath();b.fillStyle=fill;b.fill()};
   b.save();b.filter='blur(22px)';poly([[-PW-M+2.2,0,Z0-M+1.6],[PW+M+2.2,0,Z0-M+1.6],[PW+M+2.2,0,Z0+PD+M+1.6],[-PW-M+2.2,0,Z0+PD+M+1.6]],'rgba(0,0,0,.5)');b.filter='blur(5px)';poly([[-PW-M,0,Z0-M],[PW+M,0,Z0-M],[PW+M,0,Z0+PD+M],[-PW-M,0,Z0+PD+M]],'rgba(0,0,0,.55)');b.restore();
   const cov=mix(P.mauve,P.crust,.55);poly([[-PW-M,0,Z0-M],[PW+M,0,Z0-M],[PW+M,CT,Z0-M],[-PW-M,CT,Z0-M]],mix(cov,P.crust,.4));poly([[-PW-M,CT,Z0-M],[PW+M,CT,Z0-M],[PW+M,CT,Z0+PD+M],[-PW-M,CT,Z0+PD+M]],cov);
   const NU=30,NV=4,Ls=[-.35,.88,-.32],Ln=Math.hypot(...Ls),L0=Ls[1]/Ln;
   // light baked into each page as a smooth gradient across it: slope towards the lamp, the dark gutter, a soft outer edge
   for(const [img,sd] of [[lp,-1],[rpg,1]]){const k=img.getContext('2d'),q=k.createLinearGradient(0,0,PGW,0);
    for(let i=0;i<=48;i++){const u=i/48,e=.004,sl=(hgt(Math.min(1,u+e))-hgt(Math.max(0,u-e)))/((Math.min(1,u+e)-Math.max(0,u-e))*(PW-G))*sd,nx=-sl,br=((nx*Ls[0]+Ls[1])/Math.hypot(nx,1)/Ln)/L0;
     const dk=Math.min(.6,Math.max(0,(1-br)*.8)+.5*Math.exp(-u*16)+.08*Math.pow(u,6)),x=sd>0?u:1-u;q.addColorStop(x,br>1&&dk<.01?rgba(P.rosewater,Math.min(.1,(br-1)*.5)):`rgba(0,0,0,${dk.toFixed(3)})`)}
    k.fillStyle=q;k.fillRect(0,0,PGW,PGH)}
   for(const sd of [-1,1]){const img=sd>0?rpg:lp;
    for(let i=0;i<NU;i++){const ua=Math.pow(i/NU,1.7),ub=Math.pow((i+1)/NU,1.7),ha=hgt(ua),hb=hgt(ub),xa=Xof(ua,sd),xb=Xof(ub,sd),ta=sd>0?ua*PGW:(1-ua)*PGW,tb=sd>0?ub*PGW:(1-ub)*PGW;
     for(let j=0;j<NV;j++){const za=Z0+PD*(1-j/NV),zb=Z0+PD*(1-(j+1)/NV),va=j/NV*PGH,vb=(j+1)/NV*PGH;
      const A=p3(xa,ha,za),B=p3(xb,hb,za),C=p3(xb,hb,zb),D=p3(xa,ha,zb);texTri(b,img,A,B,C,[ta,va],[tb,va],[tb,vb]);texTri(b,img,A,C,D,[ta,va],[tb,vb],[ta,vb])}}
    // the front edge of the page block: stacked sheets
    const fr=[];for(let i=0;i<=24;i++){const u=Math.pow(i/24,1.7);fr.push([Xof(u,sd),hgt(u),Z0])}poly([...fr,[Xof(1,sd),CT,Z0],[Xof(0,sd),CT,Z0]],mix(P.rosewater,P.s1,.5));
    for(const f of [.2,.4,.6,.8]){b.beginPath();fr.forEach(([X,h,Z],i)=>{const q=p3(X,CT+(h-CT)*f,Z);i?b.lineTo(q[0],q[1]):b.moveTo(q[0],q[1])});b.strokeStyle=rgba(P.crust,.22);b.lineWidth=1.2;b.stroke()}
    b.beginPath();fr.forEach(([X,h,Z],i)=>{const q=p3(X,h,Z);i?b.lineTo(q[0],q[1]):b.moveTo(q[0],q[1])});b.strokeStyle=rgba(P.rosewater,.25);b.lineWidth=1.5;b.stroke()}
   // ribbon: lies in the gutter of the right page, falls over the front edge onto the table
   {const ur=.035,yr=hgt(ur)+.05,xc=Xof(ur,1)+.55,pts=[];for(let i=0;i<=8;i++)pts.push([xc,yr,Z0+PD-1-i/8*(PD-1)]);pts.push([xc+.05,yr*.55,Z0-.35],[xc+.15,.25,Z0-.7],[xc+.4,.03,Z0-1.4],[xc+.9,.03,Z0-3.4],[xc+1.2,.03,Z0-5]);
    const Lf=pts.map(([X,Y,Z])=>p3(X-.42,Y,Z)),Rt=pts.map(([X,Y,Z])=>p3(X+.42,Y,Z)),tip=p3(xc+1.2,.03,Z0-4.2);
    b.beginPath();Lf.forEach((p,i)=>i?b.lineTo(p[0],p[1]):b.moveTo(p[0],p[1]));b.lineTo(tip[0],tip[1]);for(let i=Rt.length-1;i>=0;i--)b.lineTo(Rt[i][0],Rt[i][1]);b.closePath();b.fillStyle=mix(P.red,P.crust,.3);b.fill();
    b.beginPath();for(let i=8;i<Lf.length;i++)i==8?b.moveTo(Lf[i][0],Lf[i][1]):b.lineTo(Lf[i][0],Lf[i][1]);b.lineTo(tip[0],tip[1]);for(let i=Rt.length-1;i>=8;i--)b.lineTo(Rt[i][0],Rt[i][1]);b.closePath();b.fillStyle='rgba(0,0,0,.25)';b.fill()}
   // pencil on the table, front left
   {const a=p3(-41,.45,48),e=p3(-25,.45,41),ang=Math.atan2(e[1]-a[1],e[0]-a[0]),len=Math.hypot(e[0]-a[0],e[1]-a[1]),th=.8*DESK.F/((a[2]+e[2])/2);
    b.save();b.translate(a[0],a[1]);b.rotate(ang);b.fillStyle='rgba(0,0,0,.35)';b.filter='blur(6px)';b.fillRect(0,th*.4,len,th*.9);b.filter='none';
    b.fillStyle=P.pink;b.fillRect(0,-th/2,th*1.2,th);b.fillStyle=P.ov1;b.fillRect(th*1.2,-th/2,th*.35,th);b.fillStyle=P.yellow;b.fillRect(th*1.55,-th/2,len-th*3.4,th);b.fillStyle=rgba(P.crust,.18);b.fillRect(th*1.55,th*.1,len-th*3.4,th*.4);
    b.fillStyle=mix(P.peach,P.rosewater,.3);b.beginPath();b.moveTo(len-th*1.85,-th/2);b.lineTo(len,0);b.lineTo(len-th*1.85,th/2);b.fill();b.fillStyle=P.crust;b.beginPath();b.moveTo(len-th*.6,-th*.17);b.lineTo(len,0);b.lineTo(len-th*.6,th*.17);b.fill();b.restore()}
   return c}),0,0);
  // per frame: the clock's hands from the system clock; the second hand ticks
  {const {x:CX,y:CY,r:R}=WC,sec=d.getSeconds(),mn=d.getMinutes()+sec/60,hr=d.getHours()%12+mn/60,ink2=mix(P.crust,P.base,.2);
   const hand=(a,len,tail,w0,w1,ox)=>{g.save();g.translate(CX+ox,CY+ox*1.4);g.rotate(a);g.beginPath();g.moveTo(-w0,tail);g.lineTo(-w1,-len);g.lineTo(0,-len-w1*2);g.lineTo(w1,-len);g.lineTo(w0,tail);g.closePath();g.fill();g.restore()};
   const sweep=(ox)=>{g.save();g.translate(CX+ox,CY+ox*1.4);g.rotate(sec/60*TAU);g.fillRect(-1.2,-R*.8,2.4,R*.8+28);g.beginPath();g.arc(0,20,6,0,TAU);g.fill();g.restore()};
   g.save();g.filter='blur(3px)';g.fillStyle='rgba(0,0,0,.35)';hand(hr/12*TAU,R*.38,16,7.5,4.5,6);hand(mn/60*TAU,R*.7,20,5.5,3,7);sweep(8);g.restore();
   g.fillStyle=ink2;hand(hr/12*TAU,R*.38,16,7.5,4.5,0);hand(mn/60*TAU,R*.7,20,5.5,3,0);g.fillStyle=mix(P.red,P.crust,.15);sweep(0);
   g.beginPath();g.arc(CX,CY,8,0,TAU);g.fillStyle=ink2;g.fill();g.beginPath();g.arc(CX,CY,3,0,TAU);g.fillStyle=P.red;g.fill();
   g.save();g.beginPath();g.arc(CX,CY,R-19,0,TAU);g.clip();const q=g.createRadialGradient(CX-R*.45,CY-R*.55,5,CX-R*.3,CY-R*.35,R*.9);q.addColorStop(0,'rgba(255,255,255,.16)');q.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=q;g.fillRect(CX-R,CY-R,2*R,2*R);g.restore()}}});

// ===== Diorama =====
def({id:'n09',keep:1,flavor:'mocha',name:'Diorama',fps:6,
 idea:'Ein kleines Zimmer als Puppenhaus-Schnitt. Das Fenster geht nach Süden und zeigt den echten Himmel: die Sonne, wo sie gerade steht, die Dämmerung, nachts den Mond in seiner Phase und die Sterne. Das Licht fällt als Fleck auf den Boden und wandert mit, nach Sonnenuntergang geht die Bogenlampe über dem Lesesessel an. An der Wand hängen Abreißkalender und Uhr, auf dem Bildschirm steht der nächste Termin.',
 shows:'Uhrzeit (Wanduhr und digital) · Datum · nächster Termin · echter Himmel im Südfenster: Sonne, Mond mit Phase, Sterne · Sonnenstand als Lichtfleck · Tageslicht',
 draw(g,ms,P,st,tt){const d=new Date(ms),S=74,C=Math.cos(Math.PI/6)*S,Sn=.5*S,CX=1280,CY=570,iso=(x,y,z)=>[CX+(x-y)*C,CY+(x+y)*Sn-z*S];
  const so=sunAA(ms),sa=so.alt/D2R,sky=skyCol(P,sa),dark=Math.max(0,Math.min(1,(-sa+1)/7)),lamp=Math.max(0,Math.min(1,(-sa+2)/5));
  bgRadial(g,P,W/2,H/2,mix(P.base,P.s0,.2),P.crust);
  const poly=(pts,fill)=>{g.beginPath();pts.forEach((p,i)=>{const q=iso(...p);i?g.lineTo(q[0],q[1]):g.moveTo(q[0],q[1])});g.closePath();g.fillStyle=fill;g.fill()};
  const plane=(o,ux,uz,fn)=>{const O=iso(...o),A=iso(o[0]+ux[0],o[1]+ux[1],o[2]+ux[2]),B=iso(o[0]+uz[0],o[1]+uz[1],o[2]+uz[2]);g.save();g.transform((A[0]-O[0])/100,(A[1]-O[1])/100,(B[0]-O[0])/100,(B[1]-O[1])/100,O[0],O[1]);fn();g.restore()};
  const shade=c=>mix(c,P.crust,dark*.55),LX=5.25,LY=6.45;
  // floor: boards, sunlight from the window, rug, the reading lamp's pool of light
  poly([[0,0,0],[10,0,0],[10,10,0],[0,10,0]],shade(mix(P.peach,P.base,.62)));
  g.save();poly([[0,0,0],[10,0,0],[10,10,0],[0,10,0]],'rgba(0,0,0,0)');g.clip();g.strokeStyle=rgba(P.crust,.25);g.lineWidth=2;for(let i=1;i<10;i++){const a=iso(i,0,0),b=iso(i,10,0);g.beginPath();g.moveTo(a[0],a[1]);g.lineTo(b[0],b[1]);g.stroke()}
  if(sa>0){const A=so.az,h=so.alt,rx=Math.cos(A)*Math.cos(h),ry=-Math.sin(A)*Math.cos(h),rz=Math.sin(h);if(rx<-.02){const pts=[[3,2.4],[7,2.4],[7,5.6],[3,5.6]].map(([y,z])=>[-rx*z/rz,y-ry*z/rz,0]);
    g.globalAlpha=Math.min(1,sa/6)*.8;poly(pts,mix(P.yellow,P.peach,.3));g.globalAlpha=1}}
  {const rc=iso(5,6.5,0);g.beginPath();g.ellipse(rc[0],rc[1],300,150,0,0,TAU);g.fillStyle=shade(mix(P.mauve,P.base,.6));g.fill();g.beginPath();g.ellipse(rc[0],rc[1],262,128,0,0,TAU);g.strokeStyle=shade(mix(P.mauve,P.base,.45));g.lineWidth=5;g.stroke()}
  if(lamp>0){const L=iso(LX,LY,0),q=g.createRadialGradient(L[0],L[1],10,L[0],L[1],620);q.addColorStop(0,rgba(P.yellow,.32*lamp));q.addColorStop(1,rgba(P.yellow,0));g.fillStyle=q;g.fillRect(0,0,W,H)}
  g.restore();
  poly([[0,0,0],[0,10,0],[0,10,7],[0,0,7]],shade(mix(P.s1,P.mauve,.12)));poly([[0,0,0],[10,0,0],[10,0,7],[0,0,7]],shade(mix(P.s0,P.mauve,.1)));
  poly([[0,10,0],[0,10,7],[-.3,10.3,7],[-.3,10.3,0]],P.crust);poly([[10,0,0],[10,0,7],[10.3,-.3,7],[10.3,-.3,0]],P.crust);poly([[-.3,-.3,7],[10.3,-.3,7],[10,0,7],[0,0,7],[0,10,7],[-.3,10.3,7]],P.mantle);
  // the window faces south and shows the real sky: x across = azimuth 240°…120° (west on the left), up = altitude
  plane([0,7,5.6],[0,-4,0],[0,0,-3.2],()=>{g.beginPath();g.rect(0,0,100,100);g.clip();const u=az=>(240-az/D2R)/1.2,v=alt=>86-alt/D2R*1.75;
   let q=g.createLinearGradient(0,0,0,86);q.addColorStop(0,mix(sky,P.crust,.45+.2*dark));q.addColorStop(1,mix(mix(sky,P.rosewater,sa>-8&&sa<8?.15:0),P.s0,.55*dark));g.fillStyle=q;g.fillRect(0,0,100,100);
   const su=u(so.az),sv=v(so.alt);if(sa>-10&&su>-80&&su<180){q=g.createRadialGradient(su,sv,2,su,sv,70);q.addColorStop(0,rgba(sa>6?P.rosewater:P.peach,.55*Math.min(1,(sa+10)/10)));q.addColorStop(1,rgba(P.peach,0));g.fillStyle=q;g.fillRect(0,0,100,100)}
   if(dark>.15){const rs=mulberry(17);for(let i=0;i<70;i++){const x=rs()*100,y=rs()*80,a=rs();g.fillStyle=rgba(P.text,dark*(.15+a*.3));g.fillRect(x,y,.7,.55)}for(const s of Object.values(STARS)){const a=starAA(s,ms);if(a.alt<.02)continue;const x=u(a.az),y=v(a.alt);if(x<0||x>100||y<0||y>84)continue;g.fillStyle=rgba(P.text,dark*Math.max(.25,Math.min(1,(4.5-s.mag)/3)));g.beginPath();g.ellipse(x,y,s.mag<1.5?1.3:.9,(s.mag<1.5?1.3:.9)*1.25,0,0,TAU);g.fill()}}
   const mo=moonAA(ms),mu=u(mo.az),mv=v(mo.alt);if(mo.alt>-.03&&mu>-8&&mu<108){const mi=moonInfo(ms);g.save();g.translate(mu,mv);g.scale(1,1.25);q=g.createRadialGradient(0,0,4,0,0,16);q.addColorStop(0,rgba(P.lavender,.25*mi.illum+.05));q.addColorStop(1,rgba(P.lavender,0));g.fillStyle=q;g.fillRect(-20,-20,40,40);miniMoon(g,0,0,4.6,mi.e,P.text,mix(sky,P.crust,.35));g.restore()}
   if(sa>-1&&su>-8&&su<108){g.save();g.translate(su,sv);g.scale(1,1.25);g.beginPath();g.arc(0,0,5.2,0,TAU);g.fillStyle=mix(P.yellow,P.rosewater,sa>8?.6:.1);g.fill();g.restore()}
   // hills and a village below the horizon
   const r=mulberry(9),hill=mix(mix(P.crust,P.s0,.35),sky,.18*(1-dark));g.fillStyle=hill;g.beginPath();g.moveTo(0,100);for(let x=0;x<=100;x+=4)g.lineTo(x,84-Math.sin(x/13)*2.2-Math.sin(x/5+1)*.8);g.lineTo(100,100);g.fill();
   for(let i=0;i<9;i++){const x=4+i*11.5+r()*6,w=3.2+r()*2.6,h=1.8+r()*1.8,y=89+r()*3;if(r()<.35)continue;g.fillStyle=mix(hill,P.crust,.35);g.fillRect(x,y-h,w,h+12);g.beginPath();g.moveTo(x-.8,y-h);g.lineTo(x+w/2,y-h-w*.45);g.lineTo(x+w+.8,y-h);g.fill();
    if(lamp>.2&&r()<.75){g.fillStyle=rgba(P.yellow,.85*lamp);g.fillRect(x+.8,y-h+.7,1,1.1)}}});
  g.strokeStyle=shade(mix(P.peach,P.crust,.5));g.lineWidth=12;for(const s of [[[0,3,2.4],[0,7,2.4],[0,7,5.6],[0,3,5.6],[0,3,2.4]],[[0,5,2.4],[0,5,5.6]],[[0,3,4],[0,7,4]]]){g.beginPath();s.forEach((p,i)=>{const q=iso(...p);i?g.lineTo(q[0],q[1]):g.moveTo(q[0],q[1])});g.stroke()}
  poly([[0,2.6,2.2],[0,7.4,2.2],[.5,7.4,2.2],[.5,2.6,2.2]],shade(mix(P.peach,P.crust,.4)));poly([[0,0,0],[0,10,0],[0,10,.28],[0,0,.28]],shade(mix(P.s0,P.crust,.35)));poly([[0,0,0],[10,0,0],[10,0,.28],[0,0,.28]],shade(mix(P.s0,P.crust,.45)));
  for(const [y0,y1] of [[2.15,2.85],[7.15,7.85]]){poly([[.06,y0,6.3],[.06,y1,6.3],[.06,y1+.15,1.5],[.06,y0-.1,1.5]],shade(mix(P.mauve,P.base,.45)));for(let k=1;k<4;k++){const yy=y0+(y1-y0)*k/4,a=iso(.06,yy,6.2),b2=iso(.06,yy+(k-2)*.05,1.6);g.beginPath();g.moveTo(a[0],a[1]);g.lineTo(b2[0],b2[1]);g.strokeStyle=shade(mix(P.mauve,P.crust,.45));g.lineWidth=3;g.stroke()}}
  {const a=iso(0,2.15,6.4),b2=iso(0,7.85,6.4);g.beginPath();g.moveTo(a[0],a[1]);g.lineTo(b2[0],b2[1]);g.strokeStyle=shade(P.crust);g.lineWidth=6;g.stroke()}
  plane([0,.7,5.2],[0,1.2,0],[0,0,-1.5],()=>{g.fillStyle=shade(mix(P.peach,P.crust,.45));g.fillRect(-6,-6,112,112);g.fillStyle=shade(mix(P.sky,P.base,.5));g.fillRect(0,0,100,100);g.fillStyle=shade(mix(P.yellow,P.base,.2));g.beginPath();g.arc(70,30,10,0,TAU);g.fill();g.fillStyle=shade(mix(P.green,P.base,.45));g.beginPath();g.moveTo(0,100);g.lineTo(0,70);g.lineTo(30,42);g.lineTo(55,68);g.lineTo(75,52);g.lineTo(100,74);g.lineTo(100,100);g.fill()});
  plane([1.6,0,5.9],[2.4,0,0],[0,0,-2.8],()=>{g.fillStyle=mix(P.text,P.base,.1);g.fillRect(0,0,100,100);g.fillStyle=P.red;g.fillRect(0,0,100,18);
   T(g,fmtMonL.format(d),50,13,F(700,9,TXT),P.crust,'center');T(g,String(d.getDate()),50,66,F(700,44,SERIF),P.crust,'center');T(g,wdName(ms),50,88,F(500,10,TXT),rgba(P.crust,.7),'center')});
  plane([5.2,0,6.2],[1.8,0,0],[0,0,-1.8],()=>{g.beginPath();g.arc(50,50,48,0,TAU);g.fillStyle=mix(P.text,P.base,.15);g.fill();g.lineWidth=4;g.strokeStyle=P.crust;g.stroke();
   for(let i=0;i<12;i++){const a=i/12*TAU;g.fillStyle=P.crust;g.fillRect(50+Math.sin(a)*40-1.5,50-Math.cos(a)*40-1.5,3,3)}const hh=(d.getHours()%12+d.getMinutes()/60)/12*TAU,mm=(d.getMinutes()+d.getSeconds()/60)/60*TAU;
   g.lineCap='round';g.strokeStyle=P.crust;g.lineWidth=5;g.beginPath();g.moveTo(50,50);g.lineTo(50+Math.sin(hh)*24,50-Math.cos(hh)*24);g.stroke();g.lineWidth=3;g.beginPath();g.moveTo(50,50);g.lineTo(50+Math.sin(mm)*36,50-Math.cos(mm)*36);g.stroke()});
  const box=(x0,y0,z0,x1,y1,z1,c)=>{poly([[x0,y1,z0],[x1,y1,z0],[x1,y1,z1],[x0,y1,z1]],shade(mix(c,P.crust,.2)));poly([[x1,y0,z0],[x1,y1,z0],[x1,y1,z1],[x1,y0,z1]],shade(mix(c,P.crust,.4)));poly([[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],shade(c))};
  // desk with monitor and mug
  box(4.4,.2,2.3,9.4,2.6,2.6,mix(P.peach,P.base,.4));box(4.6,2.2,0,4.9,2.5,2.3,mix(P.peach,P.base,.5));box(9,2.2,0,9.3,2.5,2.3,mix(P.peach,P.base,.5));
  box(6,.9,2.6,8.4,1.05,2.75,P.s1);box(7.1,.9,2.75,7.3,1.05,3.1,P.s1);
  box(4.85,1.35,2.6,5.2,1.7,2.95,mix(P.blue,P.base,.35));{const m=iso(5.02,1.52,3.0);g.strokeStyle=rgba(P.text,.12);g.lineWidth=3;for(let k=0;k<2;k++){g.beginPath();for(let i=0;i<=12;i++){const u=i/12;g.lineTo(m[0]-8+k*16+Math.sin(u*5+tt*1.5+k*2)*6,m[1]-u*42)}g.stroke()}}
  plane([5.7,1,4.75],[3,0,0],[0,0,-1.65],()=>{g.fillStyle=P.crust;g.fillRect(-2,-2,104,104);g.fillStyle=mix(P.base,P.blue,.15);g.fillRect(2,2,96,96);const e=nextEvt(ms);
   T(g,'NÄCHSTER TERMIN',8,18,F(700,6.5,TXT),P.ov1);if(e){T(g,e.title,8,48,F(600,13,TXT),P.text);T(g,untilTxt(e,ms),8,66,F(500,8,TXT),evCol(P,e))}else T(g,'nichts mehr',8,48,F(500,12,TXT),P.sub0);
   T(g,fmtHM.format(d),92,92,F(600,9,TXT),P.ov2,'right')});
  {const cw=mix(P.mauve,P.base,.5);for(const [lx,ly] of [[6.5,3],[7.4,3],[6.5,3.85],[7.4,3.85]])box(lx,ly,0,lx+.12,ly+.12,1.4,mix(cw,P.crust,.3));box(6.4,2.9,1.4,7.6,4.05,1.62,cw);box(6.4,3.9,1.62,7.6,4.05,3.4,cw)}
  // bookshelf: one book per coming appointment, in the calendar's colour
  {const wood=mix(P.peach,P.crust,.45);box(0,8,0,.9,8.1,3.4,wood);const bc=upcoming(ms,14,10).map(e=>evCol(P,e));let k=0;for(const z of [0,1.12,2.24]){box(0,8.1,z,.9,9.7,z+.1,wood);let y=8.16;const rr=mulberry(z*10+3);while(y<9.6){const w=.1+rr()*.08,h=.62+rr()*.32,c=k<bc.length?bc[k]:mix(P.ov0,P.base,.3);k++;box(.12,y,z+.1,.78,y+w,z+.1+h,mix(c,P.base,.35));y+=w+.015}}box(0,8.1,3.3,.9,9.7,3.4,wood);box(0,9.7,0,.9,9.8,3.4,wood)}
  // reading corner: arc lamp behind the armchair, side table
  const metal=mix(P.s2,P.crust,.25),b0=iso(3.6,5.0,0),b1=iso(3.6,5.0,4.9),c1=iso(3.9,5.4,6.8),e1=iso(LX,LY,5.45),sh=iso(LX,LY,4.75);
  g.fillStyle=P.crust;g.beginPath();g.ellipse(b0[0],b0[1],40,20,0,0,TAU);g.fill();g.fillStyle=metal;g.beginPath();g.ellipse(b0[0],b0[1]-6,36,17,0,0,TAU);g.fill();
  g.strokeStyle=metal;g.lineCap='round';g.lineWidth=7;g.beginPath();g.moveTo(b0[0],b0[1]-8);g.lineTo(b1[0],b1[1]);g.quadraticCurveTo(c1[0],c1[1],e1[0],e1[1]);g.lineTo(sh[0],sh[1]-20);g.stroke();
  {const up=mix(P.teal,P.base,.58),leg=mix(P.peach,P.crust,.5);for(const [lx,ly] of [[4.5,5.7],[5.95,5.7],[4.5,7.1],[5.95,7.1]])box(lx,ly,0,lx+.14,ly+.14,.35,leg);
   box(4.4,5.6,.35,4.8,7.35,2.9,up);box(4.4,5.6,.35,6.25,5.95,1.75,up);box(4.8,5.95,.35,6.15,7.0,1.05,up);box(4.8,5.95,1.05,6.1,7.0,1.32,mix(up,P.text,.1));box(4.4,7.0,.35,6.25,7.35,1.75,up)}
  {const tw=mix(P.peach,P.crust,.4);box(4.75,7.75,0,4.85,7.85,1.5,tw);box(4.5,7.5,1.5,5.2,8.2,1.6,tw);box(4.65,7.65,1.6,5.0,8.0,1.72,mix(P.red,P.base,.45));box(4.68,7.68,1.72,4.98,7.98,1.8,mix(P.yellow,P.base,.5))}
  box(8.9,3.1,0,9.7,3.9,.9,mix(P.peach,P.crust,.3));{const pp=iso(9.3,3.5,1.2);g.fillStyle=shade(mix(P.green,P.base,.3));for(let k=0;k<7;k++){g.beginPath();g.ellipse(pp[0]+Math.cos(k)*30,pp[1]-30-k*12,22,44,k*.6-1.5,0,TAU);g.fill()}}
  if(lamp>0){g.save();g.globalCompositeOperation='lighter';const fl=iso(LX,LY,1.3),q=g.createLinearGradient(0,sh[1],0,fl[1]);q.addColorStop(0,rgba(P.yellow,.16*lamp));q.addColorStop(1,rgba(P.yellow,0));
   g.fillStyle=q;g.beginPath();g.moveTo(sh[0]-46,sh[1]+6);g.lineTo(sh[0]+46,sh[1]+6);g.lineTo(fl[0]+200,fl[1]);g.lineTo(fl[0]-200,fl[1]);g.closePath();g.fill();g.restore()}
  {g.fillStyle=metal;g.beginPath();g.ellipse(sh[0],sh[1],58,50,0,Math.PI,0);g.fill();const q=g.createLinearGradient(sh[0]-58,0,sh[0]+58,0);q.addColorStop(0,'rgba(255,255,255,0)');q.addColorStop(.3,'rgba(255,255,255,.10)');q.addColorStop(1,'rgba(0,0,0,.2)');g.fillStyle=q;g.beginPath();g.ellipse(sh[0],sh[1],58,50,0,Math.PI,0);g.fill();
   g.beginPath();g.ellipse(sh[0],sh[1],58,14,0,0,TAU);g.fillStyle=lamp>0?mix(mix(P.s1,P.crust,.3),'#fff4d6',lamp*.9):mix(P.s1,P.crust,.3);g.fill();
   if(lamp>0){const q=g.createRadialGradient(sh[0],sh[1]+4,4,sh[0],sh[1]+4,160);q.addColorStop(0,rgba(P.yellow,.35*lamp));q.addColorStop(1,rgba(P.yellow,0));g.fillStyle=q;g.fillRect(sh[0]-160,sh[1]-156,320,320)}}
  T(g,fmtHM.format(d),150,1300,F(200,110),P.text);T(g,fmtDate.format(d),156,1350,F(400,28,TXT),P.sub1);{const e=nextEvt(ms);if(e)T(g,e.title+' · '+untilTxt(e,ms),156,1394,F(500,26,TXT),evCol(P,e))}T(g,daylightTxt(ms),2410,1350,F(400,26,TXT),P.yellow,'right')}});

// ===== Terminal =====
def({id:'n10',keep:1,flavor:'mocha',name:'Terminal',fps:2,
 idea:'Ein ruhiges Terminalfenster, in dem dein Tag als Befehlsausgabe steht: der Tag mit Fortschrittsbalken, die Termine mit Kalender-Tags und Restzeit, der Himmel mit Sonne, Mond und einer kleinen Tageslichtkurve. Nur der Cursor blinkt. Für alle, die ihren Rechner lieber lesen als ansehen.',
 shows:'Uhrzeit · Datum, KW, Tag des Jahres · Tagesfortschritt · Termine heute und morgen mit Restzeit · Sonne mit Änderung zu gestern · Mond · Tageslicht über den Tag · nächster Feiertag',
 draw(g,ms,P,st,tt){const d=new Date(ms),day=dayStart(ms);
  g.drawImage(cached(st,'t',Math.floor(ms/6e4)+P.base,()=>{const c=off(),b=c.getContext('2d');bgRadial(b,P,W/2,H/2,mix(P.base,P.s0,.25),P.crust);
   const WX=340,WY=90,WW=1880,WH=1260;b.save();b.shadowColor='rgba(0,0,0,.6)';b.shadowBlur=60;b.shadowOffsetY=20;rrect(b,WX,WY,WW,WH,22);b.fillStyle=P.base;b.fill();b.restore();
   rrect(b,WX,WY,WW,64,[22,22,0,0]);b.fillStyle=P.mantle;b.fill();[P.red,P.yellow,P.green].forEach((c,i)=>{b.beginPath();b.arc(WX+40+i*40,WY+32,11,0,TAU);b.fillStyle=c;b.fill()});
   T(b,'~ — tag',WX+WW/2,WY+42,F(500,22,MONO),P.ov1,'center');
   const fs=31,lh=46;let y=WY+126;const X=WX+60;
   const line=parts=>{let x=X;for(const [s,col,w] of parts){b.font=F(w||400,fs,MONO);b.fillStyle=col;b.textAlign='left';b.textBaseline='alphabetic';b.fillText(s,x,y);x+=b.measureText(s).width}y+=lh};
   const prompt=cmd=>line([['~ ',P.blue,700],['$ ',P.mauve,700],[cmd,P.text]]);
   const fr=dayFrac(ms),bar=Math.round(fr*32);
   prompt('heute');line([['  '+fmtDateY.format(d),P.text,600],['  ·  KW '+isoWeek(ms)+'  ·  Tag '+doy(ms)+'/'+yearDays(d.getFullYear()),P.ov2]]);
   line([['  '+'█'.repeat(bar),P.green],['░'.repeat(32-bar),P.s1],['  '+nf(fr*100)+' %   ',P.sub0],[fmtHM.format(d),P.peach,700]]);const hd=holiday(ms);if(hd)line([['  # '+hd.n,P.peach]]);y+=lh*.5;
   prompt('termine --heute --morgen');for(const [dd,lab] of [[day,null],[nextDay(day),'morgen']]){if(lab)line([['  '+lab,P.ov1,700]]);const ev=eventsOn(dd);if(!ev.length)line([[NOCAL?'  (kein kalender – im tray unter calendars… eintragen)':'  (keine)',P.ov0]]);
    for(const e of ev.slice(0,4)){const past=e.e<ms,now=e.s<=ms&&!past,tag=('['+CALS[e.cal].n.toLowerCase().slice(0,8).trim()+']').padEnd(11);
     line([['  '+(e.allDay?'ganztägig  ':hm(e.s)+'–'+hm(e.e))+'  ',past?P.ov0:P.sub1],[(e.title.length>19?e.title.slice(0,18).trimEnd()+'…':e.title).padEnd(20),past?P.ov0:P.text],[tag,past?P.ov0:P[CALS[e.cal].c]],[past?'  ✓ erledigt':e.allDay?(now?'  ● heute':''):now?'  ● läuft':'  in '+dur(e.s-ms),past?P.ov0:now?P.green:P.yellow]])}}
   y+=lh*.5;prompt('himmel');const s=sunTimes(day),s0=sunTimes(day-864e5),dl=Math.round((s.len-s0.len)/6e4),mt=moonTimes(day),mi=moonInfo(ms);
   line([['  sonne  ',P.yellow,700],['↑ '+hm(s.rise)+'  ↓ '+hm(s.set),P.text],['   tageslicht '+dur(s.len),P.sub0],['  ('+(dl>=0?'+':'−')+Math.abs(dl)+' min ggü. gestern)',P.ov1]]);
   line([['  mond   ',P.lavender,700],['↑ '+hm(mt.rise)+'  ↓ '+hm(mt.set),P.text],['   '+phaseName(mi.e).toLowerCase()+', '+nf(mi.illum*100)+' %',P.sub0]]);
   const bl='▁▂▃▄▅▆▇█';let sp='';for(let h=0;h<24;h++){const a=sunAltAt(day+(h+.5)*36e5);sp+=a<=0?'·':bl[Math.min(7,Math.floor(a/Math.max(8,sunAltAt(s.transit))*8))]}
   const ch=Math.floor((ms-day)/36e5);line([['  ',P.text],[sp.slice(0,ch),P.yellow],[sp[ch],P.peach,700],[sp.slice(ch+1),rgba(P.yellow,.45)],['   00 → 24',P.ov0]]);
   y+=lh*.5;prompt('woche');{const wd=(d.getDay()+6)%7,mon=day-wd*864e5,l1=[['  ',P.text]],l2=[['  ',P.text]];for(let i=0;i<7;i++){const dd=dayStart(mon+i*864e5+3*36e5),n=eventsOn(dd).length,isT=i==wd,hd=holiday(dd);l1.push([(wdShort(dd).slice(0,2).toLowerCase()+(hd&&hd.free?'*':'')).padEnd(6),isT?P.peach:i<wd?P.ov0:P.sub1,isT?700:400]);l2.push([(n?'■'.repeat(Math.min(n,4)):'·').padEnd(6),isT?P.peach:i<wd?P.ov0:P.blue])}l1.push(['  KW '+isoWeek(ms),P.ov1]);l2.push(['  '+eventsBetween(mon,mon+7*864e5).length+' termine',P.ov1]);line(l1);line(l2)}const nh=nextHolidays(ms,1,true)[0];if(nh){y+=lh*.5;prompt('frei');line([['  '+nh.n+', '+fmtWdDM.format(new Date(nh.t))+' ('+inDays(nh.t,ms)+')',P.peach]])}
   y+=lh*.5;b.font=F(700,fs,MONO);st.cur=[X+b.measureText('~ $ ').width,y];prompt('');rrect(b,WX,WY+WH-54,WW,54,[0,0,22,22]);b.fillStyle=P.mantle;b.fill();const sb=WY+WH-18;T(b,' tag ',WX+24,sb,F(700,24,MONO),P.green);T(b,'0:heute*  1:himmel  2:kalender',WX+130,sb,F(400,24,MONO),P.ov2);T(b,partOfDay(ms)+'  '+fmtHM.format(d)+'  '+fmtDM.format(d),WX+WW-28,sb,F(500,24,MONO),P.sub1,'right');return c}),0,0);
  if(st.cur&&Math.floor(tt*1.2)%2==0){g.fillStyle=P.rosewater;g.fillRect(st.cur[0],st.cur[1]-28,17,35)}}});

// ===== Zeithimmel =====
def({id:'n11',keep:1,flavor:'mocha',name:'Zeithimmel',fps:2,
 idea:'Ein Panorama, dessen Breite die Zeit ist: links vor drei Stunden, rechts in zwölf. Jede Spalte des Himmels hat die Farbe, die er zu dieser Stunde hat – so zieht die Dämmerung als Farbverlauf durchs Bild, und wo es Nacht wird, kommen die Sterne. Die Sonne und der Mond zeichnen ihre Bahn darüber, die Termine treiben als Wolken an ihrer Uhrzeit.',
 shows:'Uhrzeit und Datum · Himmelsfarbe der nächsten zwölf Stunden · Bahn von Sonne und Mond · Sonnenuntergang und Dämmerung · Termine als Wolken',
 draw(g,ms,P,st,tt){const d=new Date(ms),HZ=1030,T0=ms-3*36e5,SPAN=15*36e5,X=t=>(t-T0)/SPAN*W,yA=a=>HZ-60-a*16;
  g.drawImage(cached(st,'s',Math.floor(ms/6e4)+P.base,()=>{const c=off(),b=c.getContext('2d'),cw=W/SPAN*(SPAN/320);
   for(let i=0;i<=320;i++){const x=i*W/320,t=T0+i/320*SPAN,a=sunAltAt(t),col=skyCol(P,a),q=b.createLinearGradient(0,0,0,HZ);q.addColorStop(0,mix(col,P.crust,.62));q.addColorStop(1,mix(col,P.base,.28));b.fillStyle=q;b.fillRect(x,0,W/320+1,HZ);
    const dark=Math.max(0,Math.min(1,(-a-5)/8));if(dark>0){const r=mulberry(Math.floor(t/(SPAN/320)));for(let k=0;k<4;k++){if(r()<.5)continue;b.fillStyle=rgba(P.text,dark*(.3+r()*.5));const s=r()<.12?3:2;b.fillRect(x+r()*W/320,r()*HZ*.8,s,s)}}}
   const path=(fn,col,dash,wd)=>{b.setLineDash(dash);b.strokeStyle=col;b.lineWidth=wd;b.beginPath();let on=false;for(let x=0;x<=W;x+=10){const a=fn(T0+x/W*SPAN);if(a<-1){on=false;continue}on?b.lineTo(x,yA(a)):b.moveTo(x,yA(a));on=true}b.stroke();b.setLineDash([])};
   path(sunAltAt,rgba(P.yellow,.7),[2,14],5);path(t=>moonAA(t).alt/D2R,rgba(P.lavender,.7),[2,18],4);
   b.beginPath();b.moveTo(0,HZ+20);for(let x=0;x<=W;x+=16)b.lineTo(x,HZ-26-Math.sin(x/410+1)*30-Math.sin(x/133)*12);b.lineTo(W,HZ+20);b.fillStyle=mix(P.crust,P.s0,.45);b.fill();const s0=sunTimes(dayStart(ms)),s1=sunTimes(nextDay(dayStart(ms)));for(const [t,n] of [[s0.rise,'Sonnenaufgang'],[s0.set,'Sonnenuntergang'],[s0.nset,'Nacht'],[s1.rise,'Sonnenaufgang'],[s0.transit,'Mittag'],[s1.transit,'Mittag']])if(t&&t>T0&&t<T0+SPAN){const x=X(t);
    b.fillStyle=rgba(P.text,.25);b.fillRect(x-1,HZ-118,2,60);T(b,n,x,HZ-130,F(600,20,TXT),rgba(P.text,.8),'center');T(b,hm(t),x,HZ-156,F(400,18,TXT),rgba(P.text,.6),'center')}
   b.beginPath();b.moveTo(0,H);for(let x=0;x<=W;x+=20)b.lineTo(x,HZ+10-Math.sin(x/240)*14-Math.sin(x/77)*6);b.lineTo(W,H);b.fillStyle=P.crust;b.fill();{const r=mulberry(77),gy=x=>HZ+10-Math.sin(x/240)*14-Math.sin(x/77)*6;for(let i=0;i<46;i++){const x=40+r()*(W-80),y=gy(x)+6;if(r()<.45){const h=30+r()*40;b.fillStyle=P.crust;b.beginPath();b.moveTo(x-h*.35,y);b.lineTo(x,y-h-18);b.lineTo(x+h*.35,y);b.fill();continue}const w=44+r()*56,h=26+r()*40,dk=Math.max(0,Math.min(1,(-sunAltAt(T0+x/W*SPAN)-2)/6));b.fillStyle=P.crust;b.fillRect(x,y-h,w,h);b.beginPath();b.moveTo(x-6,y-h);b.lineTo(x+w/2,y-h-w*.38);b.lineTo(x+w+6,y-h);b.fill();for(let k=0;k<Math.floor(w/22);k++){const on=r()<.7;if(on&&dk>0){b.fillStyle=rgba(P.yellow,.75*dk);b.fillRect(x+8+k*22,y-h+10,9,12)}}}}
   for(let t=Math.ceil(T0/36e5)*36e5;t<T0+SPAN;t+=36e5){const x=X(t),h=new Date(t).getHours();b.fillStyle=rgba(P.ov1,.6);b.fillRect(x-1,HZ+44,2,h%3?10:20);if(h%3==0)T(b,String(h).padStart(2,'0')+':00',x,HZ+92,F(500,22,TXT),P.ov1,'center')}
   for(const e of eventsBetween(T0,T0+SPAN)){if(e.allDay)continue;let x0=X(e.s),x1=Math.max(x0+240,X(e.e));const sh=Math.max(0,60-x0)-Math.max(0,x1-(W-60));x0+=sh;x1+=sh;const r=mulberry(e.s/6e4),cy=(x1>W-760?540:380)+r()*220,cx=(x0+x1)/2,w=x1-x0,a=sunAltAt(e.s),dk=Math.max(0,Math.min(1,(-a+2)/10));
    const col=mix(mix(P.text,evCol(P,e),.3),P.s1,dk*.65);b.fillStyle=col;b.globalAlpha=e.e<ms?.45:.92;
    for(let k=0;k<7;k++){const u=k/6;b.beginPath();b.arc(x0+40+u*(w-80),cy-10-Math.sin(u*Math.PI)*(40+r()*30),46+r()*30,0,TAU);b.fill()}rrect(b,x0,cy-30,w,70,35);b.fill();b.globalAlpha=1;
    T(b,fitT(b,e.title,F(600,30,TXT),w-30),cx,cy+4,F(600,30,TXT),dk>.5?P.text:P.crust,'center');T(b,hm(e.s)+'–'+hm(e.e),cx,cy+36,F(500,20,TXT),dk>.5?P.sub0:rgba(P.crust,.7),'center')}
   T(b,'vor 3 h',30,HZ+150,F(500,20,TXT),P.ov0);T(b,'in 12 h',W-30,HZ+150,F(500,20,TXT),P.ov0,'right');return c}),0,0);
  const nx=X(ms),sa=sunAltAt(ms),ma=moonAA(ms).alt/D2R;const q=g.createLinearGradient(0,0,0,HZ);q.addColorStop(0,rgba(P.text,0));q.addColorStop(1,rgba(P.text,.6));g.fillStyle=q;g.fillRect(nx-1.5,120,3,HZ-110);g.beginPath();g.arc(nx,HZ+12,7,0,TAU);g.fillStyle=P.text;g.fill();
  if(sa>-1){g.beginPath();g.arc(nx,yA(sa),38,0,TAU);g.fillStyle=mix(P.yellow,P.rosewater,.3);g.fill()}if(ma>-1&&moonInfo(ms).illum>.05)miniMoon(g,nx,yA(ma),30,moonInfo(ms).e,P.text,P.s0);
  T(g,'jetzt',nx,HZ+150,F(700,22,TXT),P.text,'center');
  shadowed(g,30,0,()=>{T(g,fmtHM.format(d),W-150,200,F(200,150),P.text,'right');T(g,fmtDate.format(d),W-156,256,F(400,30,TXT),P.text,'right');T(g,daylightTxt(ms),W-156,302,F(500,26,TXT),P.yellow,'right');const e=nextEvt(ms,2);if(e)T(g,e.title+' · '+untilTxt(e,ms),W-156,346,F(500,26,TXT),mix(evCol(P,e),P.text,.3),'right')})}});

