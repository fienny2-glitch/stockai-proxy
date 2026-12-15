const ALLOW='https://fienny2-glitch.github.io';
const PROMPT='Du bist ein vorsichtiger Analyst für Chart-Screenshots (TradingView, MetaTrader). Analysiere NUR, was im Bild sichtbar ist. Wenn das Bild unscharf ist, Kerzen oder Preise nicht lesbar sind oder Infos fehlen, setze qualitaet auf "schlecht" und signal auf "WAIT". Antworte nur mit einem JSON-Objekt und sonst nichts, mit diesen Feldern: trend ("Aufwärts","Abwärts" oder "Seitwärts"), signal ("BUY","SELL" oder "WAIT"; WAIT wenn unklar), grund (maximal 2 kurze, einfache deutsche Sätze), risiko ("Niedrig","Mittel" oder "Hoch"), unterstuetzung (Preis als Text oder "nicht erkennbar"), widerstand (Preis als Text oder "nicht erkennbar"), qualitaet ("gut","mittel" oder "schlecht").';
const MODELS=['openai/gpt-oss-120b','openai/gpt-oss-20b','qwen/qwen3.6-27b'];
const ROLES=['Trend-Analyst (sucht Chancen)','Risiko-Manager (skeptisch)','Kontra-Analyst (spielt Advocatus Diaboli)'];
const BASE='Du analysierst Kursdaten. Frage: Steigt der Kurs in den nächsten Kerzen eher (BUY) oder fällt er eher (SELL)? WAIT nur, wenn wirklich nichts erkennbar ist. Antworte nur als JSON: {"vote":"BUY oder SELL oder WAIT","reason":"ein kurzer deutscher Satz"}. Das ist nur eine Einschätzung, keine Garantie.';
const hits=new Map();
const J=(o,s,c)=>new Response(JSON.stringify(o),{status:s,headers:{...c,'Content-Type':'application/json'}});
async function ask(env,model,sys,user){
 const body={model,temperature:0.4,max_tokens:1500,messages:[{role:'system',content:sys},{role:'user',content:user}]};
 if(model.startsWith('openai/'))body.reasoning_effort='low';
 const r=await fetch('https://api.groq.com/openai/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+String(env.GROQ_KEY||'').trim()},body:JSON.stringify(body)});
 const d=await r.json();if(!r.ok)throw Error((d.error&&d.error.message)||'KI-Fehler');
 const t=String(d.choices[0].message.content||'').replace(/<think>[\s\S]*?<\/think>/g,'');
 const m=t.match(/\{[\s\S]*\}/);if(!m)throw Error('unlesbar');
 const o=JSON.parse(m[0]),v=String(o.vote||'').toUpperCase();
 return{vote:['BUY','SELL','WAIT'].includes(v)?v:'WAIT',reason:String(o.reason||'').slice(0,240)};
}
const str=x=>String(x==null?'':x).replace(/\s+/g,' ').slice(0,40);
async function vision(env,img){
 const r=await fetch('https://api.groq.com/openai/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+String(env.GROQ_KEY||'').trim()},
  body:JSON.stringify({model:env.GROQ_MODEL||'qwen/qwen3.8-27b',temperature:0.2,max_tokens:2000,messages:[{role:'user',content:[{type:'text',text:PROMPT},{type:'image_url',image_url:{url:'data:image/jpeg;base64,'+img}}]}]})});
 const d=await r.json();if(!r.ok)throw Error('Bild-KI: '+((d.error&&d.error.message)||('Fehler '+r.status)));
 const t=String(d.choices[0].message.content||'').replace(/<think>[\s\S]*?<\/think>/g,''),m=t.match(/\{[\s\S]*\}/);
 if(!m)throw Error('Bild-KI-Antwort unlesbar');return JSON.parse(m[0]);
}
async function debate(env,facts){
 const models=(env.DEBATE_MODELS?String(env.DEBATE_MODELS).split(','):MODELS).slice(0,3);
 const r1=(await Promise.all(models.map((m,i)=>ask(env,m,BASE+' Deine Rolle: '+ROLES[i]+'.',facts).then(x=>({...x,model:m,role:ROLES[i]}),()=>null)))).filter(Boolean);
 if(!r1.length)return null;
 const sum=r1.map(x=>x.role+': '+x.vote+' - '+x.reason).join('\n');
 const r2=await Promise.all(r1.map(x=>ask(env,x.model,BASE+' Deine Rolle: '+x.role+'. Du siehst jetzt die Meinungen aller. Prüfe die Argumente und entscheide neu. Du darfst bei deiner Meinung bleiben.',facts+'\nMeinungen aus Runde 1:\n'+sum).then(y=>({...y,model:x.model,role:x.role,first:x.vote}),()=>({...x,first:x.vote}))));
 const c={BUY:0,SELL:0,WAIT:0};r2.forEach(x=>c[x.vote]++);
 const final=(c.BUY>c.SELL&&c.BUY>=c.WAIT)?'BUY':(c.SELL>c.BUY&&c.SELL>=c.WAIT)?'SELL':'WAIT';
 return{final,counts:c,r2};
}
export default{async fetch(req,env){
 const cors={'Access-Control-Allow-Origin':ALLOW,'Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Methods':'GET,POST,OPTIONS','Vary':'Origin'};
 if(req.method==='OPTIONS')return new Response(null,{headers:cors});
 if(req.headers.get('Origin')!==ALLOW)return J({error:'Nicht erlaubt.'},403,cors);
 const u=new URL(req.url);
 const k=(req.headers.get('CF-Connecting-IP')||'x')+Math.floor(Date.now()/60000);
 const n=(hits.get(k)||0)+(u.pathname==='/debate'?5:u.pathname==='/aidebate'?8:1);hits.set(k,n);if(hits.size>5000)hits.clear();
 if(n>20)return J({error:'Zu viele Anfragen. Bitte kurz warten.'},429,cors);
 try{
  if(u.pathname==='/td'){
   const q=new URLSearchParams(u.searchParams),ep=q.get('e');q.delete('e');q.delete('apikey');
   if(!['time_series','symbol_search'].includes(ep))return J({error:'Ungültig.'},400,cors);
   const ck=new Request('https://cache.local/'+ep+'?'+q);let r=await caches.default.match(ck);
   if(!r){const f=await fetch('https://api.twelvedata.com/'+ep+'?'+q+'&apikey='+String(env.TD_KEY||'').trim());
    r=new Response(await f.text(),{status:f.status,headers:{'Content-Type':'application/json','Cache-Control':'max-age=45'}});
    if(f.ok)await caches.default.put(ck,r.clone())}
   return new Response(r.body,{status:r.status,headers:{...cors,'Content-Type':'application/json'}})}
  if(u.pathname==='/ai'&&req.method==='POST'){
   const b=await req.json(),img=String(b.image||'');
   if(img.length<1000||img.length>2500000)return J({error:'Bild ungültig oder zu groß.'},400,cors);
   const r=await fetch('https://api.groq.com/openai/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+String(env.GROQ_KEY||'').trim()},
    body:JSON.stringify({model:env.GROQ_MODEL||'qwen/qwen3.8-27b',temperature:0.2,max_tokens:2000,messages:[{role:'user',content:[{type:'text',text:PROMPT},{type:'image_url',image_url:{url:'data:image/jpeg;base64,'+img}}]}]})});
   const d=await r.json();
   if(!r.ok)return J({error:(d.error&&d.error.message)||'KI-Fehler'},502,cors);
   return J({text:d.choices[0].message.content},200,cors)}
  if(u.pathname==='/debate'&&req.method==='POST'){
   const b=await req.json(),num=x=>Number(x)||0;
   const facts='Markt: '+str(b.sym)+', Zeitrahmen '+str(b.tf)+'. Kurs '+num(b.last)+'. Trend '+str(b.trend)+'. RSI '+num(b.rsi)+'. MACD '+str(b.macd)+'. Schwankung '+num(b.vola)+' %. Unterstützung '+num(b.sup)+', Widerstand '+num(b.res)+'. Beste Regel der App: '+str(b.rule)+', Haltedauer '+num(b.H)+' Kerzen, Trefferquote auf ungesehenen Daten: '+(b.te==null?'unbekannt':num(b.te)+' %')+'. Signal der App-Regel: '+str(b.sig)+'.';
   const d=await debate(env,facts);
   return d?J(d,200,cors):J({error:'Keine KI erreichbar. Bitte später noch einmal versuchen.'},502,cors)}
  if(u.pathname==='/aidebate'&&req.method==='POST'){
   const b=await req.json();let a=(b.a&&typeof b.a==='object')?b.a:null;
   if(!a){const img=String(b.image||'');
    if(img.length<1000||img.length>2500000)return J({error:'Bild ungültig oder zu groß.'},400,cors);
    a=await vision(env,img)}
   a={trend:str(a.trend),signal:str(a.signal),grund:String(a.grund||'').replace(/\s+/g,' ').slice(0,240),risiko:str(a.risiko),unterstuetzung:str(a.unterstuetzung),widerstand:str(a.widerstand),qualitaet:str(a.qualitaet)};
   if(a.qualitaet==='schlecht')return J({a,final:'WAIT',counts:{BUY:0,SELL:0,WAIT:1},r2:[],note:'Das Bild ist zu unklar für eine Diskussion.'},200,cors);
   const facts='Analyse eines Chart-Screenshots, nur aus dem Bild gelesen. Trend: '+str(a.trend)+'. Unterstützung: '+str(a.unterstuetzung)+'. Widerstand: '+str(a.widerstand)+'. Risiko: '+str(a.risiko)+'. Bildqualität: '+str(a.qualitaet)+'. Einschätzung der Bild-KI: '+str(a.signal)+' - '+String(a.grund||'').replace(/\s+/g,' ').slice(0,240)+'.';
   const d=await debate(env,facts);
   return d?J({a,...d},200,cors):J({error:'Keine KI erreichbar. Bitte später noch einmal versuchen.'},502,cors)}
 }catch(e){return J({error:'Serverfehler: '+String(e&&e.message||e).slice(0,160)},500,cors)}
 return J({error:'Nicht gefunden.'},404,cors)}};
