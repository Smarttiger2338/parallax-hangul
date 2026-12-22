// Reads only first-party static model files. Sharing a lesson is a separate,
// explicit action that opens GitHub's issue editor for the visitor to review.
function createCommunity({tasks,custom,changed,history}){
  const get=id=>document.getElementById(id);
  const remote=location.protocol==='https:'||location.protocol==='http:';
  const states=new Map();
  let current,visible=false,enabled=true;
  function status(){
    if(!current)return;
    const {kind,adapter,busy,error,revision,numbers}=current;
    const count=adapter.count;
    get('communityButton').textContent='공동 학습  '+(!enabled?'꺼짐':!remote?'로컬':busy&&!revision?'연결 중':error&&!revision?'재시도':count+'개')+'  ›';
    get('communityMode').textContent=tasks[kind].name+' · '+count+'개';
    get('syncCommunity').disabled=busy||!remote;
    get('communityStatus').textContent=!remote?'배포된 사이트에서 공동 학습을 사용할 수 있어요.':
      busy?'최신 학습 결과를 확인하고 있어요.':
      error?(revision?'연결 실패 · 마지막으로 불러온 결과를 유지해요.':'공동 학습을 불러오지 못했어요. 개인 학습은 쓸 수 있어요.'):
      !enabled?'공동 학습을 끈 상태예요.':
      !count?'아직 이 모드에 반영된 글씨가 없어요. 첫 글자를 가르쳐 보세요.':
      '두 AI의 손글씨 판정과 3D에 적용 중이에요. 예시와 검증 점수는 그대로예요.';
    if(get('community').open){
      const list=get('sharedSamples');
      list.replaceChildren();
      adapter.serialize().forEach(({label,data},i)=>{
        const link=document.createElement('a');
        link.href=contribution.repo+'/issues/'+numbers[i];
        link.target='_blank';link.rel='noopener noreferrer';
        link.title='공개 제출 #'+numbers[i]+' · '+label;
        link.append(lessonPreview(adapter.decode(data)),label);
        list.prepend(link);
      });
    }
  }
  async function read(file){
    const res=await fetch('community/'+file,{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(20000)});
    if(!res.ok)throw Error('Unavailable');
    return res.json();
  }
  async function sync(state,force=false){
    if(!state||!remote||state.busy||(!force&&Date.now()-state.last<120000))return;
    state.last=Date.now();state.busy=true;status();
    const {kind}=state;
    try{
      const index=await read('index.json?minute='+Math.floor(Date.now()/60000));
      const {revision,count}=index.modes[kind];
      if(index.version!==1||!/^[a-f0-9]{20}$/.test(revision)||!Number.isInteger(count)||count<0||count>256)throw Error('Version');
      if(state.revision!==revision){
        const records=count?await read(kind+'-'+revision+'.json'):[];
        if(!Array.isArray(records)||records.length!==count||records.some(r=>!Number.isSafeInteger(r.number)))throw Error('Invalid');
        if(states.get(kind)!==state)return;
        const {labels,classify}=tasks[kind];
        const next=createFeedback(kind,labels,classify);
        if(kind!=='block'&&custom())next.restore(records);
        else next.importModel(records);
        const update=count||state.adapter.count;
        state.adapter=next;state.revision=revision;state.numbers=records.map(r=>r.number);
        if(update&&enabled&&visible&&state===current)changed();
      }
      state.error=false;
    }catch{state.error=true}
    finally{state.busy=false;if(state===current)status()}
  }
  function select(kind){
    visible=true;
    if(!states.has(kind)){
      const {labels,classify}=tasks[kind];
      states.set(kind,{kind,adapter:createFeedback(kind,labels,classify),numbers:[],last:0});
    }
    const next=states.get(kind);
    if(next!==current){current=next;status()}
    if(enabled)sync(current);
    return enabled?current.adapter:null;
  }
  function refresh(){
    if(visible&&enabled&&!document.hidden)sync(current);
  }
  setInterval(refresh,120000);
  document.addEventListener('visibilitychange',refresh);
  get('communityButton').onclick=()=>{dialog('community');status()};
  get('syncCommunity').onclick=()=>sync(current,true);
  get('applyCommunity').onchange=ev=>{
    enabled=ev.target.checked;
    status();changed();
  };
  get('chooseLesson').onclick=()=>{
    get('community').close();history();
  };
  function share(kind,lesson,adapter){
    const {label,data}=lesson;
    const pixels=adapter.decode(data);
    const valid=contribution.validShape(kind,pixels);
    get('shareSample').replaceChildren(lessonPreview(pixels),tasks[kind].name+' · 정답 '+label);
    get('shareInvalid').hidden=valid;
    get('publicConsent').checked=false;
    const go=get('openIssue');
    go.disabled=true;
    get('publicConsent').disabled=!valid;
    get('publicConsent').onchange=ev=>{go.disabled=!valid||!ev.target.checked};
    go.onclick=()=>{
      if(!valid||!get('publicConsent').checked)return;
      window.open(contribution.draft(kind,lesson).url,'_blank','noopener,noreferrer');
    };
    dialog('contribute');
  }
  return {select,share,hide(){visible=false},invalidate(){states.clear();current=null}};
}
function lessonPreview(pixels){
  const canvas=document.createElement('canvas'),n=Math.sqrt(pixels.length);
  canvas.width=canvas.height=n;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#ecffff';
  pixels.forEach((v,k)=>{ctx.globalAlpha=v;ctx.fillRect(k%n,k/n|0,1,1)});
  return canvas;
}
