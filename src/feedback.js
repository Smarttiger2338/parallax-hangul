// Online kernel logistic regression on top of the frozen neural network logits.
// A and B and each of their checkpoints get independent coefficients.
// Only normalized input pixels and user-provided targets need to be persisted.
function createFeedback(kind,labels,classify){
  const block=kind==='block',levels=block?9:25,dimension=block?576:400;
  const splits=block?[0,19,40,68]:[0,labels.length];
  const centers=[];
  function encode(image){
    if(image.length!==dimension)throw Error('Invalid input size');
    return btoa(String.fromCharCode(...Uint8Array.from(image,v=>Math.round(v*levels))));
  }
  function decode(data){
    const bytes=atob(data);
    if(bytes.length!==dimension)throw Error('Invalid sample size');
    const x=Float64Array.from(bytes,c=>c.charCodeAt(0)/levels);
    if(!x.some(v=>v>0)||x.some(v=>v>1))throw Error('Invalid pixel range');
    return x;
  }
  function similarity(x,y){
    // RBF on ink coverage. Normalization keeps thin characters comparable.
    let distance=0,mass=0;
    for(let k=0;k<x.length;k++){
      distance+=(x[k]-y[k])**2;
      mass+=x[k]**2+y[k]**2;
    }
    return Math.exp(-8*distance/Math.max(mass,1e-8));
  }
  function adjustment(x){
    const basis=centers.map(c=>similarity(x,c.x));
    return slot=>logits=>{
      for(let i=0;i<centers.length;i++){
        const w=centers[i].weights[slot],activation=basis[i];
        for(let k=0;k<w.length;k++)logits[k]+=activation*w[k];
      }
    };
  }
  function learn({data,label}){
    const id=labels.indexOf(label);
    if(id<0)throw Error('Invalid target');
    const targets=block?[id/588|0,(id/28|0)%21,id%28]:[id];
    const x=decode(data),weights=[],previous=adjustment(x);
    classify(x,slot=>logits=>{
      previous(slot)(logits);
      const delta=weights[slot]=new Float32Array(logits.length);
      for(let h=0;h<targets.length;h++){
        const start=splits[h],end=splits[h+1],truth=start+targets[h];
        // At the new center its basis function equals 1. Minimize cross
        // entropy for this new column while keeping earlier columns fixed.
        const probs=new Float64Array(end-start);
        for(let step=0;step<20;step++){
          let peak=-Infinity,sum=0;
          for(let k=start;k<end;k++)peak=Math.max(peak,logits[k]+delta[k]);
          for(let k=start;k<end;k++)sum+=probs[k-start]=Math.exp(logits[k]+delta[k]-peak);
          for(let k=start;k<end;k++)delta[k]+=1.6*((k===truth?1:0)-probs[k-start]/sum);
        }
      }
    });
    centers.push({data,label,x,weights});
  }
  function predict(x){
    return classify(x,centers.length?adjustment(x):undefined);
  }
  function serialize(){
    return centers.map(({data,label})=>({data,label}));
  }
  function restore(records){
    const saved=centers.splice(0);
    try{for(const entry of records)learn(entry)}
    catch(e){centers.splice(0,centers.length,...saved);throw e}
  }
  function teach(image,label){
    const data=encode(image);
    const existing=centers.findIndex(c=>c.data===data);
    if(existing<0)learn({data,label});
    else restore([...serialize().filter(r=>r.data!==data),{data,label}]);
    return existing>=0;
  }
  return {predict,teach,restore,serialize,decode,get count(){return centers.length}};
}

// Accept data only for this task. Validate the complete file before any
// update, and keep existing answers when an imported picture is a duplicate.
function mergeLessons(json,kind,adapter,labels){
  const file=JSON.parse(json);
  if(file?.format!=='parallax-lessons-v1'||!Array.isArray(file.entries))throw Error('format');
  if(file.kind!==kind)throw Error('mode');
  const entries=adapter.serialize(),known=new Set(entries.map(e=>e.data));
  for(const entry of file.entries){
    if(!entry||typeof entry.data!=='string'||typeof entry.label!=='string'||!labels.includes(entry.label))throw Error('data');
    const {data,label}=entry;
    adapter.decode(data);
    if(known.has(data))continue;
    known.add(data);entries.push({data,label});
  }
  return entries;
}
