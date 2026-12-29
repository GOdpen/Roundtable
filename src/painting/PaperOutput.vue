<script setup lang="ts">
import {computed,ref} from 'vue'
import {ImagePlus,Download,FileJson,MessageSquarePlus,BookOpenCheck,X} from 'lucide-vue-next'
import {bridge} from '../bridge'
import {store} from '../store'
import {notify,openRoom} from '../components/ui'

import {paper,perform,install,busy,preview,target} from './atelier'
import {desk,pane,originalFile,output} from './room'
const sources=computed(()=>desk.value.references)
import {draft as brief,step,blankArt,pending,archivedFor} from './designBridge'
import {useInkJobs} from './jobs'
const ink=useInkJobs()
const fileName=(s:string)=>s.split(/[\\/]/).at(-1)
function change(path?:string,remove=false,local?:string){
 void perform('更新素材',async()=>{
  const current=paper.value!
  if(remove&&path){
   install(await bridge.inkStudio('edit',{...target(current),action:'references',paths:current.references.filter(x=>x!==path)}));return
  }
  const files=local?[local]:(await bridge.pickFiles(true)).map(f=>f.path)
  if(!files.length)return
  if(path){
   if(files.length!==1)throw Error('重新定位时请只选一个文件。')
   install(await bridge.inkStudio('edit',{...target(current),action:'relink',old:path,path:files[0]}))
  }else{
   const paths=[...new Set([...current.references,...files])]
   install(await bridge.inkStudio('edit',{...target(current),action:'references',paths}))
  }
 })
}
function save(format:'png'|'json'){
 void perform('导出作品',async()=>{if(await bridge.inkStudio('export',{...target(),format}))notify('导出成功')})
}
function inspect(){
 if(pending.value||!paper.value)return
 const source=paper.value,initial=brief.art
 void perform('准备审稿',async()=>{
  const file=await originalFile()
  if(pending.value||paper.value!==source||brief.art!==initial||!ink.workshop||ink.design)
   throw Error('审稿状态已变化，未切换作品。请返回输出页确认。')
  if(file.path!==brief.art.file?.path){
   const index=brief.prior.findIndex(a=>a.file?.path===file.path)
   const previous=index>=0?brief.prior.splice(index,1)[0]:{...blankArt(),file,version:source.name+' · v'+source.revision}
   if(brief.art.file)brief.prior.unshift(brief.art)
   brief.art=previous
   brief.archive=archivedFor(previous)
  }
  if(!brief.title)brief.title=source.name
  step.value='review'
  pane.value='';ink.design=true
 })
}
</script>
<template>
<fieldset v-if="paper" class="subpanel" :disabled="!!busy||!!preview">
 <h3>当前稿 · v{{paper.revision}}</h3>
 <div class="row">
  <button class="outline grow" @click="save('png')"><Download :size="14"/>PNG</button>
  <button class="outline grow" @click="save('json')"><FileJson :size="14"/>工程</button>
 </div>
 <small v-if="pending">设计台正在{{pending}}，完成后再切换审稿版本。</small>
 <button class="primary" :disabled="!!pending||!output" @click="inspect"><BookOpenCheck :size="15"/>带入独立评审</button>
 <small>生成本版合成图。首判仅发送用途和成图，需另行确认。</small>
 <button class="outline" @click="pane='return'"><MessageSquarePlus :size="14"/>加入工作草稿</button>
 <div class="split-rule"></div>
 <div class="row spread"><h3>引用素材</h3><button class="link" @click="change()"><ImagePlus :size="14"/>添加图片</button></div>
 <small>保留本地链接。作品引用不会自动提交给画师。请在对话框中另选要发送的图片。</small>
 <small v-if="paper.background" class="trim" :title="paper.background">底图 · {{fileName(paper.background)}}</small>
 <div class="row" v-for="p of paper.missing" :key="p">
  <span class="trim danger grow" :title="p">{{fileName(p)}} · 已失效</span><button class="link" @click="change(p)">重新定位</button>
 </div>
 <div class="row" v-for="p of paper.references" :key="p">
  <span class="trim grow" :title="p">{{fileName(p)}}</span><button class="icon tiny" title="取消引用" @click="change(p,true)"><X/></button>
 </div>
 <template v-if="sources.some(f=>f.isImage)">
  <small>从画室参考中选取</small>
  <button class="link" v-for="f of sources.filter(x=>x.isImage&&!paper?.references.includes(x.path))" :key="f.path" :title="f.path" @click="change(undefined,false,f.path)"><ImagePlus :size="14"/><span class="trim">{{f.name}}</span></button>
 </template>
</fieldset>
</template>
