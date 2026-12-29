// PosterInk, 2026-12-29. Standalone data adapter.
function titleStrokes(text,paper,scale,vertical=false){
 const missing=[...new Set([...text].filter(c=>!(/\s/.test(c)||Object.hasOwn(hanzi,c))))]
 if(missing.length){throw Error('字库缺少「'+missing.join('')+'」，请手写补充或换字。原题字已保留。')}
 const rows=text.split('\n').map(t=>[...t]),n=Math.max(...rows.map(r=>r.length))
 const nx=vertical?rows.length:n,ny=vertical?n:rows.length
 const w=paper.width/scale,h=paper.height/scale
 const size=Math.min(310,.84*w/(nx*1.08),.84*h/(ny*1.08))
 const strokes=[]
 rows.forEach((row,i)=>row.forEach((c,j)=>{
  if(/\s/.test(c))return
  const x=.065*w+size*1.08*(vertical?nx-1-i:j),y=.065*h+size*1.08*(vertical?j:i)
  for(const pts of hanzi[c]){
   const q=pts.map(([a,b])=>[x+size*a/1024,y+size*(900-b)/1024])
   const first=q[0],end=q.at(-1),dx=end[0]-first[0],dy=end[1]-first[1]
   const flick=dx<-.08*size||dy<-.09*size
   const length=[0]
   for(let k=1;k<q.length;k++)length.push(length[k-1]+Math.hypot(q[k][0]-q[k-1][0],q[k][1]-q[k-1][1]))
   const points=q.map((p,k)=>{
    const t=length[k]/(length.at(-1)||1)
    const pressure=t<.13?.33+3.6*t:t>.75?.7+(flick?-.67:.11)*(t-.75)*4:.67+.08*Math.sin(t*6)
    return [...p,pressure]
   })
   if(points.length===2)points.splice(1,0,[(first[0]+end[0])/2,(first[1]+end[1])/2,.82])
   strokes.push({glyph:c,points,width:size*.085,seed:78+strokes.length,dry:.52})
  }
 }))
return strokes
}
