const ALLOW='https://fienny2-glitch.github.io';
const PROMPT='Du bist ein vorsichtiger Analyst für Chart-Screenshots (TradingView, MetaTrader). Analysiere NUR, was im Bild sichtbar ist. Wenn das Bild unscharf ist, Kerzen oder Preise nicht lesbar sind oder Infos fehlen, setze qualitaet auf "schlecht" und signal auf "WAIT". Antworte nur mit einem JSON-Objekt und sonst nichts, mit diesen Feldern: trend ("Aufwärts","Abwärts" oder "Seitwärts"), signal ("BUY","SELL" oder "WAIT"; WAIT wenn unklar), grund (maximal 2 kurze, einfache deutsche Sätze), risiko ("Niedrig","Mittel" oder "Hoch"), unterstuetzung (Preis als Text oder "nicht erkennbar"), widerstand (Preis als Text oder "nicht erkennbar"), qualitaet ("gut","mittel" oder "schlecht").';
const hits=new Map();
const J=(o,s,c)=>new Response(JSON.stringify(o),{status:s,headers:{...c,'Content-Type':'application/json'}});
export default{async fetch(req,env){
 const cors={'Access-Control-Allow-Origin':ALLOW,'Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Methods':'GET,POST,OPTIONS','Vary':'Origin'};
 if(req.method==='OPTIONS')return new Response(null,{headers:cors});
 if(req.headers.get('Origin')!==ALLOW)return J({error:'Nicht erlaubt.'},403,cors);
 const k=(req.headers.get('CF-Connecting-IP')||'x')+Math.floor(Date.now()/60000);
 const n=(hits.get(k)||0)+1;hits.set(k,n);if(hits.size>5000)hits.clear();
 if(n>20)return J({error:'Zu viele Anfragen. Bitte kurz warten.'},429,cors);
 const u=new URL(req.url);
 try{
  if(u.pathname==='/td'){
   const q=new URLSearchParams(u.searchParams),ep=q.get('e');q.delete('e');q.delete('apikey');
   if(!['time_series','symbol_search'].includes(ep))return J({error:'Ungültig.'},400,cors);
   const ck=new Request('https://cache.local/'+ep+'?'+q);let r=await caches.default.match(ck);
   if(!r){const f=await fetch('https://api.twelvedata.com/'+ep+'?'+q+'&apikey='+env.TD_KEY);
    r=new Response(await f.text(),{status:f.status,headers:{'Content-Type':'application/json','Cache-Control':'max-age=45'}});
    if(f.ok)await caches.default.put(ck,r.clone())}
   return new Response(r.body,{status:r.status,headers:{...cors,'Content-Type':'application/json'}})}
  if(u.pathname==='/ai'&&req.method==='POST'){
   const b=await req.json(),img=String(b.image||'');
   if(img.length<1000||img.length>2500000)return J({error:'Bild ungültig oder zu groß.'},400,cors);
   const r=await fetch('https://api.groq.com/openai/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+env.GROQ_KEY},
    body:JSON.stringify({model:env.GROQ_MODEL||'qwen/qwen3.8-27b',temperature:0.2,max_tokens:2000,messages:[{role:'user',content:[{type:'text',text:PROMPT},{type:'image_url',image_url:{url:'data:image/jpeg;base64,'+img}}]}]})});
   const d=await r.json();
   if(!r.ok)return J({error:(d.error&&d.error.message)||'KI-Fehler'},502,cors);
   return J({text:d.choices[0].message.content},200,cors)}
 }catch(e){return J({error:'Serverfehler.'},500,cors)}
 return J({error:'Nicht gefunden.'},404,cors)}};
