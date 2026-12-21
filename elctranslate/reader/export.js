const css = String.raw`@page{size:A4;margin:17mm}
.lume-export{max-width:750px;margin:0 auto;padding:30px 16px;color:#222938;background:#fff;overflow-wrap:anywhere;font:17px/1.58 Georgia,"Times New Roman",serif}
.lume-export h1,.lume-export h2,.lume-export small,.lume-export .translation,.lume-export .note{font-family:system-ui,"Microsoft YaHei",sans-serif}
.lume-export h1{font-weight:630;font-size:25px;margin:0 0 5px}
.lume-export h2{font-size:13px;color:#65728a;border-bottom:1px solid #d7dde6;margin:25px 0 16px;padding:8px 0;break-after:avoid}
.lume-export figure{margin:0 0 24px;break-inside:avoid}
.lume-export img{display:block;width:100%;object-fit:contain;max-height:224mm}
.lume-export figcaption{color:#505a70;text-align:center;font:12px system-ui}
.lume-export h3{margin:0 0 5px;line-height:1.4;break-after:avoid}
.lume-export .segment{margin-bottom:17px;break-inside:avoid;orphans:2;widows:2}
.lume-export .translation{font-size:.88em;color:#3a5a78;border-left:2px solid #3a5a7847;padding-left:.58em;margin:4px 0;line-height:1.7;white-space:pre-line}
.lume-export small,.lume-export .note{color:#606e83;font-size:12px}
@media print{.lume-export{margin:0;padding:0;font-size:11pt}.lume-export h1{font-size:16pt}.lume-export .segment{margin-bottom:10pt}.lume-export h2{font-size:9pt}.lume-export .note,.lume-export small{font-size:8pt}.lume-export img{max-height:154mm}.lume-export figure{margin-bottom:10pt}.lume-export figcaption{display:none}}
`;
function add(parent,tag,text,cls=''){
  const el=document.createElement(tag);el.className=cls;el.textContent=text;parent.append(el);return el;
}
export function download(blob,name){
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.download=name.replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_');a.href=url;
  document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
const md=text=>String(text).replace(/[&]/g,'&amp;').replace(/</g,'&lt;').replace(/[\\\x60*_{}\[\]#>~|]/g,'\\$&').replace(/\n/g,'  \n');
export async function exportDocument({format,pages,name,retain,snapshot,signal,progress,finish}) {
  const title=name.replace(/\.pdf$/i,'');
  const file=title.slice(0,112)+' · 双语';
  const list=pages.map(p=>({
    n:p.n,ocr:p.ocr,items:p.items.map(i=>({text:i.text,answer:i.answer,heading:i.heading,quality:i.quality,skip:i.skip})),
    include:!p.items.length||p.failed||retain&&(p.visual||p.items.some(i=>i.math)),original:p
  }));
  const doc=document.createElement('div');doc.className='lume-export';
  add(doc,'h1',title);add(doc,'small','elctranslate 双语阅读  ·  '+pages.length+' 页原文');
  const markdown=['# '+md(title),'elctranslate 双语阅读 · '+pages.length+' 页原文'];
  for(const page of list) {
    signal.throwIfAborted();
    progress('正在整理第 '+page.n+' / '+pages.length+' 页…');
    const label='原文第 '+page.n+' 页'+(page.ocr?' · '+page.ocr:'');
    add(doc,'h2',label);markdown.push('## '+label);
    if(page.include) {
      const src=await snapshot(page.original,1580);
      signal.throwIfAborted();
      if(format==='md') markdown.push('![原文第 '+page.n+' 页]('+src+')');
      else {
        const fig=add(doc,'figure','');
        const img=add(fig,'img','');img.src=src;img.alt=label;
        add(fig,'figcaption',label);
      }
    }
    for(const p of page.items) {
      const pair=add(doc,'div','','segment');
      add(pair,p.heading?'h3':'div',p.text).lang='en';
      markdown.push((p.heading?'### ':'')+md(p.text));
      if(p.skip)continue;
      const label=p.answer?(p.quality==='quick'?'〔初译〕':p.quality==='manual'?'〔术语库〕':''):'〔暂无译文〕';
      add(pair,'div',(p.answer||'')+label,'translation');
      markdown.push('> '+md(p.answer||'').replace(/\n/g,'\n> ')+label);
    }
    if(page.n%6===0)await new Promise(r=>setTimeout(r,0));
  }
  signal.throwIfAborted();
  if(format==='md'){
    download(new Blob([markdown.join('\n\n')],{type:'text/markdown;charset=utf-8'}),file+'.md');
    finish();return;
  }
  if(format==='html'){
    const standalone=document.implementation.createHTMLDocument(title);
    standalone.documentElement.lang='zh-CN';
    const meta=document.createElement('meta');meta.setAttribute('charset','utf-8');standalone.head.prepend(meta);
    const vp=add(standalone.head,'meta','');vp.name='viewport';vp.content='width=device-width,initial-scale=1';
    add(standalone.head,'style',css);standalone.body.append(doc);
    download(new Blob(['<!doctype html>\n',standalone.documentElement.outerHTML],{type:'text/html;charset=utf-8'}),file+'.html');
    finish();return;
  }
  const box=document.getElementById('print');
  const old=document.title;
  box.replaceChildren();add(box,'style',css);box.append(doc);
  try{
    for(const img of doc.querySelectorAll('img')){signal.throwIfAborted();await img.decode()}
    signal.throwIfAborted();
    finish(); document.title=file;
    const cleanup=()=>{box.replaceChildren();document.title=old};
    window.addEventListener('afterprint',cleanup,{once:true});
    await new Promise(r=>requestAnimationFrame(r));
    window.print();
  }catch(e){box.replaceChildren();document.title=old;throw e}
}
