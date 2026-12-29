<script setup lang="ts">
import {computed} from 'vue'
import {Plus,X,ChevronUp} from 'lucide-vue-next'
import {paper,mediumNames} from './atelier'
import {desk,artist} from './room'
import type {InkStage} from '../inkContract'
const eligible=computed(()=>paper.value?.layers.filter(l=>l.visible&&!l.locked&&l.opacity>0)||[])
const count=computed(()=>desk.value.stages.reduce((n,s)=>n+Number(s.batches),0))
function add(){
 const s=desk.value,l=eligible.value[s.stages.length]||eligible.value.at(-1)
 if(!l||count.value>=4)return
 s.stages.push({name:l.name,layerId:l.id,batches:1,task:''})
}
function up(i:number){const a=desk.value.stages;[a[i],a[i-1]]=[a[i-1],a[i]]}
</script>
<template>
<div class="subpanel">
 <label class="row"><input type="checkbox" v-model="desk.custom" @change="desk.custom&&!desk.stages.length&&add()">指定绘制阶段</label>
 <small v-if="!desk.custom">默认由画师按画面选择图层，最多四批。</small>
 <template v-else>
  <small>各阶段由同一画师「{{artist?.name||'待选择'}}」完成，沿用人物卡的模型和强度。停止绘制后可在对话顶部交接。</small>
  <small>已安排 {{count}} / 4 批 · 本次绘制生效</small>
  <section class="one-stage subpanel" v-for="(s,i) in desk.stages" :key="i">
   <div class="row"><b>{{i+1}}</b><input class="grow" v-model="s.name" maxlength="42" placeholder="阶段名称"><button class="icon tiny" title="上移阶段" :disabled="!i" @click="up(i)"><ChevronUp/></button><button class="icon tiny" title="移除阶段" @click="desk.stages.splice(i,1)"><X/></button></div>
   <select v-model="s.layerId" aria-label="目标层"><option v-for="l in eligible" :value="l.id" :key="l.id">{{l.name}} · {{mediumNames[l.medium]}}</option></select>
   <textarea v-model="s.task" rows="2" placeholder="阶段要求" maxlength="600"/>
   <label class="row">批次<select v-model.number="s.batches"><option v-for="n in 4" :key="n" :disabled="count+n-s.batches>4" :value="n">{{n}}</option></select></label>
  </section>
  <button class="outline" :disabled="count>=4||!eligible.length" @click="add"><Plus :size="14"/>添加阶段</button>
 </template>
 <label class="row"><input type="checkbox" v-model="desk.strokesOnly">允许仅依据笔迹绘制</label>
 <small>没有图像输入能力时，画师无法核对像素和批注。</small>
</div>
</template>
<style scoped>.one-stage{padding:12px;border-radius:12px;background:var(--soft)}</style>
