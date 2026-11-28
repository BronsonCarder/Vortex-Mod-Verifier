'use strict';
const fs=require('fs');
const {importCorrections}=require('./import');
const {OPTIONS,defaults,games,gameChoices,snapshot}=require('./snapshot');
const title='Vortex Mod Verifier';
const hints={kotor:'Override, modules and patcher logs',kotor2:'Override, modules and restoration mods',skyrimse:'Plugins, SKSE, generated patches and LOD',skyrim:'Plugins and generated patches'};

// Local time matches the date/time shown on the user's computer.
function defaultSnapshotName(state,game,date=new Date()) {
  const label=gameChoices(state).find(c=>c.id===game)?.label||game;
  const clean=value=>String(value||'').replace(/[:/\\|]+/g,' - ').replace(/[<>*?"\x00-\x1f]/g,'').replace(/\s+/g,' ').trim().replace(/^[ .-]+|[ .-]+$/g,'').slice(0,140).replace(/[ .]+$/g,'');
  let name=clean(label)||clean(game)||'Vortex';
  if(/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(name))name='Game - '+name;
  const pad=n=>String(n).padStart(2,'0');
  const stamp=date.getFullYear()+'-'+pad(date.getMonth()+1)+'-'+pad(date.getDate())+'_'+pad(date.getHours())+pad(date.getMinutes())+pad(date.getSeconds());
  return name+' - '+stamp+'.json';
}

async function exportConfiguration(api,game,options,writeFile=fs.promises.writeFile) {
  const state=api.getState();
  if(!games(state).includes(game))throw new Error('Select a managed game.');
  if(!Object.keys(OPTIONS).some(k=>options[k]===true))throw new Error('Select at least one export section.');
  const now=new Date();
  const data=snapshot(state,game,options,now);
  const fileOptions={title:'Export configuration snapshot',defaultPath:defaultSnapshotName(state,game,now),filters:[{name:'JSON snapshot',extensions:['json']}]};
  let target;
  try {
    if(typeof api.saveFile==='function')target=await api.saveFile(fileOptions);
    else if(typeof api.selectFile==='function')target=await api.selectFile({...fileOptions,create:true});
    else throw new Error('No compatible file save dialog is available.');
  } catch(err) {
    if(err && ['UserCanceled','ProcessCanceled'].includes(err.name))return false;
    throw err;
  }
  if(!target)return false;
  await writeFile(target,JSON.stringify(data,null,2)+'\n','utf8');
  api.sendNotification?.({type:'success',title,message:'Configuration snapshot exported.',displayMS:5000});
  return true;
}
function init(context,React=require('react')) {
  const api=context.api;
  const h=React.createElement;
  let instance;
  let busy=false;
  class VerifierDialog extends React.Component {
    constructor(props){
      super(props);
      this.state={choices:[],game:'',options:defaults()};
      this.dialog=React.createRef();
    }
    componentDidMount(){instance=this;}
    componentWillUnmount(){if(instance===this)instance=undefined;}
    open(){
      if(busy||this.dialog.current?.open)return;
      const choices=gameChoices(api.getState());
      if(!choices.length){api.showErrorNotification?.(title,'Manage a game before exporting.',{allowReport:false});return;}
      this.setState({choices,game:choices[0].id,options:defaults()},()=>this.dialog.current?.showModal());
    }
    close(){this.dialog.current?.close();}
    async submit(){
      if(busy)return;
      busy=true;
      const {game,options}=this.state;
      this.close();
      try{await exportConfiguration(api,game,options);}
      catch(err){api.showErrorNotification?.(title+' — export failed',err,{allowReport:false});}
      finally{busy=false;}
    }
    async importPatch(){
      if(busy)return;
      busy=true;this.close();
      try{await importCorrections(api);}
      catch(err){api.showErrorNotification?.(title+' — import failed',err,{allowReport:false});}
      finally{busy=false;}
    }
    render(){
      const {choices,game,options}=this.state;
      return h('dialog',{ref:this.dialog,className:'modal-content', 'aria-labelledby':'vmv-title',
        style:{position:'fixed',margin:'auto',width:'min(520px, 90vw)',maxHeight:'85vh',overflowY:'auto',padding:20,border:'1px solid #666',borderRadius:8,background:'var(--background-color, #252528)',color:'var(--text-color, #eee)'}},
        h('h3',{id:'vmv-title',style:{marginTop:0}},title),
        h('p',null,'Export configuration or import reviewed corrections. Review JSON before sharing.'),
        h('h4',null,'Standard export options'),
        h('div',{style:{display:'flex',gap:8,marginBottom:10}},
          h('button',{type:'button',className:'btn btn-default',onClick:()=>this.setState({options:defaults()})},'Enable all'),
          h('button',{type:'button',className:'btn btn-default',onClick:()=>this.setState({options:Object.fromEntries(Object.keys(OPTIONS).map(k=>[k,false]))})},'Disable all')),
        ...Object.entries(OPTIONS).map(([key,label])=>h('label',{key,style:{display:'block',marginBottom:9}},h('input',{type:'checkbox',checked:options[key],onChange:e=>this.setState({options:{...options,[key]:e.target.checked}})}),' '+label)),
        h('hr'),
        h('h4',null,'Game-specific options'),
        h('label',{htmlFor:'vmv-game'},'Managed game'),
        h('select',{id:'vmv-game',className:'form-control',style:{width:'100%',maxWidth:'100%'},value:game,onChange:e=>this.setState({game:e.target.value})},
          ...choices.map(c=>h('option',{key:c.id,value:c.id},c.label+(c.active?' (active)':'')))),
        h('p',{style:{marginTop:10,opacity:.8}},'Planned diagnostics: '+(hints[game]||'Generic file inventory and provenance')+'. Not yet available.'),
        h('div',{style:{display:'flex',justifyContent:'flex-end',gap:8,marginTop:18}},
          h('button',{type:'button',className:'btn btn-default',onClick:()=>this.close()},'Cancel'),
          h('button',{type:'button',className:'btn btn-default',onClick:()=>this.importPatch()},'Import / Undo'),
          h('button',{type:'button',className:'btn btn-primary',disabled:!game||!Object.values(options).some(Boolean),onClick:()=>this.submit()},'Export')));
    }
  }
  context.registerDialog('vortex-mod-verifier',VerifierDialog);
  context.registerAction('mod-icons',100,'export',{pinned:true,noCollapse:true},title,()=>{
    if(instance)instance.open();
    else api.showErrorNotification?.(title,'The configuration dialog is not ready. Restart Vortex and check the extension log.',{allowReport:false});
  });
  return true;
}
module.exports={default:init,exportConfiguration,defaultSnapshotName};
