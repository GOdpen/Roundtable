// Copyright 2026 DragonInk contributors. GPL-3.0-only. Isolated for Roundtable on 2026-12-29.
function paint(c,s,points=s.points){
 if(!points.length)return
 if((s.pressureCurve||Array.isArray(s.pressure)||s.pathMode&&s.pathMode!=='legacy')&&s.kind!=='eraser'&&globalThis.InkForce)return InkForce.paintRibbon(c,s,points)
 c.save();c.strokeStyle=s.color;c.lineWidth=s.width;c.lineCap=c.lineJoin='round';c.globalAlpha=s.opacity
 if(s.kind==='eraser')c.globalCompositeOperation='destination-out'
 const n=points.length;c.beginPath();c.moveTo(...points[0])
 if(n===1)c.lineTo(points[0][0]+.01,points[0][1])
 for(let i=1;i<n;i++){
 const [x,y]=points[i]
 if(s.kind==='line'||i===n-1)c.lineTo(x,y)
 else c.quadraticCurveTo(x,y,(x+points[i+1][0])/2,(y+points[i+1][1])/2)
 }
 c.stroke();c.restore()
}

