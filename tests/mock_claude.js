(()=>{const K='mockdb';const load=()=>JSON.parse(localStorage.getItem(K)||'{}');const save=d=>localStorage.setItem(K,JSON.stringify(d));
const subs=[];const merge=(a,b)=>{for(const k in b){if(b[k]&&typeof b[k]==='object'&&!Array.isArray(b[k])&&a[k]&&typeof a[k]==='object')merge(a[k],b[k]);else a[k]=b[k];}return a};
const snapDoc=(id,v)=>({id,exists:v!==undefined,data:()=>v,metadata:{fromCache:false,hasPendingWrites:false}});
function notify(){for(const s of subs)s();}
window.addEventListener('storage',e=>{if(e.key===K)notify()});
function docRef(path){const id=path.split('/').pop();return{id,path,
 async get(){return snapDoc(id,load()[path])},
 async set(v){const d=load();d[path]=JSON.parse(JSON.stringify(v));save(d);notify()},
 async update(v){const d=load();if(!d[path])throw{code:'invalid_argument',message:'missing'};merge(d[path],JSON.parse(JSON.stringify(v)));save(d);notify()},
 onSnapshot(next){let last;const f=()=>{const v=JSON.stringify(load()[path]);if(v!==last){last=v;next(snapDoc(id,load()[path]))}};subs.push(f);setTimeout(f,10);return()=>{}}}}
function coll(cp){const list=()=>{const d=load();return Object.keys(d).filter(p=>p.startsWith(cp+'/')&&p.split('/').length===cp.split('/').length+1).sort().map(p=>snapDoc(p.split('/').pop(),d[p]))};
 return{doc:id=>docRef(cp+'/'+id),async get(){const docs=list();return{docs,size:docs.length,empty:!docs.length,docChanges:()=>[],metadata:{fromCache:false}}},
 onSnapshot(next){let prev={};const f=()=>{const docs=list();const ch=[];const now={};for(const d of docs){const j=JSON.stringify(d.data());now[d.id]=j;if(!(d.id in prev))ch.push({type:'added',doc:d});else if(prev[d.id]!==j)ch.push({type:'modified',doc:d});}
  for(const k in prev)if(!(k in now))ch.push({type:'removed',doc:snapDoc(k,{})});prev=now;if(ch.length||!f.once){f.once=1;next({docs,size:docs.length,empty:!docs.length,docChanges:()=>ch,metadata:{fromCache:false,hasPendingWrites:false}})}};subs.push(f);setTimeout(f,10);return()=>{}}}}
const who=sessionStorage.getItem('who')||'u_raquel';
const user={async can(n){return sessionStorage.getItem('ro')?false:true},async me(){return{id:who,name:who==='u_raquel'?'Raquel Prieto':'Lucía',isOwner:who==='u_raquel'}},async profiles(ids){const o={};for(const i of ids)o[i]={id:i,name:i==='u_raquel'?'Raquel Prieto':i==='u_lucia'?'Lucía':''};return o},async id(){return who}};
window.__saved=null;
const downloads={async save({filename,data}){window.__saved={filename,size:data.size};const a=document.createElement('a');a.href=URL.createObjectURL(data);a.download=filename;document.body.appendChild(a);a.click();return{status:'saved'}}};
window.claude={use:async n=>{await new Promise(r=>setTimeout(r,30));return({db:{doc:docRef,collection:coll},user,downloads})[n]||null}};})();
