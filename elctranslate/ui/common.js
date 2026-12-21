import {icon} from './icons.js'
export {icon}
export const $ = (s,root=document)=>root.querySelector(s)
export const app=$('#app')
export const html = value=>String(value??'').replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[s])
export const num = value=>Number(value||0).toLocaleString("zh-CN")
export const siteName = site => site ==='file'?'本地文档':site||'当前标签页'
export const button = (key,title,id,extra='')=>`<button type="button" class="icon" data-cmd="${id}" title="${html(title)}" aria-label="${html(title)}" ${extra}>${icon(key)}</button>`
export const brand = `<div class="brand"><img alt="" src="../icons/128.png" width="32" height="32">elctranslate</div>`
export const toggle = (key,title,value,disabled=false)=>`<label class="switch"><input type="checkbox" role="switch" data-toggle="${key}" aria-label="${html(title)}" ${value?'checked':''} ${disabled?'disabled':''}><span></span></label>`
export const modeNames={fast:'极速',smart:'智能',academic:'学术'}
export const modeDesc = {fast:'优先使用快速翻译，适合浏览检索结果。',smart:'先显示初译，自动识别学术内容并用 AI 精翻。',academic:'整篇使用 AI 精翻，保持上下文和术语一致。'}
export const modes = value=>`<div class="mode" role="group" aria-label="翻译模式">${Object.entries(modeNames).map(([key,title])=>`<button type="button" data-mode="${key}" aria-pressed="${value===key}" title="${modeDesc[key]}">${icon({fast:'bolt',smart:'spark',academic:'school'}[key],17)}${title}</button>`).join('')}</div>`
export const ready = async (type,data={})=>{
  const result=await chrome.runtime.sendMessage({type,...data})
  if(!result||result.error) throw new Error(result?.error||'没有收到回复，请重新打开 elctranslate。')
  return result
}
export const target = async()=> (await chrome.tabs.query({active:true,currentWindow:true}))[0]?.id
export const save=patch=>ready('save',{patch})
export function openSettings(hash=''){
  if(!hash)return chrome.runtime.openOptionsPage()
  return launch('ui/settings.html#'+hash)
}
export function launch(path){return chrome.tabs.create({url:chrome.runtime.getURL(path)})}
let timer
export function toast(value,error=false){
  const elem=$('#notice')
  elem.textContent=value
  elem.className=error?'show error':'show'
  clearTimeout(timer)
  timer=setTimeout(()=>{elem.className=''},error?4800:2400)
}
export function failure(err) {
  const msg=err?.message || String(err)
  const el=$('dialog[open] .status')
  if(el){el.textContent=msg; el.className='status danger';el.scrollIntoView({block:'nearest'})}
  else toast(msg,true)
}
export async function copy(text){
  try{await navigator.clipboard.writeText(text);toast('已复制')}
  catch{toast('复制失败，请选择文本后用键盘复制。',true)}
}
export function actions(map,root=app) {
  root.addEventListener('click', async event=>{
    const el=event.target.closest('[data-cmd]')
    if(!el||el.disabled)return
    const callback=map[el.dataset.cmd]
    if(!callback)return
    try{await callback(el,event)}catch(err){failure(err)}
  })
}
export const localOpts={sourceLanguage:'en',targetLanguage:'zh'}
export const localMsg={available:'已就绪',downloadable:'待准备',downloading:'正在下载',unavailable:'暂不可用'}
export async function localStatus(){
  try {return await globalThis.Translator.availability(localOpts)}
  catch{return 'unavailable'}
}
export function progress(info){
  if(!info?.total)return ''
  return `<div class="line"><span>已译 ${num(info.done)} / ${num(info.total)} 段</span><span>精翻 ${num(info.refined)} 段</span></div>
    <progress value="${Number(info.done)||0}" max="${Number(info.total)}"></progress>`
}
export const download = (value,name)=>{
  const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}))
  const a=document.createElement('a')
  a.href=url;a.download=name;a.click()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
}
export function downloadBlob(data,name,type='text/plain;charset=utf-8'){
  const url=URL.createObjectURL(new Blob([data],{type}))
  const a=document.createElement('a')
  a.href=url;a.download=name.replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_');a.click()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
}
window.addEventListener('unhandledrejection',e=>failure(e.reason))
document.addEventListener('pointermove',e=>{
  const g=e.target.closest('.glass')
  if(!g)return
  const r=g.getBoundingClientRect()
  g.style.setProperty('--mx',e.clientX-r.left+'px')
  g.style.setProperty('--my',e.clientY-r.top+'px')
},{passive:true})
