import * as cache from './cache.js';
import {glossary, extractLearnedTerms} from './terms.js';
import {localProvider,perform,recordHit,localMessage} from './services.js';

const pending=new Map();
function share(key,work){
  if(!pending.has(key)){
    pending.set(key,work().finally(()=>pending.delete(key)));
  }
  return pending.get(key);
}
function providers(env,ai,manual=false){
  if(env.localOnly)return [];
  return env.settings.providers.filter(p=>p.enabled && (p.auto||manual) && (p.type==='openai')===ai);
}
function chunks(text) {
  const parts=[];
  while(text.length>1800){
    let pos=Math.max(...['. ','\n','? ','! '].map(c=>text.lastIndexOf(c,1750)));
    if(pos<700)pos=text.lastIndexOf(' ',1750);
    if(pos<700)pos=1750;
    parts.push(text.slice(0,pos+1).trim());
    text=text.slice(pos+1).trim();
  }
  if(text)parts.push(text);
  return parts;
}
export async function translate(m,env) {
  const text=String(m.text||'').trim();
  if(!text || text.length>64000)throw Error('请选择 1 到 64000 个字符');
  const s=env.settings, phase=m.phase||'quick',explain=phase==='explain', force=!!m.force;
  const terms=glossary(text,s.terms);
  if(!explain && !force && terms.exact){
    return {text:terms.exact,quality:'manual',refine:false};
  }
  const academic=s.mode==='academic'|| (s.mode==='smart' && !!m.academic);
  const ai=providers(env,true,force||explain);
  const quick=providers(env,false,force);
  if(s.local)quick.unshift(localProvider);
  const matches=terms.match;
  const docPairs=m.docTerms && typeof m.docTerms==='object' ? Object.entries(m.docTerms)
    .filter(([k,v])=>typeof k==='string'&&typeof v==='string'&&k.length>=3&&k.length<=60&&v.length>=2&&v.length<=30&&!matches.some(x=>x.k.toLowerCase()===k.toLowerCase())&&text.toLowerCase().includes(k.toLowerCase()))
    .slice(0,25).map(([k,v])=>({k,v,manual:false})) : [];
  const promptMatches=matches.concat(docPairs).slice(0,35);
  const formulas=m.formulas && typeof m.formulas==='object'?Object.fromEntries(
    Object.entries(m.formulas).filter(([k,v])=>/^LUME9\d{3}$/.test(k)&&typeof v==='string'&&v.trim()&&v.length<=240).slice(0,40)
  ):undefined;
  const formulaList=formulas?Object.entries(formulas):[];
  const shouldRefine=s.mode!=='fast' && !!ai.length && (academic || matches.length>0 || text.length>=280 || /\b(algorithm|computational|training|framework|protocol|parameter|experiment|hypothesis|equation|theorem|proof|statistical)\b/i.test(text));
  const priority=Math.max(0,Math.min(3,Number(m.priority)||0))+(env.background?2:0);
  const context=String(m.context||'').slice(-520);
  const ctxKey=explain?context:(academic&&text.length<80?context:'');
  const key=await cache.hash(JSON.stringify([4,explain,academic,text,ctxKey,matches.map(x=>[x.k,x.v,x.manual]),formulaList]));
  if(!force && !env.privateMode && s.cacheMB){
    const old=await cache.lookup(key).catch(()=>null);
    if(old && (phase==='quick'||old.quality==='ai')){
      recordHit();
      const learned=old.quality==='ai'&&!explain?extractLearnedTerms(text,old.text,s.terms):[];
      return {...old,refine:old.quality==='quick'&&shouldRefine,...(learned.length?{learned}:{})};
    }
  }
  const get=async useAI=>{
    const list=useAI?ai:quick;
    if(!list.length)throw Error(useAI?'请配置并启用支持对话的模型':'请准备英译中语言包或启用翻译服务');
    const job=JSON.stringify([key,env.tabId,env.revision,useAI,force,env.privateMode]);
    return share(job,async()=>{
      let previous=context;
      const answers=[];
      for(const part of chunks(text)){
        const item=await perform(list,{text:part,priority,explain,academic,context:previous,matches:promptMatches,formulas:formulaList.length?formulas:undefined,stale:env.stale});
        if(env.stale())throw Error('已取消');
        answers.push(item.text);
        previous=part.slice(-400);
      }
      const joined=answers.join('\n');
      const learned=useAI&&!explain?extractLearnedTerms(text,joined,s.terms):[];
      const out={text:joined,quality:useAI?'ai':'quick',refine:!useAI && shouldRefine,...(learned.length?{learned}:{})};
      if(!env.privateMode && !env.stale())await cache.persist(key,env.site,{text:out.text,quality:out.quality},s.cacheMB)?.catch(()=>{});
      return out;
    });
  };
  if(explain)return get(true);
  if(phase==='refine'){
    if(force && !ai.length && quick.length)return get(false);
    return get(true);
  }
  if(!quick.length)return get(true);
  if(!ai.length)return get(false);
  // No blocking on an unhealthy primary, even for an ordinary web page.
  const first=get(false);
  let timer;
  try{
    const event=await Promise.race([first.then(result=>({result}),err=>({err})),new Promise(r=>{timer=setTimeout(()=>r({}),1300)})]);
    if(event.result)return event.result;
    if(event.err)return get(true);
    return await Promise.any([first,get(true)]).catch(e=>{throw e.errors.at(-1)});
  } finally{clearTimeout(timer)}
}
function assertSafeImageUrl(u,env){
  const same=u.hostname===env.site;
  if(!/^https?:$/.test(u.protocol)||u.username||u.password||(!same&&(!u.hostname.includes('.')||/^(?:\d+\.|localhost|.*\.local$)/i.test(u.hostname)))||(env.localOnly&&!same))throw Error('无法读取此图片地址');
  return same;
}
async function imageURL(m,env){
  if(m.dataUrl)return m.dataUrl;
  const u=new URL(m.src);
  const same=assertSafeImageUrl(u,env);
  const r=await fetch(u.href,{credentials:same&&!env.privateMode?'include':'omit',referrerPolicy:'no-referrer',redirect:'follow',signal:AbortSignal.timeout(9000)});
  if(r.url)assertSafeImageUrl(new URL(r.url),env);
  if(!r.ok||!/^image\/(?:jpeg|jpg|png|webp|bmp|gif)\b/i.test(r.headers.get('Content-Type'))||Number(r.headers.get('Content-Length'))>12e6)throw Error('无法读取图片，请使用可访问的普通网页图片');
  const bytes=new Uint8Array(await r.arrayBuffer());
  if(bytes.length>12e6)throw Error('图片过大');
  let value='';
  for(let i=0;i<bytes.length;i+=8192)value+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return 'data:'+r.headers.get('Content-Type').split(';')[0]+';base64,'+btoa(value);
}
export async function recognize(m,env) {
  const dataUrl=await imageURL(m,env);
  if(dataUrl.length>20e6 || !/^data:image\/(?:jpeg|jpg|png|webp|bmp|gif);base64,/i.test(dataUrl))throw Error('图片格式或大小不支持');
  if(m.type!=='vision'){
    try{
      const out=await localMessage('ocr',{dataUrl});
      if(out?.text?.trim())return out;
    }catch(e){if(!env.settings.vision)throw e}
  }
  const list=providers(env,true).filter(p=>p.vision);
  if(!list.length||!env.settings.vision)throw Error('没有可用的视觉服务，请检查图片授权与模型设置');
  return perform(list,{image:dataUrl,priority:0,stale:env.stale});
}
