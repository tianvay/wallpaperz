"""Builds the desktop clock wallpapers from the drafts: wallpapers/_entwuerfe/desktop/{core.js,keep.js} -> wallpapers/uhren/mocha-<name>/.

The drafts stay the single source. Each wallpaper is one standalone index.html with
  - core.js (sun, moon, holidays, type, drawing helpers), its sample appointments renamed to demoEventsOn,
    its fixed home replaced by ?loc= or the main city of the Windows time zone (table from course-du-soleil),
  - the iCal parser of tools/dials/calendrier.html and the calendar link to the app (Tray > Calendars…),
  - the helpers and the one design section from keep.js,
  - a small runner (fit to screen, frame loop at the design's fps, rebuild after the WebView was suspended).
?demo=1 shows the sample appointments of the drafts.

    python tools/desk/build.py              all wallpapers
    python tools/desk/build.py abfahrt      just one
"""
import json, pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
DRAFT = ROOT / 'wallpapers' / '_entwuerfe' / 'desktop'
OUT = ROOT / 'wallpapers' / 'uhren'

# name -> (design section header in keep.js, title)
WALLS = {
    'abfahrt': ('M3 Abfahrt', 'Mocha Abfahrt'),
    'kreidetafel': ('Kreidetafel', 'Mocha Kreidetafel'),
    'terminal': ('Terminal', 'Mocha Terminal'),
    'zeithimmel': ('Zeithimmel', 'Mocha Zeithimmel'),
    'diorama': ('Diorama', 'Mocha Diorama'),
    'buecherregal': ('Bücherregal', 'Mocha Bücherregal'),
}


def one(s, a, b):
    assert s.count(a) == 1, a
    return s.replace(a, b)


def section(keep, name):
    parts = re.split(r'(?m)^(?=// ===== )', keep)
    hit = [p for p in parts if p.startswith('// ===== ' + name)]
    assert len(hit) == 1, name
    return hit[0].rstrip() + '\n'


def core_js():
    s = (DRAFT / 'core.js').read_text(encoding='utf-8')
    soleil = (ROOT / 'tools' / 'dials' / 'course-du-soleil.html').read_text(encoding='utf-8')
    tzl = re.search(r'(?ms)^const TZL=\{.*?\};$', soleil).group(0)
    s = one(s, "const LOC=(qs.get('loc')||'48.16,10.80').split(',').map(Number);",
            "// home: ?loc=lat,lon (the app passes the setting from Tray > Location), else the main city of the time zone\n" + tzl +
            "\nconst LOC=(()=>{const q=(qs.get('loc')||'').split(',').map(Number);if(q.length==2&&q.every(isFinite))return q;"
            "const z=Intl.DateTimeFormat().resolvedOptions().timeZone;return TZL[z]||[45,-new Date().getTimezoneOffset()/4]})();")
    # the texts are German, so the dates are too
    s = one(s, "const LOCALE=qs.get('lang')||navigator.language||'de';", "const LOCALE=qs.get('lang')||'de';")
    s = one(s, 'function eventsOn(day){', 'function demoEventsOn(day){')
    s = re.sub(r'(?m)^function eventsBetween\(a,b\)\{.*\n', '', s, count=1)
    s = re.sub(r'(?m)^const evCol=.*\n', '', s, count=1)
    s = re.sub(r'(?ms)^// ---------- planets.*?(?=^// ---------- bright stars)', '', s, count=1)
    return s


def ical_js():
    cal = (ROOT / 'tools' / 'dials' / 'calendrier.html').read_text(encoding='utf-8')
    i = cal.index('// ---------- iCal: parse VEVENTs')
    j = cal.index('let EVENTS=null')
    helpers = "const dim=(y,m)=>new Date(y,m+1,0).getDate();\nconst dayKey=d=>d.getFullYear()*10000+(d.getMonth()+1)*100+d.getDate();\n"
    return helpers + cal[i:j]


RUNTIME = r"""
// ---------- the real calendars replace the sample appointments ----------
const DEMO=qs.has('demo'),CAL_COLORS=['blue','mauve','peach','green','yellow','teal','pink','sky'];
let EVENTS=null;const EVD=new Map();
function setCalendars(list){EVD.clear();CALS.length=0;
 if(!list||!list.length){EVENTS=null;NOCAL=true;resetLayers();return}
 list.forEach((t,i)=>{const m=t.match(/^X-WR-CALNAME:(.*)$/m);CALS.push({n:m&&m[1].trim()?unesc(m[1].trim()):'Kalender '+(i+1),c:CAL_COLORS[i%CAL_COLORS.length]})});
 EVENTS=list.flatMap((t,i)=>parseICS(t,i));NOCAL=false;resetLayers()}
// appointments of one local day: {s,e,title,cal,allDay}, kept per day until the calendars change
function eventsOn(day){if(DEMO)return demoEventsOn(day);if(!EVENTS)return [];const k=dkey(day);let v=EVD.get(k);if(v)return v;
 v=expand(EVENTS,new Date(dayStart(day)),new Date(nextDay(dayStart(day)))).map(e=>({s:+e.start,e:+e.end,title:e.summary||'(ohne Titel)',cal:e.cal,allDay:e.allDay}));
 EVD.set(k,v);if(EVD.size>150)EVD.delete(EVD.keys().next().value);return v}
function eventsBetween(a,b){const out=[],seen=new Set();for(let d=dayStart(a);d<b;d=nextDay(d))for(const e of eventsOn(d)){const id=e.s+'|'+e.cal+'|'+e.title;
 if(e.e>a&&e.s<b&&!seen.has(id)){seen.add(id);out.push(e)}}return out.sort((x,y)=>x.s-y.s||(y.allDay?1:0)-(x.allDay?1:0))}
const evCol=(P,e)=>P[(CALS[e.cal]||{c:'blue'}).c];
if(!DEMO){CALS.length=0;NOCAL=true;
 if(window.chrome&&chrome.webview){chrome.webview.addEventListener('message',e=>{try{const o=JSON.parse(e.data);if(o&&o.type=='calendar')setCalendars(o.calendars)}catch(err){}});chrome.webview.postMessage('mocha:calendar')}}
"""

RUNNER = r"""
// ---------- runner ----------
const D=DESIGNS[0],PM=PAL.mocha,cv=document.getElementById('c'),ctx=cv.getContext('2d');cv.width=W;cv.height=H;
function fit(){const v=(location.hash.match(/view=([\d.,]+)/)||[])[1],r=v?v.split(',').map(Number):[0,0,W,H];
 const s=Math.min(innerWidth/r[2],innerHeight/r[3]);cv.style.width=W*s+'px';cv.style.height=H*s+'px';
 cv.style.left=(innerWidth-r[2]*s)/2-r[0]*s+'px';cv.style.top=(innerHeight-r[3]*s)/2-r[1]*s+'px'}
addEventListener('resize',fit);addEventListener('hashchange',fit);fit();
// per-wallpaper state; cached layers are rebuilt after the app suspended the WebView (Chromium may drop their pixels)
const st={};
function resetLayers(){for(const k of Object.keys(st))if(k!='cells')delete st[k];if(typeof flapSprites=='object')for(const k in flapSprites)delete flapSprites[k]}
cv.addEventListener('contextrestored',resetLayers);document.addEventListener('visibilitychange',()=>{if(!document.hidden)resetLayers()});
let last=-1e9;
function frame(ts){requestAnimationFrame(frame);if(ts-last<1000/D.fps-4)return;last=ts;
 ctx.setTransform(1,0,0,1,0,0);ctx.save();try{D.draw(ctx,nowMs(),PM,st,ts/1000)}catch(err){console.error(err)}
 ctx.restore();ctx.globalAlpha=1;ctx.filter='none';ctx.shadowBlur=0;ctx.globalCompositeOperation='source-over'}
requestAnimationFrame(frame);
"""


def build(name):
    head, title = WALLS[name]
    keep = (DRAFT / 'keep.js').read_text(encoding='utf-8')
    design = section(keep, head)
    idea = re.search(r"idea:'([^']*)'", design).group(1)
    shows = re.search(r"shows:'([^']*)'", design).group(1)
    js = '\n'.join([core_js(), ical_js(), RUNTIME, section(keep, 'Hilfen für Runde 3'), design, RUNNER])
    html = ('<!doctype html>\n<html lang="de"><head><meta charset="utf-8"><title>' + title + '</title>\n'
            '<style>html,body{margin:0;height:100%;background:#11111b;overflow:hidden}canvas{position:fixed;display:block}</style>\n'
            '</head><body><canvas id="c"></canvas>\n<script>\n'
            '// ' + title + ' – built by tools/desk/build.py from wallpapers/_entwuerfe/desktop (edit there, then rebuild).\n'
            '// ' + idea + '\n// Zeigt: ' + shows + '\n'
            '// Termine: Tray > Calendars… (geheime iCal-Adressen). Test: ?t=2026-12-08T09:40 oder ?speed=600 ; ?loc=48.16,10.80 ; ?demo=1 ; #view=x,y,w,h\n'
            + js + '</script></body></html>\n')
    d = OUT / ('mocha-' + name)
    d.mkdir(parents=True, exist_ok=True)
    (d / 'index.html').write_text(html, encoding='utf-8', newline='\n')
    pj = d / 'project.json'
    if not pj.exists():
        pj.write_text(json.dumps({'file': 'index.html', 'preview': 'preview.jpg', 'title': title, 'type': 'web'}, indent=2) + '\n', encoding='utf-8', newline='\n')
    print('wrote', d / 'index.html')


for n in sys.argv[1:] or WALLS:
    build(n)
