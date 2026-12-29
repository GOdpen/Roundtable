// Fixed-radius active-list sampling (Bridson, 2007). One sample per grid cell.
// Color, local orientation and the finer edge pass are artistic choices.
function spacedMarks(W,H,r,rnd){
 const cell=r/Math.SQRT2,cols=Math.ceil(W/cell),rows=Math.ceil(H/cell)
 const ids=new Int32Array(cols*rows),X=[],Y=[],active=[]
 function insert(x,y){
  const id=X.length
  X.push(x);Y.push(y);active.push(id);ids[Math.floor(y/cell)*cols+Math.floor(x/cell)]=id+1
 }
 insert(rnd()*W,rnd()*H)
 const min2=r*r
 while(active.length){
  const k=Math.floor(rnd()*active.length),id=active[k]
  let ok=false
  next:for(let j=0;j<14;j++){
   const t=rnd()*Math.PI*2,rho=r*Math.sqrt(1+3*rnd())
   const x=X[id]+rho*Math.cos(t),y=Y[id]+rho*Math.sin(t)
   if(x<0||x>=W||y<0||y>=H)continue
   const a=Math.floor(x/cell),b=Math.floor(y/cell)
   for(let v=Math.max(0,b-2);v<=Math.min(b+2,rows-1);v++)
    for(let u=Math.max(0,a-2);u<=Math.min(a+2,cols-1);u++){
     const n=ids[v*cols+u]-1
     if(n>=0&&(X[n]-x)**2+(Y[n]-y)**2<min2)continue next
    }
   insert(x,y);ok=true;break
  }
  if(!ok){active[k]=active.at(-1);active.pop()}
 }
 return {X,Y}
}
// Undirected tangent field on a coarse grid. Average doubled angles to
// avoid cancellation of opposite directions. No depth or normals required.
function tangents(d,W,H,cell){
 const w=Math.ceil(W/cell),h=Math.ceil(H/cell),n=w*h
 const tone=new Float32Array(n),a=new Float32Array(n),b=new Float32Array(n)
 const id=(x,y)=>Math.min(h-1,Math.max(0,y))*w+Math.min(w-1,Math.max(0,x))
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  let s=0
  for(let j=0;j<3;j++)for(let i=0;i<3;i++){
   const k=4*(Math.min(H-1,Math.floor((y+(j+.5)/3)*cell))*W+Math.min(W-1,Math.floor((x+(i+.5)/3)*cell)))
   s+=d[k]*.26+d[k+1]*.63+d[k+2]*.11
  }
  tone[y*w+x]=s/9
 }
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  let k=y*w+x,dx=tone[id(x+1,y)]-tone[id(x-1,y)],dy=tone[id(x,y+1)]-tone[id(x,y-1)]
  let power=1/(1+(dx*dx+dy*dy)/800)
  a[k]=(dy*dy-dx*dx)*power;b[k]=-2*dx*dy*power
 }
 function smooth(src){
  let dst=new Float32Array(n),tmp=new Float32Array(n)
  for(let j=0;j<3;j++){
   for(let y=0;y<h;y++)for(let x=0;x<w;x++)tmp[y*w+x]=(src[id(x-1,y)]+2*src[id(x,y)]+src[id(x+1,y)])*.25
   for(let y=0;y<h;y++)for(let x=0;x<w;x++)dst[y*w+x]=(tmp[id(x,y-1)]+2*tmp[id(x,y)]+tmp[id(x,y+1)])*.25
   src=dst
  }
  return dst
 }
 const A=smooth(a),B=smooth(b)
 return (x,y)=>{
  const k=id(Math.floor(x/cell),Math.floor(y/cell))
  const phi=-.56+.23*Math.sin(y/cell*.07)+.12*Math.cos(x/cell*.1)
  return {angle:.5*Math.atan2(B[k]+62*Math.sin(2*phi),A[k]+62*Math.cos(2*phi)),tone:tone[k],strength:Math.hypot(A[k],B[k])}
 }
}
function colorDabs(g,d,W,H,S,spacing,rnd,pressure){
 const gap=Math.max(1.55,Math.max(2.4,5.65*S)*spacing),field=tangents(d,W,H,Math.max(2,gap*.82))
 for(let pass=0;pass<2;pass++){
  const r=gap*(pass?.63:1),{X,Y}=spacedMarks(W,H,r,rnd)
  for(let j=0;j<X.length;j++){
   const x=X[j],y=Y[j],{tone,angle,strength}=field(x,y)
   const i=4*(Math.floor(y)*W+Math.floor(x))
   const focus=Math.min(1,strength/250+Math.abs(d[i+1]-tone)/130)
   const p=pressure&&pressure[i+3]>32?pressure[i]/255:null
   if(pass&&rnd()>(.09+.65*focus)*(p==null?1:.26+1.32*p))continue
   const scale=r*(pass?.89:1.17)*(.84+.3*rnd())*(1-.19*focus)*(p==null?1:.56+.73*p)
   const value=(rnd()-.48)*51,temp=(rnd()-.5)*88,green=(rnd()-.5)*40
   const pigment=(k,offset)=>d[i+k]+(d[i+k]-tone)*.19+value+offset
   g.fillStyle='rgb('+pigment(0,temp)+','+pigment(1,green)+','+pigment(2,-temp)+')'
   g.globalAlpha=(.8+.2*rnd())*(p==null?1:.6+.4*p)
   g.beginPath();g.ellipse(x,y,scale*(.6+.24*rnd()),scale*(.35+.2*rnd()),angle+(rnd()-.5)*1.57,0,Math.PI*2);g.fill()
  }
 }
 g.globalAlpha=1
}
// Grow a family of contour-following strokes. Cross strokes only occupy
// darker tones. Separate occupancy maps prevent lines merging within a family.
function hatchLines(g,soft,W,H,S,spacing,rnd,pressure){
 const gap=Math.max(1.55,Math.max(2.6,4.65*S)*spacing),field=tangents(soft,W,H,gap)
 g.lineJoin=g.lineCap='round';g.strokeStyle='#34251c'
 for(let pass=0;pass<2;pass++){
  const step=gap*(pass?1.2:1),cell=step*.34,cols=Math.ceil(W/cell),rows=Math.ceil(H/cell)
  const used=new Uint8Array(cols*rows)
  const index=(x,y)=>Math.floor(y/cell)*cols+Math.floor(x/cell)
  const seeds=[]
  for(let y=0;y<H;y+=step*.64)for(let x=0;x<W;x+=step*.64)seeds.push([x+rnd()*step*.62,y+rnd()*step*.62])
  for(let j=seeds.length-1;j>0;j--){let k=Math.floor(rnd()*(j+1));[seeds[k],seeds[j]]=[seeds[j],seeds[k]]}
  for(const [x,y] of seeds){
   if(x>=W||y>=H||used[index(x,y)])continue
   const bias=pass?1.28:0
   const darkness=t=>Math.min(1,Math.max(0,((pass?141:233)-t)/(pass?105:204)))
   const start=field(x,y),a=start.angle+bias,base=darkness(start.tone)
   if(base<.055)continue
   const pos=4*(Math.floor(y)*W+Math.floor(x))
   const p=pressure&&pressure[pos+3]>32?pressure[pos]/255:null
   if(pass&&p!=null&&p<.47)continue
   function trace(sign){
    let px=x,py=y,angle=a+(sign>0?0:Math.PI),pts=[]
    const length=11+Math.floor(rnd()*24)
    for(let j=0;j<length;j++){
     px+=Math.cos(angle)*cell;py+=Math.sin(angle)*cell
     if(px<0||px>=W||py<0||py>=H||used[index(px,py)])break
     const f=field(px,py),diff=f.angle+bias-angle,turn=.5*Math.atan2(Math.sin(2*diff),Math.cos(2*diff))
     if(Math.abs(turn)>.86||Math.abs(f.tone-start.tone)>48||darkness(f.tone)<.035)break
     angle+=turn*.4+.095*(rnd()-.5)
     pts.push([px,py])
    }
    return pts
   }
   const line=trace(-1).reverse().concat([[x,y]],trace(1))
   if(line.length<5)continue
   g.lineWidth=Math.max(.38,step*(.049+base*(pass?.53:.56)+Math.max(0,base-.55)*.27)*(.77+.41*rnd())*(p==null?1:.49+.74*p))
   g.globalAlpha=.79+.2*rnd();g.beginPath()
   for(const [px,py] of line){
    g.lineTo(px,py)
    const k=index(px,py)
    for(let t=-2;t<=2;t++)for(let s=-2;s<=2;s++)if(t*t+s*s<=5&&s+k%cols>=0&&s+k%cols<cols)used[k+t*cols+s]=1
   }
   g.stroke()
  }
 }
 g.globalAlpha=1
}
