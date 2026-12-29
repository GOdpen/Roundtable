// Read the reference only in this planning step. No background bitmap is stored.
function plan(im,options){
 // Preserve the established five passes and their random sequence. Extra
 // paths refine the same painting instead of shrinking the entire brush set.
 const art=basePlan(im,{...options,budget:Math.min(options.budget,50000)})
 if(options.budget>50000)refine(im,options,art)
 return art
}
function copyTouch(mark,guide){
 if(!guide)return
 for(const key of ['pressureCurve','pressureGain','attack','release','motion','ending','load']){
  if(guide[key]!==undefined)mark[key]=guide[key]
 }
}
function basePlan(im,options){
const {width:W,height:H,budget,seed,guides,crop,flow}=options
// Work at a resolution proportional to the number of strokes. Geometry is
// mapped to the requested canvas only at export, keeping previews consistent.
const scale=Math.sqrt(3200000*budget/47600/(W*H))
const w=Math.round(W*scale),h=Math.round(H*scale),n=w*h
// A fine stroke should stop when the previous layer already matches
// the target better. Allow a small color error for the brush texture.
const guard=options.edgeGuard??(options.medium==='oil'?0:.72)
let s=seed,rand=()=>((s=Math.imul(s,1664525)+1013904223>>>0)/4294967296)
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v))
const cv=document.createElement("canvas");cv.width=w;cv.height=h
const g=cv.getContext('2d',{willReadFrequently:true})
g.imageSmoothingQuality='high'
g.fillStyle=options.matte;g.fillRect(0,0,w,h)
g.drawImage(im,...crop,0,0,w,h)
let raw=g.getImageData(0,0,w,h).data
g.fillStyle='#b2a075';g.fillRect(0,0,w,h)
const tmp=new Float32Array(n),intermediate=new Float32Array(n)
function blur(a,r,res){
 const d=1/(r*2+1)
 for(let i=0;i<n;i+=w){
 let sum=a[i]*r
 for(let k=0;k<=r;k++)sum+=a[i+k]
 for(let j=0;j<w;j++){tmp[i+j]=sum*d;sum+=a[i+Math.min(w-1,j+r+1)]-a[i+Math.max(0,j-r)]}
 }
 for(let j=0;j<w;j++){
 let sum=tmp[j]*r
 for(let k=0;k<=r;k++)sum+=tmp[j+k*w]
 for(let i=0;i<h;i++){res[i*w+j]=sum*d;sum+=tmp[j+w*Math.min(h-1,i+r+1)]-tmp[j+w*Math.max(0,i-r)]}
 }
 return res
}
const channels=[0,1,2].map(k=>{let a=new Float32Array(n);for(let i=0;i<n;i++)a[i]=raw[i*4+k];return a})
const xx=new Float32Array(n),xy=new Float32Array(n),colors=channels.map(()=>new Float32Array(n))
function field(r,t){
 xx.fill(0);xy.fill(0)
 channels.forEach((ch,k)=>blur(blur(ch,r,intermediate),Math.max(1,r>>1),colors[k]))
 for(let z of colors)for(let i=w+1;i<n-w-1;i++){
 let dx=z[i+1]-z[i-1],dy=z[i+w]-z[i-w]
 if(i%w===0||i%w===w-1)dx=0
 xx[i]+=dy*dy-dx*dx;xy[i]-=2*dx*dy
 }
 let A=blur(blur(xx,t,intermediate),t,xx),B=blur(blur(xy,t,intermediate),t,xy)
 for(let i=0;i<n;i++)A[i]=Math.atan2(B[i],A[i])*.5
 return {A,colors}
}
const ix=(x,y)=>clamp(Math.round(x),0,w-1)+w*clamp(Math.round(y),0,h-1)
const dots=[],ends=[]
const modes=[[9,17,45,2850],[5,11,25,7150],[3,7,14,12800],[2,5,8.3,14500],[1,3,4.8,10300]]
for(let layer=0;layer<modes.length;layer++){
 const [r,t,width,num]=modes[layer],{colors:C,A}=field(r,t)
 const old=g.getImageData(0,0,w,h).data
 let candidates=[],step=width*(layer<2?.74:layer===2?.78:layer===3?.93:1.12)
 for(let y=0;y<h;y+=step)for(let x=0;x<w;x+=step){
 let X=Math.min(w-1,x+step*rand()),Y=Math.min(h-1,y+step*rand()),i=ix(X,Y)
 let error=0
 for(let k=0;k<3;k++)error+=Math.abs(C[k][i]-old[i*4+k])
 let detail=0,ang=A[i]
 for(let sign of [-1,1]){
 let j=ix(X-sign*width*.52*Math.sin(ang),Y+sign*width*.52*Math.cos(ang))
 for(let k=0;k<3;k++)detail+=Math.abs(C[k][i]-C[k][j])
 }
 let score=(layer?error+detail*.29+(layer<3?42:14):1)*(.4+rand())
 candidates.push({X,Y,i,score})
 }
 candidates.sort((a,b)=>b.score-a.score)
 candidates.length=Math.min(candidates.length,Math.floor(num*budget/47600))
 for(let u=candidates.length-1;u;u--){let j=Math.floor(rand()*(u+1));[candidates[u],candidates[j]]=[candidates[j],candidates[u]]}
 for(let {X,Y,i} of candidates){
 // Optional circular or directional guides in fractions of the full canvas.
 const guide=guides.find(q=>Math.hypot(X-q.x*w,Y-q.y*h)<q.radius*Math.min(w,h))
 const b=width*(.70+rand()*.67)
 const long=b*5.6*(.72+.65*rand())*flow*(guide?.length??1)
 const ds=Math.max(1.25,long/10)
 let start=A[i],bias=(rand()-.5)*(layer<2?.23:.14),limit=[155,113,86,73,65][layer]
 const base=C.map(z=>z[i])
 function follow(sign){
 let angle=start+ (sign<0?Math.PI:0),px=X,py=Y,out=[]
 for(let j=1;j<=5;j++){
 let k=ix(px,py),v=A[k]
 if(guide){
 const a=guide.angle==null?Math.atan2(px-guide.x*w,-(py-guide.y*h)):guide.angle*Math.PI/180
 v+=.5*guide.strength*Math.atan2(Math.sin(2*(a-v)),Math.cos(2*(a-v)))
 }
 let turn=.5*Math.atan2(Math.sin(2*(v-angle)),Math.cos(2*(v-angle)))
 if(j>2&&Math.abs(turn)>.83)break
 angle+=clamp(turn*.74,-.37,.37)+bias*.56+(rand()-.5)*.063
 px+=ds*Math.cos(angle);py+=ds*Math.sin(angle)
 k=ix(px,py)
 let delta=0
 for(let c=0;c<3;c++)delta+=Math.abs(C[c][k]-base[c])
 if(guard>0&&layer>=2&&j>=2){
  let oldError=0
  for(let c=0;c<3;c++)oldError+=Math.abs(C[c][k]-old[4*k+c])
  if(delta>oldError+8+(1-guard)*limit)break
 }
 if(delta>limit&&j>1)break
 if(delta>limit*1.4)break
 out.push([px,py])
 if(px<0||px>=w||py<0||py>=h)break
 }
 return out
 }
 let points=[...follow(-1).reverse(),[X,Y],...follow(1)]
 if(points.length<2)points.push([X+Math.cos(start)*b*.55,Y+Math.sin(start)*b*.55])
 if(rand()<.5)points.reverse()
 let mix=layer>=2?.24:.07,bright=(rand()-.5)*(layer<2?12:16)
 let rgb=base.map((v,k)=>{
 let val=v*(1-mix)+raw[4*i+k]*mix
 let mean=(base[0]+base[1]+base[2])/3
 return clamp(Math.round(val+(val-mean)*.122+(val-90)*.052+bright+(rand()-.5)*5),3,255)
 })
 let color='#'+rgb.map(v=>v.toString(16).padStart(2,'0')).join('')
 points=points.map(p=>p.map(v=>Math.round(v*4)/2))
 const alpha=layer<2?1:.94
 let mark={color,width:Math.round(b*20)/10,opacity:alpha,kind:"pen",points}
 copyTouch(mark,guide)
 dots.push(mark)
 g.lineJoin=g.lineCap='round';g.strokeStyle=color;g.globalAlpha=alpha;g.lineWidth=b*.85;g.beginPath()
 for(let p of points)g.lineTo(p[0]*.5,p[1]*.5)
 g.stroke()
 }
 ends.push(dots.length);console.log('pass',layer,dots.length)
}
for(const m of dots){
 m.points=m.points.map(([x,y])=>[Math.round(x*W/w*5)/10,Math.round(y*H/h*5)/10])
 m.width=Math.round(m.width/scale*5)/10
}
return {w:W,h:H,paper:"plain",name:options.name,strokes:dots,ends}
}

// Bounded, deterministic residual passes. Sample a small set of possible
// centres per cell and keep only the most informative one. No per-pixel
// JS objects or full-resolution direction fields are retained here.
function refine(im,options,art){
 const {budget,crop,guides,flow}=options,{w:W,h:H,strokes,ends}=art
 const scale=Math.min(1,Math.sqrt(6400000/(W*H)))
 const w=Math.max(1,Math.floor(W*scale)),h=Math.max(1,Math.floor(H*scale))
 const guard=options.edgeGuard??(options.medium==='oil'?0:.72)
 let seed=options.seed^0x78ad431b
 const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
 const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h
 const g=canvas.getContext('2d',{willReadFrequently:true})
 g.imageSmoothingQuality='high'
 g.fillStyle=options.matte;g.fillRect(0,0,w,h);g.drawImage(im,...crop,0,0,w,h)
 // A small low-pass filter prevents individual cracked-paint highlights
 // or JPEG noise from attracting a whole brush load.
 const src=g.getImageData(0,0,w,h).data,raw=src.slice(),light=new Uint8ClampedArray(w*h)
 const row=4*w
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=4*(y*w+x)
  if(x&&y&&x<w-1&&y<h-1)for(let k=i;k<i+3;k++){
   raw[k]=(4*src[k]+2*(src[k-4]+src[k+4]+src[k-row]+src[k+row])
    +src[k-row-4]+src[k-row+4]+src[k+row-4]+src[k+row+4])/16
  }
  light[i/4]=raw[i]*.27+raw[i+1]*.62+raw[i+2]*.11
 }
 g.fillStyle='#b2a075';g.fillRect(0,0,w,h)
 g.lineCap=g.lineJoin='round'
 function paint(m){
  g.strokeStyle=m.color;g.globalAlpha=m.opacity;g.lineWidth=m.width*scale*.85;g.beginPath()
  for(const [x,y] of m.points)g.lineTo(x*w/W,y*h/H)
  g.stroke()
 }
 for(const m of strokes)paint(m)
 const idx=(x,y)=>4*(Math.min(w-1,Math.max(0,Math.round(x)))+w*Math.min(h-1,Math.max(0,Math.round(y))))
 function delta(a,i,b,j){
  return Math.abs(a[i]-b[j])+Math.abs(a[i+1]-b[j+1])+Math.abs(a[i+2]-b[j+2])
 }
 function direction(x,y,r){
  // Average gradient tensors, so both sides of a thin bright line
  // contribute to the same tangent rather than cancelling.
  const X=Math.round(x),Y=Math.round(y),gap=Math.max(1,Math.round(.56*r))
  let xx=0,xy=0
  for(let v=-gap;v<=gap;v+=gap)for(let u=-gap;u<=gap;u+=gap){
   const p=Math.max(1,Math.min(w-2,X+u))+w*Math.max(1,Math.min(h-2,Y+v))
   const dx=light[p+1]-light[p-1],dy=light[p+w]-light[p-w]
   xx+=dy*dy-dx*dx;xy-=2*dx*dy
  }
  return .5*Math.atan2(xy,xx)
 }
 const round=v=>Math.round(v*10)/10
 // 23 bits for an index (<6.4 M pixels), nine for a jittered priority.
 const stride=8388608,scores=new Uint32Array(Math.ceil(w/2)*Math.ceil(h/2))
 for(const [target,step,width] of [[100000,5,3.7],[200000,4,2.7],[350000,3,1.95],[budget,2,1.4]]){
  if(strokes.length>=budget)break
  const old=g.getImageData(0,0,w,h).data
  let used=0
  for(let y=0;y<h;y+=step)for(let x=0;x<w;x+=step){
   let best=0,at=-1
   for(let probe=0;probe<3;probe++){
    const X=x+Math.floor(rand()*step),Y=y+Math.floor(rand()*step)
    if(X>=w||Y>=h)continue
    const i=4*(Y*w+X),error=delta(raw,i,old,i)
    if(error<18)continue
    const detail=delta(raw,idx(X-1,Y),raw,idx(X+1,Y))+delta(raw,idx(X,Y-1),raw,idx(X,Y+1))
    if(detail<10&&error<38)continue
    const score=(error+.28*detail)*(.76+rand()*.48)
    if(score>best){best=score;at=i/4}
   }
   if(at>=0)scores[used++]=Math.min(511,Math.round(best))*stride+at
  }
  if(!used)break
  const candidates=scores.subarray(0,used).sort()
  const stop=Math.min(target,budget)
  // Shuffle within a sliding band of high-priority candidates. Discard
  // isolated centres rather than converting them into speckles.
  for(let j=used-1;j>=0&&strokes.length<stop;j--){
   const k=j-Math.floor(rand()*Math.min(j+1,4096))
   const pix=candidates[k]%stride,i=4*pix,X=pix%w,Y=Math.floor(pix/w)
   candidates[k]=candidates[j]
   const guide=guides.find(q=>Math.hypot(X-q.x*w,Y-q.y*h)<q.radius*Math.min(w,h))
   const b=width*(.7+.58*rand()),ds=b*flow*(guide?.length??1)*(.6+rand()*.26)
   const limit=(62+width*9)*(1-.43*guard),tilt=(rand()-.5)*.18
   const axis=direction(X,Y,width)
   const xy=(x,y)=>[round(x*W/w),round(y*H/h)]
   function follow(sign){
    let x=X,y=Y,a=axis+tilt+(sign<0?Math.PI:0)
    const out=[]
    for(let z=0;z<3;z++){
     let v=z?direction(x,y,width):axis
     if(guide){
      const desired=guide.angle==null?Math.atan2(x-guide.x*w,-(y-guide.y*h)):guide.angle*Math.PI/180
      v+=.5*guide.strength*Math.atan2(Math.sin(2*(desired-v)),Math.cos(2*(desired-v)))
     }
     const turn=.5*Math.atan2(Math.sin(2*(v-a)),Math.cos(2*(v-a)))
     if(z&&Math.abs(turn)>.86)break
     a+=Math.max(-.35,Math.min(.35,turn))+.35*tilt
     let best=limit,angle=null
     for(const offset of [0,.28,-.28]){
      const u=a+offset,px=x+Math.cos(u)*ds,py=y+Math.sin(u)*ds
      if(px<0||py<0||px>=w||py>=h)continue
      const dest=idx(px,py),cost=delta(raw,i,raw,dest)+Math.abs(offset)*36
      if(cost<best&&(!z||delta(raw,dest,old,dest)>11)){best=cost;angle=u}
      if(best<limit*.55)break
     }
     if(angle===null)break
     a=angle;x+=Math.cos(a)*ds;y+=Math.sin(a)*ds
     out.push(xy(x,y))
    }
    return out
   }
   const points=[...follow(-1).reverse(),xy(X,Y),...follow(1)]
   if(points.length<3)continue
   const color='#'+[0,1,2].map(k=>raw[i+k].toString(16).padStart(2,'0')).join('')
   const mark={kind:'pen',color,width:round(b/scale),opacity:round(.47+rand()*.34),points}
   copyTouch(mark,guide)
   strokes.push(mark);paint(mark)
  }
 }
 // Retain the fifth layer as the dry finishing pass in wet media.
 ends[ends.length-1]=strokes.length
 canvas.width=0
}
