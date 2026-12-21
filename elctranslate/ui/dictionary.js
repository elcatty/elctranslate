import {app,$,brand,icon,ready,openSettings,launch,toast,downloadBlob,actions} from './common.js'
import {renderDictionary,dictionaryToMarkdown} from './dictionary-view.js'

let entry=null
let job=0

app.innerHTML=`<header class="top glass">
  ${brand}
  <div class="bar">
    <button data-cmd="reader">${icon('fileopen',17)}打开 PDF</button>
    <button data-cmd="settings">${icon('gear',17)}设置</button>
  </div>
</header>
<main>
  <section class="dict-hero glass">
    <span class="pair">English ${icon('arrow',15)} 简体中文</span>
    <h1>查词典</h1>
    <p class="sub">输入英文单词或短语，查看音标、多个义项、例句、短语搭配和词源。</p>
    <form id="search" class="dict-search">
      <input id="word" type="search" name="word" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="60" placeholder="例如 attention、run、pay attention to" aria-label="要查询的英文单词或短语">
      <button class="primary">${icon('search',17)}查询</button>
    </form>
  </section>
  <div id="result" aria-live="polite"></div>
</main>`

const input=$('#word')
const result=$('#result')

function speak(text){
  if(!('speechSynthesis' in window)) return toast('当前浏览器不支持语音朗读。',true)
  speechSynthesis.cancel()
  const utterance=new SpeechSynthesisUtterance(text)
  utterance.lang=/[\u4e00-\u9fff]/.test(text)?'zh-CN':'en-US'
  utterance.rate=.9
  speechSynthesis.speak(utterance)
}

function loading(word){
  result.innerHTML=`<section class="block dict-loading"><div class="spin-row"><span class="lume-ring" aria-hidden="true"></span><span>正在查询“${word.replace(/[&<>"']/g,'')}”…</span></div><div class="lume-skel"></div><div class="lume-skel short"></div></section>`
}

async function lookup(word){
  word=String(word||'').trim()
  if(!word)return input.focus()
  const id=++job
  history.replaceState(null,'','?word='+encodeURIComponent(word))
  loading(word)
  try{
    const data=await ready('dictionary',{word})
    if(id!==job)return
    entry=data
    const actionsBar=document.createElement('div')
    actionsBar.className='dict-actions'
    actionsBar.innerHTML=`<button type="button" data-cmd="speak">${icon('speaker',16)}朗读单词</button><button type="button" data-cmd="copy">${icon('copy',16)}复制 Markdown</button><button type="button" data-cmd="export">${icon('download',16)}导出 Markdown</button>`
    const article=renderDictionary(entry)
    result.replaceChildren(actionsBar,article)
  }catch(e){
    if(id!==job)return
    entry=null
    result.innerHTML=`<section class="block dict-empty"><h2>没有查到“${word.replace(/[&<>"']/g,'')}”</h2><p class="sub">${e.message}</p><p class="note">可以换一个英文单词，或在设置里确认“在线词典详解”已开启。</p></section>`
  }
}

actions({
  reader:()=>launch('reader/index.html'),
  settings:()=>openSettings('general'),
  speak:()=>entry&&speak(entry.word),
  copy:async()=>{
    if(!entry)return
    try{await navigator.clipboard.writeText(dictionaryToMarkdown(entry));toast('已复制词条 Markdown')}
    catch{toast('复制失败，请手动选择文本复制。',true)}
  },
  export:()=>{
    if(!entry)return
    downloadBlob(dictionaryToMarkdown(entry),entry.word+'-elctranslate.md','text/markdown;charset=utf-8')
    toast('已导出 Markdown')
  }
})

$('#search').onsubmit=e=>{
  e.preventDefault()
  lookup(input.value)
}

const initial=new URLSearchParams(location.search).get('word')
if(initial){input.value=initial;lookup(initial)}
else input.focus()
