<script setup lang="ts">
import {computed,ref} from 'vue'
import {brush,pathLengths,strength,presets} from './atelier'
import type {InkPoint} from '../inkContract'
const svg=ref<SVGSVGElement>(),index=ref(0)
const props=defineProps<{points:InkPoint[]}>()
const distance=computed(()=>pathLengths(props.points))
const pointMode=computed(()=>brush.pressure==='points')
const selected=computed(()=>Math.min(index.value,Math.max(0,values.value.length-1)))
const values=computed<InkPoint[]>(()=>pointMode.value?brush.values.map((v,i)=>[distance.value[i]??0,v]):brush.curve)
const line=computed(()=>values.value.map(([t,v])=>[t*240,90-v*90].join(',')).join(' '))
const nodes=computed(()=>values.value.map(([t,v],i)=>({x:t*240,y:90-v*90,i})).filter(p=>values.value.length<=80||p.i===selected.value))
function preset(name:string){
 brush.curve=presets[name].map(([x,y])=>[x,y]);index.value=0
 if(pointMode.value)brush.values=distance.value.map(t=>strength(t,brush.curve))
 else brush.pressure='curve'
}
function setMode(mode:typeof brush.pressure){
 if(mode==='points'&&brush.values.length!==props.points.length)brush.values=distance.value.map(t=>strength(t,brush.curve))
 brush.pressure=mode
 index.value=0
}
function set(i:number,x:number,y:number){
 if(pointMode.value)brush.values[i]=y
 else if(i>=0&&i<brush.curve.length){
  const c=brush.curve
  const t=i===0?0:i===c.length-1?1:Math.min(c[i+1][0]-.000001,Math.max(c[i-1][0]+.000001,x))
  c[i]=[t,y]
 }
}
function remove(){
 if(!pointMode.value&&selected.value>0&&selected.value<brush.curve.length-1)brush.curve.splice(selected.value,1)
}
let pointer:number|undefined
const within=(v:number)=>Math.max(0,Math.min(1,v))
function drag(e:PointerEvent,begin=false){
 const el=svg.value
 if(!el||(!begin&&pointer!==e.pointerId))return
 const coords=new DOMPoint(e.clientX,e.clientY).matrixTransform(el.getScreenCTM()!.inverse())
 const t=within(coords.x/240),y=within(1-coords.y/90)
 if(begin){
  const points=values.value
  const nearest=points.reduce((j,p,i)=>Math.abs(t-p[0])<Math.abs(t-points[j][0])?i:j,0)
  if(!pointMode.value&&Math.abs(t-points[nearest][0])>.04&&points.length<128){
   const position=points.findIndex(p=>p[0]>t)
   brush.curve.splice(position,0,[t,y]);index.value=position
  }else index.value=nearest
  pointer=e.pointerId;el.setPointerCapture(pointer)
 }
 set(selected.value,t,y)
}
</script>
<template>
<div class="subpanel">
 <div class="row spread"><h3>笔压</h3><select :value="brush.pressure" aria-label="压力方式" @change="setMode(($event.target as HTMLSelectElement).value as typeof brush.pressure)"><option value="curve">沿笔路曲线</option><option value="points">逐点压力</option><option value="none">保留原笔宽</option></select></div>
 <template v-if="brush.pressure!=='none'">
  <div class="presets"><button v-for="(_,name) in presets" :key="name" @click="preset(String(name))">{{name}}</button></div>
  <svg viewBox="-7 -7 254 104" ref="svg" @pointerdown.prevent="drag($event,true)" @pointermove="drag($event)" @pointerup="pointer=undefined" @lostpointercapture="pointer=undefined">
   <path d="M0 0 H240 V90 H0 Z M0 45 H240 M60 0 V90 M120 0 V90 M180 0 V90" stroke="var(--line)" fill="none"/>
   <polygon :points="'0,90 '+line+' 240,90'" fill="var(--tint)" opacity=".75"/>
   <polyline :points="line" stroke="var(--accent)" stroke-width="2" fill="none"/>
   <circle v-for="n of nodes" :key="n.i" :cx="n.x" :cy="n.y" :r="selected===n.i?5:3" :fill="selected===n.i?'var(--accent)':'var(--white)'" stroke="var(--accent)" stroke-width="1.5"/>
  </svg>
  <small>{{pointMode?'逐点拖动调整。数位笔可直接采集实际压力。':'从起笔到收笔。拖动调力度，点击空白加点。'}}</small>
  <div v-if="values.length" class="row">
   <input type="number" aria-label="笔压点序号" :min="1" :max="values.length" :value="selected+1" @change="index=Math.max(0,Math.min(values.length-1,Math.floor(Number(($event.target as HTMLInputElement).value)||1)-1))">
   <input class="grow" type="range" aria-label="选中点压力" min="0" max="1" step=".01" :value="values[selected][1]" @input="set(selected,values[selected][0],Number(($event.target as HTMLInputElement).value))">
   <small>{{values[selected][1].toFixed(2)}}</small>
   <button v-if="!pointMode" class="link" :disabled="!selected||selected===values.length-1" @click="remove">删点</button>
  </div>
 </template>
</div>
</template>
<style scoped>
svg{cursor:crosshair;width:100%;background:var(--light);border-radius:9px;touch-action:none;user-select:none}.presets{display:grid;grid-template-columns:1fr 1fr;gap:5px}.presets button{background:var(--light);padding:6px;text-align:center;border-radius:6px;font-size:12px}.presets button:hover{background:var(--tint);color:var(--accent)}input[type=number]{width:56px!important;flex:none}.row select{max-width:68%}
</style>
