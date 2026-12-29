<script setup lang="ts">
import {ref,computed,watch,shallowRef,onBeforeUnmount} from 'vue'
import {Star,RefreshCw,Expand,X} from 'lucide-vue-next'
import {bridge} from '../bridge'
import {readable} from './jobs'
import {work,desk,job} from './room'
import type {ArtPreview} from '../artContract'
const full=ref<HTMLDialogElement>(),screen=ref(''),busy=ref(false),issue=ref(''),chosen=ref('')
const data=shallowRef<ArtPreview>()
const v=computed(()=>data.value?.vision)
const saved=computed(()=>data.value?.favorites.some(a=>a.id===v.value?.id))
let seq=0
async function load(id='',favorite=false){
 const w=work.value
 if(!w)return
 const stamp=++seq
 busy.value=true;issue.value=''
 try{
  const workId=w.workId
  const result=favorite?await bridge.art('favorite',{workId,id,keep:!saved.value}):await bridge.art('vision',{workId,id:id||undefined})
  if(stamp!==seq||workId!==desk.value.id)return
  data.value=result;chosen.value=favorite?'':id
 }catch(e){if(stamp===seq)issue.value=readable(e)}
 finally{if(stamp===seq)busy.value=false}
}
function expand(url:string){screen.value=url;full.value?.showModal()}
watch(()=>[work.value?.workId,work.value?.requests.at(-1)?.status,job.value?.vision?.batch,job.value?.vision?.revision],()=>{if(!chosen.value)void load()},{immediate:true})
onBeforeUnmount(()=>{seq++;full.value?.close()})
</script>
<template>
<div class="seen">
 <div class="row">
  <button class="link grow" @click="load()" :disabled="busy"><RefreshCw :size="14"/>最近提交</button>
  <button v-if="v" class="link" :disabled="busy" @click="load(v.id,true)"><Star :size="15" :fill="saved?'currentColor':'none'"/>{{saved?'取消收藏':'收藏本次'}}</button>
 </div>
 <small class="danger" v-if="issue">{{issue}}</small>
 <template v-if="v&&data">
  <b>{{v.artist||'画师'}} · {{v.replied?'画师已回复':'已提交画面'}}</b>
  <small>{{new Date(v.at).toLocaleString()}} · v{{v.revision}}<template v-if="v.batch"> · 第 {{v.batch}} 批</template><template v-if="v.layerName"> · {{v.layerName}}</template></small>
  <template v-for="[label,url] in [['全图',data.url],['原尺寸局部',data.crop],['批注示意',data.marked]]" :key="label">
   <button class="seen-frame" v-if="url" @click="expand(url)"><span class="row spread">{{label}}<Expand :size="14"/></span><img :src="url" :alt="label"></button>
  </template>
  <small v-if="!data.url&&!data.marked&&!data.crop">{{v.reason||'本次原始预览不可用。'}}</small>
  <small v-if="v.actualModel||v.usage">{{v.actualModel||'模型未回执'}} {{v.actualEffort}} {{v.usage?.total.toLocaleString()}} tokens</small>
 </template>
 <small v-else>{{busy?'正在读取本机记录…':'这幅作品还没有可查看的送图记录。'}}</small>
 <template v-if="data?.favorites.length">
  <h4>已收藏</h4>
  <button class="link" v-for="f in data.favorites" :key="f.id" @click="load(f.id)">{{new Date(f.at).toLocaleString()}} · v{{f.revision}} {{f.artist}}</button>
 </template>
 <dialog ref="full" @close="screen=''" @click.self="full?.close()"><button class="icon" title="关闭大图" @click="full?.close()"><X/></button><img v-if="screen" :src="screen" alt="画师收到的图像"></dialog>
</div>
</template>
<style scoped>
.seen{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}
.seen-frame{border:1px solid var(--line);border-radius:10px;padding:10px;display:grid;gap:8px;cursor:zoom-in}
.seen-frame img{width:100%;max-height:265px;object-fit:contain;background:var(--light)}
dialog{background:var(--white);border:0;border-radius:16px;position:fixed;padding:16px}
dialog img{display:block;max-height:80vh;max-width:86vw;object-fit:contain}
dialog button{margin-left:auto}
dialog::backdrop{background:#11132999}
</style>
