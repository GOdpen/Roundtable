<script setup lang="ts">
import {ref,watch,computed,onBeforeUnmount} from 'vue'
import {bridge} from '../bridge'
import {readable} from './jobs'
import {stroke} from './atelier'
import {ChevronUp,ChevronDown,Plus,Trash2,Eye,EyeOff,LockKeyhole,LockOpen,Layers} from 'lucide-vue-next'
import {paper,layer,currentId,displayLayer,materials,controls,parameters,mediumNames,apply,busy,preview,previewMaterial} from './atelier'
import type {InkMedium,InkSettings,InkLayer} from '../inkContract'
const list=computed(()=>[...paper.value?.layers||[]].reverse())
const medium=ref<InkMedium>('dragon')
const name=ref(''),settings=ref<InkSettings>({})
function restore(){
 const current=layer.value
 if(!current)return
 name.value=current.name
 medium.value=current.medium
 setup()
}
function setup(){
 const config=layer.value?.medium===medium.value?layer.value.settings:{}
 settings.value=Object.fromEntries(controls[medium.value].map(k=>[k,config?.[k]??parameters[k][3]]))
}
watch(layer,restore,{immediate:true})
const swatch=ref(''),swatchError=ref('')
let revision=0,timer:number
// Use one fixed gesture across all media, including before a first mark exists.
const sample=computed(()=>{
 const path=Array.from({length:53},(_,n):[number,number]=>[20+n*8,54+Math.sin(n/7)*28])
 const pen=stroke(path)
 return {width:460,height:112,medium:medium.value,settings:settings.value,stroke:{...pen,kind:'pen' as const}}
})
watch(sample,value=>{
 const token=++revision
 clearTimeout(timer)
 swatch.value=swatchError.value=''
 if(layer.value?.locked)return
 timer=window.setTimeout(async()=>{
  try{
   const data=await bridge.inkStudio('sample',value)
   if(token===revision)swatch.value=data
  }catch(e){if(token===revision)swatchError.value=readable(e)}
 },180)
},{immediate:true,deep:true})
onBeforeUnmount(()=>{++revision;clearTimeout(timer)})
function change(l:InkLayer,patch:Partial<InkLayer>){
 if(!busy.value&&!preview.value)void apply({action:'update',layerId:l.id,patch})
}
function move(l:InkLayer,i:number){
 void apply({action:'move',layerId:l.id,index:i})
}
function remove(l:InkLayer){
 if(confirm('移除「'+l.name+'」及其中的 '+l.count+' 笔？'))void apply({action:'remove',layerId:l.id})
}
</script>
<template>
<fieldset v-if="paper" class="subpanel" :disabled="!!busy||!!preview">
 <div class="row spread"><h3>图层 <small>{{list.length}} / 16</small></h3><button class="link" :disabled="list.length>=16" @click="apply({action:'add',name:'图层 '+(list.length+1)})"><Plus :size="15"/>新建图层</button></div>
 <div class="layer-list scroll">
  <div class="row layer-item" v-for="(l,i) in list" :key="l.id" :class="{focus:l.id===currentId}">
   <button class="icon tiny" :title="l.visible?'隐藏图层':'显示图层'" @click="change(l,{visible:!l.visible})"><Eye v-if="l.visible"/><EyeOff v-else/></button>
   <button class="grow" @click="currentId=l.id"><strong class="trim">{{l.name}}</strong><small class="trim">{{mediumNames[l.medium]}} · {{l.count}} 笔 · {{Math.round(l.opacity*100)}}%</small></button>
   <button class="icon tiny" :title="l.locked?'解锁图层':'锁定图层'" @click="change(l,{locked:!l.locked})"><LockKeyhole v-if="l.locked"/><LockOpen v-else/></button>
   <div class="stack-order">
    <button :disabled="!i||l.locked" title="上移一层" @click="move(l,list.length-i)"><ChevronUp :size="15"/></button>
    <button :disabled="i===list.length-1||l.locked" title="下移一层" @click="move(l,list.length-i-2)"><ChevronDown :size="15"/></button>
   </div>
  </div>
 </div>
 <label class="row spread" v-if="!paper.background">纸色
   <input type="color" :value="paper.paperColor||'#ffffff'" @change="apply({action:'paperColor',paperColor:($event.target as HTMLInputElement).value})">
  </label>
  <small v-else class="trim" :title="paper.background">底图已保护 · {{paper.background.split(/[\\/]/).at(-1)}}</small>
  <template v-if="layer">
  <div class="row"><input v-model="name" aria-label="图层名" class="grow" maxlength="48" :disabled="layer.locked" @change="name.trim()?change(layer,{name:name.trim()}):restore()"><button class="icon" title="移除图层" :disabled="layer.locked||list.length===1" @click="remove(layer)"><Trash2/></button></div>
  <label class="slider">不透明度<input type="range" :value="layer.opacity" min="0" max="1" step=".01" :disabled="layer.locked" @change="change(layer,{opacity:Number(($event.target as HTMLInputElement).value)})"><span>{{Math.round(layer.opacity*100)}}%</span></label>
  <button class="outline" @click="displayLayer"><Layers :size="14"/>查看单层</button>
  <p v-if="layer.locked" class="hint">已锁定，画笔和画师都无法修改这层。</p>
  <template v-else>
   <div class="row spread"><h3>当前层画材</h3><button class="link" @click="restore">还原参数</button></div>
   <select v-model="medium" aria-label="图层画材" @change="setup"><option v-for="m in materials" :key="m" :value="m">{{mediumNames[m]}}</option></select>
   <label class="slider" v-for="k of controls[medium]" :key="k">{{parameters[k][0]}}<input type="range" v-model.number="settings[k]" :min="parameters[k][1]" :max="parameters[k][2]" step=".01"><span>{{settings[k]?.toFixed(2)}}</span></label>
   <div class="material-swatch"><img v-if="swatch" :src="swatch" alt="所选画材同笔试样"><small v-else>{{swatchError||'试笔中…'}}</small></div>
   <button class="primary" :disabled="!layer.visible" @click="previewMaterial(medium,settings)">预览画材</button>
   <small>{{layer.visible?'确认后才会保存，原始笔路保留。':'先显示图层再预览。'}}{{!layer.count?' 空白层可在试笔区确认实际笔触。':''}}</small>
  </template>
 </template>
</fieldset>
</template>
<style scoped>
.material-swatch{display:grid;place-items:center;background:white;aspect-ratio:460/112;border:1px solid var(--line);border-radius:7px;overflow:hidden}.material-swatch img{width:100%;height:auto}input[type=color]{width:58px;height:28px;padding:2px;border-radius:5px}
.layer-list{max-height:30vh;padding:1px}.layer-item{padding:8px 5px;border-radius:8px;gap:7px;margin:2px 0}.layer-item.focus{color:var(--accent);background:var(--tint)}.layer-item:hover:not(.focus){background:var(--light)}.layer-item strong,.layer-item small{display:block}.layer-item strong{font-size:13px;margin-bottom:2px}.stack-order{display:grid}.stack-order button{line-height:1}.layer-item .tiny{padding:0}
</style>
