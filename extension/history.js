'use strict';
const fs=require('fs');
const path=require('path');
const os=require('os');
const crypto=require('crypto');
const {portable,verifyAuditDestination}=require('./scanner');
const {snapshot,defaults}=require('./snapshot');
const STAGES=['clean','post-deployment','post-patching','maintenance'];
const FORMAT='vortex-mod-verifier.history';
const MAX_BYTES=256*1024*1024;
function historyDirectory(){return path.join(process.env.APPDATA||path.join(os.homedir(),'.config'),'Vortex','ModVerifierSnapshots');}
function wrap(state,game,audit,stage){
 if(!STAGES.includes(stage)||audit.gameId!==game)throw Error('Invalid snapshot stage or game.');
 return {format:FORMAT,schemaVersion:1,stage,capturedAt:audit.finishedAt,configuration:snapshot(state,game,defaults()),audit};
}
function normalize(input){
 const a=input?.format===FORMAT&&input.schemaVersion===1?input.audit:input;
 if(a?.format!=='vortex-mod-verifier.installation'||a.schemaVersion!==1||typeof a.gameId!=='string'||!Array.isArray(a.files)||a.files.length>250000||typeof a.complete!=='boolean')throw Error('Not a supported installation snapshot.');
 return a;
}
function index(a,insensitive){
 const m=new Map();
 for(const f of a.files){
  if(!f||portable(f.path)!==f.path||!Number.isSafeInteger(f.size)||f.size<0||!Number.isFinite(f.mtimeMs)||f.sha256!==undefined&&!/^[a-f0-9]{64}$/.test(f.sha256))throw Error('Invalid snapshot file entry.');
  const k=insensitive?f.path.toLowerCase():f.path;
  if(m.has(k))throw Error('Duplicate snapshot path: '+f.path);
  m.set(k,f);
 }
 return m;
}
function ownership(f){
 const claims=Array.isArray(f.claims)?f.claims.map(c=>JSON.stringify([c?.manifest,c?.modId??null,!!c?.merged])).sort():[];
 return JSON.stringify([f.provenance??null,claims]);
}
function brief(f){return {path:f.path,size:f.size,mtimeMs:f.mtimeMs,sha256:f.sha256,provenance:f.provenance};}
function compare(before,after){
 const a=normalize(before),b=normalize(after);
 if(a.gameId!==b.gameId)throw Error('Cannot compare different games.');
 const insensitive=a.pathCase==='insensitive'&&b.pathCase==='insensitive';
 const x=index(a,insensitive),y=index(b,insensitive);
 const out={format:'vortex-mod-verifier.comparison',schemaVersion:1,gameId:a.gameId,before:{stage:before.stage??null,finishedAt:a.finishedAt,complete:a.complete},after:{stage:after.stage??null,finishedAt:b.finishedAt,complete:b.complete},pathCase:insensitive?'insensitive':'exact',added:[],removed:[],newlyObserved:[],noLongerObserved:[],changed:[],metadataChanged:[],ownershipChanged:[],renamedCase:[],unchangedVerified:0,unchangedUnverified:0,notes:['Comparison is observational, not proof that a specific patcher caused a change. No files are removed.','Matching metadata without hashes does not prove content equality. Incomplete inventories cannot establish absence.']};
 for(const [k,f] of y){
  const old=x.get(k);
  if(!old){out[a.complete?'added':'newlyObserved'].push(brief(f));continue;}
  const pair={before:brief(old),after:brief(f)};
  const hashes=old.sha256&&f.sha256;
  if(old.size!==f.size||hashes&&old.sha256!==f.sha256)out.changed.push({...pair,evidence:old.size!==f.size?'size':'sha256'});
  else if(old.mtimeMs!==f.mtimeMs)out.metadataChanged.push({...pair,contentVerified:!!hashes});
  else if(hashes)out.unchangedVerified++;
  else out.unchangedUnverified++;
  if(ownership(old)!==ownership(f))out.ownershipChanged.push(pair);
  if(old.path!==f.path)out.renamedCase.push(pair);
 }
 for(const [k,f] of x)if(!y.has(k))out[b.complete?'removed':'noLongerObserved'].push(brief(f));
 for(const value of Object.values(out))if(Array.isArray(value)&&value.length&&typeof value[0]==='object')value.sort((a,b)=>(a.path||a.after.path).localeCompare(b.path||b.after.path));
 out.summary=Object.fromEntries(['added','removed','newlyObserved','noLongerObserved','changed','metadataChanged','ownershipChanged','renamedCase'].map(k=>[k,out[k].length]));
 out.summary.unchangedVerified=out.unchangedVerified;out.summary.unchangedUnverified=out.unchangedUnverified;
 return out;
}
async function readSnapshot(file){
 const h=await fs.promises.open(file,'r');
 try{
  const s=await h.stat();if(!s.isFile()||s.size>MAX_BYTES)throw Error('Snapshot is not a regular file or exceeds 256 MiB.');
  const buffer=Buffer.alloc(s.size+1);let n=0;
  while(n<buffer.length){const r=await h.read(buffer,n,buffer.length-n,n);if(!r.bytesRead)break;n+=r.bytesRead;}
  const end=await h.stat();if(n!==s.size||end.size!==s.size||end.mtimeMs!==s.mtimeMs)throw Error('Snapshot changed while reading.');
  const data=JSON.parse(buffer.subarray(0,n).toString('utf8').replace(/^\uFEFF/,''));
  normalize(data);return data;
 }finally{await h.close();}
}
async function persist(data,root,staging,dir=historyDirectory()){
 normalize(data);
 if(data.format!==FORMAT||!STAGES.includes(data.stage))throw Error('Invalid history snapshot.');
 const game=data.audit.gameId.replace(/[^a-z0-9_-]/gi,'_').slice(0,80)||'game';
 const stamp=new Date().toISOString().replace(/[:.]/g,'-');
 // Resolve an existing ancestor before creating the history folder.
 let parent=path.resolve(dir);
 while(true){try{parent=await fs.promises.realpath(parent);break;}catch(e){if(e.code!=='ENOENT')throw e;const next=path.dirname(parent);if(next===parent)throw e;parent=next;}}
 for(const candidate of [root,staging])if(typeof candidate==='string'&&path.isAbsolute(candidate)){
  let base;try{base=await fs.promises.realpath(candidate);}catch(e){if(candidate===root)throw e;continue;}
  const r=path.relative(base,parent);
  if(r===''||(!path.isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+path.sep)))throw Error('History folder must be outside game and staging directories.');
 }
 await fs.promises.mkdir(dir,{recursive:true,mode:0o700});
 const target=await verifyAuditDestination(path.join(dir,game+'-'+data.stage+'-'+stamp+'-'+crypto.randomBytes(6).toString('hex')+'.json'),root,staging);
 const h=await fs.promises.open(target,'wx',0o600);
 try{await h.writeFile(JSON.stringify(data)+'\n','utf8');await h.sync();}finally{await h.close();}
 return target;
}
module.exports={STAGES,FORMAT,historyDirectory,wrap,normalize,compare,readSnapshot,persist};
