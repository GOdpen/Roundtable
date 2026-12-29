<script setup lang="ts">
import {ref,computed,watch,onBeforeUnmount} from 'vue'
import {target,apply,layer,paper,brush,stroke,pressure,busy,preview,mediumNames,perform,pathLengths,strength} from './atelier'
import type {InkStroke,InkPoint} from '../inkContract'
import {bridge} from '../bridge'
import {notify} from '../components/ui'
import {readable} from './jobs'
import PressureGraph from './PressureGraph.vue'
const example:InkPoint[]=Array.from({length:44},(_,i)=>[16+i*10,78+Math.sin(i/6)*38])
const line=ref(example),source=ref<InkStroke>(),index=ref(1),picked=ref(0)
const url=ref(''),problem=ref('')
const editable=computed(()=>!busy.value&&!preview.value&&!layer.value?.locked&&layer.value?.visible)
function clear(){
 source.value=undefined;picked.value=0
 line.value=example
 if(brush.pressure==='points')brush.values=pathLengths(example).map(t=>strength(t,brush.curve))
}
watch(layer,l=>{index.value=Math.max(1,l?.count||0);clear()},{immediate:true})
async function read(){
 const l=layer.value,at=index.value
 if(!l||!Number.isInteger(at)||at<1||at>l.count)return notify('请输入当前层的有效笔号。')
 await perform('读取笔路',async()=>{
  const s=await bridge.inkStudio('strokeInfo',{...target(),layerId:l.id,index:at-1})
  if(l!==layer.value)return
  if(s.kind==='eraser')throw Error('橡皮笔迹不调整压力。')
  source.value=s;picked.value=at
  brush.pressure=s.pressure?'points':s.pressureCurve?'curve':'none'
  if(s.pressureCurve)brush.curve=s.pressureCurve
  brush.values=s.pressure||[]
  line.value=s.points
  brush.color=s.color;brush.opacity=s.opacity;brush.width=s.width
 })
}
function save(){
 const l=layer.value,s=source.value
 if(!l||!s||!picked.value)return
 void apply({...pressure(s.points),action:'pressure',index:picked.value-1,layerId:l.id})
}
let timer:number,epoch=0
const sample=computed(()=>{
 const l=layer.value
 if(!l)return
 const points=line.value
 const s=stroke(points)
 if(source.value){
  const p=paper.value!
  const f=Math.min(460/p.width,155/p.height)
  s.points=s.points.map(([x,y])=>[x*f+(460-p.width*f)/2,y*f+(155-p.height*f)/2])
  s.width=Math.max(.1,s.width*f)
  s.kind=source.value.kind
  Object.assign(s,pressure(points))
 }else if(s.kind==='eraser')s.kind='pen'
 return {width:460,height:155,medium:l.medium,settings:l.settings,stroke:s}
})
watch(sample,value=>{
 const n=++epoch
 clearTimeout(timer)
 if(!value)return
 timer=window.setTimeout(async()=>{
  try{
   const image=await bridge.inkStudio('sample',value)
   if(n===epoch){url.value=image;problem.value=''}
  }catch(e){if(n===epoch){url.value='';problem.value=readable(e)}}
 },140)
},{immediate:true,deep:true})
onBeforeUnmount(()=>{epoch++;clearTimeout(timer)})
let path:InkPoint[]=[]
function samplePoint(e:PointerEvent){
 const box=(e.currentTarget as HTMLElement).getBoundingClientRect()
 return [Math.max(0,Math.min(460,(e.clientX-box.left)*460/box.width)),Math.max(0,Math.min(155,(e.clientY-box.top)*155/box.height))] as InkPoint
}
function down(e:PointerEvent){
 if(source.value)return
 ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
 path=[samplePoint(e)]
}
function up(e:PointerEvent){
 if(!path.length||source.value)return
 path.push(samplePoint(e));line.value=path;path=[]
 if(brush.pressure==='points')brush.values=pathLengths(line.value).map(t=>strength(t,brush.curve))
}
</script>
<template>
<div class="subpanel" v-if="layer">
 <div class="row spread"><h3>试笔 · {{mediumNames[layer.medium]}}</h3><button class="link" @click="clear">恢复示例</button></div>
 <div class="swatch" @pointerdown="down" @pointermove="path.length&&path.length<8191&&path.push(samplePoint($event))" @pointerup="up" @pointercancel="path=[]">
  <img v-if="url" alt="笔压试样" :src="url" draggable="false">
 </div>
 <small>{{problem||(source?'试样按画幅等比缩小，只提交压力。':'可在上方试写。试笔不会写入作品。')}}</small>
 <label class="row spread">颜色<input type="color" v-model="brush.color"><span>{{brush.color}}</span></label>
 <label class="slider">笔宽<input type="range" min=".5" max="180" step=".5" v-model.number="brush.width"><b>{{brush.width.toFixed(1)}}</b></label>
 <label class="slider">浓度<input type="range" min=".01" max="1" step=".01" v-model.number="brush.opacity"><b>{{Math.round(brush.opacity*100)}}%</b></label>
 <PressureGraph :points="line"/>
 <template v-if="layer.count">
  <h3>修改单笔 · 当前层</h3>
  <div class="row"><input type="number" class="grow" min="1" :max="layer.count" aria-label="图层笔号" v-model.number="index"><small>/ {{layer.count}}</small><button class="outline" :disabled="!editable" @click="read">读取</button></div>
  <button v-if="source" class="primary" :disabled="!editable" @click="save">应用到第 {{picked}} 笔</button>
 </template>
</div>
</template>
<style scoped>.swatch{aspect-ratio:460/155;border-radius:8px;overflow:hidden;box-shadow:0 0 0 1px var(--line);background:white;touch-action:none;cursor:crosshair}.swatch img{width:100%;height:100%;pointer-events:none;user-select:none}.slider b{font-weight:400;font-size:12px}input[type=color]{height:30px;padding:2px;background:var(--white);border:1px solid var(--line)}</style>
