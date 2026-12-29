<script setup lang="ts">
import {computed,nextTick,ref} from 'vue'
import {store} from '../store'
import {useInkJobs} from '../painting/jobs'
import {ui,close,notify,openRoom,forgetRoom} from './ui'
import {recent,showFlow,showRun} from './navigation'
import {forgetLayout} from './layout'
const id=ui.selected,card=ui.modal==='deleteCard',key=ui.modalKey
const target=card?{personId:id}:{roomId:id}
const deps=computed(()=>store.related(target))
const rr=computed(()=>deps.value.rooms)
const ink=useInkJobs(),waiting=ref(false)
const painting=computed(()=>card?ink.jobs.filter(j=>!j.external&&!j.legacy&&j.mode==='live'&&
 ['starting','running','paused'].includes(j.status)&&(j.artistId===id||j.stages?.some(s=>s.artistId===id))):[])
const busy=computed(()=>deps.value.busy||!!painting.value.length)
function back(){
 const {runs,uncertain,flows,plans}=deps.value
 const run=runs[0]||uncertain[0]
 close()
 if(run)showRun(run)
 else if(flows[0])showFlow(flows[0].roomId,flows[0].id)
 else if(painting.value[0]){ink.openJob(painting.value[0].id);ui.page='painting'}
 else if(plans[0]){
   const [rid,mode]=plans[0][0].split('|')
   openRoom(rid)
   if(mode==='chat'||mode==='work'||mode==='rp')store.switchMode(mode)
 }
}
async function remove(){
 if(waiting.value)return
 waiting.value=true
 try{
   if(card){
     for(const j of painting.value){
       const result=j.canControl&&await ink.control(j.id,'cancel')
       if(!result||!['completed','cancelled','failed','interrupted'].includes(result.status))
         throw new Error('未能确认画师已停止，请返回画室核对。')
     }
     if(painting.value.length)throw new Error('仍有画师在工作，请返回画室处理。')
     await store.removePerson(id,deps.value.busy)
     if(ui.studioPersonId===id)ui.studioPersonId=''
     if(ui.focusId===id)ui.focusId=''
   }else{
     await store.removeRoom(id,deps.value.busy)
     await nextTick()
     forgetRoom(id);forgetLayout(id);ink.detachRoom(id)
     recent.value=recent.value.filter(it=>it.room!==id)
   }
   if(ui.modalKey===key)close()
   notify(card?'已删除人物卡，保留聊天记录。':'已删除本机会话及历史。')
 }catch(e){notify(e instanceof Error?e.message:String(e),true)}
 finally{waiting.value=false}
}
</script>
<template>
<div class="modal-body stack scroll">
 <h3 class="break">{{card?store.person(id)?.name:rr[0]?.name}}</h3>
 <template v-if="card">
  <p>涉及 {{rr.filter(r=>r.direct).length}} 个单聊、{{rr.filter(r=>!r.direct).length}} 个群聊，其中 {{rr.filter(r=>r.archived).length}} 个已归档。</p>
  <p>保留聊天记录、署名与历史版本。原单聊仅可查阅，相关工作流需要重新指派。移除各模式点名、主动发言和写入授权。</p>
 </template>
 <template v-else>
  <p>此操作会清除本机会话及其消息、草稿、任务和工作流记录，无法撤销。只想收起会话可在设置中选择归档。</p>
  <p>人物卡、磁盘原件、外部 Codex 线程和独立画作保留。小画布解除停靠，画师继续运行。</p>
 </template>
 <p v-if="deps.uncertain.length" class="danger">未收到明确的停止回执。请先返回原任务，核对实际执行结果。</p>
 <p v-else-if="deps.trial" class="hint">人物仍在试聊，请等待试聊完成。</p>
 <p v-else-if="busy" class="hint">还有关联任务。可返回处理，或停止相关任务并等待确认后删除。不会自动批准。</p>
 <p v-if="painting.length" class="danger">涉及 {{painting.length}} 项本机画师任务，停止后其后续阶段也将取消。</p>
</div>
<footer class="modal-footer">
 <button class="outline" :disabled="waiting" @click="close">取消</button>
 <button class="outline" v-if="busy||deps.uncertain.length" :disabled="waiting" @click="back">返回处理</button>
 <button class="primary" :disabled="waiting||!!deps.uncertain.length||deps.trial" @click="remove">{{waiting?'等待确认…':busy?'停止相关任务后删除':'确认删除'}}</button>
</footer>
</template>
