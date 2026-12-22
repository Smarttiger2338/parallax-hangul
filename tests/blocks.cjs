const fs=require('node:fs'),assert=require('node:assert/strict');
const source=['ink','jamo','atlas','syllables','block-atlas'].map(s=>fs.readFileSync(__dirname+'/../src/'+s+'.js','utf8')).join('\n');
const {blocks,atlas}=Function('blockWeights',source+';const blocks=createBlocks(createJamo(rasterInk),rasterInk);return {blocks,atlas:createBlockAtlas(blocks,blockWeights)}')(require('./checkpoints.cjs'));
const all=atlas.subset(),last=all.frames[35];
assert.equal(all.indices.length,11172);
assert.equal(all.frames.length,36);
for(let i=0;i<11172;i++){
  assert.equal(blocks.index(blocks.labels[i].normalize('NFD')),i);
  const [l,v,t]=blocks.parts(i);
  assert.equal(blocks.L.indexOf(l)*588+blocks.V.indexOf(v)*28+blocks.T.indexOf(t),i);
}
assert.equal(blocks.index('ㄱ'),-1);
assert.equal(blocks.index('한글'),-1);
let groups=[];
for(let l=0;l<19;l++){
  assert.equal(atlas.subset(l).indices.length,588);
  for(let v=0;v<21;v++){
    const group=atlas.subset(l,v);
    assert.equal(group.indices.length,28);
    groups.push(...group.indices);
  }
}
assert.deepEqual(groups,all.indices);
for(const f of all.frames)for(let i=0;i<11172;i++){
  for(const m of [f.a,f.b]){
    assert(m.winner[i]<11172);
    assert(m.score[i]>=m.target[i]);
  }
}
console.log('epoch 1 diff',all.frames[0].diff.length,'epoch 36',last.rightA,last.rightB,last.diff.length);
for(let c of '가나다라마사아자카하한글쀍꽥뷁닭훌삶값밖왜웬읽힣'){
  const i=blocks.index(c),r=atlas.record(i);
  const {a,b}=atlas.classify(blocks.image(i,0))[35];
  console.log(c,blocks.parts(i).join(''),a.label,b.label,r.scores[35].a.label,r.scores[35].b.label);
  for(const [j,row] of r.scores.entries())for(const k of ['a','b']){
    const pred=row[k],record=all.frames[j][k];
    assert.equal(pred.label,blocks.labels[record.winner[i]]);
    assert(Math.abs(pred.score-record.score[i])<.0001);
    assert.equal(pred.ranked.length,3);
  }
}
assert(last.rightA>10500&&last.rightB>10500);
