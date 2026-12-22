// The position angle identifies a reference letter (or an individual sample
// in single-letter mode). Radius represents mean support for the true label.
function renderAtlas(view,api){
  const {ctx,W,H,rot,tilt,zoom,epoch,glyph,flat,hits,dot,line,marker,text,pill,stars,halos}=api;
  const {c,frames,labels,indices,letters,slot,K,split}=view;
  const f=frames[epoch],single=c>=0,block=!!view.blocks,overview=block&&view.level===0;
  const paint=['#6894ac','#62f6dd','#ff926b','#dda4ff','#ff658d'];
  const detailed=single||block&&view.level===2;
  const tight=W<745;
  const left=tight?12:Math.min(214,W*.24);
  const top=tight?(block?215:169):78, bottom=tight?82:67;
  const usableW=W-left-16,usableH=H-top-bottom;
  const centerX=left+usableW/2,centerY=top+usableH/2;
  function labelHit(x,y,i){
    hits.push({x,y,i,j:epoch,r:11,filter:i});
  }
  if(flat&&block)return renderBlockMap(view,api,{left,top,usableW,usableH},paint);
  if(flat){
    // At full scale, use adjacent consonant and vowel panels so all labels
    // remain legible. Group and single-letter views use the whole stage.
    const dual=c===-1;
    const panels=dual?[letters.slice(0,split),letters.slice(split)]:[letters];
    const rows=single?5:panels[0].length,cols=single?8:40;
    const gap=dual?12:0,panelW=(usableW-gap)/panels.length;
    const width=Math.min(panelW-(single?8:24),usableH*(single?1.75:1.85));
    const dx=width/cols,dy=(usableH-18)/rows;
    const origin=panel=>left+panel*(panelW+gap)+(panelW-width)/2+(single?0:9);
    const oy=top+18;
    if(!single)panels.forEach((panel,p)=>{
      const ox=origin(p);
      for(let col=0;col<cols;col++){
        if(col!==0&&(col+1)%(dx<7?10:5))continue;
        text(String(col+1),ox+(col+.5)*dx,oy-7,'#8fa7be','center',11);
      }
      panel.forEach((id,row)=>{
        const x=ox-14,y=oy+(row+.5)*dy;
        text(labels[id],x,y+4,id===glyph%K?'#fff':'#b7c8d7','center',Math.min(15,Math.max(10,dy)));
        labelHit(x,y,id);
        if(id===14||id===19||id===split+10)line([ox,y-dy/2],[ox+width,y-dy/2],'#9fc1d8',.25);
      });
    });
    for(const i of indices){
      const v=Math.floor(i/K),id=i%K,p=dual&&id>=split?1:0;
      const row=single?Math.floor(v/8):slot[id]-(p?split:0),col=single?v%8:v;
      const x=origin(p)+(col+.5)*dx,y=oy+(row+.5)*dy;
      const k=f.kinds[i],color=paint[k];
      if(single){
        const size=Math.min(dx,dy)*.7;
        const pixels=view.images[i];
        ctx.fillStyle=i===glyph?'#233c50':'#121f2d';ctx.globalAlpha=1;
        ctx.fillRect(x-dx*.47,y-dy*.46,dx*.94,dy*.92);
        ctx.fillStyle=k?color:'#b6c9d7';
        for(let t=0;t<400;t++)if(pixels[t]){
          ctx.globalAlpha=pixels[t];
          ctx.fillRect(x+(t%20-10)*size/20,y+((t/20|0)-10)*size/20,size/20+.25,size/20+.25);
        }
        if(i===glyph){
          ctx.globalAlpha=1;ctx.strokeStyle='#fff';ctx.lineWidth=1.4;
          ctx.strokeRect(x-dx*.47,y-dy*.46,dx*.94,dy*.92);
        }
        if(dx>52)text(String(v+1),x-dx*.39,y-dy*.46+13,'#97acbd','left',10);
        dot(x+dx*.33,y+dy*.33,3,color);
      }else{
        const s=Math.min(dx,dy)*.36;
        dot(x,y,s,color,k?1:.55);
        if(i===glyph)marker(x,y,s+2);
      }
      hits.push({x,y,i,j:epoch,rx:dx/2,ry:dy/2});
    }
    return;
  }
  const tau=2*Math.PI;
  const n=block?indices.length/view.stride:single?40:letters.length,cosT=Math.cos(tilt),sinT=Math.sin(tilt);
  const span=(n>40?1.45:1.33)*Math.abs(sinT)+.64*Math.abs(cosT);
  const base=Math.min(usableW/(n>40?3.14:2.91),(usableH-17)/(2.08*span))*zoom;
  const pos=(angle,r,j)=>{
    const x=Math.cos(angle)*r,z=Math.sin(angle)*r,h=(j/35-.5)*1.28;
    const depth=z*cosT+h*sinT;
    const s=base/(1-depth*.065);
    return [centerX+x*s,centerY+(z*sinT-h*cosT)*s,depth];
  };
  const group=i=>Math.floor((i-view.start)/view.stride);
  const angleOf=block?i=>rot+tau*((i-view.start+.5)/view.stride-.5)/n:i=>rot+tau*(single?Math.floor(i/K):slot[i%K]+(Math.floor(i/K)-19.5)*.021)/n;
  const at=(i,j)=>pos(angleOf(i),frames[j].radius[i],j);
  for(const [x,y,b] of stars)dot(x*W,y*H,b*.75+.1,'#b1cde8',.09+.31*b);
  function ring(j,r,alpha){
    ctx.beginPath();
    for(let t=0;t<=144;t++){
      const p=pos(t*tau/144,r,j);ctx.lineTo(p[0],p[1]);
    }
    ctx.globalAlpha=alpha;ctx.lineWidth=.85;ctx.strokeStyle='#adcfe6';ctx.stroke();
  }
  for(let j=0;j<36;j+=5)ring(j,1.11,.14);
  for(const r of [.24,.65,.9,1.11,1.19])ring(epoch,r,.28);
  for(let k=0;k<n;k++){
    const angle=rot+tau*k/n;
    line(pos(angle,.24,epoch),pos(angle,1.19,epoch),'#96b4c6',.16,.7);
  }
  // Every line tracks one fixed input over time. Bundle faint, unselected
  // lines in a single path so rotating the observations stays smooth.
  ctx.globalCompositeOperation='lighter';
  ctx.lineWidth=detailed?1:.75;ctx.globalAlpha=detailed?.48:.24;ctx.strokeStyle='#5393b0';
  ctx.beginPath();
  const accent=[],active=[];
  for(const i of indices){
    // The overview still plots every current prediction. Thin the trail
    // background and always show the selected syllable at all checkpoints.
    if(overview&&i!==glyph&&i%17!==0){
      active.push({i,j:epoch,p:at(i,epoch),kind:f.kinds[i]});
      continue;
    }
    for(let j=0;j<36;j++){
      const p=at(i,j),kind=frames[j].kinds[i];
      if(!j)ctx.moveTo(p[0],p[1]);else ctx.lineTo(p[0],p[1]);
      if(j===epoch)active.push({i,j,p,kind});
      else if(kind||detailed)accent.push({i,j,p,kind});
      else if(i%K===glyph%K || (j%3===0 && (i*17+Math.floor(i/K))%6===0)){
        // Low-intensity dots on the background trajectories.
        accent.push({i,j,p,kind,faint:true});
      }
    }
  }
  ctx.stroke();
  if(overview)active.sort((a,b)=>a.kind-b.kind);
  for(const v of [...accent,...active]){
    const {i,j,p,kind}=v,[x,y,d]=p,on=j===epoch;
    const near=Math.max(.34,.72+.26*d);
    const size=(overview?(kind?(on?2:1.1):.8):kind?(on?3.5:1.75):detailed?2.1:1.28)*Math.min(zoom,1.5);
    if(v.faint){
      dot(x,y,.85,'#6dd3ef',.38*near);
      continue;
    }
    if((!overview||on)&&(kind||detailed||on&&i%K===glyph%K)){
      const r=size*5;
      ctx.globalAlpha=(on?(detailed?.82:.5):.30)*near;
      ctx.drawImage(halos[kind],x-r,y-r,2*r,2*r);
    }
    if(kind)ctx.globalCompositeOperation='source-over';
    dot(x,y,size,paint[kind],on?1:.7*near);
    if(kind)ctx.globalCompositeOperation='lighter';
    hits.push({x,y,i,j,r:kind?8:5,priority:kind?1:0});
  }
  ctx.globalCompositeOperation='source-over';
  let prev;
  for(let j=0;j<36;j++){
    const p=at(glyph,j);
    if(prev)line(prev,p,'#f2f9ff',.85,1.45);
    dot(p[0],p[1],2.25,paint[frames[j].kinds[glyph]]);
    hits.push({x:p[0],y:p[1],i:glyph,j,r:5,priority:2});
    prev=p;
  }
  const chosen=at(glyph,epoch);marker(chosen[0],chosen[1],7);
  // Keep the labels readable even if the camera is edge-on.
  const names=[];
  for(let k=0;k<n;k++){
    const i=block?view.start+k*view.stride:single?k*K+c:letters[k];
    const labelRadius=n>40?(k%2?1.45:1.25):1.33;
    const p=pos(rot+tau*k/n,labelRadius,epoch);
    const focus=block?group(glyph)===k:single?i===glyph:i===glyph%K;
    if(single&&!focus&&k%5!==4&&k!==0)continue;
    names.push({x:p[0],y:p[1],focus,k,i});
  }
  names.sort((a,b)=>Number(b.focus)-Number(a.focus));
  const drawn=[];
  for(const {x,y,k,focus,i} of names){
    if(drawn.some(p=>Math.abs(p.x-x)<14&&Math.abs(p.y-y)<13))continue;
    if(x<9||x>W-9||y<10||y>H-12)continue;
    drawn.push({x,y});
    if(focus)dot(x,y,11,'#cefff5');
    else dot(x,y,8,'#0b1521',.82);
    if(block){
      const caption=view.caption(k);
      text(caption,x,y+4,focus?'#092227':'#c1f6ee','center',14);
      hits.push({x,y,i,j:epoch,r:11,priority:3,...(view.level<2?{filter:k,caption}:{})});
      continue;
    }
    text(single?String(k+1):labels[i],x,y+4,focus?'#092227':i>=split?'#b6f9ea':'#c9dce9','center',single?11:14);
    if(!single)labelHit(x,y,i);
    else hits.push({x,y,i,j:epoch,r:10});
  }

}
