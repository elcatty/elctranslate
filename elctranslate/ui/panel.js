import {app,$,brand,button,html,icon,ready,target,openSettings,launch,toast,actions,siteName,progress,copy,modeNames,save,downloadBlob} from './common.js'
let state,prevSelection,job=0,output='',source='',currentTab,reading=false,speaking=false
const forcedTabId=Number(new URLSearchParams(location.search).get('tabId'))||null
app.innerHTML=`<header class="top glass">${brand}<div class="bar">${button('fileopen','打开 PDF','reader')}${button('gear','设置','settings')}</div></header>
<main>
  <section class="context">
    <div class="line"><span class="cut" id="site"></span><span id="mode"></span></div>
    <div id="meter"></div>
  </section>
  <h1>阅读助手</h1>
  <section class="block paper">
    <div class="line"><label for="source">英文原文</label> <div class="bar"><button data-cmd="bring">取用选文</button>${button('close','清空','empty')}</div></div>
    <textarea id="source" rows="5" maxlength="16000" placeholder="在页面上选中英文，或直接粘贴一段文字。" spellcheck="false"></textarea>
    <div class="bar explain">
      <button data-cmd="translate" class="primary">${icon('languages')}翻译</button>
      <button data-cmd="explain">${icon('spark',16)}AI 解释</button>
      <button data-cmd="lookup">${icon('book',16)}查词典</button>
    </div>
  </section>
  <section class="block answer" hidden>
    <div class="line"><b id="label"></b>${button('refresh','单段重译','retry')}</div>
    <div id="output" role="status"></div>
    <div class="bar" id="use">
      <button data-cmd="copy">${icon('copy',15)}复制译文</button>
      <button data-cmd="both">双语复制</button>
      <button data-cmd="speak">${icon('speaker',15)}<span>朗读译文</span></button>
      <button data-cmd="export">${icon('download',15)}导出</button>
      <button data-cmd="add">${icon('plus',16)}存为术语</button>
    </div>
  </section>
  <form class="block" id="newTerm" hidden>
    <div class="line"><b>自定义术语</b>${button('close','取消','cancel')}</div>
    <label class="input">英文<input name="en" required maxlength="150" placeholder="Attention"></label>
    <label class="input">译法<input name="zh" required maxlength="250" placeholder="注意力"></label>
    <button class="primary">保存术语</button>
  </form>
  <section id="terms"></section>
  <div class="tip" id="tip"></div>
  <button class="engine" data-cmd="dictionary">${icon('book',17)}<span class="grow">管理术语库</span>${icon('right',15)}</button>
</main>`
function terms(){
  const text=' '+$('#source').value.toLowerCase()+' '
  const matches=Object.entries(state?.terms||{}).filter(([k])=>text.includes(k.toLowerCase())&&(k.length>4||text.split(/[^a-z0-9-]+/).includes(k.toLowerCase()))).slice(0,12)
  $('#terms').innerHTML=matches.length?`<h3>文中术语</h3><div class="block">${matches.map(([k,v])=>`<div class="row"><b class="grow">${html(k)}</b><span>${html(v)}</span></div>`).join('')}</div>`:''
}
function setSpeakLabel(text){
  const label=$('[data-cmd="speak"] span')
  if(label)label.textContent=text
}
function stopSpeaking(){
  if('speechSynthesis' in window)speechSynthesis.cancel()
  speaking=false
  setSpeakLabel('朗读译文')
}
function reset(text=''){
  ++job
  stopSpeaking()
  $('#source').value=text
  source=output=''
  $('#newTerm').hidden=$('.answer').hidden=true
  terms()
}
async function update(){
  if(reading)return
  reading=true
  try{
    const tabId=forcedTabId??await target()
    const fresh=await ready('state',{tabId})
    state=fresh
    const sel=state.selection||''
    if(currentTab!==tabId){currentTab=tabId;prevSelection=sel;reset(sel)}
    if(sel!==prevSelection&&document.activeElement!==$('#source')&&$('#newTerm').hidden){
      prevSelection=sel
      if(sel)reset(sel)
    }
    $('#site').textContent=siteName(state.site)
    $('#mode').textContent=state.localOnly?'仅限本地':state.enabled?(state.info?.academic&&state.mode==='smart'?'学术':modeNames[state.mode])+'模式':'页面翻译已关'
    $('#meter').innerHTML=state.enabled?progress(state.info):''
    const ai=state.settings.providers.some(p=>p.enabled&&p.type==='openai')
    $('#tip').innerHTML=state.localOnly?'此网站仅使用本地翻译，AI 解释不可用。':!ai?'如需 AI 精翻与术语解释，请先<button class="link" data-cmd="services">添加模型服务</button>。':''
    $('[data-cmd="explain"]').disabled=!ai||state.localOnly
  }finally{reading=false}
}
async function translate(explain=false,force=false){
  const text=$('#source').value.trim()
  if(!text)return $('#source').focus()
  const id=++job
  stopSpeaking()
  const data={tabId:currentTab,text,academic:!!state.info?.academic,priority:0,force}
  source=text;output=''
  $('.answer').hidden=false
  $('#newTerm').hidden=$('#use').hidden=true
  $('#label').textContent=explain?'AI 解释':'简体中文'
  $('#output').innerHTML=`<div class="panel-loading"><div class="spin-row"><span class="lume-ring" aria-hidden="true"></span><span>${explain?'正在结合上下文分析解释…':'正在翻译…'}</span></div><div class="lume-skel"></div><div class="lume-skel short"></div></div>`
  const render=(r,label)=>{
    $('#label').textContent=label
    $('#output').textContent=output=r.text
    $('#use').hidden=false
    $('[data-cmd="copy"]').lastChild.textContent=explain?'复制解释':'复制译文'
  }
  try{
    const result=await ready('translate',{...data,phase:explain?'explain':force&&!state.localOnly&&state.settings.providers.some(p=>p.enabled&&p.type==='openai')?'refine':'quick'})
    if(id!==job)return
    render(result,explain?'AI 解释':result.quality==='ai'?'AI 精翻':result.refine?'初译 · 正在精翻':'译文')
    if(result.refine&&!explain){
      const next=await ready('translate',{...data,phase:'refine'})
      if(id===job)render(next,next.quality==='ai'?'AI 精翻':'译文')
    }
  }catch(e){
    if(id!==job)return
    $('#label').textContent=output?'初译 · 精翻暂不可用':'暂时无法处理'
    if(!output)$('#output').textContent=e.message
  }
}
actions({
  reader:()=>launch('reader/index.html'),
  settings:()=>openSettings('general'),services:()=>openSettings('services'),dictionary:()=>openSettings('terms'),
  bring:()=>state.selection?reset(state.selection):toast('请先在网页或论文中选中文字。'),
  empty:()=>{reset();$('#source').focus()},
  translate:()=>translate(),
  explain:()=>translate(true),
  lookup:()=>{
    const word=$('#source').value.trim()
    if(!word)return toast('先输入或取用一个英文单词。')
    ready('dictionaryPage',{word}).catch(e=>toast(e.message,true))
  },
  retry:()=>translate(false,true),
  copy:()=>copy(output),
  both:()=>copy(source+'\n'+output),
  speak:()=>{
    if(!output)return
    if(!('speechSynthesis' in window))return toast('当前浏览器不支持语音朗读。',true)
    if(speaking){stopSpeaking();return}
    speechSynthesis.cancel()
    const utterance=new SpeechSynthesisUtterance(output)
    utterance.lang='zh-CN';utterance.rate=1;utterance.pitch=1
    const finish=()=>{speaking=false;setSpeakLabel('朗读译文')}
    utterance.onend=finish;utterance.onerror=finish
    speaking=true;setSpeakLabel('停止朗读')
    speechSynthesis.speak(utterance)
  },
  export:()=>{
    if(!output)return
    const title=(source.replace(/\s+/g,' ').slice(0,36).replace(/[\\/:*?"<>|]+/g,'_').trim()||'翻译记录')
    const markdown='# '+title+'\n\n## 原文\n\n'+source+'\n\n## 译文\n\n'+output+'\n'
    downloadBlob(markdown,title+'-elctranslate.md','text/markdown;charset=utf-8')
    toast('已导出 Markdown')
  },
  add:()=>{
    $('#newTerm').hidden=false
    $('#newTerm').elements.en.value=source.length<=150?source:''
    $('#newTerm').elements.zh.value=output.length<=250?output:''
    $('#newTerm').elements.en.focus()
  },
  cancel:()=>{$('#newTerm').hidden=true}
})
$('#source').addEventListener('input',()=>{++job;stopSpeaking();$('.answer').hidden=$('#newTerm').hidden=true;terms()})
$('#source').addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter')translate()})
$('#newTerm').onsubmit=async e=>{
  e.preventDefault()
  const {en,zh}=Object.fromEntries(new FormData(e.target))
  if(!en.trim()||!zh.trim()||['__proto__','constructor','prototype'].includes(en.trim()))return toast('请填写有效的英文和译法。',true)
  const {settings}=await ready('state',{tabId:currentTab})
  if(settings.terms[en.trim()]&&!confirm('覆盖这个术语已有的译法？'))return
  await save({terms:{...settings.terms,[en.trim()]:zh.trim()}})
  $('#newTerm').hidden=true
  await update();terms();toast('已保存术语')
}
chrome.runtime.onMessage.addListener(msg=>{if(msg.type==='changed'||msg.type==='selectionChanged'&&msg.tabId===currentTab)update().then(terms)})
chrome.tabs.onActivated.addListener(update)
await update()
setInterval(update,1350)
