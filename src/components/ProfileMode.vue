<script setup lang="ts">
import {computed,watch,ref} from 'vue'
import {Paperclip,ImagePlus} from 'lucide-vue-next'
import {bridge,type AgentFile} from '../bridge'
import type {Person,InteractionMode,ProfileField,ProfileRule,Override} from '../types'
import {fields,profileFields,ruleFor} from '../core/interaction'
import Choice from './Choice.vue'
import Portrait from './Portrait.vue'
import Expressions from './Expressions.vue'
import {attempt} from './ui'
import {compactImage} from './images'
const props=defineProps<{person:Person;mode:InteractionMode}>()
const card=computed<Override>(()=>props.person.overrides![props.mode]!)
const file=ref<AgentFile>()
watch(()=>card.value.agentFileId,async id=>{
 file.value=undefined
 if(!id)return
 const info=await attempt(()=>bridge.agentFileInfo(id))
 if(card.value.agentFileId===id)file.value=info
},{immediate:true})
function change(field:ProfileField,e:Event){
 const next=(e.target as HTMLSelectElement).value as ProfileRule
 card.value.rules[field]=next
 if(next==='custom'&&field!=='expressions'&&field!=='agents'&&card.value[field]===undefined)card.value[field]=props.person[field]
}
async function associate(){
 const target=card.value
 const linked=await attempt(()=>bridge.pickAgentFile())
 if(linked)target.agentFileId=linked.id
}
</script>
<template>
 <p class="hint">仅影响后续发言。停用字段不会清除共同记忆。闲聊与 RP 默认停用工作指令，单独关联的原件会作为附加指令发送。</p>
 <section class="profile-field" v-for="field of profileFields" :key="field">
  <div class="row spread">
   <strong>{{fields[field]}}</strong>
   <select :aria-label="fields[field]+'规则'" :value="ruleFor(mode,field,card)" @change="change(field,$event)">
    <option value="inherit">继承基础</option><option value="custom">自定义</option><option value="off">停用</option>
   </select>
  </div>
  <template v-if="ruleFor(mode,field,card)==='custom'">
   <div v-if="field==='avatar'" class="row chips">
    <button class="mode-face" :class="{selected:card.avatar==='avatar-'+n}" v-for="n of 8" :key="n" @click="card.avatar='avatar-'+n"><Portrait :avatar="'avatar-'+n" :size="33"/></button>
    <label class="image-button link"><ImagePlus :size="15"/>导入图片<input hidden type="file" accept="image/png,image/jpeg,image/webp" @change="compactImage($event,v=>card.avatar=v)"></label>
   </div>
   <Choice v-else-if="field==='model'" :value="{model:card.model||'',effort:card.effort||''}" hint="跟随连接" @change="v=>Object.assign(card,v)"/>
   <Expressions v-else-if="field==='expressions'" :value="card.expressions" @change="v=>card.expressions=v"/>
   <input v-else-if="field==='name'||field==='role'" v-model="card[field]" :placeholder="fields[field]" :maxlength="field==='name'?24:40">
   <textarea v-else rows="2" v-model="card[field]" :placeholder="fields[field]"></textarea>
   <template v-if="field==='agents'">
    <div class="row spread">
     <button class="link" @click="associate"><Paperclip :size="15"/>{{card.agentFileId?'重新选择':'关联 AGENTS.md'}}</button>
     <button v-if="card.agentFileId" class="link" @click="card.agentFileId=undefined">解除关联</button>
    </div>
    <button v-if="file" class="link trim" :title="file.path" @click="attempt(()=>bridge.revealAgentFile(file!.id))">{{file.path}}</button>
    <small v-else-if="card.agentFileId">请检查关联文件。</small>
   </template>
  </template>
 </section>
</template>
<style scoped>
.profile-field{display:grid;grid-template-columns:minmax(0,1fr);gap:7px;border-bottom:1px solid var(--line);padding-bottom:9px;font-size:13px}.profile-field select{width:auto}.mode-face{border:2px solid transparent;border-radius:10px}.mode-face.selected{border-color:var(--accent)}
</style>
