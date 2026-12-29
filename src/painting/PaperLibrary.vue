<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {Plus,PackageOpen,Package,FolderOpen,ImagePlus,X} from 'lucide-vue-next'
import {bridge} from '../bridge'
import {fileSize,notify} from '../components/ui'
import type {InkPackage} from '../inkContract'
import {busy,refreshPapers,install,paper,papers,preview,perform,openPaper} from './atelier'
import {desk} from './room'
const sources=computed(()=>desk.value.references)

const selected=ref<string[]>([]),query=ref(''),packing=ref(false)
const receipt=ref<InkPackage>()
const output=computed(()=>papers.value.filter(p=>p.name.toLowerCase().includes(query.value.toLowerCase())))
watch(selected,()=>{receipt.value=undefined},{deep:true})
watch(papers,()=>{receipt.value=undefined})
const emit=defineEmits<{create:[]}>()
async function enter(id:string){
 if(packing.value){
  selected.value=selected.value.includes(id)?selected.value.filter(v=>v!==id):[...selected.value,id]
  return
 }
 await openPaper(id)
}
async function importFile(path?:string){
 await perform('读取原件',async()=>{
  const file=path||(await bridge.pickFiles())[0]?.path
  if(!file)return
  install(await bridge.inkStudio('import',{path:file}))
  notify('已添加为独立作品，原稿保留。')
 })
}
function closePack(){receipt.value=undefined;packing.value=false;selected.value=[]}
async function pack(){
 const r=receipt.value
 await perform('准备迁移包',async()=>{
  if(!r){
   receipt.value=await bridge.inkStudio('packInfo',{ids:[...selected.value]})
   return
  }
  if(r.missing.length)return
  try{
   if(await bridge.inkStudio('pack',{ticket:r.ticket})){
    notify('已导出选中的画作。');closePack()
   }
  }finally{receipt.value=undefined}
 })
}
async function unpack(){
 await perform('导入迁移包',async()=>{
  const list=await bridge.inkStudio('unpack')
  if(!list.length)return
  await refreshPapers()
  install(await bridge.inkStudio('open',{id:list[0].id}))
  notify('已导入 '+list.length+' 幅作品，同名原作保留。')
 })
}
</script>
<template>
<fieldset class="subpanel lib" :disabled="!!busy||!!preview">
 <div class="row spread">
  <h3>作品库 <small>{{papers.length}}</small></h3>
  <button class="icon tiny" v-if="packing" title="取消打包" @click="closePack"><X/></button>
  <button class="link" v-else @click="emit('create')"><Plus :size="15"/>新建</button>
 </div>
 <input v-if="papers.length" v-model="query" type="search" placeholder="搜索作品">
 <div class="paper-list scroll">
  <button v-for="p in output" :key="p.id" :title="p.name+' · '+p.id" class="paper-row row" :class="{selected:packing?selected.includes(p.id):paper?.id===p.id}" @click="enter(p.id)">
   <input type="checkbox" v-if="packing" :checked="selected.includes(p.id)" tabindex="-1" style="pointer-events:none">
   <i v-else-if="p.id===paper?.id" class="paper-icon"><img :src="paper.url" alt="当前版本"></i>
   <i v-else class="paper-icon"><i :style="{aspectRatio:p.width+'/'+p.height,[p.width>p.height?'width':'height']:'80%',background:p.paperColor||'#fff'}"></i></i>
   <span class="grow"><strong class="trim">{{p.name}}</strong><small class="trim">v{{p.revision}} · {{p.count}} 笔 · {{p.width}} × {{p.height}}</small>
    <small v-if="p.missing.length" class="danger">缺失 {{p.missing.length}} 项</small>
   </span>
  </button>
  <small v-if="!output.length">{{query?'没有匹配的作品':'新画作会自动保存在这里。'}}</small>
 </div>
 <template v-if="!packing">
  <button class="outline" @click="importFile()"><FolderOpen :size="15"/>导入原稿或底图</button>
  <small>龙墨 JSON 或图片。图片作为独立底图保留。</small>
  <details v-if="sources.length">
   <summary>画室参考 · {{sources.length}}</summary>
   <button v-for="f of sources" class="row full local-ref" :key="f.path" :title="f.path" @click="importFile(f.path)"><ImagePlus :size="14"/><span class="trim">{{f.name}}</span></button>
  </details>
  <div class="split-rule"></div>
  <button class="link" :disabled="!papers.length" @click="packing=true"><Package :size="15"/>打包带走</button>
  <button class="link" @click="unpack"><PackageOpen :size="15"/>导入迁移包</button>
 </template>
 <template v-else>
  <small>仅包含所选作品的图层、笔路、压力、画材和引用素材。同一素材只保留一份。</small>
  <strong>已选 {{selected.length}} 幅</strong>
  <template v-if="receipt">
   <p>{{receipt.documents}} 幅 · {{fileSize(receipt.bytes)}}</p>
   <p v-if="receipt.missing.length" class="danger">原件缺失，请先打开作品重新定位。</p>
   <div class="scroll pack-files">
    <p v-for="p in receipt.missing" :key="p" class="danger">{{p}}</p>
    <p v-for="p in receipt.files" :key="p">{{p}}</p>
   </div>
  </template>
  <button class="primary" :disabled="!selected.length||!!receipt?.missing.length" @click="pack">{{receipt?'确认并选择位置':'预览迁移清单'}}</button>
  <button class="link" @click="closePack">取消</button>
 </template>
</fieldset>
</template>
<style scoped>
.paper-list{max-height:42vh;min-height:40px}.paper-row{width:100%;padding:8px;gap:8px;min-width:0;border-radius:9px}.paper-row:hover{background:var(--light)}.paper-row.selected{background:var(--tint);color:var(--accent)}.paper-row strong,.paper-row small{display:block}.paper-row strong{margin-bottom:3px}.paper-icon{display:grid;place-items:center;width:31px;height:32px;background:var(--soft);border-radius:6px;flex:none}.paper-icon img{width:90%;height:90%;object-fit:contain}.paper-icon i{display:block;box-shadow:0 1px 4px #1821422b;border-radius:1px}.local-ref{padding:6px}.pack-files{max-height:22vh;overflow-wrap:anywhere;font-size:12px}.pack-files p{margin-bottom:7px}summary{cursor:pointer}
</style>
