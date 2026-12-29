<script setup lang="ts">
import {computed,ref,watch,onBeforeUnmount} from 'vue'
import {Image,Layers,RefreshCw,X} from 'lucide-vue-next'
import {bridge,type InkJob,type InkVision} from '../bridge'
import {store} from '../store'
import {mediumNames,busy,install,perform,editTab,paper} from './atelier'
import {effortName} from '../components/ui'
import Choice from '../components/Choice.vue'
import {useInkJobs,readable} from './jobs'
import {oldJob,useDocument} from './room'
const props=defineProps<{job:InkJob}>()
const ink=useInkJobs()
const v=computed(()=>props.job.vision)
const stage=computed(()=>props.job.stages?.[props.job.stageIndex??0])
const latest=computed(()=>props.job.documentId&&props.job.documentId===paper.value?.id?
 Math.max(paper.value!.revision,props.job.documentRevision??0):props.job.documentRevision)
const model=ref(''),effort=ref(''),useStrokes=ref(false)
const changed=computed(()=>props.job.stages?.some(s=>s.artistId&&!store.people.some(p=>p.id===s.artistId)))
const blocked=computed(()=>{
 if(!store.online)return '连接 Codex 后可续画。'
 if(changed.value)return '画师已移除，请打开分层作品重新安排接力。'
 const m=store.models.find(x=>x.id===(model.value||stage.value?.model))
 if(model.value&&!m||effort.value&&!m?.efforts.includes(effort.value))return '请重选有效模型和强度。'
 if(m?.images===false&&!useStrokes.value)return '此模型不支持图像，请切换或明确选择仅笔迹。'
 return ''
})
const frame=ref(''),crop=ref(''),issue=ref('')
const dialog=ref<HTMLDialogElement>()
const key=(v?:InkVision)=>v&&[v.batch,v.count,v.revision,v.stage,v.layerId,v.attached,v.crop].join(':')
const signature=computed(()=>props.job.id+'/'+key(v.value))
let reading=0
function release(){
 ++reading
 frame.value=crop.value=issue.value=''
 dialog.value?.close()
}
watch(signature,release)
onBeforeUnmount(release)
async function show(){
 const seq=++reading,rev=signature.value
 issue.value=''
 try{
  const result=await bridge.inkStudio('vision',{jobId:props.job.id})
  if(seq!==reading||rev!==signature.value)return
  if(!result.url||!result.vision?.attached||key(result.vision)!==key(v.value)){
   issue.value='本批输入预览已释放或版本已更新。';return
  }
  frame.value=result.url
  crop.value=result.crop||''
  dialog.value?.showModal()
 }catch(e){if(seq===reading)issue.value=readable(e)}
}
function open(){
 const id=props.job.id,documentId=props.job.documentId
 void perform('准备分层稿',async()=>{
  const d=documentId?await bridge.inkStudio('open',{id:documentId}):await bridge.inkStudio('import',{jobId:id})
  if(oldJob.value!==id)return
  install(d)
  editTab.value='layers'
  ink.design=false;ink.workshop=true
  await useDocument()
 })
}
async function resume(){
 if(blocked.value)return
 await ink.continuePainting(props.job.id,{model:model.value||undefined,effort:effort.value||undefined,strokesOnly:useStrokes.value})
}
</script>
<template>
<div class="vision-info">
 <details v-if="job.stages?.length">
  <summary>{{stage?.name||'阶段安排'}} · 余 {{job.remaining??'—'}} 批</summary>
  <div v-for="(s,i) in job.stages" :key="i" class="stage-note" :class="{now:i===job.stageIndex}">
   <b>{{i+1}} · {{s.name}} · {{s.batches}} 批</b>
   <span :title="s.artistId">{{s.artist}} {{s.artistId?'#'+s.artistId.slice(0,8):''}}</span>
   <span>{{s.model||'默认模型'}} · {{s.effort?effortName(s.effort):'默认强度'}}</span>
   <small :title="s.layerId">指定层 · {{s.layerId===v?.layerId?v.layerName:s.layerId.slice(0,10)}}</small>
   <small v-if="s.task">{{s.task}}</small>
  </div>
 </details>
 <section class="submission" v-if="v">
  <b>第 {{v.batch}} 批输入 · v{{v.revision}} · {{v.count}} 笔</b>
  <span>{{v.layerName}} · {{mediumNames[v.medium]}}</span>
  <small v-if="v.attached">已提交合成图{{v.crop?'和选区裁图':''}}，未验证画师判断。</small>
  <small v-else>未附画布 · {{v.reason||'等待提交回执'}}</small>
  <small v-if="latest&&latest!==v.revision">当前稿 v{{latest}}，以上为该批次的历史输入。</small>
  <small v-if="v.actualModel||v.actualEffort">回执 · {{v.actualModel||'模型未确认'}} · {{v.actualEffort?effortName(v.actualEffort):'强度未确认'}}</small>
  <small v-if="v.usage" :title="'输入 '+v.usage.input+'，输出 '+v.usage.output+'，缓存 '+v.usage.cached+'，推理 '+v.usage.reasoning">用量 · {{v.usage.total.toLocaleString()}} tokens</small>
  <small v-if="v.elapsedMs!=null">耗时 {{(v.elapsedMs/1000).toFixed(1)}} 秒</small>
  <button v-if="v.attached" class="link" @click="show"><Image :size="14"/>查看本批输入图</button>
  <small v-if="issue">{{issue}}</small>
 </section>
 <small v-else-if="job.source==='codex'">尚无该画稿的附图回执。</small>
 <button class="outline" v-if="job.documentId||(!job.external&&job.engine==='dragon'&&job.project&&job.mode==='live')" :disabled="!!busy" @click="open">
  <Layers :size="14"/>{{job.documentId?'打开分层作品':'导入为分层作品'}}
 </button>
 <details v-if="job.mode==='live'&&!job.external&&job.canResume&&job.stages?.length">
  <summary>调整模型后续画</summary>
  <div class="resume-settings">
   <Choice :value="{model,effort}" :fallback="stage?.model" hint="原阶段设定" @change="m=>{model=m.model;effort=m.effort}"/>
   <label class="row"><input type="checkbox" v-model="useStrokes">仅用笔迹，不传图片</label>
   <small v-if="blocked">{{blocked}}</small>
   <button class="outline" :disabled="!!blocked||ink.working.has(job.id)" @click="resume"><RefreshCw :size="14"/>确认并续画新版</button>
  </div>
 </details>
 <dialog ref="dialog" @close="release" class="actual-input">
  <header class="row"><strong class="grow">第 {{v?.batch}} 批 · v{{v?.revision}} · 第 {{v?.count}} 笔</strong><button class="icon" aria-label="关闭" @click="release"><X/></button></header>
  <div class="scroll inputs">
   <img v-if="frame" :src="frame" alt="提交给画师的实际合成图">
   <template v-if="crop"><p>原尺寸选区</p><img :src="crop" alt="提交给画师的选区图"></template>
  </div>
 </dialog>
</div>
</template>
<style scoped>
.vision-info,.submission,.stage-note,.resume-settings{display:grid;grid-template-columns:minmax(0,1fr);gap:7px;min-width:0;font-size:12px;overflow-wrap:anywhere}
summary{cursor:pointer;color:var(--accent);font-weight:500;padding:3px 0}
.stage-note,.submission{background:var(--light);border-radius:8px;padding:10px;line-height:1.55}
.stage-note{gap:2px;margin-top:6px}.stage-note.now{background:var(--tint)}
.resume-settings{padding-top:8px}.resume-settings :deep(.choice){grid-template-columns:minmax(0,1fr)!important}
.actual-input{color:var(--ink);background:var(--white);border:none;border-radius:14px;width:min(90vw,1160px);padding:16px;margin:auto;max-height:92vh}
.actual-input::backdrop{background:#18183377}
.inputs{max-height:76vh;text-align:center}.inputs img{max-width:100%;max-height:72vh}.inputs p{padding:13px}
</style>
