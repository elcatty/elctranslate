import * as cache from './cache.js';
import {builtins} from './terms.js';
import {translate,recognize} from './engine.js';
import {lookupDictionary,canDictionary} from './dictionary.js';
import {report,restored,probe,localMessage,resetHealth,channelCount} from './services.js';
const root=chrome.runtime.getURL(''), ok={ok:true};
const defaults={enabled:true,mode:'smart',ball:true,ballY:0.6,zhColor:'#3a5a78',pdf:true,ocr:false,vision:false,local:true,privateMode:false,dict:true,
  cacheMB:1024,sites:{},providers:[],terms:{}};
let settings, revision=0;
const pages=new Map();
function page(id){
  if(!pages.has(id))pages.set(id,{id,rev:0});
  return pages.get(id);
}
const ready=Promise.all([restored,
  chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'}),
  chrome.storage.local.get('settings').then(r=>{
    settings={...defaults,...r.settings};
    if(settings.zhColor==='#1f56b5')settings.zhColor='#3a5a78';
  }),
  chrome.storage.session.get('scopes').then(r=>{for(const [id,v] of Object.entries(r.scopes||{}))page(+id).override=v})
]);
function saveScopes(){
  return chrome.storage.session.set({scopes:Object.fromEntries([...pages].filter(([,p])=>p.override!=null).map(([id,p])=>[id,p.override]))});
}
function siteOf(url){
  try{
    const u=new URL(url);
    if(u.protocol==='file:'||url.startsWith(root+'reader/'))return 'file';
    return /^https?:$/.test(u.protocol)?u.hostname:'';
  }catch{return ''}
}
function policy(site){
  const rules=settings.sites;
  let key=site;
  while(key){
    if(Object.hasOwn(rules,key))return rules[key];
    key=key.includes('.')?key.slice(key.indexOf('.')+1):'';
  }
}
async function policyContext(m,sender){
  const ui=sender.url?.startsWith(root+'ui/'), reader=sender.url?.startsWith(root+'reader/');
  const target=ui && Number.isInteger(m.tabId)?await chrome.tabs.get(m.tabId).catch(()=>null):sender.tab;
  const tabId=target?.id;
  const current=page(tabId);
  if(reader && m.url)current.pdfSite=siteOf(m.url)||'file';
  const main=siteOf(target?.url);
  const site=reader?(current.pdfSite||main||'file'):ui?(current.pdfSite||main):siteOf(sender.url)||main;
  const topRule=policy(main),rule=policy(site);
  const disabled=rule==='off'||topRule==='off';
  const enabled=!disabled&&(current.override??(rule==='on'||topRule==='on'||settings.enabled));
  const localOnly=disabled||rule==='local'||topRule==='local';
  const privateMode=!!(settings.privateMode||target?.incognito);
  const rev=revision,seq=current.rev;
  return {ui,reader,settings,localOnly,privateMode,enabled,site,disabled,tabId,current,
    revision:rev+'.'+seq,background:target?.active===false,
    stale:()=>rev!==revision||current.rev!==seq};
}
async function signal(type='changed',tabId){
  const tabs=tabId!=null?[{id:tabId}]:await chrome.tabs.query({});
  const notice={type,tabId};
  for(const tab of tabs)if(tab.id!=null)chrome.tabs.sendMessage(tab.id,notice).catch(()=>{});
  chrome.runtime.sendMessage(notice).catch(()=>{});
}
async function mime(){
  const api=globalThis.browser?.mimeHandler||chrome.mimeHandler;
  if(!api?.setMimeHandlerOptions)return;
  const enabled=!!(settings.pdf && (settings.enabled||Object.values(settings.sites).includes('on')));
  await api.setMimeHandlerOptions('application/pdf',{enabled}).catch(()=>{});
}
function validate(s){
  if(!['smart','academic','fast'].includes(s.mode))throw Error('无效的翻译模式');
  if(!Array.isArray(s.providers) || s.providers.some(p=>!p.id||!['openai','deepl','libre'].includes(p.type)||p.id in Object.prototype||p.id==='_chrome')) throw Error('请检查服务配置');
  if(!s.sites||!s.terms)throw Error('请检查网站和术语设置');
  for(const [k,v] of Object.entries(s.terms))if(!k.trim()||k.length>160||typeof v!=='string'||!v.trim()||v.length>400)throw Error('术语和译法不能为空或过长');
  s.cacheMB=Math.max(0,Math.min(32768,Number(s.cacheMB)||0));
  s.ballY=Math.max(0.05,Math.min(0.95,Number(s.ballY)||0.6));
  s.zhColor=/^#[0-9a-f]{6}$/i.test(s.zhColor)?s.zhColor.toLowerCase():'#3a5a78';
  return s;
}
async function save(patch){
  const old=settings;
  const changes=Object.fromEntries(Object.entries(patch).filter(([k])=>Object.hasOwn(defaults,k)));
  settings=validate({...settings,...changes});
  if(changes.providers||'local' in changes)resetHealth();
  if(Object.keys(changes).some(k=>k!=='ball'&&k!=='ballY'&&k!=='cacheMB'&&k!=='zhColor'))revision++;
  if('enabled' in changes){
    for(const p of pages.values())delete p.override;
    await saveScopes();
  }else if(changes.sites){
    const changedHosts=new Set([...Object.keys(old.sites),...Object.keys(changes.sites)].filter(k=>old.sites[k]!==changes.sites[k]));
    if(changedHosts.size){
      for(const [id,p] of pages.entries()){
        if(p.override==null)continue;
        const tab=await chrome.tabs.get(id).catch(()=>null);
        const host=p.pdfSite||siteOf(tab?.url);
        if(!host||[...changedHosts].some(k=>host===k||host.endsWith('.'+k)))delete p.override;
      }
      await saveScopes();
    }
  }
  if(settings.privateMode && !old.privateMode)for(const p of pages.values()){delete p.selection;delete p.info}
  await chrome.storage.local.set({settings});
  if(settings.cacheMB!==old.cacheMB)await cache.trim(settings.cacheMB);
  await mime();await signal();
  return ok;
}
async function scope(env,m){
  if(m.scope==='global')return save({enabled:!!m.enabled});
  if(m.scope==='site')return save({sites:{...settings.sites,[env.site]:m.enabled?'on':'off'}});
  env.current.override=!!m.enabled;
  env.current.rev++;
  await saveScopes();
  await signal('changed',env.tabId);
  return ok;
}
async function handle(m,sender){
  if(m.type==='panel'){
    await openPanel(sender.tab?.id??m.tabId);
    return ok;
  }
  await ready;
  const env=await policyContext(m,sender);
  const {ui,enabled,localOnly,privateMode,site,tabId,current}=env;
  switch(m.type){
    case 'state':{
      const showKeys=ui && sender.url.startsWith(root+'ui/settings.html');
      const enriched={...settings,providers:settings.providers.map(p=>({...p,channels:channelCount(p)}))};
      const safe=showKeys?enriched:{...enriched,providers:enriched.providers.map(({apiKey,baseUrl,...p})=>ui?{...p,baseUrl}:p)};
      const {health,stats}=report();
      return {settings:safe,site,enabled,disabled:env.disabled,mode:settings.mode,localOnly,privateMode,terms:{...builtins,...settings.terms},
        health,stats:ui?{...stats,...await cache.size().catch(()=>({bytes:0,entries:0}))}:{},tabId,selection:ui?current.selection||'':'',info:current.info};
    }
    case 'save':{
      if(ui)return save(m.patch);
      const keys=Object.keys(m.patch||{});
      if(keys.length===1 && (typeof m.patch.ball==='boolean' || Number.isFinite(m.patch.ballY)))return save(m.patch);
      break;
    }
    case 'scope':
      if(ui||m.scope==='page')return scope(env,m);
      break;
    case 'status': if(!sender.frameId||env.reader)current.info=m.info;return ok;
    case 'selection':
      current.selection=String(m.text||'').slice(0,16000);
      chrome.runtime.sendMessage({type:'selectionChanged',tabId}).catch(()=>{});
      return ok;
    case 'translate':
      if(env.disabled||(!enabled&&!ui))throw Error('此页面翻译已关闭');
      return translate(m,env);
    case 'dictionary':{
      const word=m.word||m.text;
      if(!settings.dict)throw Error('在线词典详解已关闭，可在设置中开启');
      if(env.localOnly)throw Error('此网站仅限本地，已跳过在线词典');
      if(!canDictionary(word))throw Error('请选择一个英文单词或短语');
      return lookupDictionary(word,{privateMode:env.privateMode,cacheMB:settings.cacheMB});
    }
    case 'dictionaryPage':{
      const word=String(m.word||m.text||'').trim().slice(0,60);
      await chrome.tabs.create({url:root+'ui/dictionary.html'+(word?'?word='+encodeURIComponent(word):'')});
      return ok;
    }
    case 'vision':case 'ocr':
      if(!enabled)throw Error('此页已关闭翻译');
      return recognize(m,env);
    case 'test':case 'models':
      if(ui)return probe(m.provider,m.type==='models');
      break;
    case 'localSample':
      if(ui)return localMessage('translate',{text:'We evaluate the accuracy of the model on three datasets.'});
      break;
    case 'clear':
      if(ui){
        revision++;await cache.clear(m.site,Number(m.since)||0);
        return ok;
      }
      break;
    case 'retry':
      resetHealth();
      await signal('retryNow',tabId);return ok;
    case 'localReady':
      if(ui){
        resetHealth('_chrome');
        await localMessage('reset',{}).catch(()=>{});
        await signal('retryNow');return ok;
      }
      break;
    case 'settings':await chrome.runtime.openOptionsPage();return ok;
    case 'reader':await chrome.tabs.create({url:root+'reader/index.html'});return ok;
  }
  throw Error('无法执行此项操作');
}
chrome.runtime.onMessage.addListener((m,sender,respond)=>{
  if(!m||m.target||sender.id!==chrome.runtime.id||['changed','retryNow','selectionChanged'].includes(m.type))return;
  handle(m,sender).then(respond,e=>respond({error:e.message||'此操作未完成'}));
  return true;
});
function forget(id){
  const p=pages.get(id);
  if(!p)return;
  p.rev++;pages.delete(id);
  if(p.override!=null)saveScopes();
}
chrome.tabs.onRemoved.addListener(id=>ready.then(()=>forget(id)));
chrome.tabs.onUpdated.addListener((id,info)=>{
  if(info.status==='loading')ready.then(()=>forget(id));
});
function openPanel(tabId){
  return chrome.sidePanel.open({tabId}).catch(()=>chrome.tabs.create({url:root+'ui/panel.html?tabId='+encodeURIComponent(tabId)})).catch(()=>{});
}
function setupMenus(){
  chrome.contextMenus.removeAll(()=>{
    const create=item=>chrome.contextMenus.create(item,()=>void chrome.runtime.lastError);
    create({id:'elctranslate-selection',title:'用 elctranslate 翻译“%s”',contexts:['selection']});
    create({id:'elctranslate-panel',title:'打开 elctranslate 阅读助手',contexts:['page','selection','link']});
  });
}
chrome.contextMenus.onClicked.addListener((info,tab)=>{
  const tabId=tab?.id;
  if(tabId==null)return;
  if(info.menuItemId==='elctranslate-selection'){
    const current=page(tabId);
    if(info.selectionText)current.selection=String(info.selectionText).slice(0,16000);
    chrome.runtime.sendMessage({type:'selectionChanged',tabId}).catch(()=>{});
    void openPanel(tabId);
  }else if(info.menuItemId==='elctranslate-panel'){
    void openPanel(tabId);
  }
});
chrome.commands.onCommand.addListener(async(cmd,tab)=>{
  if(!tab?.id)return;
  if(cmd==='show-reader')return openPanel(tab.id);
  await ready;
  if(cmd==='toggle-page'){
    const env=await policyContext({},{tab,url:tab.url});
    if(!env.disabled)await scope(env,{scope:'page',enabled:!env.enabled});
  }
});
chrome.runtime.onInstalled.addListener(async({reason})=>{
  setupMenus();
  await ready;await mime();
  if(reason==='install')await chrome.runtime.openOptionsPage();
});
chrome.runtime.onStartup.addListener(()=>{setupMenus();ready.then(mime)});
