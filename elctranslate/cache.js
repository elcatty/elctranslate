let connection, writeChain = Promise.resolve();
function db() {
  if (!connection) connection = new Promise((resolve,reject)=>{
    const req = indexedDB.open("lume-cache",1);
    req.onupgradeneeded=()=>{
      const data=req.result.createObjectStore("items",{keyPath:"id"});
      data.createIndex("used","used");
      req.result.createObjectStore("meta");
    };
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>{connection=null; reject(req.error)};
  });
  return connection;
}
function result(r) {
  return new Promise((res,rej)=>{
    r.onsuccess=()=>res(r.result);
    r.onerror=()=>rej(r.error);
  });
}
export async function hash(source) {
  const digest = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(source));
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function size() {
  const tx=(await db()).transaction("meta");
  return (await result(tx.objectStore("meta").get("totals")))||{bytes:0,entries:0};
}
export async function lookup(key) {
  const tx=(await db()).transaction("items","readwrite");
  const data=tx.objectStore("items"), row=await result(data.get(key));
  if(!row)return;
  if(Date.now()-row.used>120000) {
    row.used=Date.now();
    data.put(row);
  }
  return {text:row.text, quality:row.quality,cached:true};
}
function mutate(change) {
  const work=writeChain.then(async()=>{
    const tx=(await db()).transaction(["items","meta"],"readwrite");
    const finish=new Promise((res,rej)=>{tx.oncomplete=res;tx.onabort=()=>rej(tx.error)});
    const meta=tx.objectStore("meta");
    const totals=(await result(meta.get("totals")))||{bytes:0,entries:0};
    await change(tx.objectStore("items"),totals);
    meta.put(totals,"totals");
    await finish;
  });
  writeChain=work.catch(()=>{});
  return work;
}
function evict(data,totals,filter,until=()=>false) {
  return new Promise((resolve,reject)=>{
    const req=data.index("used").openCursor();
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{
      const cur=req.result;
      if(!cur || until())return resolve();
      if(filter(cur.value)){
        totals.bytes-=cur.value.bytes;
        totals.entries--;
        cur.delete();
      }
      cur.continue();
    };
  });
}
export function clear(site,since=0) {
  return mutate(async(data,t)=>{
    if(!site && !since) {
      data.clear(); t.bytes=t.entries=0;
    } else await evict(data,t,row=>(!site || row.site===site) && row.used>=since);
  });
}
export function trim(mb) {
  return mutate((data,t)=>evict(data,t,()=>true,()=>t.bytes<=mb*1048576));
}
export function persist(id,site,{text,quality},limit) {
  if(!text || !limit)return;
  return mutate(async(data,t)=>{
    const prior=await result(data.get(id));
    if(prior?.quality==="ai" && quality==="quick")return;
    const bytes=new TextEncoder().encode(text).byteLength+256+site.length*2;
    const used=Date.now();
    if(!prior)t.entries++;
    t.bytes+=bytes-(prior?.bytes||0);
    data.put({id,site,text,quality,used,bytes});
    if(t.bytes>limit*1048576)await evict(data,t,()=>true,()=>t.bytes<limit*1048576*.92);
  });
}
