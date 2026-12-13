// 모나코 배경(768 × 512 기준)의 도로 중심선. 첫 점은 결승선, 시계 방향.
const line = [[217,285],[277,264],[374,223],[472,172],[566,118],[653,66],[683,47],[704,44],[723,51],[737,67],[739,81],[731,94],[714,99],[679,101],[660,105],[650,114],[649,127],[658,138],[688,147],[701,156],[703,169],[693,180],[666,187],[649,193],[642,205],[646,218],[663,228],[683,234],[690,245],[684,258],[679,276],[675,312],[668,331],[654,340],[637,343],[597,343],[565,343],[474,343],[456,339],[444,330],[432,328],[420,333],[406,342],[390,346],[291,344],[197,350],[127,355],[78,374],[59,377],[45,368],[40,354],[45,340],[59,329],[90,319],[152,303]];

// 일정 거리마다 찍은 표본을 이용해 코너에서 차가 갑자기 회전하지 않게 한다.
function sampleRoad() {
  const out = [];
  let length = 0;
  const at = i => line[(i + line.length) % line.length];
  for (let i = 0; i < line.length; i++) {
    const [a,b,c,d] = [-1,0,1,2].map(k => at(i+k));
    for (let j = 0; j < 32; j++) {
      const t = j/32;
      const [x,y] = b.map((v,k) => v + .5*t*(c[k]-a[k]+t*(2*a[k]-5*v+4*c[k]-d[k]+t*(3*(v-c[k])+d[k]-a[k]))));
      const p = out[out.length-1];
      if (p) length += Math.hypot(x-p.x,y-p.y);
      out.push({x,y,length});
    }
  }
  const end = out[out.length-1];
  length += Math.hypot(end.x-out[0].x,end.y-out[0].y);
  out.push({...out[0],length});
  return fraction => {
    const pos = (fraction-Math.floor(fraction))*length;
    let lo = 0, hi = out.length-1;
    while (hi-lo>1) {
      const mid = (lo+hi)>>1;
      if (out[mid].length <= pos) lo = mid;
      else hi = mid;
    }
    const a=out[lo], b=out[hi], f=(pos-a.length)/(b.length-a.length);
    return {x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f,angle:Math.atan2(b.y-a.y,b.x-a.x)};
  };
}

// 차체, 포인트, 앞코 색. 진행 방향은 오른쪽.
const liveries = {
  mercedes:['#8f9ba5','#27f4d2','#cbd7db'], ferrari:['#ec0021','#fff1cb','#ee1022'],
  mclaren:['#ff8300','#292f37','#ff9a12'], redbull:['#17206b','#3454ee','#ffcf00'],
  williams:['#1269df','#83dcff','#ffffff'], racingbulls:['#f5f7ff','#3158df','#f5f7ff'],
  haas:['#737982','#fa1e2d','#252730'], alpine:['#007dec','#ff1687','#007dec'],
  astonmartin:['#00765b','#c0ef3d','#009075'], audi:['#b7bbc2','#ff450c','#252832'],
  cadillac:['#f6f6f6','#21242b','#ffffff']
};
function model(v) {
  const img=document.createElement('canvas');
  img.width=144; img.height=72;
  const g=img.getContext('2d');
  g.translate(72,36);
  const [paint,trim,nose]=liveries[v.teamId] || [v.color,v.color2,v.color];
  const rect=(x,y,w,h,color)=>{g.fillStyle=color;g.fillRect(x,y,w,h);};
  const oval=(x,y,w,h,color)=>{
    g.beginPath(); g.ellipse(x,y,w,h,0,0,Math.PI*2); g.fillStyle=color; g.fill();
  };
  if (v.sc) {
    rect(-53,-24,106,48,'#dadde1'); rect(-35,-20,58,40,'#152033');
    rect(-15,-23,10,46,'#ffbd15'); return img;
  }
  rect(-57,-22,101,44,'#101217');
  rect(-70,-31,14,62,paint); rect(-68,-31,4,62,trim);
  rect(55,-32,15,64,'#181b23'); rect(63,-32,5,64,paint);
  for (const side of [-1,1]) {
    for (const x of [-43,41]) {
      const y=side*25;
      rect(x-13,y-10,26,20,'#08090b'); rect(x-8,y-8,7,16,'#35373d');
    }
    oval(-8,side*13,33,9,paint); oval(-9,side*16,26,3,trim);
  }
  const gloss=g.createLinearGradient(0,-13,0,13);
  [paint,'#ffffff',paint,'#171b20'].forEach((c,i)=>gloss.addColorStop([0,.23,.43,1][i],c));
  oval(-14,0,44,13,gloss); rect(16,-6,53,12,nose); rect(22,-3,45,3,trim);
  oval(10,0,15,10,'#11141a'); oval(8,0,7,7,v.me?'#ffde39':'#ecedef');
  rect(-56,-2,32,4,trim);
  return img;
}

export function aerialView(node,canvas,circuit,cars,me,lap,wake) {
  const point=sampleRoad(), sprites=new Map();
  const image=new Image();
  const button=document.createElement('button');
  button.type='button';
  button.style.cssText='position:absolute;right:10px;top:46%;z-index:3;min-height:44px;padding:0 12px;border:1px solid #ffffff50;border-radius:12px;background:#10141dea;color:white;font-weight:700';
  const names=['항공 추적','서킷 전체','온보드'];
  let mode=0, ready=false;
  function label(){
    button.textContent='↻ '+names[(mode+1)%3];
    canvas.setAttribute('aria-label',circuit.name+' '+names[mode]);
  }
  button.onclick=()=>{mode=(mode+1)%3;label();wake();};
  image.onload=()=>{ready=true;label();node.appendChild(button);wake();};
  image.src='assets/circuits/monaco.webp';
  return (ctx,w,h,safety)=>{
    if (!ready || mode===2) return false;
    const center=point(me.z/lap);
    const scale=mode===0 ? Math.max(w/200,h/158) : Math.min(w/768,h/512);
    const start=(size,total,p)=>mode===1 ? (size-total*scale)/2 : Math.min(0,Math.max(size-total*scale,size/2-p*scale));
    ctx.save();
    ctx.fillStyle='#10141d'; ctx.fillRect(0,0,w,h);
    ctx.translate(start(w,768,center.x),start(h,512,center.y));
    ctx.scale(scale,scale);
    ctx.drawImage(image,0,0,768,512);
    function draw(v) {
      if (!v.visible || v.alpha<=0) return;
      const p=point(v.z/lap);
      const key=v.sc?'sc':v.id;
      if (!sprites.has(key)) sprites.set(key,model(v));
      ctx.save(); ctx.translate(p.x,p.y); ctx.rotate(p.angle);
      ctx.translate(0,Math.max(-1,Math.min(1,v.offset))*9);
      ctx.globalAlpha=v.alpha;
      const len=mode===0?8.6:Math.max(9,10/scale);
      if (v.me) {
        ctx.strokeStyle='#ffe026'; ctx.lineWidth=2/scale;
        ctx.beginPath();ctx.arc(0,0,len*.62+2/scale,0,Math.PI*2);ctx.stroke();
      }
      ctx.fillStyle='#0007';ctx.fillRect(-len*.47,-len*.18,len,len*.48);
      ctx.drawImage(sprites.get(key),-len/2,-len/4,len,len/2);
      if (v.brake) {ctx.fillStyle='#ff2424';ctx.fillRect(-len/2,-len*.1,len*.1,len*.2);}
      ctx.restore();
    }
    for (const v of cars.values()) if (v!==me) draw(v);
    if (safety) draw(safety);
    draw(me);
    ctx.restore();
    return true;
  };
}
