const fs=require('node:fs'),assert=require('node:assert/strict');
const source=['ink','fixture','network','jamo','atlas','syllables','block-atlas','feedback'].map(s=>fs.readFileSync(__dirname+'/../src/'+s+'.js','utf8')).join('\n');
const {blocks,atlas,createFeedback,jamo,lab,fixture,rasterInk}=Function('blockWeights',source+`
const jamo=createJamo(rasterInk),blocks=createBlocks(jamo,rasterInk);
return {blocks,atlas:createBlockAtlas(blocks,blockWeights),createFeedback,jamo,lab:createLab(),fixture,rasterInk}`)(require('./checkpoints.cjs'));
const name=p=>typeof p==='number'?(p>=.5?'ㅇ':'ㅁ'):p.label;
function test(kind,labels,fn,x,near,other,target){
  const adapter=createFeedback(kind,labels,fn);
  const before=fn(x),control=fn(other);
  assert.deepEqual(adapter.predict(x),before);
  assert.equal(adapter.teach(x,target),false);
  const after=adapter.predict(x),similar=adapter.predict(near),otherAfter=adapter.predict(other);
  for(const m of ['a','b']){
    console.log(kind,m,name(before[35][m]),'->',name(after[35][m]),'near',name(similar[35][m]),'control',name(control[35][m]),name(otherAfter[35][m]));
    assert.notEqual(name(before[35][m]),target);
    assert.equal(name(after[35][m]),target);
    assert.equal(name(similar[35][m]),target);
    assert.equal(name(otherAfter[35][m]),name(control[35][m]));
    assert(after.every(r=>name(r[m])===target));
  }
  assert.deepEqual(fn(x),before);
  const saved=JSON.parse(JSON.stringify(adapter.serialize()));
  const replay=createFeedback(kind,labels,fn);
  replay.restore(saved);
  assert.deepEqual(replay.predict(x),after);
  assert.equal(replay.teach(x,name(before[35].a)),true);
  assert.equal(replay.count,1);
  assert.equal(name(replay.predict(x)[35].a),name(before[35].a));
  assert.throws(()=>replay.teach(x,'wrong'));
  replay.restore([]);
  assert.deepEqual(replay.predict(x),before);
}
function nearby(img){
  return Float64Array.from(img,(v,i)=>.90*v+.10*(img[i-1]||0));
}
const ga=blocks.image(0,0);
test('block',blocks.labels,atlas.classify,ga,nearby(ga),blocks.image(blocks.index('힣'),0),'갸');
const binary=[];
lab.run(fixture,{},f=>binary.push(f));
const square=rasterInk([[[0,0],[1,0],[1,1],[0,1],[0,0]]]);
test('binary',['ㅁ','ㅇ'],(x,a)=>lab.classify(binary,x,a),square,nearby(square),lab.probe(40),'ㅇ');
const frames=[];
jamo.run({},f=>frames.push(f));
const vowel=jamo.example(jamo.labels.indexOf('ㅏ'));
test('jamo',jamo.labels,(x,a)=>jamo.classify(frames,x,a),vowel,nearby(vowel),jamo.example(7),'ㅑ');
