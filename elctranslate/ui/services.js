import {html,icon,button,toggle,ready,$,failure,num} from './common.js'
const types={openai:'OpenAI 兼容',deepl:'DeepL',libre:'LibreTranslate'}
const hints={openai:'https://agi.tongji.edu.cn/v1',deepl:'https://api-free.deepl.com/v2',libre:'https://libretranslate.com'}
export function providers(state){
  if(!state.settings.providers.length)return `<div class="block add">
   <span class="serviceLogo">${icon('server',23)}</span><div class="grow"><b>连接学校 API</b><p class="sub">使用 OpenAI 兼容接口精翻论文。也可添加 DeepL 或 LibreTranslate，作为快速翻译的备用服务。</p></div>
   <button data-cmd="addProvider" class="icon" title="添加在线服务" aria-label="添加在线服务">${icon('right')}</button></div>`
  return `<div class="block providerList">${state.settings.providers.map((p,i,arr)=>{
    const health=state.health?.[p.id],stalled=health?.until>Date.now()
    const role=!p.enabled?'已停用':!p.auto?'仅手动':p.backup?'故障备用':'并发派发'
    const ch=(Number(p.channels)||1)>1?p.channels+' 路并发':''
    const desc=[types[p.type],p.type==='openai'?p.model:'',ch,role,p.vision?'允许图片':''].filter(Boolean).map(html).join(' · ')
    return `<div class="row provider" data-index="${i}">
      <span class="rank">${i+1}</span>
      <div class="grow"><b>${html(p.name)}</b><span class="sub">${desc}</span>
      ${p.maxChars?`<span class="sub">每月上限 ${num(p.maxChars)} 字符</span>`:''}
      ${p.enabled&&health?.reason?`<span class="sub danger">${stalled?'已暂缓':'上次请求'} · ${html(health.reason)}</span>`:''}</div>
      <div class="bar">${button('up','提高优先级','moveProvider',`data-step="-1" ${i?'':'disabled'}`)}
        ${button('down','降低优先级','moveProvider',`data-step="1" ${i<arr.length-1?'':'disabled'}`)}
        ${button('copy','复制服务（快速添加多模型或多密钥）','copyProvider')}
        ${button('edit','编辑和测试服务','editProvider')}${button('trash','移除服务','removeProvider')}
        ${toggle('service-'+i,'启用 '+p.name,p.enabled)}
      </div>
    </div>`
  }).join('')}</div>`
}
function validURL(value){
  let url
  try{url=new URL(value.trim())}catch{throw Error('需要完整的 API 地址，如 https://api.example.edu/v1。')}
  const localhost=['localhost','127.0.0.1','[::1]'].includes(url.hostname)
  if(!(url.protocol==='https:'||(localhost&&url.protocol==='http:'))||url.username||url.password||url.search||url.hash)
    throw Error('请填写不含凭据和查询参数的 HTTPS 地址。本地服务也支持 HTTP。')
  return url
}
export function openProvider({dlg,state,index,template,settings}){
  const list=state.settings.providers.slice()
  const p=list[index]||template||{id:crypto.randomUUID(),type:'openai',name:'',baseUrl:'',apiKey:'',model:'',enabled:true,auto:true,backup:false,vision:false,timeout:8,concurrency:4,maxChars:0}
  const check=(k,label)=>`<label class="check"><input type="checkbox" name="${k}" ${p[k]?'checked':''}>${label}</label>`
  dlg.innerHTML=`<form id="providerForm" autocomplete="off">
    <div class="line"><h2 id="title">${index<0?'添加在线服务':'编辑服务'}</h2>${button('close','关闭','close')}</div>
    <div class="formgrid">
      <label class="input">接口类型<select name="type">${Object.entries(types).map(([k,v])=>`<option value="${k}" ${p.type===k?'selected':''}>${v}</option>`).join('')}</select></label>
      <label class="input">服务名称<input name="name" maxlength="60" required placeholder="学校 API" value="${html(p.name)}"></label>
    </div>
    <div class="input"><div class="line"><label for="baseUrl">API 地址 · Base URL</label><button type="button" id="presetSchool" class="link" data-ai>填入同济地址</button></div><input id="baseUrl" type="url" name="baseUrl" required maxlength="1000" spellcheck="false" placeholder="${hints[p.type]}" value="${html(p.baseUrl)}"></div>
    <label class="input">密钥 · API Key<div class="field">
      <input name="apiKey" id="secret" type="password" spellcheck="false" maxlength="4096" autocomplete="new-password" placeholder="可填单个密钥，或英文逗号分隔多个密钥轮询">
      ${button('eye','显示或隐藏密钥','showKey')}</div></label>
    <p class="note">密钥仅保存在本机扩展中，未单独加密。更改服务地址的域名会清空密钥。</p>
    <div class="input" data-ai><label for="model">模型名称</label><div class="bar">
      <input class="grow" id="model" name="model" spellcheck="false" maxlength="1024" list="models" placeholder="单个或多个模型 ID（英文逗号分隔）" value="${html(p.model)}">
      <datalist id="models"></datalist><button id="loadModels" type="button">获取列表</button>
    </div><div class="bar" id="choiceBar" hidden><select class="grow" id="modelChoice" aria-label="可用模型" hidden></select><button id="appendModel" type="button" hidden>＋追加</button></div></div>
    <div class="formgrid limits">
      <label class="input">并发数<input type="number" required min="1" max="12" name="concurrency" value="${Number(p.concurrency)||4}"></label>
      <label class="input">超时（秒）<input type="number" required min="1" max="28" name="timeout" value="${Number(p.timeout)||8}"></label>
      <label class="input">每月原文字符上限<input type="number" required min="0" max="999999999999" name="maxChars" value="${Number(p.maxChars)||0}"></label>
    </div>
    <p class="note">上限为 0 时不限制字符数。图片、上下文及模型输出可能另计费用。</p>
    <div class="checks">${check('enabled','启用服务')}${check('auto','允许自动调用')}${check('backup','仅作故障备用')}<span data-ai>${check('vision','允许处理图片')}</span></div>
    <p class="note">自动调用会将网页和 PDF 正文发送至此服务，也可能产生费用。</p>
    <div class="status" role="status"></div>
    <div class="line"><button type="button" id="test">${icon('bolt',16)}测试连接</button><div class="bar"><button type="button" data-cmd="close">取消</button><button class="primary" id="save">保存</button></div></div>
  </form>`
  const form=$('#providerForm')
  const fields=form.elements
  const msg=$('.status',form)
  const say=(text,color='')=>{msg.className='status '+color;msg.textContent=text}
  const ai=()=>fields.type.value==='openai'
  const sync=()=>{
    form.querySelectorAll('[data-ai]').forEach(el=>el.hidden=!ai())
    fields.model.required=ai()
    fields.baseUrl.placeholder=hints[fields.type.value]
  }
  fields.apiKey.value=p.apiKey||''
  $('#presetSchool').onclick=()=>{
    if(!fields.name.value.trim())fields.name.value='同济 API'
    fields.baseUrl.value='https://agi.tongji.edu.cn/v1'
    keyOrigin=origin()
    $('#choiceBar').hidden=true;$('#modelChoice').hidden=true;$('#appendModel').hidden=true;$('#models').replaceChildren();say('')
  }
  fields.type.onchange=()=>{
    fields.baseUrl.value='';fields.apiKey.value='';fields.model.value='';fields.vision.checked=false
    $('#choiceBar').hidden=true;$('#modelChoice').hidden=true;$('#appendModel').hidden=true;$('#models').replaceChildren();sync()
  }
  let keyOrigin=''
  function origin(){try{return new URL(fields.baseUrl.value).origin}catch{return ''}}
  fields.apiKey.oninput=()=>{keyOrigin=origin()}
  keyOrigin=origin()
  fields.baseUrl.oninput=()=>{
    if(keyOrigin&&origin()!==keyOrigin&&fields.apiKey.value){
      fields.apiKey.value='';keyOrigin='';say('地址已更改，请重新填写密钥。')
    }
    $('#choiceBar').hidden=true;$('#modelChoice').hidden=true;$('#appendModel').hidden=true;$('#models').replaceChildren()
  }
  form.oninput=()=>{if(!msg.textContent.startsWith('地址已更改'))say('')}
  $('[data-cmd="showKey"]',form).onclick=()=>{fields.apiKey.type=fields.apiKey.type==='password'?'text':'password'}
  function read(){
    const obj=Object.fromEntries(new FormData(form))
    const url=validURL(obj.baseUrl)
    if(keyOrigin&&url.origin!==keyOrigin&&obj.apiKey)throw Error('地址已更改，请重新填写密钥。')
    return {id:p.id,name:obj.name.trim(),type:obj.type,baseUrl:obj.baseUrl.trim(),
      apiKey:obj.apiKey.trim(),model:ai()?obj.model.trim():'',enabled:!!obj.enabled,auto:!!obj.auto,backup:!!obj.backup,
      vision:ai()&&!!obj.vision,timeout:Number(obj.timeout),concurrency:Number(obj.concurrency),maxChars:Number(obj.maxChars)}
  }
  async function test(type){
    const btns=[...form.querySelectorAll('#save,#test,#loadModels')]
    try{
      const provider=read()
      if(type==='test'&&ai()&&!provider.model)return fields.model.reportValidity()
      btns.forEach(b=>b.disabled=true)
      say(type==='test'?'正在发送示例文本…':'正在获取模型…')
      const result=await ready(type,{provider})
      if(!form.isConnected)return
      if(type==='models'){
        if(!result.models?.length)throw Error('未获取到模型，请手动填写模型 ID。')
        const options=result.models.map(m=>`<option value="${html(m)}">${html(m)}</option>`).join('')
        $('#models').innerHTML=options
        $('#modelChoice').innerHTML='<option value="">选择模型</option>'+options
        $('#choiceBar').hidden=false;$('#modelChoice').hidden=false;$('#appendModel').hidden=false
        say(`已获取 ${result.models.length} 个模型`,'success')
      }else{
        say(`连接成功 · ${num(result.ms)} ms　${String(result.text||'').slice(0,220)}`,'success')
      }
    }catch(e){if(form.isConnected)failure(e)}
    finally{btns.forEach(b=>b.disabled=false)}
  }
  $('#modelChoice').onchange=e=>{if(e.target.value&&!fields.model.value.trim())fields.model.value=e.target.value}
  $('#appendModel').onclick=()=>{
    const val=$('#modelChoice').value.trim()
    if(!val)return
    const cur=fields.model.value.split(/[,，\r\n]+/).map(s=>s.trim()).filter(Boolean)
    if(!cur.includes(val))cur.push(val)
    fields.model.value=cur.join(', ')
  }
  $('#loadModels').onclick=()=>test('models')
  $('#test').onclick=()=>test('test')
  form.onsubmit=async e=>{
    e.preventDefault()
    const obj=read()
    if(!obj.name)throw Error('请输入服务名称。')
    if(ai()&&!obj.model)throw Error('请填写模型名称。')
    if(index===-1)list.push(obj)
    else list[index]=obj
    $('#save').disabled=true
    try{await settings({providers:list},'已保存服务');dlg.close()}
    catch(err){if(index===-1)list.pop();throw err}
    finally{const save=$('#save');if(save)save.disabled=false}
  }
  sync()
  dlg.showModal()
}
