// Run on trusted main only. Treat every issue as untrusted data, never as code.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {parse,validShape,modes}=require('../src/contribution.js');
const source=['ink','fixture','network','jamo','atlas','syllables','block-atlas','feedback']
  .map(s=>fs.readFileSync(path.join(__dirname,'../src',s+'.js'),'utf8')).join('\n');
const {createFeedback,jamo,blocks,lab,fixture,createBlockAtlas}=Function(source+`
  const jamo=createJamo(rasterInk),blocks=createBlocks(jamo,rasterInk);
  return {createFeedback,jamo,blocks,lab:createLab(),fixture,createBlockAtlas}`)();
const labels={block:blocks.labels,jamo:jamo.labels,binary:['ㅁ','ㅇ']};
function classifier(kind){
  if(kind==='block')return createBlockAtlas(blocks,require('../tests/checkpoints.cjs')).classify;
  const frames=[];
  if(kind==='binary')lab.run(fixture,{},f=>frames.push(f));
  else jamo.run({},f=>frames.push(f));
  return (x,adjust)=>(kind==='binary'?lab:jamo).classify(frames,x,adjust);
}
function select(kind,items){
  const adapter=createFeedback(kind,labels[kind]);
  const byImage=new Map();
  for(const row of items){
    if(row.kind!==kind||!labels[kind].includes(row.label))continue;
    let x;
    try{x=adapter.decode(row.data)}catch{continue}
    if(btoa(atob(row.data))!==row.data||!validShape(kind,x))continue;
    const old=byImage.get(row.data);
    if(!old)byImage.set(row.data,row);
    else if(old.label!==row.label)old.conflict=true;
  }
  const perUser=new Map(),perLabel=new Map(),chosen=[];
  for(const row of byImage.values()){
    const n=perUser.get(row.author)||0,m=perLabel.get(row.label)||0;
    if(row.conflict||n>=32||m>=(kind==='binary'?128:16))continue;
    chosen.push(row);
    perUser.set(row.author,n+1);perLabel.set(row.label,m+1);
    if(chosen.length===256)break;
  }
  return chosen.reverse();
}
function build(issues,dir){
  const items=issues.map(parse).filter(Boolean).sort((a,b)=>b.number-a.number);
  const index={version:1,modes:{}};
  fs.mkdirSync(dir,{recursive:true});
  for(const kind of Object.keys(modes)){
    const chosen=select(kind,items);
    const adapter=createFeedback(kind,labels[kind],chosen.length?classifier(kind):null);
    adapter.restore(chosen);
    const records=adapter.exportModel().map((r,i)=>({...r,number:chosen[i].number}));
    const data=JSON.stringify(records);
    const revision=crypto.createHash('sha256').update(data).digest('hex').slice(0,20);
    if(records.length)fs.writeFileSync(path.join(dir,kind+'-'+revision+'.json'),data);
    index.modes[kind]={revision,count:records.length};
  }
  fs.writeFileSync(path.join(dir,'index.json'),JSON.stringify(index));
  return index;
}
async function collect(){
  const rows=[];
  for(let page=1;page<=20;page++){
    const url='https://api.github.com/repos/'+process.env.GITHUB_REPOSITORY+
      '/issues?state=open&sort=created&direction=desc&per_page=100&page='+page;
    const res=await fetch(url,{headers:{Authorization:'Bearer '+process.env.GITHUB_TOKEN},
      signal:AbortSignal.timeout(30000)});
    if(!res.ok)throw Error('GitHub returned '+res.status);
    const batch=await res.json();
    rows.push(...batch);
    if(batch.length<100)break;
  }
  return rows;
}
module.exports={build,select,createFeedback,labels,classifier,blocks,jamo};
if(require.main===module)collect().then(issues=>console.log(build(issues,'_site/community')));
