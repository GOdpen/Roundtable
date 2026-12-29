<script setup lang="ts">
import {computed} from 'vue'
import {store} from '../store'
import {effortName,modelName} from './ui'
import type {ModelChoice} from '../types'
const props=defineProps<{value:ModelChoice; fallback?:string;hint?:string}>()
const emit=defineEmits<{change:[choice:ModelChoice]}>()
const model=computed(()=>store.models.find(m=>m.id===(props.value.model||props.fallback||store.defaults.model))||(!props.value.model?store.models.find(m=>m.isDefault)||store.models[0]:undefined))
const showEffort=computed(()=>!!props.value.effort||!!model.value?.efforts.length)
function selectModel(e:Event){
 const id=(e.target as HTMLSelectElement).value
 emit('change',{model:id,effort:props.value.effort})
}
</script>
<template>
<div class="choice" :style="showEffort?undefined:{gridTemplateColumns:'1fr'}">
 <label class="field">模型
 <select :value="value.model" aria-label="模型" @change="selectModel">
  <option value="">{{hint||'跟随默认'}}{{fallback?' · '+modelName(fallback):''}}</option>
  <option v-if="value.model&&!model" :value="value.model">{{value.model}} · 不可用</option>
  <option v-for="m in store.models" :key="m.id" :value="m.id">{{m.name||m.id}}</option>
 </select></label>
 <label v-if="showEffort" class="field">思考强度
 <select aria-label="思考强度" :value="value.effort" :disabled="!model?.efforts.length&&!value.effort" @change="emit('change',{model:value.model,effort:($event.target as HTMLSelectElement).value})">
  <option value="">{{hint==='Codex 默认'?'模型默认':'继承上层强度'}}</option>
  <option v-if="value.effort&&!model?.efforts.includes(value.effort)" :value="value.effort">{{value.effort}} · 不可用</option>
  <option v-for="e in model?.efforts" :key="e" :value="e">{{effortName(e)}} · {{e}}</option>
 </select></label>
 <small v-if="!value.model&&value.effort&&model?.efforts.includes(value.effort)">模型{{hint||'跟随默认'}}，强度固定为{{effortName(value.effort)}}。</small>
 <small v-if="!store.models.length">暂无可用模型，请在 AI 连接中检查 Codex。</small>
 <small v-else-if="value.model&&!model||value.effort&&!model?.efforts.includes(value.effort)" class="danger">当前选项不可用，请重新选择。</small>
</div>
</template>
