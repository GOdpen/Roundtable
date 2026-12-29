<script setup lang="ts">
import {computed,ref,onMounted,onUnmounted,watch} from 'vue'
import {PencilLine,Eraser,Undo2,Trash2,Hand,Minus,Plus,Scan,ChevronsDown,PenTool,ScanLine} from 'lucide-vue-next'
import type {ArtMark} from '../artContract'
import type {InkRegion} from '../bridge'
type Point=[number,number]
const p=defineProps<{image?:string;width?:number;height?:number;marks?:ArtMark[];enabled?:boolean;canResume?:boolean;selected?:InkRegion;regionEnabled?:boolean;canUndo?:boolean}>()
const emit=defineEmits<{start:[];change:[ArtMark[]];undo:[];resume:[];region:[InkRegion|undefined]}>()
const stage=ref<HTMLElement>(),sheet=ref<HTMLElement>()
const area=ref([0,0]),zoom=ref(1),x=ref(0),y=ref(0)
const mode=ref<'pen'|'eraser'|'pan'|'region'>('pen'),space=ref(false),hidden=ref(false)
const tint=ref('#ee4c62'),ink=ref<ArtMark>(),selection=ref<InkRegion>(),erasing=ref<ArtMark[]>()
const W=computed(()=>p.width||1024),H=computed(()=>p.height||1024)
const lines=computed(()=>[...(erasing.value||p.marks||[]),...(ink.value?[ink.value]:[])])
const fit=computed(()=>Math.max(.001,Math.min((area.value[0]-56)/W.value,(area.value[1]-54)/H.value)))
const style=computed(()=>{
 const width=W.value*zoom.value*fit.value,height=H.value*zoom.value*fit.value
 return {width:width+'px',height:height+'px',transform:'translate('+((x.value-.5)*width)+'px,'+((y.value-.5)*height)+'px)'}
})
const pan=computed(()=>space.value||mode.value==='pan'||(!p.enabled&&mode.value!=='region'))
const box=computed(()=>selection.value||p.selected)
let observer:ResizeObserver,drag:{id:number;at:Point;base:Point;tool:typeof mode.value}|undefined
function reset(){zoom.value=1;x.value=y.value=0}
function scale(by:number,ev?:WheelEvent){
 if(drag)return
 const old=zoom.value,next=Math.max(.2,Math.min(10,old*by))
 const rect=stage.value!.getBoundingClientRect()
 if(ev){
  const factor=(1/next-1/old)/fit.value
  x.value+=(ev.clientX-rect.left-rect.width/2)*factor/W.value
  y.value+=(ev.clientY-rect.top-rect.height/2)*factor/H.value
 }
 zoom.value=next
}
function point(e:PointerEvent):Point{
 const r=sheet.value!.getBoundingClientRect()
 return [Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))]
}
function erase([a,b]:Point){
 const w=sheet.value!.clientWidth,h=sheet.value!.clientHeight
 erasing.value=(erasing.value||p.marks||[]).filter(m=>!m.points.some(([u,v],i)=>{
  const [sx,sy]=m.points[i-1]||[u,v],dx=(u-sx)*w,dy=(v-sy)*h,ax=(a-sx)*w,ay=(b-sy)*h
  const t=Math.max(0,Math.min(1,(ax*dx+ay*dy)/(dx*dx+dy*dy||1)))
  return Math.hypot(ax-t*dx,ay-t*dy)<10+m.width*Math.min(w,h)/2
 }))
}
function down(e:PointerEvent){
 if(drag||!sheet.value||e.button>1)return
 stage.value!.focus({preventScroll:true})
 const tool=pan.value||e.button===1?'pan':mode.value
 if(tool!=='pan'&&!sheet.value.contains(e.target as Node))return
 if(tool==='region'?!p.regionEnabled:tool!=='pan'&&!p.enabled)return
 e.preventDefault()
 stage.value!.setPointerCapture(e.pointerId)
 const start=point(e)
 drag={id:e.pointerId,tool,base:[x.value,y.value],at:tool==='pan'?[e.clientX,e.clientY]:start}
 if(tool==='pen'){
  ink.value={color:tint.value,width:.006,points:[start]}
  emit('start')
 }else if(tool==='eraser')erase(start)
}
function move(e:PointerEvent){
 if(!drag||drag.id!==e.pointerId||!sheet.value)return
 const [a,b]=drag.at
 if(drag.tool==='pan'){
  x.value=drag.base[0]+(e.clientX-a)/sheet.value.clientWidth
  y.value=drag.base[1]+(e.clientY-b)/sheet.value.clientHeight
  return
 }
 const [u,v]=point(e)
 if(drag.tool==='region')selection.value={x:Math.min(a,u),y:Math.min(b,v),w:Math.abs(a-u),h:Math.abs(b-v)}
 else if(drag.tool==='eraser')erase([u,v])
 else if(ink.value&&ink.value.points.length<1000)ink.value.points.push([u,v])
}
function up(e?:PointerEvent){
 if(!drag||e&&e.pointerId!==drag.id)return
 if(e&&e.type==='pointerup')move(e)
 if(ink.value){
  if(ink.value.points.length===1)ink.value.points.push(ink.value.points[0])
  emit('change',[...(p.marks||[]),ink.value])
 }
 if(erasing.value&&erasing.value.length!==(p.marks||[]).length)emit('change',erasing.value)
 if(selection.value)emit('region',selection.value.w>.005&&selection.value.h>.005?selection.value:undefined)
 drag=undefined;selection.value=undefined;ink.value=undefined;erasing.value=undefined
}
function key(e:KeyboardEvent){
 if(e.isComposing||e.keyCode===229||e.altKey||e.target!==stage.value)return
 const k=e.key.toLowerCase()
 if(e.ctrlKey&&k==='enter'&&p.canResume&&!e.repeat&&!drag)emit('resume')
 else if(k===' '&&!e.ctrlKey)space.value=true
 else if(p.enabled&&e.ctrlKey&&k==='z'&&p.canUndo&&!drag)emit('undo')
 else if(p.enabled&&!e.ctrlKey&&(k==='b'||k==='e'))mode.value=k==='b'?'pen':'eraser'
 else return
 e.preventDefault()
}
onMounted(()=>{
 observer=new ResizeObserver(([entry])=>{area.value=[entry.contentRect.width,entry.contentRect.height]})
 observer.observe(stage.value!)
})
onUnmounted(()=>observer?.disconnect())
watch(()=>p.enabled,v=>{if(!v&&mode.value==='region')mode.value='pan'})
</script>
<template>
<section class="viewport">
 <div ref="stage" class="matte" tabindex="0" :class="{pan,erase:mode==='eraser'}" aria-label="作品预览与批注" @keydown="key" @keyup.space="space=false" @blur="space=false"
   @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @lostpointercapture="up" @wheel.prevent="scale(Math.exp(-$event.deltaY*.0015),$event)">
  <div v-if="image" ref="sheet" class="sheet" :style="style">
   <img draggable="false" :src="image" alt="当前作品">
   <svg :viewBox="'0 0 '+W+' '+H" aria-label="独立批注层">
    <polyline v-for="(m,i) in lines" :key="i" :points="m.points.map(([u,v])=>(u*W)+','+(v*H)).join(' ')" :stroke="m.color" :stroke-width="m.width*Math.min(W,H)" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    <rect v-if="box" :x="box.x*W" :y="box.y*H" :width="box.w*W" :height="box.h*H" fill="#685adb1c" stroke="#786ce2" stroke-dasharray="6 4" stroke-width="2" vector-effect="non-scaling-stroke"/>
   </svg>
  </div>
  <slot v-else/>
 </div>
 <div v-if="image" class="shelf-tools row">
  <template v-if="!hidden">
   <template v-if="enabled">
    <button title="批注笔 B" aria-label="批注笔" :aria-pressed="mode==='pen'" @click="mode='pen'"><PencilLine/></button>
    <input type="color" v-model="tint" aria-label="批注颜色">
    <button title="擦除整笔批注 E" :aria-pressed="mode==='eraser'" @click="mode='eraser'"><Eraser/></button>
    <button title="撤销批注 Ctrl+Z" :disabled="!canUndo" @click="emit('undo')"><Undo2/></button>
    <button title="清空批注" :disabled="!marks?.length" @click="emit('change',[])"><Trash2/></button>
   </template>
   <button v-if="regionEnabled" :aria-pressed="mode==='region'" title="框选修改区域" @click="mode='region'"><ScanLine/></button>
   <button v-if="selected" @click="emit('region',undefined)">清除框选</button>
   <i/>
   <button title="平移 · 按住空格拖动" :aria-pressed="pan" @click="mode='pan'"><Hand/></button>
   <button title="缩小" @click="scale(.8)"><Minus/></button>
   <button title="重置视图" @click="reset">{{Math.round(100*zoom)}}%</button>
   <button title="放大" @click="scale(1.25)"><Plus/></button>
   <button title="适应画布" @click="reset"><Scan/></button>
  </template>
  <button :title="hidden?'展开工具栏':'收起工具栏'" @click="hidden=!hidden"><component :is="hidden?PenTool:ChevronsDown"/></button>
 </div>
</section>
</template>
<style scoped>
.viewport{position:relative;display:flex;flex-direction:column;min-height:0;flex:1;min-width:0;background:#edeef1;padding-bottom:13px}
.matte{overflow:hidden;position:relative;flex:1;min-height:0;display:grid;place-items:center;touch-action:none;user-select:none;cursor:crosshair}
.matte:focus-visible{outline:2px solid #998de77d;outline-offset:-3px}
.matte.pan{cursor:grab}.matte.pan:active{cursor:grabbing}.matte.erase{cursor:cell}
.sheet{position:absolute;top:50%;left:50%;box-shadow:0 2px 5px #1f264312,0 12px 28px #1f264310;background:white}
.sheet img,.sheet svg{position:absolute;width:100%;height:100%;inset:0}
.shelf-tools{align-self:center;background:#fff;color:#404257;max-width:calc(100% - 16px);padding:5px;gap:1px;border:1px solid #e3e4e9;border-radius:13px;box-shadow:0 2px 9px #15244a0b;flex-wrap:wrap;justify-content:center}
.shelf-tools button{height:29px;min-width:30px;padding:0 6px;display:grid;place-items:center;font-size:12px;border-radius:7px}
.shelf-tools button:hover{background:#f1f1f6}.shelf-tools button[aria-pressed=true]{background:#ebe8fe;color:#6855cf}
.shelf-tools :deep(svg){width:16px;height:16px}
.shelf-tools i{height:16px;width:1px;background:#ececf1;margin:0 3px}
input[type=color]{width:20px;height:25px;padding:0;border:0;cursor:pointer;background:none}
</style>
