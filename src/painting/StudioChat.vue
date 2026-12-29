<script setup lang="ts">
import {computed,nextTick,ref,watch} from 'vue'
import {ArrowUp,Camera,ChevronRight,ChevronDown,ImagePlus,Square,Paintbrush,MessageSquare,RotateCw,X,Eye,Check,Copy,Palette,FileImage,Pause,Play,Paperclip} from 'lucide-vue-next'
import {bridge,type Attachment} from '../bridge'
import type {ArtAction} from '../artContract'
import {store} from '../store'
import {profile} from '../core/interaction'
import Portrait from '../components/Portrait.vue'
import MessageBody from '../components/MessageBody.vue'
import {attempt,notify} from '../components/ui'
import {desk,work,studio,job,artist,current,subject,status,paused,live,sending,lastImage,resultId,opening,send,touch,hold,act,addFiles,oldJob,outdated,labels,service,pane,writable,unknown,checkService,verified,painting,chooseImage,asArtist,changeArtist} from './room'
import {paper,region} from './atelier'
import Inspector from './Inspector.vue'
defineEmits<{reference:[Attachment]}>()
const panel=ref<HTMLElement>(),composer=ref<HTMLTextAreaElement>()
const showPeople=ref(false),briefOpen=ref(false),more=ref(false),query=ref('')
const members=computed(()=>store.people.map(p=>profile(p,'work')).filter(p=>(p.name+' '+p.role).includes(query.value.trim())))
const image=computed(()=>desk.value.tool==='image')
const createAction=computed<ArtAction>(()=>image.value?lastImage.value?'edit':'generate':paused.value?'continue':'draw')
const names:Record<ArtAction,string>={talk:'讨论',generate:'生成图片',draw:'开始绘制',continue:'继续绘制',edit:'修改此图'}
const action=computed(()=>{
 const text=desk.value.draft.trim()
 if(paused.value&&/^(?:请|现在|好，)?(?:继续|接着)(?:画|绘制|创作|落笔)?[吧。！!]*$/.test(text))return 'continue'
 if(/[?？]$|是否|可否|建议|如何|怎么样|能不能|不要画|先不|暂不|别画|只讨论|觉得|讨论|为什么|能否/.test(text))return 'talk'
 if(/^(请|帮我|直接|现在|那就|麻烦|好，|就|再)*(接着画|继续画|继续绘制|开始画|画一|绘制|出图|生成一|改图|按.{0,16}继续|修改此图|画个|给我画)/.test(text)||/(继续画|接着画|开始绘制|请出图|直接出图|继续绘制)[。！!]*$/.test(text))return createAction.value
 return 'talk'
})
const items=computed(()=>work.value?.requests||[])
const prevent=computed(()=>!writable.value||!artist.value||!!unknown.value||sending.value||!!outdated.value||!!live.value&&!paused.value)
function expand(){
 const el=composer.value
 if(el){el.style.height='auto';el.style.height=Math.min(142,Math.max(58,el.scrollHeight+1))+'px'}
}
watch(()=>desk.value.id,()=>{briefOpen.value=!!(desk.value.brief||desk.value.briefCandidate||desk.value.candidates.length)&&!work.value?.requests.length;showPeople.value=false;more.value=false;query.value='';nextTick(scroll)},{immediate:true})
watch(()=>desk.value.draft,()=>nextTick(expand))
function scroll(){if(panel.value)panel.value.scrollTop=panel.value.scrollHeight}
watch(()=>[items.value.length,items.value.at(-1)?.reply],()=>{
 const el=panel.value
 if(el&&el.scrollHeight-el.scrollTop-el.clientHeight<110)nextTick(scroll)
})
const transferDialog=ref<HTMLDialogElement>()
const review=ref({workId:'',artistId:'',rebuild:'',summary:''})
function requestTransfer(id:string,rebuild=''){
 if(live.value||sending.value||unknown.value)return
 showPeople.value=false
 review.value={workId:desk.value.id,artistId:id,rebuild,summary:work.value?.handover||''}
 transferDialog.value?.showModal()
}
watch(()=>desk.value.id,()=>transferDialog.value?.close())
async function acceptTransfer(){
 const {workId,artistId,rebuild,summary}=review.value
 if(workId!==desk.value.id||sending.value||live.value||unknown.value)return
 if(rebuild)await act('rebuild',rebuild,summary)
 else await changeArtist(artistId,summary)
 if(workId===desk.value.id){transferDialog.value?.close();composer.value?.focus()}
}
const stalled=computed(()=>unknown.value&&['draw','continue'].includes(unknown.value.action)&&!!job.value&&job.value.requestId===unknown.value.requestId&&['running','starting','paused'].includes(job.value.status))
function choose(id:string){
 if(live.value||unknown.value||sending.value)return
 if(desk.value.artistId&&id!==desk.value.artistId&&items.value.length)return requestTransfer(id)
 desk.value.artistId=id;showPeople.value=false;touch();composer.value?.focus()
}
function switchTool(){
 desk.value.tool=image.value?'stroke':'image'
 desk.value.picture=false;region.value=undefined;touch()
 if(image.value)void checkService()
}
async function post(a:ArtAction){
 if(prevent.value)return
 if(image.value&&a!=='talk'&&service.value)throw Error(service.value)
 await send(a)
 await nextTick()
 scroll()
}
function key(e:KeyboardEvent){
 if(e.key!=='Enter'||e.isComposing||e.keyCode===229||e.repeat||e.shiftKey||e.altKey)return
 e.preventDefault()
 if(e.ctrlKey||e.metaKey){if(paused.value&&!image.value)void attempt(()=>post('continue'));return}
 if(desk.value.draft.trim()||desk.value.marks.length)void attempt(()=>post(action.value))
}
async function pick(path?:string){
 const s=desk.value
 const list=await bridge.pickFiles(true)
 if(list.length&&desk.value===s)await addFiles(list,path)
}
async function paste(e:ClipboardEvent){
 const files=Array.from(e.clipboardData?.files||[])
 if(!files.length||live.value&&!paused.value||unknown.value)return
 e.preventDefault()
 const s=desk.value
 const list=await bridge.attachFiles(files)
 if(desk.value===s)await addFiles(list)
}
function select(id:string){
 if(desk.value.marks.length||live.value||sending.value||unknown.value)return notify('请处理当前批注或等待任务结束。',true)
 chooseImage(id);desk.value.tool='image';touch()
}
function again(text:string){
 if(desk.value.draft&&desk.value.draft!==text&&!confirm('使用上次输入替换当前草稿？'))return
 desk.value.draft=text;touch();composer.value?.focus()
}
</script>
<template>
<div v-if="oldJob&&job" class="old-inspector scroll">
 <Inspector :key="job.id" :job="job" :region="region" @clear="region=undefined" @reference="f=>$emit('reference',f)"/>
</div>
<section v-else class="studio-chat" @keydown.esc="showPeople=false">
 <dialog class="handover-note" ref="transferDialog" @cancel="desk.pending&&$event.preventDefault()">
  <h2>{{review.rebuild?'重建画师对话':'交接给 '+(asArtist(review.artistId)?.name||'已移除的画师')}}</h2>
  <p>确认后，下一次发言会带上以下要求。请删掉已否决的内容。原记录保留，此处不会自动发送。</p>
  <textarea aria-label="交接的创作要求" placeholder="没有额外要求时可留空" rows="6" maxlength="3000" v-model="review.summary" :disabled="desk.pending"/>
  <details v-if="desk.brief"><summary>当前创作要求</summary><p>{{desk.brief}}</p></details>
  <small>作品和已选参考图保留。不会移交其他人物设定或完整群聊记录。</small>
  <div class="row"><button class="link" :disabled="desk.pending" @click="review.summary=''">清空交接内容</button><span class="grow"/><button class="outline" :disabled="desk.pending" @click="transferDialog?.close()">取消</button><button class="primary" :disabled="sending||!asArtist(review.artistId)" @click="attempt(acceptTransfer)">{{review.rebuild?'确认重建':'确认交接'}}</button></div>
 </dialog>
 <header class="chat-pick row">
  <button class="actor-choice row grow" :disabled="live||sending||!!unknown" @click="showPeople=!showPeople">
   <Portrait v-if="artist" :avatar="artist.avatar" :name="artist.name" :color="artist.color" :size="31"/>
   <span v-else class="pick-icon"><Palette :size="17"/></span>
   <strong class="trim">{{artist?.name||'选择画师'}}</strong><ChevronDown :size="14"/>
  </button>
  <button class="method row" :disabled="live||sending||!!unknown||!!desk.marks.length" :title="image?'切换至笔触绘制':'切换至 GPT Image'" @click="switchTool">
   <component :is="image?FileImage:Paintbrush" :size="15"/>{{image?'GPT Image':'笔触绘制'}}<RotateCw :size="12"/>
  </button>
  <div v-if="showPeople" class="artist-menu scroll">
   <input placeholder="搜索画师或职务" type="search" v-model="query">
   <button class="row" v-for="p in members" :key="p.id" @click="choose(p.id)">
    <Portrait :avatar="p.avatar" :name="p.name" :color="p.color" :size="34"/>
    <span class="grow"><b class="trim">{{p.name}} · {{p.role||'成员'}}</b><small class="trim">{{p.model||store.defaults.model||'默认模型'}} {{p.effort||store.defaults.effort}}</small></span><Check v-if="p.id===desk.artistId" :size="16"/>
   </button>
   <small v-if="!members.length">没有匹配的人物。可先在「人物」中创建画师。</small>
  </div>
 </header>
 <div ref="panel" class="dialogue scroll" @click="showPeople=false">
  <div v-if="desk.avatarTargetId" class="art-target row"><Camera :size="15"/>头像归属 · {{subject?.name||'人物已删除'}} {{subject?.role?(' · '+subject.role):''}}</div>
  <details v-if="desk.brief||more||desk.roomId" :open="briefOpen" class="art-brief" @toggle="briefOpen=($event.target as HTMLDetailsElement).open">
   <summary>创作要求 <small v-if="desk.roomId"> · {{store.rooms.find(r=>r.id===desk.roomId)?.name||'原会话已移除'}}</small></summary>
   <textarea rows="5" v-model="desk.brief" :disabled="live&&!paused||!!unknown" maxlength="4000" placeholder="写下画面要求与限制" @input="touch"/>
   <small>发送前可修改。不会持续读取原会话。</small>
   <details v-if="desk.briefCandidate||desk.candidates.length" class="art-suggestions">
    <summary>从原会话选取 · 默认不发送</summary>
    <template v-if="desk.briefCandidate">
     <textarea rows="4" maxlength="3900" v-model="desk.briefCandidate" aria-label="候选要求，请删去过时内容"/>
     <button class="link" :disabled="live||!!unknown" @click="desk.brief=(desk.brief+'\n'+desk.briefCandidate).trim().slice(0,4000);desk.briefCandidate='';touch()">确认并加入创作要求</button>
    </template>
    <button v-for="f in desk.candidates" class="link" :key="f.path" :title="f.path" :disabled="live||!!unknown||desk.references.some(v=>v.path===f.path)" @click="attempt(()=>addFiles([f]))"><ImagePlus :size="14"/><span class="trim">{{f.name}}</span> v{{(f.version??0)+1}}</button>
   </details>
  </details>
  <article v-for="(r,i) in items" :key="r.requestId" class="art-turn">
   <div class="art-user">{{r.text||names[r.action]}}<small v-if="r.marked||r.attached">{{r.marked?'附批注':'附画面'}}</small></div>
   <div class="row art-by"><Portrait :size="23" :name="r.artist" :avatar="asArtist(r.artistId)?.avatar"/><b>{{r.artist}}</b><small>{{names[r.action]}} · {{labels[r.status]}}</small></div>
   <MessageBody v-if="r.reply" :text="r.reply"/>
   <button v-if="r.jobId&&r.tool==='image'&&r.status==='completed'" class="result-link row" :class="{chosen:lastImage===r.jobId&&image}" @click="select(r.jobId)">
    <FileImage :size="19"/><span class="grow">成图 · {{i+1}} {{r.size||''}}</span>{{lastImage===r.jobId&&image?'已选':'查看此版'}}
   </button>
   <details v-if="r.prompt"><summary>提交的提示词</summary><p>{{r.prompt}}</p>
    <button class="link" data-copy-text="prompt" @click="attempt(()=>bridge.copyText('prompt',r.prompt!))"><Copy :size="13"/>复制</button>
   </details>
   <small v-if="r.error" class="danger">{{r.error}}</small>
   <button class="link" v-if="r.status==='unknown'" @click="attempt(()=>act('recover',r.requestId))">{{verified===r.requestId?'已自行核实，结束待确认':'核对此次结果'}}</button>
   <button class="link" v-if="r.canRebuild&&r.artistId===desk.artistId" :disabled="live||!!unknown||sending" @click="requestTransfer(r.artistId,r.requestId)">重新建立对话</button>
   <button class="link" v-if="r.text&&['failed','cancelled','stale'].includes(r.status)" @click="again(r.text)">重新放入输入框</button>
   <small v-if="r.usage">画师对话 · {{r.usage.total.toLocaleString()}} tokens</small>
  </article>
 </div>
 <section class="art-typing">
  <button class="vision-link row" @click="pane='vision'"><Eye :size="15"/>画师上次看图<ChevronRight :size="13"/></button>
  <div class="art-notice" v-if="status||desk.problem||outdated||image&&service">
   <small v-if="status">{{status}}</small>
   <template v-if="unknown">
    <small>不会重发。先核对原回合，再决定是否结束等待。</small>
    <button class="link" v-if="stalled" :disabled="sending" @click="attempt(()=>act('stop',unknown!.requestId))">停止本机挂起的笔触</button>
    <button class="link" :disabled="sending" @click="attempt(()=>act('recover',unknown!.requestId))">{{verified===unknown.requestId?'已自行核实，结束待确认':'核对原作业与回执'}}</button>
   </template>
   <small class="danger" v-if="desk.problem">{{desk.problem}}</small>
   <small class="danger" v-if="outdated">画面版本已变化。请清空旧批注后重新标注。</small>
   <small v-if="image&&service">{{service}} <button class="link" @click="checkService">重新检测</button></small>
  </div>
  <div class="prompt-box">
   <div class="art-files scroll" v-if="desk.references.length||desk.marks.length||region">
    <div class="art-ref row" v-for="f in desk.references" :key="f.path">
     <button :title="f.path" class="trim" @click="attempt(()=>bridge.reveal(f.path))">{{f.name}}</button>
     <button :disabled="live&&!paused||!!unknown" title="重新定位或确认替换" @click="attempt(()=>pick(f.path))"><RotateCw/></button>
     <button :disabled="live&&!paused||!!unknown" title="移除引用" @click="desk.references=desk.references.filter(v=>v!==f);touch()"><X/></button>
    </div>
    <span class="art-ref" v-if="desk.marks.length">附本次批注 · {{desk.marks.length}} 笔</span>
    <label v-if="region" class="art-ref row"><input type="checkbox" v-model="desk.strict">只改选区内</label>
   </div>
   <textarea ref="composer" v-model="desk.draft" :disabled="opening||!!unknown" @input="touch" @paste="attempt(()=>paste($event))" @keydown="key" rows="2" maxlength="6000" aria-label="发给画师" :placeholder="paused?'说说哪里要改，或继续绘制…':image&&lastImage?'基于选中成图修改…':'写下想法，或拖入参考图…'"/>
   <div class="compose-actions row">
    <button class="icon" :disabled="live&&!paused||!!unknown" title="添加参考图" @click="attempt(()=>pick())"><Paperclip/></button>
    <button v-if="paper||lastImage" class="icon" :aria-pressed="desk.picture" title="讨论时附上当前画面" @click="desk.picture=!desk.picture"><ImagePlus/></button>
    <button v-else class="icon" title="编辑创作要求" @click="more=true;briefOpen=true;panel?.scrollTo(0,0)"><MessageSquare/></button>
    <span class="grow"/>
    <button class="art-action row" v-if="painting&&!paused&&!image" :disabled="sending" @click="hold()"><Pause :size="14"/>暂停</button>
    <button v-else class="art-action row" :disabled="prevent||image&&!!service" @click="attempt(()=>post(createAction))"><component :is="paused?Play:Paintbrush" :size="14"/>{{names[createAction]}}</button>
    <button v-if="current" :class="paused?'icon':'art-send'" :title="paused?'停止本次绘制':'停止请求'" @click="attempt(()=>act('stop',current!.requestId))"><Square :size="13" fill="currentColor"/></button>
    <button v-if="!current||paused" class="art-send" :disabled="prevent||!desk.draft.trim()&&!desk.marks.length" :title="names[action]+' · Enter'" @click="attempt(()=>post(action))"><ArrowUp :size="18"/></button>
   </div>
  </div>
  <small class="send-hint">{{action==='talk'?'Enter 讨论':'Enter '+names[action]}} · Shift + Enter 换行</small>
 </section>
</section>
</template>
