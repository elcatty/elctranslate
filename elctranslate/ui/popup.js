import {app,$,brand,button,toggle,modes,html,icon,ready,save,target,openSettings,launch,localStatus,toast,actions,siteName,progress} from './common.js'
const tabId=await target()
let state,availability
async function render(){
  state=await ready('state',{tabId})
  const {settings:s,enabled,site,info}=state
  const policy=s.sites?.[site]||''
  let inherited=site
  while(inherited?.includes('.')&&!Object.hasOwn(s.sites,inherited))inherited=inherited.slice(inherited.indexOf('.')+1)
  const rule=s.sites?.[inherited]
  const active=s.providers.filter(p=>p.enabled&&p.auto)
  const healthy=active.filter(p=>!(state.health?.[p.id]?.until>Date.now()))
  const poolChannels=healthy.filter(p=>!p.backup).reduce((sum,p)=>sum+(Number(p.channels)||1),0)
  const service=healthy.find(p=>!p.backup)||healthy[0]
  const allow=!state.localOnly&&rule!=='off'
  const offline=availability==='available'&&!(state.health?._chrome?.until>Date.now())?'Edge 原生':'内置离线'
  app.innerHTML=`<header class="top">${brand}<div class="bar">${button('panel','阅读助手 · Alt+Shift+L','panel')}${button('gear','设置','settings')}</div></header>
  <section class="glass overview">
    <div class="row master"><div class="grow"><h1>全局翻译</h1><div class="pair">English ${icon('arrow',15)} 简体中文</div></div>${toggle('global','全局翻译',s.enabled)}</div>
    ${modes(s.mode)}
  </section>
  <section class="block scope">
   <div class="row">${icon('site')}<div class="grow"><b>此网站</b><span class="sub cut" title="${html(site)}">${html(siteName(site))}</span></div>
     <select aria-label="网站翻译规则" id="policy" ${!site?'disabled':''}>${Object.entries({'':!policy&&rule?'跟随上级':'跟随全局',on:'始终翻译',local:'仅限本地',off:'不翻译'}).map(([k,v])=>`<option value="${k}" ${policy===k?'selected':''}>${v}</option>`).join('')}</select>
   </div>
   <div class="row">${icon('doc')}<div class="grow"><b>当前页面</b><span class="sub">${rule==='off'?'请先更改网站规则':!site?'该页面可能不支持翻译':enabled?(info?.academic?'学术内容 · ':'')+'双语对照':'保留英文原文'}</span></div>${toggle('page','翻译当前页面',enabled&&!!site,rule==='off'||!site)}</div>
   <div id="meter" ${!enabled||!info?.total?'hidden':''}>${progress(info)}</div>
  </section>
  <button type="button" class="engine" data-cmd="services">${icon('chip',17)}<span class="grow cut">${s.local?'本地引擎 · '+offline:'本地引擎已关'}</span><span class="cut">${!allow?'网站限制':service?(poolChannels>1?html(service.name)+(healthy.filter(p=>!p.backup).length>1?' 等 ':' · ')+poolChannels+' 路并发':html(service.name)):active.length?'服务暂缓':'配置 API'}</span>${icon('right',14)}</button>
  <footer class="tools"> <button data-cmd="reader">${icon('fileopen',17)}打开 PDF</button>
  <button data-cmd="retry" title="重试未完成的翻译" ${!enabled||!site?'disabled':''}>${icon('refresh',16)}重试</button>
  <button data-cmd="dictionary">${icon('book',17)}词典</button>
  <button data-cmd="panel">${icon('panel',17)}阅读助手</button></footer>`
}
actions({
  panel:async()=>{await ready('panel',{tabId});window.close()},
  reader:()=>launch('reader/index.html'),
  dictionary:()=>launch('ui/dictionary.html'),
  settings:()=>openSettings('general'),
  services:()=>openSettings('services'),
  retry:async()=>{await ready('retry',{tabId});toast('已请求重试未完成的翻译')}
})
app.addEventListener('click',async e=>{
  const key=e.target.closest('[data-mode]')?.dataset.mode
  if(key){await save({mode:key});await render()}
})
app.addEventListener('change',async e=>{
  try{
    if(e.target.id==='policy'){
      const sites={...state.settings.sites}
      if(e.target.value)sites[state.site]=e.target.value
      else delete sites[state.site]
      await save({sites})
    }
    else if(e.target.dataset.toggle)await ready('scope',{scope:e.target.dataset.toggle,enabled:e.target.checked,tabId})
  }finally{await render()}
})
await render()
localStatus().then(v=>{availability=v;return render()})
setInterval(async()=>{
  const {info}=await ready('state',{tabId})
  if(info?.total&&state.enabled){$('#meter').hidden=false;$('#meter').innerHTML=progress(info)}
},1600)
