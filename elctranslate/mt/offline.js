// The worker, WASM library, model, shortlist and both vocabularies ship with the extension.
const pair={from:'en',to:'zh'};
let engine, ready, seq=0, release;
const queue=new Map();
function dispose(reason){
  engine?.terminate();
  clearTimeout(release);engine=ready=null;
  for(const task of queue.values())task.reject(Error(reason||'离线翻译已停止'));
  queue.clear();
}
function rpc(name,args,transfer=[]){
  const id=++seq;
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>dispose('离线模型运行超时'),18000);
    queue.set(id,{resolve:r=>{clearTimeout(timer);resolve(r)},reject:e=>{clearTimeout(timer);reject(e)}});
    engine.postMessage({id,name,args},transfer);
  });
}
async function load(){
  engine=new Worker(new URL('./translator-worker.js',import.meta.url));
  engine.onmessage=({data:{id,result,error}})=>{
    const task=queue.get(id);queue.delete(id);
    if(error)task?.reject(Error(error.message||'离线英译中模型不可用'));
    else task?.resolve(result);
  };
  engine.onerror=e=>dispose(e.message);
  const files=['model.enzh.intgemm.alphas.bin','lex.50.50.enzh.s2t.bin','srcvocab.enzh.spm','trgvocab.enzh.spm'];
  const [_,model,shortlist,src,trg]=await Promise.all([
    rpc('initialize',[{cacheSize:0}]), ...files.map(async file=>{
      const res=await fetch(new URL(file,import.meta.url));
      if(!res.ok)throw Error('离线模型文件不完整');
      return res.arrayBuffer();
    })
  ]);
  await rpc('loadTranslationModel',[pair,{model,shortlist,vocabs:[src,trg]}],[model,shortlist,src,trg]);
}
export async function offline(text){
  clearTimeout(release);
  try {
    await (ready??=load());
    const result=await rpc('translate',[{models:[pair],texts:[{text,html:false,qualityScores:false}]}]);
    const value=result?.[0]?.target?.text?.trim();
    if(!value)throw Error('离线模型未产生译文');
    return value;
  } catch(e) {
    dispose();throw e;
  } finally {release=setTimeout(()=>dispose(),120000)}
}
