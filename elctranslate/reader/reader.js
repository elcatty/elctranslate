import * as PDF from './pdfjs/pdf.min.mjs';
import {reflow, fromOCR, canJoinParagraphs, joinParagraphText} from './layout.js';
import {exportDocument, download} from './export.js';

const $ = id => document.getElementById(id);
const url = p => new URL('./pdfjs/'+p, import.meta.url).href;
PDF.GlobalWorkerOptions.workerSrc = url('pdf.worker.min.mjs');
const mime = globalThis.browser?.mimeHandler ?? globalThis.chrome?.mimeHandler;
const paths = {
  toc:'M3 5h2M3 12h2M3 19h2M9 5h12M9 12h12M9 19h12',
  left:'M15 6l-6 6 6 6',right:'M9 6l6 6-6 6',
  minus:'M5 12h14',plus:'M5 12h14M12 5v14',x:'M6 6l12 12M6 18L18 6',
  search:'M18 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M16 15l5 6',
  folder:'M3 18V5q0-1 1-1h5l3 3h7q1 0 1 1v3M3 18l2-7h17l-2 8H4q-1 0-1-1',
  side:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2M14 4v16',
  settings:'M3 6h8m4 0h6M3 12h3m4 0h11M3 18h11m4 0h3M15 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M10 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M18 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  save:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  retry:'M3 4v6h6M4 9a8 8 0 1 1 0 6',
  copy:'M9 9h11v12H9zM5 15H3V3h12v2',
  print:'M6 9V3h12v6M6 17H3V9h18v8h-3M6 14h12v7H6z',
  file:'M5 3h9l5 5v13H5zM14 3v5h5M9 12h6M9 16h4'
};
function icon(button,key) {
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');
  const path=document.createElementNS(svg.namespaceURI,'path');
  path.setAttribute('d',paths[key]); svg.append(path); button.prepend(svg);
  if(button.title)button.setAttribute('aria-label',button.title);
}
document.querySelectorAll('[data-icon]').forEach(b=>icon(b,b.dataset.icon));
function node(tag,cls='',text=''){
  const elem=document.createElement(tag);
  elem.className=cls; elem.textContent=text;return elem;
}
function button(text,fn,title='',key='') {
  const b=node('button','',text); b.title=title;
  if(key) icon(b,key);
  b.onclick=fn;return b;
}
let book, state, originalUrl='file:///', active=1, zoom=1, raw=false, pages=[], stream;
let epoch=0, sequence=0, pending=0, refining=0, parsing=0, termRE, timer, saved, searchTimer, statusTimer;
const docTerms=new Map();
function recordDocTerms(learned){
  for(const [en,zh] of learned||[]){
    if(!en||!zh||docTerms.size>=80)continue;
    const k=en.toLowerCase();
    if(!termMap.has(k)&&!docTerms.has(k))docTerms.set(k,{k:en,v:zh});
  }
}
function pickDocTerms(text){
  if(!docTerms.size)return;
  const lower=text.toLowerCase(),out={};let n=0;
  for(const [k,{k:orig,v}] of docTerms){
    if(lower.includes(k)){out[orig]=v;if(++n>=25)break;}
  }
  return n?out:undefined;
}
const scroll=$('scroll');
const send=async(type,body={})=>{
  const res=await chrome.runtime.sendMessage({type,url:originalUrl,...body});
  if(!res || res.error) throw new Error(res?.error || '翻译服务暂不可用');
  return res;
};
function notice(s){$('toast').textContent=s;$('toast').hidden=false; clearTimeout(timer);timer=setTimeout(()=>$('toast').hidden=true,3600)}
function action(fn){return (...args)=>Promise.resolve().then(()=>fn(...args)).catch(e=>notice(e.message))}
const near=p=>Math.abs(active-p.n)<3;
const rank=p=>p.n===active?0:near(p)?1:2;
function ranked(){
  // Newly visible pages always precede old background jobs.
  const around=[active,active+1,active+2,active-1,active-2].map(n=>pages[n-1]).filter(Boolean);
  return [...around,...pages.filter(p=>!near(p))];
}
function anchor(fn) {
  // If a translation above the user's gaze changes height, preserve the
  // current paragraph rather than just the top of its source page.
  const box=scroll.getBoundingClientRect();
  const page=pages[active-1]?.el;
  const focus=document.elementFromPoint(box.left+box.width*.5,box.top+box.height*.44);
  const point=page?.getBoundingClientRect().top>=box.top-8?page:focus?.closest('.pair')||page;
  const prev=point?.getBoundingClientRect().top;
  fn();
  if(point?.isConnected)scroll.scrollTop+=point.getBoundingClientRect().top-prev;
}
function jump(n,close=true) {
  if(!book)return;
  n=Math.min(pages.length,Math.max(1,Number.parseInt(n,10)||active));
  if(close&&innerWidth<=845)$('sidebar').hidden=true;
  active=n; pages[n-1].el.scrollIntoView({block:'start'}); updatePosition();
}
function original(on){
  raw=on;
  $('bi').setAttribute('aria-pressed',String(!on));
  $('raw').setAttribute('aria-pressed',String(on));
  $('book').classList.toggle('raw',on);
  if(book)jump(active,false);
}
function resize(z){
  zoom=Math.min(2,Math.max(.7,Math.round(z*10)/10));
  anchor(()=>document.body.style.setProperty('--zoom',zoom));
  $('zoom').textContent=Math.round(zoom*100)+'%';
}
async function snapshot(p,width=1450) {
  const page=await p.doc.getPage(p.n);
  const vp=page.getViewport({scale:1});
  const scale=Math.min(width/vp.width,Math.sqrt(5500000/vp.width/vp.height),6000/vp.height);
  const viewport=page.getViewport({scale});
  const c=document.createElement('canvas'); c.width=Math.ceil(viewport.width);c.height=Math.ceil(viewport.height);
  await page.render({canvas:c,canvasContext:c.getContext('2d',{alpha:false}),viewport,annotationMode:PDF.AnnotationMode.DISABLE}).promise;
  const src=c.toDataURL('image/jpeg',.89);c.width=c.height=1;return src;
}
function preview(p){
  const show=raw||p.expanded;
  p.img.hidden=!show;
  p.toggle.textContent=p.expanded?'收起原页':'查看原页';
  if(!show||!near(p)){p.img.removeAttribute('src');return}
  if(p.img.hasAttribute('src')||p.drawing)return;
  p.drawing=true;
  snapshot(p,1720).then(src=>{if(near(p)&&(raw||p.expanded))p.img.src=src})
    .catch(()=>{p.note.textContent='原页渲染失败，请使用 Edge 原生阅读器查看。'})
    .finally(()=>{p.drawing=false});
}
function makePage(n){
  const el=node('section'),head=node('div','page-top'),number=node('b','', '第 '+n+' 页'),
    img=node('img','source'),note=node('p','note','正在读取页面…'),container=node('div','pairs');
  const p={n,el,doc:book,head,img,number,note,container,items:[]};
  img.alt='原文第 '+n+' 页';img.hidden=true;
  p.toggle=button('查看原页',()=>{p.expanded=!p.expanded;preview(p)});
  p.recognize=button('识别此页',()=>scan(p,true),'用本地 OCR 提取文字。已授权时可使用视觉模型');
  head.append(number,p.toggle,p.recognize);
  el.append(head,img,note,container);$('book').append(el);return p;
}
function stitchAdjacentPages(p) {
  const plain = pg => pg?.parsed && !pg.complex && !pg.failed && !pg.ocr && pg.items.length;
  if (!plain(p)) return;
  const prev = pages[p.n - 2];
  if (!p.stitchedPrev && plain(prev) && canJoinParagraphs(prev.items.at(-1), p.items[0])) {
    const head = p.items.shift(), tail = prev.items.at(-1);
    tail.text = joinParagraphText(tail.text, head.text);
    tail.endGap = head.endGap;
    tail.attempted = false; tail.answer = ''; tail.quality = ''; tail.wantsAI = false; tail.version = 0;
    p.stitchedPrev = true;
    if (prev.el.classList.contains('parsed')) anchor(() => render(prev));
  }
  const next = pages[p.n];
  if (plain(next) && !next.stitchedPrev && canJoinParagraphs(p.items.at(-1), next.items[0])) {
    const head = next.items.shift(), tail = p.items.at(-1);
    tail.text = joinParagraphText(tail.text, head.text);
    tail.endGap = head.endGap;
    tail.attempted = false; tail.answer = ''; tail.quality = ''; tail.wantsAI = false; tail.version = 0;
    next.stitchedPrev = true;
    if (next.el.classList.contains('parsed')) anchor(() => render(next));
  }
}
async function parse(p) {
  p.parsing=true;
  try {
    const page=await p.doc.getPage(p.n);
    const vp=page.getViewport({scale:1});
    p.img.style.aspectRatio=vp.width+' / '+vp.height;
    const result=reflow(await page.getTextContent(),vp);
    if(p.doc!==book)return;
    Object.assign(p,result);
    p.number.textContent='第 '+p.n+' 页'+(p.dual?' · 双栏':'');
    p.visual=p.complex||p.items.some(i=>i.math||i.code||/^(?:Figure|Fig\.|Table|Algorithm)\s/i.test(i.text));
    if(!p.visual) {
      const list=await page.getOperatorList();
      p.visual=list.fnArray.some(op=>[PDF.OPS.paintImageXObject,PDF.OPS.paintInlineImageXObject,PDF.OPS.paintImageMaskXObject].includes(op));
    }
    page.cleanup();
  } catch(e) {p.visual=p.complex=true;p.failed=true}
  finally {
    p.parsed=true;p.parsing=false;
    if(p.doc===book) {
      p.expanded=p.visual;p.el.classList.add('parsed');stitchAdjacentPages(p);anchor(()=>{render(p);preview(p)});
      if((p.complex||p.visual)&&state.enabled&&((p.complex&&canSee())||state.settings.ocr)) scan(p,false);
      scheduleStatus();if($('query').value) queueSearch();
    }
  }
}
function canSee(){
  return !state.localOnly&&state.settings.vision&&state.settings.providers.some(v=>v.enabled&&v.auto&&v.vision);
}
let ocrQueue=Promise.resolve();
function scan(p,manual){
  if(!p.parsed||p.scanning)return;
  p.scanning=true;p.recognize.disabled=true;p.recognize.textContent='识别中…';
  ocrQueue=ocrQueue.then(async()=>{
    if(p.doc!==book || !state.enabled) return;
    const dataUrl=await snapshot(p,1900);
    if(p.doc!==book||!state.enabled)return;
    let text='',usedVision=false;
    if(canSee()) {
      try{text=(await send('vision',{dataUrl})).text.trim();usedVision=!!text}catch{}
    }
    if(!text && (manual||state.settings.ocr)) {
      text=await (await import('../ocr/index.js')).recognize(dataUrl);
    }
    if(!text)throw new Error('没有识别到可读文字，已保留原页。');
    if(p.doc!==book||!state.enabled)return;
    const found=fromOCR(text);
    if(!found.length)return;
    if((!p.complex||(!usedVision&&p.items.length))&&p.items.length) {
      const known=p.items.map(i=>i.text).join(' ').replace(/\W/g,'').toLowerCase();
      const words=found.filter(i=>{
        const norm=i.text.replace(/\W/g,'').toLowerCase();if(!norm||known.includes(norm))return false;
        const all=i.text.toLowerCase().match(/[a-z]+/g)||[];
        return all.filter(w=>!known.includes(w)).length>=Math.max(1,all.length*.22);
      });
      if(words.length)p.items.push(...words);
    } else p.items=found;
    p.ocr=usedVision?'视觉模型':'本机 OCR';
    p.expanded=true;p.visual=true;p.failed=false;
    anchor(()=>{render(p);preview(p)});pump();scheduleStatus();
  }).catch(e=>{if(manual||near(p))notice(e.message)}).finally(()=>{
    p.scanning=false;p.recognize.disabled=false;p.recognize.textContent='识别此页';
  });
}
function markTerms(el,text){
  if(!termRE) {el.textContent=text;return}
  let last=0;
  for(const m of text.matchAll(termRE)){
    el.append(text.slice(last,m.index));const t=node('span','term',m[0]);
    t.title=termMap.get(m[0].toLowerCase());el.append(t);last=m.index+m[0].length;
  }
  el.append(text.slice(last));
}
let termMap=new Map();
function applyStyle() {
  const c=state?.settings?.zhColor||'#3a5a78';
  document.documentElement.style.setProperty('--zh-base',c);
  if(!matchMedia('(prefers-color-scheme:dark)').matches)document.documentElement.style.setProperty('--zh',c);
}
function useTerms(){
  termMap=new Map(Object.entries(state.terms||{}).map(([k,v])=>[k.toLowerCase(),v]));
  const keys=Array.from(termMap.keys()).filter(k=>k&&k.length<160).sort((a,b)=>b.length-a.length).slice(0,2500);
  termRE=keys.length?new RegExp('\\b(?:'+keys.map(k=>k.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g,'\\$&')).join('|')+')\\b','gi'):null;
}
function render(p){
  p.note.textContent=p.ocr?'已用'+p.ocr+' 识别，请对照原页核实。':p.failed?'本页文字提取失败。可尝试识别此页。':
    !p.items.length?'未检测到文字。点击“识别此页”尝试本机 OCR。':p.complex?'排版可能复杂，已保留原页。请核对下方文字顺序。':'';
  p.note.hidden=!p.note.textContent;
  p.container.replaceChildren();
  for(const i of p.items){
    const el=node('div','pair'+(i.heading?' heading':'')),en=node('div','en'),zh=node('div','zh');
    en.lang='en'; i.page=p;i.el=el;i.zh=zh;
    i.skip=i.math||i.code||!/[a-z]{2}/i.test(i.text)||/^(?:(?:https?:\/\/|doi:\s*|10\.\d+\/)\S+|[^\s@]+@[^\s@]+\.[^\s@]+)$/i.test(i.text);
    if(i.code)el.classList.add('code');
    markTerms(en,i.text);el.append(en,zh);
    const actions=node('div','inline');
    if(!i.skip)actions.append(button('',()=>manual(i),'重新翻译','retry'));
    actions.append(button('',action(async()=>{await navigator.clipboard.writeText([i.text,i.answer].filter(Boolean).join('\n')); notice('已复制')}),'双语复制','copy'));
    el.append(actions);el.onmouseleave=()=>applyWaiting(i);
    p.container.append(el); paint(i);
  }
}
function paint(i){
  i.zh.textContent=state.enabled?i.answer||'':'';
  delete i.zh.dataset.tip;
  if(state.enabled&&i.error&&!i.answer){i.zh.dataset.tip='暂无译文 · 可重试';i.zh.title=i.error}
  else if(state.enabled&&i.answer&&i.quality==='quick')i.zh.dataset.tip=i.waiting?'初译 · 精翻已就绪':'初译';
  else if(state.enabled&&i.answer&&i.quality==='manual')i.zh.dataset.tip='术语库';
}
function reading(i){
  if(i.el.matches(':hover')||getSelection()?.containsNode(i.el,true))return true;
  const r=i.el.getBoundingClientRect();return r.top<innerHeight*.51&&r.bottom>innerHeight*.32;
}
function applyWaiting(i){
  if(i.waiting&&!reading(i)){i.waiting=false;anchor(()=>paint(i))}
}
function take(i,r,force=false){
  if(!r.text||(!force&&i.quality==='ai'&&r.quality==='quick'))return;
  const defer=!force&&i.answer&&r.quality==='ai'&&reading(i);
  if(defer&&i.answer===r.text){i.quality=r.quality;i.error='';i.waiting=false;paint(i);return}
  i.answer=r.text;i.quality=r.quality;i.error='';i.waiting=!!defer;
  if(!defer)anchor(()=>paint(i));
  else i.zh.dataset.tip='初译 · 精翻已就绪';
}
function translate(i,phase,force=false) {
  const p=i.page;
  const ix=p.items.indexOf(i);
  const context=[p.items[ix-1]?.text.slice(-220),p.items[ix+1]?.text.slice(0,220)].filter(Boolean).join('\n');
  const picked=pickDocTerms(i.text);
  return send('translate',{phase,priority:rank(p),academic:true,text:i.text,context,force,...(picked?{docTerms:picked}:{})});
}
async function manual(i){
  if(!state.enabled)return notice('请先开启翻译。');
  const id=++sequence;i.version=id;i.wantsAI=false;
  try{
    const res=await translate(i,'refine',true).catch(()=>translate(i,'quick',true));
    if(i.version===id&&i.page.doc===book&&state.enabled){take(i,res,true);notice('已重新翻译');scheduleStatus()}
  }catch(e){notice(e.message)}
}
function nextTask(ai=false){
  for(const p of ranked()) {
    const i=p.items.find(i=>i.el&&!i.skip&&!i.busy&&(ai?i.wantsAI:(!i.attempted||i.retry)));
    if(i)return i;
  }
}
async function work(i,ai=false){
  const id=++sequence,run=epoch;
  i.busy=true;i.version=id;i.retry=false;i.attempted=true;i.wantsAI=false;
  const valid=()=>i.version===id&&run===epoch&&i.page.doc===book&&state.enabled;
  try{
    const r=await translate(i,ai?'refine':'quick');
    if(!valid())return;
    if(r.learned?.length)recordDocTerms(r.learned);
    take(i,r);
    i.wantsAI=!ai&&r.refine&&r.quality==='quick'&&state.mode!=='fast';
  }catch(e){
    if(valid()){
      i.error=e.message;paint(i);i.failures=(i.failures||0)+1;
      i.retryAt=Date.now()+Math.min(600000,45000*2**Math.min(4,i.failures-1));
    }
  }finally{
    i.busy=false;
    if(ai)refining--;else pending--;
    scheduleStatus();pump();
  }
}
function pump(){
  if(!book)return;
  while(parsing<2) {
    const p=ranked().find(p=>!p.parsing&&!p.parsed);
    if(!p)break;
    parsing++;
    parse(p).finally(()=>{parsing--;setTimeout(pump,12)});
  }
  if(!state.enabled)return;
  // Slow upgrades never occupy the queue that supplies the first readable text.
  while(pending<(document.hidden?2:4)){
    const i=nextTask();if(!i)break;
    pending++;work(i);
  }
  const poolChannels=Math.max(1,(state.settings?.providers||[]).filter(p=>p.enabled&&p.auto&&!p.backup&&p.type==='openai').reduce((sum,p)=>sum+(Number(p.channels)||1),0));
  const maxRefine=document.hidden?1:(poolChannels>=2?Math.min(12,Math.max(3,poolChannels*2)):3);
  while(refining<maxRefine){
    const i=nextTask(true);if(!i)break;
    refining++;work(i,true);
  }
}
function canRefine(){
  return state.mode!=='fast'&&!state.localOnly&&state.settings.providers.some(p=>p.type==='openai'&&p.auto&&p.enabled);
}
function retry(automatic=false){
  if(!book||!state.enabled)return;
  for(const p of pages)for(const i of p.items) {
    if(i.busy||i.skip||!i.attempted)continue;
    if(automatic ? i.error&&i.retryAt<Date.now() : !i.answer||i.quality==='quick'&&canRefine())i.retry=true;
  }
  pump();
}
function info(){
  let total=0,done=0,refined=0,manual=0,parsed=0;
  for(const p of pages){
    if(p.parsed)parsed++;
    for(const i of p.items)if(!i.skip){
      total++;if(i.answer)done++;
      if(i.answer&&i.quality==='ai')refined++;
      if(i.answer&&i.quality==='manual')manual++;
    }
  }
  return {total,done,refined,manual,parsed,academic:true};
}
function scheduleStatus(){
  if(statusTimer)return;
  statusTimer=setTimeout(()=>{
    statusTimer=0;
    if(!book)return;
    const s=info();
    $('progress').textContent=!state.enabled?'已暂停翻译':s.parsed<pages.length?'已解析 '+s.parsed+' / '+pages.length+' 页':
      '已译 '+s.done+' / '+s.total+' 段 · 精翻 '+s.refined+(s.manual?' · 术语 '+s.manual:'');
    $('mode').textContent=(state.mode==='fast'?'极速模式':state.mode==='academic'?'学术模式':'智能模式 · 学术文献')+(state.localOnly?' · 仅本地':'');
    $('retry').disabled=!state.enabled||!s.total||(canRefine()?s.refined+s.manual:s.done)>=s.total;
    $('assist').querySelector('progress').value=s.done/Math.max(1,s.total);
    send('status',{info:s}).catch(()=>{});
    if($('dialog').open)summary();
    if($('query').value)queueSearch();
  },280);
}

async function tree(doc) {
  const nav=$('outline');nav.replaceChildren();
  const items=await doc.getOutline().catch(()=>null);
  const children=[];
  async function add(arr,level){
    for(const x of arr) {
      if(doc!==book)return;
      let n;
      try{
        const dest=typeof x.dest==='string'?await doc.getDestination(x.dest):x.dest;
        n=Number.isInteger(dest[0])?dest[0]+1:(await doc.getPageIndex(dest[0]))+1;
      }catch{}
      if(n&&n<=pages.length){
        const b=button(x.title,()=>jump(n),'第 '+n+' 页');
        b.dataset.n=n;b.style.paddingLeft=8+Math.min(5,level)*12+'px';children.push(b);
      }
      if(x.items?.length)await add(x.items,level+1);
    }
  }
  if(items)await add(items,0);
  if(doc!==book)return;
  if(!children.length){
    for(const p of pages){
      const b=button('第 '+p.n+' 页',()=>jump(p.n));
      b.dataset.n=p.n;children.push(b);
    }
  }
  nav.replaceChildren(...children);
  nav.querySelector('[data-n="'+active+'"]')?.classList.add('active');
}
function queueSearch(){
  clearTimeout(searchTimer);searchTimer=setTimeout(search,130);
}
function search(){
  const q=$('query').value.trim().toLowerCase();
  $('outline').hidden=!!q;
  $('results').hidden=!q;
  const hits=[];
  for(const p of pages) for(const i of p.items){
    const line=[i.text,i.answer].find(s=>q&&s?.toLowerCase().includes(q));
    i.el?.classList.toggle('match',!!line);
    if(!line)continue;
    const ix=line.toLowerCase().indexOf(q);
    const b=button('第 '+p.n+' 页 · '+line.substring(Math.max(0,ix-12),ix+50),()=>{
      if(raw)original(false);jump(p.n);i.el.scrollIntoView({block:'start'});
    });
    hits.push(b);
  }
  $('results').replaceChildren(...hits);
  $('navTitle').textContent=q?hits.length+' 个匹配段落':'文档目录';
}
function updatePosition(){
  if(!book||!pages.length)return;
  const center=scroll.getBoundingClientRect().top+Math.min(175,scroll.clientHeight*.25);
  let lo=0,hi=pages.length;
  while(lo<hi){
    const mid=(lo+hi)>>1;
    if(pages[mid].el.getBoundingClientRect().bottom<center)lo=mid+1;
    else hi=mid;
  }
  const before=active;
  active=Math.min(lo+1,pages.length);
  if(document.activeElement!==$('jump'))$('jump').value=active;
  $('prev').disabled=active<=1;$('next').disabled=active>=pages.length;
  $('outline').querySelector('.active')?.classList.remove('active');
  $('outline').querySelector('[data-n="'+active+'"]')?.classList.add('active');
  for(const p of new Set([...pages.slice(Math.max(0,before-3),before+2),...pages.slice(Math.max(0,active-3),active+2)])){
    preview(p);
    for(const i of p.items)applyWaiting(i);
  }
  if(!state.privateMode){
    clearTimeout(saved);
    const fingerprint=book.fingerprints[0];
    saved=setTimeout(()=>{
      if(!state.privateMode&&book?.fingerprints[0]===fingerprint)
        chrome.storage.local.set({['pdf:'+fingerprint]:{page:active,updated:Date.now(),site:state.site}});
    },350);
  }
  pump();
}
async function openDocument(bytes,name,origin,isStream=false){
  const id=++epoch;
  originalUrl=origin||'file:///';
  $('hint').textContent='正在读取文档…';
  clearTimeout(saved);
  const previous=book;
  book=null;pages=[];docTerms.clear();
  if(previous)await previous.destroy().catch(()=>{});
  state=await send('state');useTerms();applyStyle();
  if(isStream&&(!state.enabled||state.settings.pdf===false)){
    await native();return;
  }
  // Worker creation is strictly local. Only PDF layout and embedded document data are used.
  const task=PDF.getDocument({
    data:new Uint8Array(bytes), isEvalSupported:false, stopAtErrors:false, useWorkerFetch:true,
    cMapUrl:url('cmaps/'),cMapPacked:true,standardFontDataUrl:url('standard_fonts/'),wasmUrl:url('wasm/'),
    iccUrl:url('iccs/'),maxImageSize:32000000,enableXfa:false
  });
  const doc=await task.promise;
  if(id!==epoch){await doc.destroy();return}
  if(!doc.numPages)throw new Error('空白文档');
  book=doc;
  if(!isStream)stream=null;
  $('native').hidden=!isStream;
  document.title=name.replace(/\.pdf$/i,'')+' · elctranslate';
  $('filename').textContent=name;$('filename').title=name;
  $('count').textContent=' / '+book.numPages;
  $('pick').hidden=true;$('intro').hidden=true;$('workspace').hidden=false;
  document.body.classList.add('ready');
  $('book').replaceChildren();$('query').value='';
  $('sidebar').hidden=innerWidth<=845;
  const key='pdf:'+doc.fingerprints[0];
  const memory=state.privateMode?null:(await chrome.storage.local.get(key))[key];
  active=Math.min(book.numPages,Math.max(1,memory?.page||1));
  pages=Array.from({length:book.numPages},(_,i)=>makePage(i+1));
  $('outline').replaceChildren();
  search();tree(doc);
  original(!state.enabled);scheduleStatus();pump();
}
async function native(){
  try{await mime.abortAndFallbackToNativeHandler()}
  catch{notice('无法自动切换，请保存原始文件并使用其他阅读器打开。')}
}
function failure(e){
  $('intro').hidden=false;$('workspace').hidden=true;document.body.classList.remove('ready');
  $('hint').textContent=e?.name==='PasswordException'?'PDF 受密码保护，请打开已解锁的副本。':'未能读取文件，请检查 PDF 是否完整。';
  $('hint').title=e.message;
  if(stream)native();
}
async function file(f) {
  if(!f)return;
  stream=null;
  try{
    await openDocument(await f.arrayBuffer(),f.name,'file:///');
  } catch(e){failure(e)}
}
async function boot(){
  if(mime){
    try { stream=await mime.getStreamInfo() } catch{}
  }
  if(!stream?.streamUrl)return;
  try{
    const orig=stream.originalUrl;
    let name='文献.pdf';
    try{ name=decodeURIComponent(new URL(orig).pathname.split('/').pop())||name }catch{}
    $('hint').textContent='正在打开 '+name;
    const response=await fetch(stream.streamUrl);
    if(!response.ok)throw new Error('未能读取文档流');
    await openDocument(await response.arrayBuffer(),name,orig,true);
  } catch(e){failure(e)}
}
function summary(){
  const s=info();
  let note=(s.parsed<pages.length?'正在解析第 '+(s.parsed+1)+' 页。':'');
  const unscanned=pages.filter(p=>p.parsed&&!p.items.length).length;
  note+='共 '+pages.length+' 页 · '+s.refined+' 段已精翻，'+(s.manual?s.manual+' 段匹配术语库，':'')+(s.done-s.refined-s.manual)+' 段初译，'+(s.total-s.done)+' 段暂无译文。';
  if(unscanned)note+='有 '+unscanned+' 页未提取到文字，将保留原图。';
  if(pages.some(p=>p.scanning))note+='图片识别仍在进行。';
  if(s.refined+s.manual<s.total)note+='可直接导出当前版本，或稍后重试。';
  $('summary').textContent=note;
  if(!$('dialog').dataset.busy)for(const b of $('formats').children)b.disabled=s.parsed<pages.length;
}
function showExport(){
  if(!book)return;
  summary();$('exportStatus').textContent='';$('dialog').showModal();
}
let abortExport;
async function output(format){
  const dialog=$('dialog');
  const controller=new AbortController();abortExport=controller;
  dialog.dataset.busy='true';
  for(const b of $('formats').children)b.disabled=true;
  try{
    await exportDocument({format,pages,name:$('filename').textContent,retain:$('retain').checked,
      snapshot,signal:controller.signal,progress:text=>$('exportStatus').textContent=text,
      finish:()=>{abortExport=null;dialog.close()}});
  } catch(e){
    if(!controller.signal.aborted)$('exportStatus').textContent=e.message;
  } finally{
    abortExport=null;delete dialog.dataset.busy;summary();
  }
}
$('dialog').onclose=()=>abortExport?.abort();
$('export').onclick=showExport;
$('cancel').onclick=()=>$('dialog').close();
for(const b of $('formats').children)b.onclick=()=>output(b.dataset.format);
$('download').onclick=action(async()=>{
  const data=await book.getData();
  download(new Blob([data],{type:'application/pdf'}),$('filename').textContent.replace(/\.pdf$/i,'')+'.pdf');
});
$('native').onclick=native;
$('open').onclick=$('choose').onclick=()=>{ $('file').value='';$('file').click() };
$('file').onchange=e=>file(e.target.files[0]);
document.ondragover=e=>{e.preventDefault();$('drop').classList.add('drag')};
document.ondragleave=()=>$('drop').classList.remove('drag');
document.ondrop=e=>{e.preventDefault();$('drop').classList.remove('drag');file(e.dataTransfer.files[0])};
$('bi').onclick=action(async()=>{
  if(!state.enabled){
    await send('scope',{scope:'page',enabled:true});
    await refresh();
    if(!state.enabled)return notice('此页面已停用翻译，请检查网站规则。');
  }
  original(false);
});
$('raw').onclick=()=>original(true);
$('minus').onclick=()=>resize(zoom-.1);$('plus').onclick=()=>resize(zoom+.1);
$('zoom').onclick=()=>resize(1);
$('jump').onfocus=()=>$('jump').select();
$('jump').onchange=()=>{jump($('jump').value);$('jump').value=active};
$('jump').onkeydown=e=>{if(e.key==='Enter')$('jump').blur()};
$('prev').onclick=()=>jump(active-1);
$('next').onclick=()=>jump(active+1);
$('toc').onclick=()=>$('sidebar').hidden=!$('sidebar').hidden;
$('retry').onclick=()=>retry();
$('find').onclick=()=>{$('sidebar').hidden=false;$('query').focus();$('query').select()};
$('prefs').onclick=action(()=>send('settings'));
$('panel').onclick=action(()=>send('panel'));
$('query').oninput=queueSearch;
$('clear').onclick=()=>{$('query').value='';search();$('query').focus()};
document.onkeydown=e=>{
  if(e.key==='Escape'){$('pick').hidden=true;if(innerWidth<=845)$('sidebar').hidden=true}
  if(book&&(e.ctrlKey||e.metaKey)&&e.key==='f'){e.preventDefault();$('find').click()}
  if(book&&(e.ctrlKey||e.metaKey)&&e.key==='p'){e.preventDefault();if(!$('dialog').open)showExport()}
};
let frame=0;
scroll.onscroll=()=>{
  $('pick').hidden=true;
  if(!frame)frame=requestAnimationFrame(()=>{frame=0;updatePosition()});
};
let selected='';
const pick=$('pick');
document.addEventListener('pointerdown',e=>{if(!pick.contains(e.target))pick.hidden=true});
$('book').onmouseup=e=>{
  const str=getSelection()?.toString().trim();
  if(!str||str.length>5000||!state.enabled)return;
  selected=str;send('selection',{text:str}).catch(()=>{});
  pick.querySelector('p').hidden=true;pick.hidden=false;
  pick.style.left=Math.max(4,Math.min(e.clientX,innerWidth-410))+'px';
  pick.style.top=Math.max(6,Math.min(e.clientY+12,innerHeight-220))+'px';
};
for(const b of pick.querySelectorAll('[data-phase]')) {
  b.onclick=async()=>{
    const dest=pick.querySelector('p');dest.hidden=false;
    dest.innerHTML='<span class="lume-loading"><span class="lume-ring" aria-hidden="true"></span><span>'+(b.dataset.phase==='explain'?'正在结合上下文解释…':'正在翻译…')+'</span></span>';
    b.disabled=true;
    try{
      const result=await send('translate',{text:selected,phase:b.dataset.phase,academic:true,priority:0});
      dest.textContent=result.text;
    }catch(e){dest.textContent=e.message}
    finally{b.disabled=false}
    if(pick.getBoundingClientRect().bottom>innerHeight)pick.style.top=Math.max(0,innerHeight-pick.offsetHeight-10)+'px';
  };
}
$('copySelection').onclick=action(async()=>{await navigator.clipboard.writeText(selected);pick.hidden=true;notice('已复制')});
async function refresh(){
  if(!book)return;
  const was=state;
  state=await send('state');useTerms();applyStyle();epoch++;
  if(state.privateMode)clearTimeout(saved);
  const termsChanged=JSON.stringify(was.settings.terms)!==JSON.stringify(state.settings.terms);
  if(!state.enabled)$('pick').hidden=true;
  if(was.enabled!==state.enabled)original(!state.enabled);
  for(const p of pages)if(p.parsed){
    for(const i of p.items){
      if(termsChanged||!i.answer||i.quality==='quick'&&canRefine()) i.attempted=false;
      i.version=0;i.retryAt=0;i.wantsAI=false;
    }
    if(termsChanged||was.enabled!==state.enabled)render(p);
    if(!was.settings.ocr&&state.settings.ocr&&p.visual)scan(p,false);
  }
  scheduleStatus();pump();
}
chrome.runtime.onMessage.addListener(m=>{
  if(m.tabId!=null&&m.tabId!==state?.tabId)return;
  if(m.type==='changed')refresh().catch(e=>notice(e.message));
  if(m.type==='retryNow')retry();
});
document.addEventListener('visibilitychange',pump);
setInterval(()=>retry(true),30000);
boot();

