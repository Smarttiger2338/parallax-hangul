// A frame compares the same held-out images at one checkpoint.
// Codes: 0 both correct, 1 A only, 2 B only, 3 different wrong, 4 same wrong.
function atlasOutcome(test,i,K){
  const a=test.a.winner[i],b=test.b.winner[i],truth=i%K;
  return a===b?(a===truth?0:4):a===truth?1:b===truth?2:3;
}
function createAtlas(jamo,checkpoints){
  const inputs=jamo.validation(),labels=jamo.labels,K=labels.length;
  const images=inputs.map(jamo.pixels);
  const ids=inputs.map((_,i)=>i),classes=labels.map((_,i)=>i);
  const categories={
    '-1':{name:'자모 전체',letters:classes},
    '-2':{name:'자음 전체',letters:classes.slice(0,jamo.consonantCount)},
    '-3':{name:'모음 전체',letters:classes.slice(jamo.consonantCount)}
  };
  const name=i=>labels[i%K]+' · '+String(1+Math.floor(i/K)).padStart(2,'0');
  const frames=checkpoints.map(({test})=>{
    const kinds=Uint8Array.from(ids,i=>atlasOutcome(test,i,K));
    const radius=Float32Array.from(ids,i=>{
      const p=(test.a.target[i]+test.b.target[i])/2;
      return .24+.87*(1-Math.pow(1-p,.28));
    });
    return {...test,kinds,radius};
  });
  // Filter only the displayed inputs. Both networks still rank all 51 outputs.
  function subset(c){
    if(!Number.isInteger(c)||c< -3||c>=K)throw new RangeError('Unknown jamo filter');
    const {letters,name:title}=c<0?categories[c]:{letters:[c],name:labels[c]};
    const slot=classes.map(k=>letters.indexOf(k));
    const indices=ids.filter(i=>slot[i%K]>=0);
    const moments=frames.map(f=>{
      const diff=indices.filter(i=>f.a.winner[i]!==f.b.winner[i]);
      const misses=indices.filter(i=>f.kinds[i]!==0);
      const count=m=>indices.reduce((n,i)=>n+(f[m].winner[i]===i%K),0);
      return {...f,diff,misses,rightA:count('a'),rightB:count('b')};
    });
    return {c,indices,frames:moments,labels,name,images,letters,slot,title,K,split:jamo.consonantCount};
  }
  function record(i){
    const image=images[i];
    return {image,scores:jamo.classify(checkpoints,image)};
  }
  return {subset,record};
}
