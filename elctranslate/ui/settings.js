import {app,$,brand,button,toggle,modes,modeDesc,html,icon,ready,save,launch,localStatus,localMsg,localOpts,toast,actions,siteName,download,num,failure} from './common.js'
import {providers,openProvider} from './services.js'
const sections={
  services:['server','翻译服务','选择本地语言包和在线服务。多条可用线路可以在故障时自动接替。'],
  general:['sliders','阅读偏好','为英文网页和论文设置默认阅读方式。'],
  terms:['book','专业术语','为同一篇论文保留一致的译法。自定义词条的优先级高于内置术语。'],
  privacy:['lock','网站与隐私','按网站控制翻译范围，以及哪些内容可以发送给已配置的服务。'],
  cache:['database','用量与缓存','查看服务请求和本机存储情况。统计以当前浏览器配置为准。']
}
let state,s,section,availability,downloadProgress='',filter='',termView='all',termPage=0,rev=0
const mainNav=Object.entries(sections).map(([key,[sym,title]])=>`<a href="#${key}" data-section="${key}">${icon(sym,19)}<span>${title}</span></a>`).join('')
app.innerHTML=`<aside class="glass"><div class="inner">${brand}<nav>${mainNav}</nav><div class="railfoot"><button class="openDoc" data-cmd="reader">${icon('fileopen',19)}打开 PDF</button><span>双语阅读 · v${html(chrome.runtime.getManifest().version)}</span></div></div></aside>
<main><div id="content"></div></main><dialog id="editor" aria-labelledby="title"></dialog>`
const content=$('#content')
const dlg=$('#editor')
const row=(label,desc,control,key='')=>`<div class="row">${key?icon(key,19):''}<div class="grow"><b>${label}</b>${desc?`<span class="sub">${desc}</span>`:''}</div>${control}</div>`
const pref=(key,label,desc)=>row(label,desc,toggle(key,label,s[key]))
const head=(label,node='')=>`<div class="line heading"><h2>${label}</h2>${node}</div>`
const action=(cmd,label,key='',primary=false)=>`<button type="button" data-cmd="${cmd}" class="${primary?'primary':''}">${key?icon(key,16):''}${label}</button>`
const notice=(text,cmd='',label='')=>`<div class="info">${icon('alert',17)}<span>${text}</span>${cmd?action(cmd,label):''}</div>`
const settings=async(patch,message='')=>{await save(patch);if(message)toast(message);await render()}
function localPanel(){
  const supported=typeof globalThis.Translator!=='undefined'
  const disabled=!supported||!!downloadProgress
  const prepared=availability==='available'
  const desc='扩展自带英中离线模型；如果当前 Edge 提供原生语言包，会优先使用，失败时自动切回内置模型。'
  const stateText=downloadProgress||(prepared?'Edge 原生语言包 · 已就绪':availability==='unavailable'?'内置离线模型 · 已就绪（未检测到 Edge 原生语言包）':'Edge 原生语言包 · '+(localMsg[availability]||'检测中')+'（内置模型已就绪）')
  return `<section class="block">
    ${row('本地引擎',desc,toggle('local','启用本地翻译',s.local),'chip')}
    <div class="row"><span class="grow detail" id="localState"><i class="dot ok"></i>${stateText}</span>
      <button data-cmd="prepare" ${disabled?'disabled':''}>${icon(prepared?'refresh':'download',16)}${prepared?'验证语言包':'准备语言包'}</button>
      <button data-cmd="tryLocal" class="primary">本地试译</button></div>
    <div id="localExample" aria-live="polite" hidden></div>
  </section>`
}
function services(){
  return `${head('优先在本机翻译')}${localPanel()}
    ${head('在线服务',action('addProvider','添加服务','plus',true))}
    ${providers(state)}
    <p class="note">已启用的主力服务（未勾选“仅作故障备用”）会按最小负载轮询并发派发，也可在单个服务内用英文逗号分隔多个密钥或多个模型分摊限流；某路限流或超时将自动切到其它健康线路。</p>
    ${!s.local&&!s.providers.some(p=>p.enabled&&p.auto)?notice('所有自动翻译渠道均已关闭。启用至少一项以恢复自动翻译。'):''}
    ${head('文献与图片')}
    <section class="block">
      ${pref('pdf','接管 PDF','用双语阅读器打开本地和在线 PDF。更改后重新打开文件生效。')}
      ${pref('ocr','自动识别论文图片','尝试识别 PDF 里的英文图片。普通网页仍需手动触发。')}
      ${pref('vision','允许视觉模型处理页面图像','仅将需要识别的图片或复杂 PDF 页发送给你允许处理图像的模型。涉及个人信息时建议关闭。')}
    </section>
    ${s.vision&&!s.providers.some(p=>p.type==='openai'&&p.vision&&p.enabled&&p.auto)?notice('请编辑一个支持视觉的模型，同时开启自动调用和图片处理权限。'):''}`
}
const zhSwatches=[['#3a5a78','雾霭蓝'],['#2f6660','松石青'],['#5b527a','暮山紫'],['#6e5644','胡桃棕'],['#5c6470','石墨灰']]
function general(){
  const zhColor=s.zhColor||'#3a5a78'
  return `<section class="sample glass"><span class="pair">English ${icon('arrow',16)} 简体中文</span>
    <p lang="en">Attention lets a model focus on the parts of a sequence that matter most.</p>
    <p style="color:${html(zhColor)};border-left:2px solid color-mix(in srgb,${html(zhColor)} 28%,transparent);padding-left:.58em">注意力机制让模型聚焦于序列中最重要的部分。</p></section>
    ${head('网页阅读')}
    <section class="block">
      ${pref('enabled','全局翻译','对未设置独立规则的网页启用英中双语对照。')}
      ${pref('ball','显示悬浮球','在网页边缘快速控制翻译。')}
      ${pref('dict','在线词典详解','选中英文单词时查询有道词典，显示音标、多义项、例句和短语。仅限本地的网站会跳过在线词典。')}
      <div class="row wrap"><div class="grow"><b>译文颜色</b><span class="sub">与英文原文明显区分，深色网页会自动提亮。</span></div>
        <div class="swatches">${zhSwatches.map(([c,label])=>`<button type="button" class="swatch" data-color="${c}" aria-pressed="${zhColor.toLowerCase()===c}" title="${label}" style="--sw:${c}"></button>`).join('')}<input type="color" id="zhColorPicker" aria-label="自定义译文颜色" value="${html(zhColor)}"></div></div>
      <div class="row"><div class="grow"><b>默认模式</b><span class="sub">${modeDesc[s.mode]}</span></div>${modes(s.mode)}</div>
    </section>
    ${head('快捷操作',action('keys','更改快捷键','keyboard'))}
    <section class="block">
      ${row('翻译或恢复当前页面','',`<kbd id="toggle-page">…</kbd>`)}
      ${row('打开阅读助手','在网页选中文字，随时翻译或解释。',`<kbd id="show-reader">…</kbd>`)}
    </section>
    <p class="note">英文保持原样，中文使用柔和克制的阅读色彩显示在下方。空间不足的按钮仅保留英文。界面自动跟随系统明暗模式。</p>
    ${head('配置迁移',`<div class="bar">${action('importSettings','导入','upload')}${action('exportSettings','导出','download')}</div>`)}
    <p class="note">配置文件包含网站规则、术语和服务地址。导出会移除密钥，导入的服务默认停用，请检查地址后再填写密钥。</p>`
}
const policies={local:'仅限本地',off:'不翻译',on:'始终翻译'}
const policySelect=(value='local',attr='id="policy"')=>`<select aria-label="网站规则" ${attr}>${Object.entries(policies).map(([k,v])=>`<option value="${k}" ${value===k?'selected':''}>${v}</option>`).join('')}</select>`
function privacy(){
  const list=Object.entries(s.sites)
  return `${head('阅读隐私')}
    <section class="block">
      ${pref('privateMode','无痕翻译','不持久保存本次译文和阅读位置。已允许的在线服务仍可接收文本。')}
      ${row('保护输入内容','跳过密码框、输入框和正在编辑的内容。','<span class="quiet">始终启用</span>')}
    </section>
    ${head('网站规则')}
    <section class="block">
      <form id="addSite" class="row wrap">
        <input id="siteName" required aria-label="网站地址" placeholder="域名或网址，如 mail.example.org" maxlength="500" class="grow">
        ${policySelect()}
        <button class="primary">添加</button>
      </form>
      ${list.map(([site,rule])=>`<div class="row" data-host="${html(site)}"><div class="grow">${html(siteName(site))}</div>${policySelect(rule,'data-policy')}${button('trash','删除规则','removeSite')}</div>`).join('')}
    </section>
    <p class="note">填写主机名，规则也适用于该域名下的子域。输入 file 可管理本地文档。对于邮箱和校内系统，可以选择「仅限本地」，即使本地翻译不可用，也不改用在线服务。「不翻译」会将网站加入黑名单。</p>
    ${head('数据去向')}
    <section class="block">${row('在线翻译','允许自动调用后，网页和本地 PDF 中的英文段落及相关上下文可发送到该服务。图片、整页图像需要额外授权。',action('goServices','查看服务'))}
    ${row('在线词典','开启“在线词典详解”后，选中的英文单词会发送到有道词典查询。','')}
    ${row('API 密钥','仅保存在本机扩展存储中，未单独加密。请使用个人设备和可信的服务地址。','')}</section>`
}
function cache(){
  const stats=state.stats
  const mb=stats.bytes/1048576
  const usage=mb<1?(stats.bytes/1024).toFixed(1)+' KB':mb.toFixed(2)+' MB'
  return `${head('使用概况',button('refresh','刷新数据','refresh'))}
    <section class="block totals">${[['请求次数','requests'],['处理字符','chars'],['消耗 Token','tokens'],['缓存命中','hits']].map(([label,k])=>`<div><span>${label}</span><strong>${num(stats[k])}</strong></div>`).join('')}</section>
    ${s.providers.length?`${head('按服务统计')}
      <section class="block">${s.providers.map(p=>{
        const u=stats.usage?.[p.id]||{}
        return row(html(p.name),`${html(u.month||'暂无调用')} · ${num(u.requests)} 次请求 · ${num(u.tokens)} Token`,`<span class="quiet">${num(u.chars)}${p.maxChars?' / '+num(p.maxChars):''} 字符</span>`)
      }).join('')}</section><p class="note">仅统计插件记录的调用。Token 以接口返回为准，供应商的实际账单可能不同。</p>`:''}
    ${head('本地翻译缓存')}
    <section class="block">
      <div class="stack">
        <div class="line"><b>${usage}</b><span>${num(stats.entries)} 条译文</span></div>
        <progress max="${Number(s.cacheMB)||1}" value="${mb}"></progress>
      </div>
      <form class="row wrap" id="limit"><label class="grow" for="limitInput">容量上限</label><input id="limitInput" type="number" min="1" max="16384" required value="${Number(s.cacheMB)}">MB<button>应用</button></form>
    </section>
    <p class="note">缓存空间不足时优先清理最久未使用的译文。减少上限可能清除超出容量的缓存。</p>
    ${head('清理缓存')}
    <form class="block" id="clear">
      <div class="row wrap"><input id="filterSite" aria-label="要清理的网站" class="grow" maxlength="500" placeholder="输入域名，留空为所有网站"><select id="since" aria-label="最近使用时间">
       <option value="3600000">近 1 小时</option><option value="86400000">近 24 小时</option><option value="604800000">近 7 天</option><option value="2592000000">近 30 天</option><option value="0">全部时间</option></select>
       <button class="danger">清理</button></div>
    </form>`
}
function terms(){
  return `<div class="line wrap"><div class="bar">${action('importTerms','导入','upload')}${action('exportTerms','导出','download')}</div>${action('addTerm','添加术语','plus',true)}</div>
    <p class="note">导入、导出自定义词条使用 JSON 键值对，例如 { "Token": "词元" }。删除自定义译法可恢复内置译法。</p>
    <div class="bar filter"><label class="search">${icon('search',17)}<input id="search" type="search" aria-label="搜索术语" placeholder="搜索英文或中文译法" value="${html(filter)}"></label><select id="view" aria-label="筛选词库"><option value="all">完整词库</option><option value="custom">自定义</option></select></div>
    <div id="records"></div>`
}
function records(){
  $('#view').value=termView
  const q=filter.toLowerCase().trim()
  const list=Object.entries(termView==='all'?state.terms:s.terms).filter(([en,zh])=>!q||(en+' '+zh).toLowerCase().includes(q)).sort(([a],[b])=>a.localeCompare(b))
  const pages=Math.max(Math.ceil(list.length/40),1)
  termPage=Math.max(0,Math.min(termPage,pages-1))
  $('#records').innerHTML=`<div class="block">${list.slice(40*termPage,40*(termPage+1)).map(([k,v])=>`<div class="row term" data-term="${html(k)}">
    <b>${html(k)}</b><span>${html(v)}</span><div class="bar">${button('edit','编辑术语','editTerm')}${Object.hasOwn(s.terms,k)?button('trash','删除自定义译法','removeTerm'):''}</div>
  </div>`).join('')||'<p class="empty">暂无匹配词条。可以添加自己的术语。</p>'}</div>
  <div class="line foot"><span>${num(list.length)} 个词条</span><div class="bar">
   ${button('up','上一页','prev',!termPage?'disabled':'')}${termPage+1} / ${pages}${button('down','下一页','next',termPage+1>=pages?'disabled':'')}</div></div>`
}
function editTerm(original){
  dlg.innerHTML=`<form id="termForm"><div class="line"><h2 id="title">${original?'编辑':'添加'}术语</h2>${button('close','关闭','close')}</div>
    <label class="input">英文原词<input name="en" required maxlength="150" value="${html(original)}" placeholder="Attention"></label>
    <label class="input">中文译法<input name="zh" required maxlength="250" value="${html(original?state.terms[original]:'')}" placeholder="注意力"></label>
    <div class="status" role="status"></div>
    <div class="bar end">${action('close','取消')}<button class="primary">保存</button></div></form>`
  $('#termForm').onsubmit=async e=>{
    e.preventDefault()
    const en=e.target.elements.en.value.trim(),zh=e.target.elements.zh.value.trim()
    if(!validTerm(en,zh))return failure('请填写有效的英文和中文译法。')
    if(en!==original&&Object.hasOwn(s.terms,en)&&!confirm('覆盖同名术语现有的译法？'))return
    const data={...s.terms}
    if(original)delete data[original]
    data[en]=zh
    await settings({terms:data},'已保存术语')
    dlg.close()
  }
  dlg.showModal()
}
function validTerm(k,v){return k.trim()&&!['__proto__','constructor','prototype'].includes(k.trim())&&k.length<=150&&typeof v==='string'&&v.trim()&&v.length<=250}
function parseSite(text){
  const input=text.trim()
  if(input==='file'||input.startsWith('file://'))return 'file'
  try{
    const url=new URL(input.includes('://')?input:'https://'+input)
    if(!/^https?:$/.test(url.protocol)||!url.hostname||['__proto__','prototype','constructor'].includes(url.hostname))throw Error()
    return url.hostname
  }catch{throw Error('请输入有效的网址或域名。')}
}
function importJson(isTerms){
  const el=document.createElement('input')
  el.type='file';el.accept='.json,application/json'
  el.onchange=async()=>{
    try{
      const file=el.files[0]
      if(!file)return
      if(file.size>4*1024*1024)throw Error('文件需要小于 4 MB。')
      const source=JSON.parse((await file.text()).replace(/^\uFEFF/,''))
      if(!source||typeof source!=='object'||Array.isArray(source))throw Error('请使用有效的 JSON 对象。')
      const pairs=Object.entries(isTerms?source:source.terms||{})
      if(!pairs.every(([k,v])=>validTerm(k,v)))throw Error('词条格式无效，请使用英文原词和中文译法的键值对。')
      if(isTerms){
        if(confirm(`导入 ${pairs.length} 个词条并覆盖同名自定义术语？`))await settings({terms:{...s.terms,...Object.fromEntries(pairs)}},'已导入术语')
      }else{
        if(!Array.isArray(source.providers)||!source.sites||!Object.hasOwn(modeDesc,source.mode))throw Error('请使用 elctranslate 导出的设置文件。')
        const patch={terms:Object.fromEntries(pairs),sites:{},mode:source.mode,cacheMB:s.cacheMB}
        for(const [host,value] of Object.entries(source.sites)){
          if(!Object.hasOwn(policies,value))throw Error('网站规则无效。')
          patch.sites[parseSite(host)]=value
        }
        for(const k of ['enabled','ball','pdf','ocr','vision','local','privateMode','dict'])if(typeof source[k]==='boolean')patch[k]=source[k]
        if(typeof source.zhColor==='string'&&/^#[0-9a-f]{6}$/i.test(source.zhColor))patch.zhColor=source.zhColor.toLowerCase()
        if(Number.isInteger(source.cacheMB)&&source.cacheMB>=1&&source.cacheMB<=16384)patch.cacheMB=source.cacheMB
        patch.providers=source.providers.map(p=>({...p,id:crypto.randomUUID(),enabled:false,auto:false,apiKey:''}))
        if(confirm('用此文件替换现有偏好、网站规则、术语和服务列表？当前密钥将移除。导入的服务默认停用。'))await settings(patch,'已导入设置，请重新配置密钥')
      }
    }catch(e){failure(e instanceof SyntaxError?'无法解析文件，请检查 JSON 格式。':e)}
  }
  el.click()
}
async function prepare(){
  const b=$('[data-cmd="prepare"]')
  b.disabled=true
  function show(msg){
    downloadProgress=msg
    const el=$('#localState')
    if(el)el.textContent=msg
  }
  show('准备中，请保持此页开启…')
  let engine
  try{
    engine=await Translator.create({...localOpts,monitor(m){
      m.addEventListener('downloadprogress',e=>show('语言包下载中 · '+Math.round(e.loaded*100)+'%'))
    }})
    const t=await engine.translate('Hello, world!')
    if(!s.local)await save({local:true})
    availability='available'
    await ready('localReady')
    toast('Edge 原生语言包已就绪 · '+t)
  }catch(e){failure('未能准备 Edge 原生语言包。仍可使用内置英中离线模型，或检查网络和磁盘空间后重试。')}
  finally{engine?.destroy();downloadProgress='';await render()}
}
const editProvider=(idx,template)=>openProvider({dlg,state,index:idx,template,settings})
actions({
  reader:()=>launch('reader/index.html'),
  keys:()=>chrome.tabs.create({url:(navigator.userAgent.includes('Edg/')?'edge':'chrome')+'://extensions/shortcuts'}),
  prepare,refresh:()=>render(),
  tryLocal:async b=>{
    const sample=$('#localExample')
    sample.hidden=false
    b.disabled=true
    sample.innerHTML='<div class="sample"><p lang="en">We evaluate the accuracy of the model on three datasets.</p><p>正在本机翻译…</p></div>'
    const translated=sample.querySelector('p:last-child')
    try{
      translated.textContent=(await ready('localSample')).text
    }catch(e){translated.textContent='本地翻译未能启动。'+e.message}
    finally{b.disabled=false}
  },
  goServices:()=>{location.hash='services'},
  close:()=>dlg.close(),
  addProvider:()=>editProvider(-1),
  copyProvider:b=>{
    const src=s.providers[Number(b.closest('[data-index]').dataset.index)]
    if(src)editProvider(-1,{...src,id:crypto.randomUUID(),name:src.name+' 2'})
  },
  editProvider:b=>editProvider(Number(b.closest('[data-index]').dataset.index)),
  moveProvider:async b=>{
    const i=Number(b.closest('[data-index]').dataset.index),j=i+Number(b.dataset.step)
    const providers=s.providers.slice()
    if(!providers[j])return
    ;[providers[i],providers[j]]=[providers[j],providers[i]]
    await settings({providers})
  },
  removeProvider:async b=>{
    const i=Number(b.closest('[data-index]').dataset.index)
    if(confirm('移除该服务及其本机密钥？'))await settings({providers:s.providers.filter((_,n)=>n!==i)},'已移除服务')
  },
  removeSite:async b=>{
    const sites={...s.sites};delete sites[b.closest('[data-host]').dataset.host]
    await settings({sites},'已恢复全局规则')
  },
  importTerms:()=>importJson(true),
  exportTerms:()=>download(s.terms,'elctranslate-terms.json'),
  importSettings:()=>importJson(false),
  exportSettings:()=>download({...s,providers:s.providers.map(({apiKey,...rest})=>rest)},'elctranslate-settings.json'),
  addTerm:()=>editTerm(''),
  editTerm:b=>editTerm(b.closest('[data-term]').dataset.term),
  removeTerm:async b=>{
    const entries={...s.terms},key=b.closest('[data-term]').dataset.term
    if(!confirm('删除「'+key+'」的自定义译法？'))return
    delete entries[key];await settings({terms:entries},'已删除')
  },
  prev:()=>{termPage--;records();window.scrollTo(0,0)},
  next:()=>{termPage++;records();window.scrollTo(0,0)}
})
content.addEventListener('change',async e=>{
  const {toggle:key,policy}=e.target.dataset
  try{
    if(key){
      if(key.startsWith('service-')){
        const i=Number(key.slice(8))
        await settings({providers:s.providers.map((p,n)=>i===n?{...p,enabled:e.target.checked}:p)})
      }else await settings({[key]:e.target.checked})
    }
    if(policy!==undefined)await settings({sites:{...s.sites,[e.target.closest('[data-host]').dataset.host]:e.target.value}})
    if(e.target.id==='zhColorPicker')await settings({zhColor:e.target.value})
    if(e.target.id==='view'){termView=e.target.value;termPage=0;records()}
  }catch(e){failure(e);await render()}
})
content.addEventListener('click',async e=>{
  const mode=e.target.closest('[data-mode]')?.dataset.mode
  if(mode)await settings({mode})
  const color=e.target.closest('[data-color]')?.dataset.color
  if(color)await settings({zhColor:color})
})
content.addEventListener('submit',async e=>{
  e.preventDefault()
  if(e.target.id==='addSite')await settings({sites:{...s.sites,[parseSite($('#siteName').value)]:$('#policy').value}},'已更新网站规则')
  if(e.target.id==='limit'){
    const mb=Number($('#limitInput').value)
    if(mb*1048576<state.stats.bytes&&!confirm('现有缓存超出新上限，将删除部分译文。继续？'))return
    await settings({cacheMB:mb},'已应用缓存上限')
  }
  if(e.target.id==='clear'){
    const site=$('#filterSite').value.trim()?parseSite($('#filterSite').value):''
    const period=Number($('#since').value)
    if(!confirm('清理'+(site||'所有网站')+' · '+$('#since').selectedOptions[0].textContent+'的翻译缓存？此操作无法撤销。'))return
    await ready('clear',{site,since:period?Date.now()-period:0})
    await render();toast('已清理匹配的缓存')
  }
})
async function render(){
  const version=++rev
  const result=await ready('state')
  if(rev!==version)return
  state=result;s=state.settings
  section=Object.hasOwn(sections,location.hash.slice(1))?location.hash.slice(1):'services'
  document.querySelectorAll('nav a').forEach(el=>el.setAttribute('aria-current',el.dataset.section===section?'page':'false'))
  document.title=sections[section][1]+' · elctranslate'
  content.innerHTML=`<h1>${sections[section][1]}</h1><p class="intro">${sections[section][2]}</p>`+({services,general,terms,privacy,cache})[section]()
  if(section==='terms'){
    records()
    $('#search').oninput=e=>{filter=e.target.value;termPage=0;records()}
  }
  if(section==='general'&&chrome.commands)
    for(const item of await chrome.commands.getAll()){
      const el=document.getElementById(item.name)
      if(el)el.textContent=item.shortcut?.replaceAll('+',' + ')||'未设置'
    }
}
window.addEventListener('hashchange',()=>{if(dlg.open)dlg.close();render();window.scrollTo(0,0)})
window.addEventListener('focus',()=>{if(!dlg.open&&['BODY','A'].includes(document.activeElement?.tagName))render()})
dlg.addEventListener('close',()=>{dlg.replaceChildren()})
localStatus().then(value=>{
  availability=value
  if(!downloadProgress&&section==='services'&&$('#localState'))$('#localState').closest('section').outerHTML=localPanel()
})
await render()
