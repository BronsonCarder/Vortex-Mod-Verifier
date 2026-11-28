'use strict';
const React=require('react');
const fs=require('fs');
const {OPTIONS,defaults,games,activeGame,snapshot}=require('./snapshot');
const h=React.createElement;
const hints={kotor:'Override files, modules, patcher logs and engine DLLs',kotor2:'Override files, modules, restoration mods and patcher logs',skyrimse:'Plugin masters, SKSE, generated patches and LOD outputs',skyrim:'Plugin masters and generated patches'};
function init(context) {
  const api=context.api;
  class Verifier extends React.Component {
    constructor(props) {
      super(props);
      const state=api.getState();
      this.state={game:activeGame(state)||games(state)[0]||'',options:defaults(),busy:false,status:''};
    }
    componentDidMount(){this.unsubscribe=api.store?.subscribe(()=>this.forceUpdate());}
    componentWillUnmount(){if(this.unsubscribe)this.unsubscribe();}
    async export() {
      if(this.state.busy)return;
      this.setState({busy:true,status:''});
      try {
        const data=snapshot(api.getState(),this.state.game,this.state.options);
        const path=await api.saveFile({title:'Export configuration snapshot',defaultPath:'VortexSnapshot.json',filters:[{name:'JSON snapshot',extensions:['json']}]});
        if(!path)return;
        await fs.promises.writeFile(path,JSON.stringify(data,null,2)+'\n','utf8');
        this.setState({status:'Snapshot exported successfully.'});
      } catch(e) {this.setState({status:'Export failed: '+e.message});}
      finally {this.setState({busy:false});}
    }
    render() {
      const available=games(api.getState());
      const game=this.state.game;
      return h('div',{style:{padding:24,overflowY:'auto',height:'100%'}},
        h('h2',null,'Vortex Mod Verifier'),
        h('p',null,'Read-only configuration export. No game files or Vortex settings are changed.'),
        h('h3',null,'Standard export options'),
        ...Object.entries(OPTIONS).map(([key,label])=>h('label',{key,style:{display:'block',marginBottom:10}},h('input',{type:'checkbox',checked:this.state.options[key],disabled:this.state.busy,onChange:e=>this.setState({options:{...this.state.options,[key]:e.target.checked}})}),' '+label)),
        h('hr'),h('h3',null,'Game-specific options'),
        h('label',{htmlFor:'vmv-game'},'Managed game'),
        h('select',{id:'vmv-game',className:'form-control',value:available.includes(game)?game:'',disabled:this.state.busy,onChange:e=>this.setState({game:e.target.value})},h('option',{value:'',disabled:true},'Select a game'),...available.map(id=>h('option',{key:id,value:id},({kotor:'Knights of the Old Republic',kotor2:'Knights of the Old Republic II',skyrimse:'Skyrim Special / Anniversary Edition',skyrim:'Skyrim'})[id]||id))),
        h('p',{style:{marginTop:10}},'Planned game diagnostics: '+(hints[game]||'Generic file inventory and provenance')+'. Not implemented in Phase 1.'),
        h('button',{className:'btn btn-primary',disabled:this.state.busy||!available.includes(game)||!Object.values(this.state.options).some(Boolean),onClick:()=>this.export()},this.state.busy?'Exporting…':'Export snapshot'),
        h('p',{role:'status',style:{marginTop:10}},this.state.status),
        h('p',null,'Review exported mod names and filenames before sharing. Import and installation audits are planned for later phases.'));
    }
  }
  context.registerMainPage('settings','Mod Verifier',Verifier,{id:'vortex-mod-verifier',group:'global',priority:150});
  return true;
}
module.exports=init;
module.exports.default=init;

