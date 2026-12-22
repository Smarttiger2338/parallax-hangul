// Interface for teaching from the editor or the handwriting scene.
// Each task owns its own normalized inputs, labels and derived coefficients.
function createCoach({tasks,redraw,format}){
  const get=id=>document.getElementById(id);
  const input=get('truth'),submit=get('teachNow'),apply=get('applyFeedback');
  const cache=new Map(),prefix='parallax.personal.v1.';
  let current=null,active=false,isExample=false,image=null,rows=null,previous=null;
  function status(message=''){
    get('lessonMessage').textContent=message;
    get('lessonMessage').hidden=!message;
  }
  function clearReport(){
    previous=null;input.value='';status();
    get('lessonResult').hidden=true;
  }
  function load(kind){
    const {labels,classify}=tasks[kind];
    const adapter=createFeedback(kind,labels,classify);
    const key=prefix+kind;
    const state={adapter,key,kind,saved:true,applied:true};
    try{
      const data=localStorage.getItem(key);
      if(data)adapter.restore(JSON.parse(data));
    }catch{state.saved=false}
    cache.set(kind,state);
    return state;
  }
  function save(){
    const {adapter,key}=current;
    try{
      if(adapter.count)localStorage.setItem(key,JSON.stringify(adapter.serialize()));
      else localStorage.removeItem(key);
      current.saved=true;
    }catch{current.saved=false}
  }
  function controls(){
    const {adapter,kind,applied,saved}=current;
    const enabled=!!rows&&!isExample;
    submit.disabled=!enabled;
    input.disabled=!enabled;
    input.placeholder=tasks[kind].example;
    get('manageLessons').textContent='학습 기록 '+adapter.count;
    apply.checked=applied;
    get('applyWrap').hidden=!adapter.count;
    get('lessonHint').textContent=isExample?'내 글씨로 돌아가서 직접 쓴 글자를 학습시켜 보세요.':
      !saved?'브라우저 저장 실패 · 이 탭에서만 적용돼요.':
      '학습한 그림과 정답은 이 브라우저에 저장돼요.';
  }
  function classify(kind,x,example,ready){
    active=true;
    if(current?.kind!==kind){
      clearReport();current=cache.get(kind)||load(kind);
    }
    image=x;isExample=!!example;rows=null;
    if(image&&ready){
      rows=current.applied&&!isExample?current.adapter.predict(image):tasks[kind].classify(image);
    }
    controls();
    return rows;
  }
  function summary(p){
    if(typeof p==='number')return (p>=.5?'ㅇ':'ㅁ')+' '+format(Math.max(p,1-p));
    return p.label+' '+format(p.score);
  }
  function report(epoch){
    if(!previous||!rows)return;
    get('lessonResult').hidden=false;
    get('lessonTitle').textContent=epoch+1+'회차 · 학습 전 → 후';
    for(const key of ['a','b']){
      get('lesson'+key).textContent=summary(previous[epoch][key])+' → '+summary(rows[epoch][key]);
    }
  }
  input.oninput=()=>status();
  get('teachForm').onsubmit=ev=>{
    ev.preventDefault();
    if(!active||!rows||isExample)return;
    const label=input.value.trim().normalize('NFC'),task=tasks[current.kind];
    if(!task.labels.includes(label)){
      status(task.error);input.focus();input.select();return;
    }
    const {adapter}=current;
    previous=rows;
    const replaced=adapter.teach(image,label);
    current.applied=true;
    save();
    status('‘'+label+'’ '+(replaced?'정답 갱신':'학습 완료'));
    redraw();
  };
  apply.onchange=()=>{
    current.applied=apply.checked;clearReport();redraw();
  };
  function showHistory(){
    const records=current.adapter.serialize(),list=get('lessonList');
    list.replaceChildren();
    get('lessonScope').textContent=tasks[current.kind].name+' · '+records.length+'개';
    get('noLessons').hidden=!!records.length;
    get('backup').disabled=!records.length;
    get('removeAll').hidden=!records.length;
    get('removeAll').textContent='이 모드의 학습 기록 모두 지우기';
    get('removeAll').onclick=()=>{
      get('removeAll').textContent='다시 누르면 학습 기록이 삭제돼요';
      get('removeAll').onclick=()=>remove([]);
    };
    function remove(remaining){
      current.adapter.restore(remaining);
      save();clearReport();redraw();showHistory();
    }
    for(let i=records.length-1;i>=0;i--){
      const {data,label}=records[i];
      const row=document.createElement('div'),canvas=document.createElement('canvas');
      const name=document.createElement('b'),button=document.createElement('button');
      const pixels=current.adapter.decode(data),n=Math.sqrt(pixels.length);
      canvas.width=canvas.height=n;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#ecffff';
      pixels.forEach((v,k)=>{ctx.globalAlpha=v;ctx.fillRect(k%n,k/n|0,1,1)});
      name.textContent=label;
      button.textContent='삭제';button.className='border';
      button.setAttribute('aria-label',label+' 학습 기록 삭제');
      button.onclick=()=>remove(records.filter((_,j)=>j!==i));
      row.append(canvas,name,button);list.append(row);
    }
  }
  get('manageLessons').onclick=()=>{
    get('backupMessage').textContent='';
    showHistory();dialog('lessons');
  };
  get('backup').onclick=()=>{
    const {kind,adapter}=current;
    const payload=JSON.stringify({format:'parallax-lessons-v1',kind,entries:adapter.serialize()});
    const a=document.createElement('a');
    a.download='parallax-'+kind+'-lessons.json';
    const url=URL.createObjectURL(new Blob([payload],{type:'application/json'}));
    a.href=url;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
  };
  get('restore').onclick=()=>get('lessonFile').click();
  get('lessonFile').onchange=async ev=>{
    const [file]=ev.target.files;
    ev.target.value='';
    if(!file)return;
    const state=current,output=get('backupMessage');
    try{
      if(file.size>5*1024*1024)throw Error('size');
      const contents=await file.text();
      if(!get('lessons').open||state!==current)return;
      const {kind,adapter}=state;
      const list=mergeLessons(contents,kind,adapter,tasks[kind].labels);
      const added=list.length-adapter.count;
      if(added){
        adapter.restore(list);
        save();clearReport();redraw();showHistory();
      }
      output.textContent=added?'학습 기록 '+added+'개를 추가했어요.':'모든 그림이 이미 저장되어 있어요.';
      if(!state.saved)output.textContent+=' 저장 공간이 부족해 이 탭에만 적용했어요.';
    }catch(err){
      output.textContent=err.message==='mode'?'백업과 같은 모드를 선택한 뒤 불러오세요.':
        err.message==='size'?'5MB 이하인 백업 파일을 선택하세요.':'올바른 Parallax 학습 백업을 선택하세요.';
    }
  };
  window.addEventListener('storage',ev=>{
    if(ev.key!==null&&!ev.key.startsWith(prefix))return;
    for(const kind of cache.keys())if(!ev.key||ev.key===prefix+kind)cache.delete(kind);
    if(current&&!cache.has(current.kind)){
      current=null;clearReport();
      if(active)redraw();
      if(get('lessons').open&&current)showHistory();
    }
  });
  return {
    classify,report,clearReport,
    visible(flag){get('coach').hidden=!flag;active=flag},
    invalidate(){cache.clear();current=null;clearReport()},
    get count(){return active&&current?.applied&&!isExample?current.adapter.count:0}
  };
}
