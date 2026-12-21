import {offline} from './mt/offline.js';
const lang={sourceLanguage:'en',targetLanguage:'zh'};
let current, ocrTail=Promise.resolve();
async function translator(){
  if(!globalThis.Translator)throw Error('此环境不支持 Edge 本地翻译');
  const available=await Translator.availability(lang);
  if(available!=="available")throw Error("Edge 语言包尚未就绪");
  return Translator.create(lang);
}
async function execute(m) {
  if(m.op==='ocr') {
    const task=ocrTail.then(async()=>{
      const {recognize}=await import('./ocr/index.js');
      return {text:await recognize(m.dataUrl)};
    });
    ocrTail=task.catch(()=>{});
    return task;
  }
  if(m.op==='reset'){current=null;return {ok:true}}
  try {
    const model=await (current??=translator());
    return {text:await model.translate(m.text,{signal:AbortSignal.timeout(2500)})};
  } catch(e) {
    return {text:await offline(m.text)};
  }
}
chrome.runtime.onMessage.addListener((m,sender,respond)=>{
  if(m.target!=='local'||sender.id!==chrome.runtime.id)return;
  execute(m).then(respond,e=>respond({error:e.message}));
  return true;
});
