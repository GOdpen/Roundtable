<script setup lang="ts">
import {computed,ref,watch,onMounted,onUnmounted,defineAsyncComponent} from 'vue'
import {PanelLeft,FolderOpen,Plus,Download,Layers,MessagesSquare,Palette,X,RefreshCw,Camera,BookOpen,ImagePlus,ArrowLeft,CloudCheck,ChevronRight,Files} from 'lucide-vue-next'
import {bridge,type Attachment} from '../bridge'
import {store} from '../store'
import {reference} from '../core/references'
import {notify,attempt,ui,openRoom} from '../components/ui'
import {active,useInkSurface,frameRevision,originLabel,statusLabel} from './jobs'
import {desk,work,works,oldJob,opening,pane,reading,subject,job,current,paused,live,writable,viewId,shown,revision,outdated,status,studio,enter,leave,save,touch,reload,openWork,goJob,newArt,useDocument,makeDocument,addFiles,first,mark,undo,send,hold,act,painting,asArtist,output,originalFile,exportPaused,exportClean} from './room'
import {paper,preview,error,target,region,busy,openPaper,editTab} from './atelier'
import DrawingSurface from './DrawingSurface.vue'
import StudioChat from './StudioChat.vue'
import Timeline from './Timeline.vue'
import PaperLibrary from './PaperLibrary.vue'
import LayerStudio from './LayerStudio.vue'
import ArtCrop from './ArtCrop.vue'
import CreationForm from './CreationForm.vue'
import ArtVision from './ArtVision.vue'
import './studio.css'
const DesignDesk=defineAsyncComponent(()=>import('./DesignDesk.vue'))
const shell=ref<HTMLElement>(),width=ref(1200),mini=ref(false),search=ref(''),to=ref(''),drag=ref(false)
const splitKey='rt.art.split.1',fraction=ref(Math.min(.65,Math.max(.2,Number(localStorage.getItem(splitKey))||.345)))
const narrow=computed(()=>width.value<800)
const chatWidth=computed(()=>narrow.value?Math.min(410,width.value-35):Math.max(322,Math.min(620,width.value-405,width.value*fraction.value)))
// The avatar panel takes a real column. Temporarily hide the conversation
// if the canvas would be squeezed, preserving the user's split and toggle.
const autoFold=computed(()=>pane.value==='avatar'&&(narrow.value||width.value-chatWidth.value<758))
const chatVisible=computed(()=>!mini.value&&!autoFold.value)
function toggleChat(){
 const show=!chatVisible.value
 pane.value=''
 mini.value=!show
}
function divide(x:number){
 fraction.value=Math.max(322,Math.min(620,width.value-405,x))/width.value
 try{localStorage.setItem(splitKey,String(fraction.value))}catch{}
}
function grab(e:PointerEvent){
 if(e.button!==0)return
 const el=e.currentTarget as HTMLElement
 el.setPointerCapture(e.pointerId);drag.value=true
}
function move(e:PointerEvent){if(drag.value&&shell.value)divide(e.clientX-shell.value.getBoundingClientRect().left)}
let observer:ResizeObserver
function arrived(){const id=ui.studioPersonId;ui.studioPersonId='';void attempt(()=>enter(id))}
onMounted(()=>{
 observer=new ResizeObserver(([e])=>{const prev=narrow.value;width.value=e.contentRect.width;if(prev!==narrow.value)mini.value=narrow.value&&!!picture.value})
 observer.observe(shell.value!)
 arrived()
})
onUnmounted(()=>{observer?.disconnect();leave()})
watch(()=>studio.entrance,arrived)
const image=computed(()=>desk.value.tool==='image')
const liveFrame=useInkSurface(()=>studio.design?'':viewId.value)
const staticDoc=computed(()=>!oldJob.value&&!image.value&&paper.value&&(!liveFrame.value||!frameRevision.value||paper.value.revision>frameRevision.value))
const clean=computed(()=>staticDoc.value?paper.value?.url||'':liveFrame.value)
const currentRev=computed(()=>image.value?revision.value:staticDoc.value?paper.value?.revision:frameRevision.value)
const holdView=ref('')
const picture=computed(()=>holdView.value||preview.value?.url||desk.value.frozen||clean.value)
const showMark=computed(()=>!reading.value&&!preview.value&&(!outdated.value||!!desk.value.frozen))
const canMark=computed(()=>writable.value&&!opening.value&&!outdated.value&&!desk.value.pending&&(!live.value||painting.value||paused.value)&&!!clean.value&&currentRev.value!=null&&(!image.value||!live.value))
const size=computed(()=>image.value||oldJob.value?shown.value:paper.value)
const dimensionText=computed(()=>{
 const value=size.value
 if(!value?.width||!value.height)return ''
 const suffix=!image.value&&currentRev.value?' · v'+currentRev.value:''
 return value.width+' × '+value.height+suffix
})
function beginMark(){
 if(canMark.value&&currentRev.value!=null)first(clean.value,currentRev.value)
}
const canUse=computed(()=>!!clean.value&&!!output.value&&!busy.value)
const avatarLabel=computed(()=>canUse.value?'设为头像':'制作头像')
const avatarSource=ref('')
const rooms=computed(()=>store.rooms.filter(r=>!r.blank&&!r.archived&&r.interaction==='work'))
const title={library:'打开作品',vision:'画师上次看图',details:'作品详情',avatar:'制作头像',return:'放入群聊草稿',new:'画布尺寸','':''}
const list=computed(()=>works.value.filter(w=>w.name.toLowerCase().includes(search.value.toLowerCase())))
const jobs=computed(()=>studio.jobs.filter(j=>(j.mode==='replay'||!works.value.some(w=>w.workId===j.workId||w.jobId===j.id||w.latestJobId===j.id))&&[j.name,j.artist,j.phase].join(' ').toLowerCase().includes(search.value.toLowerCase())))
watch(viewId,()=>{holdView.value='';reading.value=false})
watch(()=>desk.value.id,()=>{mini.value=false;drag.value=false;editTab.value='layers'})
watch(pane,v=>{
 if(v!=='avatar')avatarSource.value=''
 if(v==='library'){leave();search.value='';void attempt(reload)}
 if(v==='return')to.value=rooms.value.find(r=>r.id===desk.value.roomId)?.id||''
})
watch(()=>paper.value?.id,(id,prev)=>{
 if(!id||id===prev||opening.value||desk.value.pending||oldJob.value&&pane.value!=='library'||work.value?.documentId===id)return
 if(pane.value==='library'||prev&&pane.value==='details')void attempt(useDocument)
})
watch(()=>paper.value?.revision,(r,prev)=>{
 if(r&&prev&&r>prev&&paper.value?.id===work.value?.documentId&&!live.value&&!opening.value)touch()
})
function toggle(name:typeof pane.value){
 if(name==='avatar')avatarSource.value=canUse.value?clean.value:''
 pane.value=pane.value===name?'':name
}
function freeze(){holdView.value=reading.value?'':clean.value;reading.value=!!holdView.value}
async function pick(){
 const s=desk.value,list=await bridge.pickFiles(true)
 if(list.length&&desk.value===s){await addFiles(list);mini.value=false}
}
async function drop(e:DragEvent){
 if(pane.value==='avatar'||oldJob.value||opening.value||studio.design||live.value&&!paused.value)return
 const files=Array.from(e.dataTransfer?.files||[])
 if(!files.length)return
 const s=desk.value,picked=await bridge.attachFiles(files)
 if(s===desk.value){await addFiles(picked);mini.value=false}
}
function detail(){editTab.value='layers';toggle('details')}
async function toDraft(){
 const s=desk.value,id=to.value,output=viewId.value,rev=currentRev.value
 const room=rooms.value.find(r=>r.id===id)
 if(!room||!canUse.value)return
 const file=await originalFile()
 if(!canUse.value||s!==desk.value||output!==viewId.value||currentRev.value!==rev||!rooms.value.includes(room)||id!==to.value)throw Error('作品或会话已变化，请重新确认。')
 store.reuseAttachment(reference(file),id)
 pane.value='';openRoom(id);notify('已放入「'+room.name+'」草稿，尚未发送。')
}
async function editOld(){
 const src=job.value
 if(!src||active(src))return
 if(src.engine==='sunburst'){
  newArt()
  const s=desk.value;s.name=src.name+' · 修改';s.tool='image';s.importJob=src.id
  await save(s)
 }
}
function useDirection(text:string){
 if(oldJob.value)newArt()
 desk.value.brief=text.slice(0,4000);studio.design=false;touch();mini.value=false
}
async function source(file:Attachment){
 if(oldJob.value)newArt()
 await addFiles([file]);studio.design=false;mini.value=false
}
</script>
<template>
<div class="workroom" ref="shell" @dragover.prevent @drop.prevent="attempt(()=>drop($event))" @keydown.esc="pane=''">
 <header class="art-top row">
  <button v-if="studio.design" class="art-btn row" @click="studio.design=false"><ArrowLeft/>返回画室</button>
  <button v-else class="icon" :title="chatVisible?'收起画师对话':'显示画师对话'" :aria-pressed="chatVisible" @click="toggleChat"><PanelLeft/></button>
  <button class="art-btn row" :disabled="!!busy" @click="toggle('library')" v-if="!studio.design"><FolderOpen/>作品库</button>
  <button class="icon" title="新建作品" aria-label="新建作品" :disabled="!!busy" v-if="!studio.design" @click="newArt()"><Plus/></button>
  <i/>
  <input class="art-name" v-model="desk.name" :disabled="!!oldJob||studio.design||opening" maxlength="60" aria-label="作品名" placeholder="未命名作品" @input="touch" @keydown.enter="($event.target as HTMLInputElement).blur()">
  <CloudCheck v-if="work&&!desk.dirty&&!desk.pending&&!desk.problem" class="cloud" :size="15" aria-label="已保存"/>
  <span class="grow"/>
  <template v-if="!studio.design">
   <button class="icon" title="设计与交付" @click="pane='';studio.design=true"><BookOpen/></button>
   <button class="icon" title="导出原图" :disabled="!canUse&&!exportPaused" @click="attempt(exportClean)"><Download/></button>
   <button class="icon" title="放入群聊草稿" :disabled="!canUse" @click="toggle('return')"><MessagesSquare/></button>
   <button class="art-btn row avatar-entry" :class="{emphasized:desk.avatarTargetId||canUse}" :title="avatarLabel" :aria-label="avatarLabel" :aria-pressed="pane==='avatar'" :disabled="opening" @click="toggle('avatar')"><Camera/><span>{{avatarLabel}}</span></button>
   <button v-if="!oldJob" class="art-btn row" title="作品详情" :aria-pressed="pane==='details'" @click="detail"><Layers/><span class="wide-word">详情</span></button>
  </template>
 </header>
 <div v-if="studio.design" class="scroll grow"><DesignDesk @canvas="studio.design=false" @source="f=>attempt(()=>source(f))" @direction="useDirection" @layers="useDirection"/></div>
 <div v-else class="art-body" :class="{narrow,drag}">
  <div v-if="chatVisible&&narrow" class="art-curtain" @click="mini=true"/>
  <aside class="art-left" v-show="chatVisible" :style="{width:chatWidth+'px'}">
   <StudioChat @reference="f=>attempt(()=>source(f))"/>
  </aside>
  <div v-if="chatVisible&&!narrow" class="art-grip" role="separator" aria-label="调整对话与画面宽度" tabindex="0" aria-orientation="vertical" :aria-valuenow="Math.round(chatWidth)" @keydown.left.prevent="divide(chatWidth-24)" @keydown.right.prevent="divide(chatWidth+24)" @dblclick="divide(width*.345)" @pointerdown="grab" @pointermove="move" @lostpointercapture="drag=false"/>
  <main class="art-stage">
   <div class="art-strip row" v-if="picture||status||oldJob">
    <span v-if="status" class="phase trim"><i/>{{status}}</span>
    <small class="trim" v-if="dimensionText">{{ dimensionText }}</small>
    <small v-if="!image&&shown?.count">{{shown.count}} 笔</small>
    <span class="grow"/>
    <button v-if="!oldJob&&painting&&!paused" class="link" @click="hold()">暂停</button>
    <button v-if="!oldJob&&paused" class="link" :disabled="outdated||desk.pending" @click="attempt(()=>send('continue'))">继续绘制</button>
    <button v-if="!oldJob&&current&&mini" class="link" @click="attempt(()=>act('stop',current!.requestId))">停止</button>
    <button v-if="oldJob&&!live&&job&&image&&job.status==='completed'" class="link" @click="attempt(editOld)">在画室继续</button>
    <button v-if="preview" class="link" @click="preview=undefined">退出预览</button>
    <button v-if="desk.marks.length" class="link" @click="mark([])">{{outdated?'清空过期批注':'清空批注'}}</button>
    <button v-if="!oldJob&&shown?.vision" class="link" @click="toggle('vision')">画师看图</button>
   </div>
   <div v-if="error||studio.frameError||outdated" class="art-warning">{{error||studio.frameError||'批注属于之前的画面，请清空后重新标注。'}}</div>
   <DrawingSurface :key="desk.id" :image="picture" :width="size?.width" :height="size?.height" :enabled="canMark" :marks="showMark?desk.marks:[]" :can-undo="!!desk.undo.length" :can-resume="paused&&!oldJob&&!outdated" :selected="region" :region-enabled="!image&&(canMark||!!oldJob&&!!job?.canRevise)" @start="beginMark" @change="mark" @undo="undo" @resume="attempt(()=>send('continue'))" @region="r=>region=r">
    <section class="blank-art">
     <div class="paper-emblem"><Palette :size="33" :stroke-width="1.4"/></div>
     <h2 v-if="opening||status||oldJob">{{opening?'正在打开作品…':status||'等待原稿'}}</h2>
     <p v-else-if="!live&&pane!=='avatar'">画师负责绘制，你可以直接圈出修改处。</p>
     <div class="row" v-if="!oldJob&&!opening&&!live&&pane!=='avatar'">
      <button v-if="!image&&!paper" class="art-btn row" @click="toggle('new')">{{desk.width}} × {{desk.height}}<ChevronRight/></button>
      <button class="art-btn row" @click="attempt(pick)"><ImagePlus/>添加参考图</button>
     </div>
    </section>
   </DrawingSurface>
   <Timeline v-if="shown&&oldJob" :job="shown" :frozen="reading" :image="!!clean" @freeze="freeze"/>
  </main>
  <template v-if="pane">
   <div class="art-shade" @click="pane=''"/>
   <aside class="art-pane" :class="{library:pane==='library','avatar-dock':pane==='avatar'}">
    <header class="row"><b class="grow">{{title[pane]}}</b>
     <button v-if="pane==='library'" class="icon" title="刷新作品库" @click="attempt(reload)"><RefreshCw/></button>
     <button class="icon" title="关闭面板" @click="pane=''"><X/></button>
    </header>
    <div class="pane-body scroll">
     <template v-if="pane==='library'">
      <input type="search" v-model="search" placeholder="搜索作品与任务">
      <h4>画师对话</h4>
      <button class="art-listing row" :class="{selected:w.workId===desk.id}" v-for="w in list" :key="w.workId" @click="attempt(()=>openWork(w.workId))">
       <Palette/><span class="grow"><strong class="trim">{{w.name}}</strong><small>{{asArtist(w.artistId)?.name||'未选画师'}} · {{w.tool==='image'?'GPT Image':'笔触绘制'}}</small></span>
       <small>{{w.activeRequestId?'进行中':new Date(w.updatedAt).toLocaleDateString()}}</small>
      </button>
      <small v-if="!list.length">暂无匹配的作品。</small>
      <details class="old-list" :open="!!search">
       <summary>外部任务与旧作 · {{jobs.length}}</summary>
       <button v-for="j in jobs" :key="j.id" class="art-listing row" @click="attempt(()=>goJob(j))"><Files/><span class="grow"><strong class="trim">{{j.name}}</strong><small>{{originLabel(j)}} · {{statusLabel(j)}}</small></span></button>
      </details>
      <details class="old-list"><summary>图层工程、导入与迁移</summary><PaperLibrary @create="newArt();pane='new'"/></details>
     </template>
     <CreationForm v-if="pane==='new'"/>
     <LayerStudio v-if="pane==='details'"/>
     <ArtVision v-if="pane==='vision'"/>
     <ArtCrop v-if="pane==='avatar'" :key="desk.id" :source="avatarSource"/>
     <div class="return-art" v-if="pane==='return'">
      <small v-if="desk.roomId&&!rooms.some(r=>r.id===desk.roomId)">原会话已移除或不在工作模式，请手动选择。</small>
      <label>目标会话<select v-model="to"><option value="">选择工作会话</option><option v-for="r in rooms" :value="r.id" :key="r.id">{{r.name}}</option></select></label>
      <img :src="clean" alt="待引用的干净原图">
      <b class="trim">{{desk.name}} · {{image?'选中成图':'原稿 v'+currentRev}}</b>
      <small>仅添加图片引用，不含批注或画师对话。需要在群聊中确认发送。</small>
      <button class="primary" :disabled="!to||!canUse" @click="attempt(toDraft)">放入草稿</button>
     </div>
    </div>
   </aside>
  </template>
 </div>
</div>
</template>
