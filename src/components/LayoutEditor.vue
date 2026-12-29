<script setup lang="ts">
import {ref,computed} from 'vue'
import Draggable from 'vuedraggable'
import {GripVertical,ArrowUp,ArrowDown,Copy,Undo2,RotateCcw,Download,Upload} from 'lucide-vue-next'
import {attempt,close,ui} from './ui'
import {clone} from '../core/entities'
import {titles} from '../core/interaction'
import {bridge} from '../bridge'
import {store} from '../store'
import {layoutId,layout,attributes,allLayouts,icons,labels,registry,applicable,cleanLayout,roomKey,defaultFor,saveLayout,zones,zoneTitles,clearRoomLayout,type Zone,type Layout,type ModuleId} from './layout'
const mode=store.room.interaction
const hasOverride=!!attributes.rooms[roomKey.value]
const editing=ref({id:layoutId.value,layout:clone(layout.value),copy:false,local:hasOverride})
const draft=computed(()=>editing.value.layout)
const chosen=ref<ModuleId>('members')
const currentZone=computed(()=>zones.find(z=>draft.value.zones[z].some(b=>b.id===chosen.value))!)
const item=computed(()=>draft.value.zones[currentZone.value]?.find(b=>b.id===chosen.value))
const spec=computed(()=>registry[chosen.value])
const history=ref<(typeof editing.value)[]>([])
function capture(){
 if(JSON.stringify(history.value.at(-1))===JSON.stringify(editing.value))return
 history.value.push(clone(editing.value))
 if(history.value.length>36)history.value.shift()
}
function undo(){const last=history.value.pop();if(last)editing.value=last}
function choose(id:string){
 capture()
 editing.value.id=id
 editing.value.layout=clone(allLayouts.value[id])
 editing.value.copy=false
}
function copy(){
 capture()
 editing.value.copy=true
 draft.value.name=draft.value.name.slice(0,20)+' 副本'
}
function move(to:Zone,step=0){
 const current=currentZone.value
 const list=draft.value.zones[current]
 const i=list.findIndex(b=>b.id===chosen.value)
 if(i<0)return
 capture()
 const [entry]=list.splice(i,1)
 const dest=draft.value.zones[to]
 dest.splice(to===current?Math.max(0,i+step):dest.length,0,entry)
}
async function load(){
 const value=await bridge.importJson<Layout>()
 if(!value)return
 const safe=cleanLayout(value)
 capture()
 editing.value.layout=safe
 editing.value.copy=true
}
function commit(){
 const {layout,id,copy,local}=editing.value
 saveLayout(layout,id,mode,local,copy)
 ui.right=window.innerWidth>992?'members':'closed'
 close()
}
function follow(){clearRoomLayout();close()}
</script>
<template>
<div class="layout-editor modal-body scroll">
 <div class="row controls">
  <select :value="editing.id" aria-label="预设布局" @change="choose(($event.target as HTMLSelectElement).value)">
   <option v-for="(v,k) of allLayouts" :key="k" :value="k">{{v.name}}</option>
  </select>
  <button class="outline" @click="copy"><Copy :size="14"/>复制</button>
  <button class="outline" :disabled="!history.length" @click="undo"><Undo2 :size="14"/>撤销</button>
  <button class="outline" @click="choose(defaultFor[mode])"><RotateCcw :size="14"/>重置</button>
  <div class="grow"></div>
  <button class="link" @click="attempt(load)"><Upload :size="14"/>导入</button>
  <button class="link" @click="attempt(()=>bridge.exportJson('圆桌布局-'+cleanLayout(draft).name+'.json',cleanLayout(draft)))"><Download :size="14"/>导出</button>
 </div>
 <p class="hint">拖动手柄，或选中模块后用下方按钮调整。会话列表、时间线和输入区固定保留。灰色模块仅在对应模式中出现。</p>
 <div class="grid-editor">
  <div class="group" v-for="z of zones" :key="z" :class="z">
   <div class="row spread">
    <strong>{{zoneTitles[z]}}</strong>
    <small v-if="z==='left'||z==='right'">{{draft[z]}} px</small>
   </div>
   <input v-if="z==='left'||z==='right'" type="range" :aria-label="zoneTitles[z]+'宽度'" :min="z==='left'?214:224" :max="z==='left'?384:420" v-model.number="draft[z]" @pointerdown="capture" @keydown="capture">
   <Draggable :list="draft.zones[z]" item-key="id" handle=".grip" group="rt-layout" :animation="150" class="dropzone" ghost-class="block-placeholder" @start="capture">
    <template #item="{element:b}">
     <button class="block row" :class="{focused:b.id===chosen,unavailable:!applicable(b.id,mode)}" @click="chosen=b.id" @keydown.alt.up.prevent="chosen=b.id;move(z,-1)" @keydown.alt.down.prevent="chosen=b.id;move(z,1)">
      <GripVertical class="grip" :size="17" @pointerdown="chosen=b.id"/><component :is="icons[b.icon as keyof typeof icons]" :size="15"/>
      <span class="grow trim">{{b.title||registry[b.id as ModuleId].title}}<small v-if="b.linkedOnly" class="condition">关联后显示</small></span>
      <small v-if="b.collapsed">折叠</small>
     </button>
    </template>
   </Draggable>
   <small v-if="z==='center'" class="muted">时间线 · 输入区</small>
  </div>
 </div>
 <section class="row controls inspector" v-if="item">
  <strong>{{spec.title}}</strong>
  <select :value="currentZone" aria-label="移动到区域" @change="move(($event.target as HTMLSelectElement).value as Zone)">
   <option v-for="z of zones" :key="z" :value="z">{{zoneTitles[z]}}</option>
  </select>
  <button class="icon" title="上移 Alt + ↑" @click="move(currentZone,-1)"><ArrowUp/></button>
  <button class="icon" title="下移 Alt + ↓" @click="move(currentZone,1)"><ArrowDown/></button>
  <input v-model="item.title" maxlength="24" placeholder="标题" aria-label="模块标题" @focus="capture">
  <select v-model="item.icon" aria-label="模块图标" @focus="capture"><option v-for="(label,key) in labels" :key="key" :value="key">{{label}}</option></select>
  <label class="row"><input type="checkbox" v-model="item.collapsed" @click="capture">折叠</label>
  <label v-if="item.id==='canvas'" class="row small"><input type="checkbox" v-model="item.linkedOnly" @click="capture">仅当本会话关联画室作业时显示</label>
  <label class="row small">高度上限<input type="range" :min="spec.min" :max="spec.max" v-model.number="item.height" @pointerdown="capture" @keydown="capture">{{item.height}} px</label>
  <button class="link" @click="move(currentZone==='hidden'?spec.zone:'hidden')">{{currentZone==='hidden'?'恢复':'隐藏'}}</button>
 </section>
 <div class="row controls">
  <label class="row small">名称<input v-model="draft.name" maxlength="24" aria-label="布局名称" @focus="capture"></label>
  <select v-model="editing.local" aria-label="应用范围" @focus="capture">
   <option :value="false">{{titles[mode]}}模式默认</option>
   <option :value="true">仅本会话 · {{titles[mode]}}</option>
  </select>
  <button v-if="hasOverride" class="link" @click="attempt(follow)">取消本会话覆盖</button>
 </div>
</div>
<footer class="modal-footer">
 <small class="grow">{{editing.copy?'将另存为新布局。':'内置预设始终保留。'}}{{editing.local?store.room.name:titles[mode]+' · 适用于未单独设置的会话'}}</small>
 <button class="outline" @click="close">取消</button>
 <button class="primary" @click="attempt(commit)">{{editing.copy?'另存并应用':'保存布局'}}</button>
</footer>
</template>
<style scoped>
.condition{display:block;font-size:11px;margin-top:2px}
.layout-editor{font-size:13px}.layout-editor .controls{flex-wrap:wrap;margin:0 0 12px}.controls>input,.controls label input:not([type=checkbox]){width:145px}.controls select{width:auto;max-width:215px}.grid-editor{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) minmax(0,1fr) minmax(0,1fr);gap:10px;margin:13px 0}.group{background:var(--light);border-radius:10px;padding:12px;min-width:0;display:flex;flex-direction:column}.dropzone{flex:1;min-height:54px;border:1px dashed var(--line);margin:7px 0;padding:3px;border-radius:8px}.group input{width:100%;height:18px;cursor:ew-resize}.block{border:1px solid var(--line);background:var(--white);border-radius:8px;padding:7px 5px;width:100%;font-size:12px;gap:5px;margin:3px 0}.block.focused{border-color:var(--accent);color:var(--accent);background:var(--tint)}.block.unavailable{opacity:.63}.grip{cursor:grab;color:var(--muted);touch-action:none}.block-placeholder{opacity:.32}.inspector{background:var(--light);padding:10px;border-radius:9px}.inspector input{padding-block:6px}.inspector select{font-size:12px}.inspector .icon{width:23px}.group.hidden{display:flex}
@media(max-width:850px){.grid-editor{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}
</style>
