<script setup lang="ts">
import {computed,onUnmounted,ref} from 'vue'
import {store} from '../store'
import type {Person,Initiative} from '../types'
import {day,quota,usageOf} from '../core/discussion'
const props=defineProps<{person:Person}>()
const defaults:Readonly<Initiative>=Object.freeze({enabled:false,topics:'',limit:2,budget:0})
const config=computed(()=>props.person.initiative??defaults)
const topics=computed({get:()=>config.value.topics,set:(topics:string)=>update({topics})})
function update(patch:Partial<Initiative>){
 if(store.readOnly||store.savingChange||store.person(props.person.id)!==props.person)return
 props.person.initiative={...config.value,...patch}
}
const today=ref(day()),timer=setInterval(()=>{today.value=day()},30000)
onUnmounted(()=>clearInterval(timer))
const stats=computed(()=>{void today.value;return quota(props.person,store.reservations||{})})
const usage=computed(()=>usageOf(store.tasks.filter(t=>!store.rooms.find(r=>r.id===t.roomId)?.demo),props.person.id))
function number(e:Event,key:'limit'|'budget'){
 const field=e.target as HTMLInputElement
 const n=Math.floor(Number(field.value)||0)
 update({[key]:key==='limit'?Math.min(50,Math.max(1,n)):Math.min(10000000,Math.max(0,n))})
 field.value=String(config.value[key])
}
</script>
<template>
<div class="initiative">
 <div class="row spread"><h3>主动搭话</h3><label class="row"><input type="checkbox" :checked="config.enabled" :disabled="store.readOnly||store.savingChange" @change="update({enabled:($event.target as HTMLInputElement).checked})" aria-label="允许主动搭话">{{config.enabled?'已开启':'已关闭'}}</label></div>
 <p>今日主动 {{stats.count}} / {{config.limit}} 次 · {{stats.unknown?'主动用量未知':stats.tokens.toLocaleString()+' Token'}}</p>
 <p>保留记录中已核实 {{usage.tokens.toLocaleString()}} Token<span v-if="usage.unknown"> · {{usage.unknown}} 次用量未知</span></p>
 <template v-if="config.enabled">
  <label class="field">兴趣和话题<input v-model="topics" :disabled="store.readOnly||store.savingChange" maxlength="300" placeholder="用顿号分隔，例如夜景、绘画"></label>
  <label class="row spread">每天最多几次<input type="number" min="1" max="50" :disabled="store.readOnly||store.savingChange" :value="config.limit" @change="number($event,'limit')"></label>
  <label class="row spread">主动 Token 预算<input type="number" min="0" max="10000000" :disabled="store.readOnly||store.savingChange" :value="config.budget" @change="number($event,'budget')"></label>
  <p v-if="stats.reason" class="danger">{{stats.reason}}</p>
  <p>仅在前台闲聊群的群友模式生效。每天跨群共用，已发送后沉默或中断仍计次。预算填 0 表示不限制，启用后用量未知会暂停，在途请求仍可能超额。</p>
 </template>
</div>
</template>
<style scoped>
.initiative{border-top:1px solid var(--line);padding-top:14px;margin-top:17px;display:grid;gap:9px;font-size:13px}
.initiative p{font-size:12px;color:var(--muted);line-height:1.6}
.initiative input[type=number]{width:108px;padding:5px 9px}
</style>
