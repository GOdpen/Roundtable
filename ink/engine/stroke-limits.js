// Shared by the offline studios and their Node entry points. Count stored
// paths, not control points, simulated bristles, or handwriting gestures.
;(function(root){
 'use strict'
 const max=500000
 function check(count){
  if(count>max)throw new RangeError('共 '+count+' 条轨迹，超过龙墨单页上限 '+max+' 条')
 }
 function append(target,items){
  check(target.length+items.length)
  for(let i=0,n=items.length;i<n;i++)target.push(items[i])
 }
 function dimensions(w,h){
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w>16384||h>16384||w*h>32000000)
   throw Error('图片过大，请分成单页（每页不超过 3200 万像素，单边 ≤ 16384）')
 }
 // Both the editor and the headless renderer use this data-only path. The
 // renderer can expand compact points and enforce its stricter material rules.
 function normalize(d,force,prepare){
  dimensions(d.w,d.h)
  if(!Array.isArray(d.strokes))throw Error('笔迹格式有误')
  check(d.strokes.length)
  for(let i=0;i<d.strokes.length;i++){
   const m=d.strokes[i]
   if(!m||!Array.isArray(m.points)||!m.points.length)throw Error('第 '+(i+1)+' 笔格式有误')
   if(prepare)prepare(m,i)
   if(!m.points.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite))||
    !Number.isFinite(m.width)||!Number.isFinite(m.opacity)||typeof m.color!=='string')throw Error('第 '+(i+1)+' 笔格式有误')
   if(force&&m.pressureCurve!==undefined)force.validatePressureCurve(m.pressureCurve)
   if(m.pressure!=null&&(!Array.isArray(m.pressure)||m.pressure.length!==m.points.length||
    m.pressure.some(p=>!Number.isFinite(p)||p<0||p>1)))throw Error('逐点压力与路径不匹配')
  }
  const clean={w:d.w,h:d.h,paper:['dots','grid','lines','plain'].includes(d.paper)?d.paper:'plain',
   name:String(d.name||'手写工程'),strokes:d.strokes}
  if(Array.isArray(d.ends)&&d.ends.at(-1)===d.strokes.length&&d.ends.every((v,i)=>Number.isInteger(v)&&v>(d.ends[i-1]||0)))clean.ends=d.ends.slice()
  return clean
 }
 const limits=Object.freeze({max,check,append,dimensions,normalize})
 if(typeof module==='object'&&module.exports)module.exports=limits
 else root.InkLimits=limits
})(globalThis)
