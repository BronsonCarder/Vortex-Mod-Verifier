'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('path');
const os=require('os');
const crypto=require('crypto');
const {scanInstallation,portable}=require('../extension/scanner');
async function fixture(t){
 const base=await fs.mkdtemp(path.join(os.tmpdir(),'vmv-'));
 t.after(()=>fs.rm(base,{recursive:true,force:true}));
 const root=path.join(base,'game'),staging=path.join(base,'staging');
 await fs.mkdir(path.join(root,'Data'),{recursive:true});
 await fs.mkdir(path.join(staging,'mod-folder'),{recursive:true});
 await fs.writeFile(path.join(root,'vanilla.exe'),'original');
 await fs.writeFile(path.join(root,'Data','x.tpc'),'patched');
 await fs.writeFile(path.join(staging,'mod-folder','x.tpc'),'vanilla');
 const state={settings:{gameMode:{discovered:{kotor:{path:root}}}},persistent:{mods:{kotor:{mod:{state:'installed',installationPath:'mod-folder'}}}}};
 const manifest=async(files,extra={})=>fs.writeFile(path.join(root,'Data','vortex.deployment.json'),JSON.stringify({gameId:'kotor',files,...extra}));
 const scan=opts=>scanInstallation(state,'kotor',{stagingRoot:staging,...opts});
 return {base,root,staging,state,manifest,scan};
}
test('inventory, recorded ownership, missing file and no absolute paths',async t=>{
 const f=await fixture(t);
 await f.manifest([{relPath:'x.tpc',source:'mod-folder',time:0},{relPath:'missing.tpc',source:'mod-folder'}]);
 const r=await f.scan();
 assert.equal(r.summary.files,3);assert.equal(r.summary.manifestListed,1);
 assert.equal(r.files.find(x=>x.path==='vanilla.exe').provenance,'unattributed');
 const x=r.files.find(x=>x.path==='Data/x.tpc');
 assert.equal(x.claims[0].modId,'mod');assert.equal(x.staging.comparison,'same-size-unverified');
 assert.equal(x.mtimeDiffers,true);assert.equal(r.missing[0].status,'not-found');assert.equal(r.complete,true);
 assert.ok(!JSON.stringify(r).includes(f.base));
});
test('SHA-256 detects same-size changed contents and matches identical files',async t=>{
 const f=await fixture(t);await f.manifest([{relPath:'x.tpc',source:'mod-folder'}]);
 let r=await f.scan({hash:true});let x=r.files.find(x=>x.path==='Data/x.tpc');
 assert.equal(x.sha256,crypto.createHash('sha256').update('patched').digest('hex'));
 assert.equal(x.staging.comparison,'hash-different');assert.equal(r.summary.hashed,3);
 await fs.writeFile(path.join(f.staging,'mod-folder','x.tpc'),'patched');
 r=await f.scan({hash:true});assert.equal(r.files.find(x=>x.path==='Data/x.tpc').staging.comparison,'hash-match');
});
test('hardlinks are same file objects, not proof of original contents',async t=>{
 const f=await fixture(t);await f.manifest([{relPath:'x.tpc',source:'mod-folder'}]);
 await fs.unlink(path.join(f.root,'Data','x.tpc'));
 await fs.link(path.join(f.staging,'mod-folder','x.tpc'),path.join(f.root,'Data','x.tpc'));
 const r=await f.scan({hash:true});assert.equal(r.files.find(x=>x.path==='Data/x.tpc').staging.comparison,'same-file-object');
});
test('untrusted manifest paths and invalid manifests cannot claim files outside root',async t=>{
 const f=await fixture(t);
 await f.manifest([{relPath:'../vanilla.exe',source:'mod-folder'},{relPath:'x.tpc',target:'C:\\private',source:'mod-folder'}],{targetPath:f.base});
 const r=await f.scan();assert.equal(r.complete,false);assert.equal(r.summary.manifestListed,0);
 await fs.writeFile(path.join(f.root,'Data','vortex.deployment.json'),'{bad');
 const bad=await f.scan();assert.equal(bad.complete,false);assert.equal(bad.manifests[0].error,'READ_ERROR');
});
test('links are not traversed and incomplete inventories do not assert absence',async t=>{
 const f=await fixture(t);
 try{await fs.symlink(f.staging,path.join(f.root,'link'),'junction');}catch(e){if(['EPERM','EACCES','ENOSYS'].includes(e.code)){t.skip('links unavailable');return;}throw e;}
 await f.manifest([{relPath:'missing.tpc',source:'mod-folder'}]);
 const r=await f.scan();assert.equal(r.complete,false);assert.ok(r.issues.some(i=>i.code==='LINK_SKIPPED'));
 assert.equal(r.missing[0].status,'not-observed');assert.ok(!r.files.some(x=>x.path.startsWith('link/')));
});
test('entry cap and no-hash mode are explicit',async t=>{
 const f=await fixture(t);const r=await f.scan({maxFiles:1});
 assert.equal(r.complete,false);assert.ok(r.issues.some(i=>i.code==='ENTRY_LIMIT'));assert.equal(r.summary.hashed,0);
});
test('portable paths reject traversal and Windows device names',()=>{
 for(const s of ['../x','C:/x','//host/x','Data/CON','Data/foo.','Data/foo:stream','Data//x'])assert.equal(portable(s),null);
 assert.equal(portable('Data\\x.tpc'),'Data/x.tpc');
});
test('multiple deployment claims remain ambiguous',async t=>{
 const f=await fixture(t);const entries=[{relPath:'x.tpc',source:'mod-folder'}];await f.manifest(entries);
 await fs.writeFile(path.join(f.root,'Data','vortex.deployment.other.json'),JSON.stringify({files:entries}));
 const r=await f.scan();assert.equal(r.files.find(x=>x.path==='Data/x.tpc').provenance,'multiple-manifest-claims');
});

test('audit output cannot overwrite existing files or enter game or staging directories',async t=>{
 const f=await fixture(t);const {verifyAuditDestination}=require('../extension/scanner');
 await assert.rejects(verifyAuditDestination(path.join(f.root,'report.json'),f.root,f.staging),/outside/);
 await assert.rejects(verifyAuditDestination(path.join(f.staging,'report.json'),f.root,f.staging),/outside/);
 const report=path.join(f.base,'report.json');
 assert.equal(await verifyAuditDestination(report,f.root,f.staging),path.join(await fs.realpath(f.base),'report.json'));
 await fs.writeFile(report,'existing');
 await assert.rejects(verifyAuditDestination(report,f.root,f.staging),/already exists/);
});
test('overlapping staging root does not hide game files',async t=>{
 const f=await fixture(t);
 const r=await f.scan({stagingRoot:f.base});
 assert.equal(r.stagingComparison,false);assert.equal(r.complete,false);
 assert.equal(r.summary.files,2);assert.ok(r.issues.some(i=>i.code==='STAGING_CONTAINS_GAME'));
});
test('absence of deployment manifests does not imply confirmed ownership',async t=>{
 const f=await fixture(t);const r=await f.scan();
 assert.equal(r.summary.manifestFiles,0);assert.equal(r.summary.unattributed,2);
 assert.ok(r.notes.some(n=>n.includes('No deployment JSON manifests')));
});
