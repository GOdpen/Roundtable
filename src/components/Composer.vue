<script setup lang="ts">
import {onMounted,onBeforeUnmount,computed,ref,nextTick,watch} from 'vue'
import {ArrowUp,AtSign,Check,ChevronDown,Eye,FolderPlus,Link2,MessageSquare,Paperclip,Pause,PencilLine,Play,Plus,Settings2,SlidersHorizontal,Smile,Square,UsersRound,X} from 'lucide-vue-next'
import {store} from '../store'
import {rpKinds} from '../core/interaction'
import {discussions} from '../core/discussion'
import {canMention} from '../core/entities'
import {selection,ui,chatReady,connecting,reconnect,connectionLabel,dialog,label,modes,attempt,modelName,effortName,notify} from './ui'
import Portrait from './Portrait.vue'
import type {Mode} from '../types'
import {parseLocalPaths} from '../bridge'
import {fileName} from './fileNames'
import FileLink from './FileLink.vue'
import MessageBody from './MessageBody.vue'
import {summary} from './messageFormat'

const room=computed(()=>store.room)
const work=computed(()=>room.value.interaction==='work')
const rp=computed(()=>room.value.interaction==='rp'?room.value.rp:undefined)
const address=()=>store.currentId+'.'+store.room.interaction
const selectionKey=address()
const current=()=>address()===selectionKey&&ui.page==='chat'
const input=ref<HTMLTextAreaElement>(),suggestions=ref<HTMLElement>()
const draft=computed({get:()=>room.value.draft,set:(text:string)=>{if(current())store.setDraft(text)}})
const quoted=computed(()=>store.quotedMessage(room.value.quoteId,room.value.id,room.value.quoteVersion))
type Menu='more'|'speaker'|'policy'|'role'|'faces'|''
const menu=ref<Menu>(''),preview=ref(false),converting=ref(false),composing=ref(false)
const at=ref(-1),cursor=ref(0),choice=ref(0)
let ended=0
function remember(){
 const el=input.value
 if(el&&!preview.value)selection.set(selectionKey,{start:el.selectionStart,end:el.selectionEnd,top:el.scrollTop})
}
function focus(restore=false){
 void nextTick(()=>{
  const el=input.value
  if(!current()||!el||ui.modal||composing.value||preview.value)return
  if(document.activeElement!==el&&document.activeElement?.matches('input,textarea,select,[contenteditable=true]'))return
  el.focus({preventScroll:true})
  const pos=restore&&selection.get(selectionKey)
  if(pos){el.setSelectionRange(pos.start,pos.end);el.scrollTop=pos.top}
 })
}
onMounted(()=>{
 const el=input.value,pos=selection.get(selectionKey)
 if(el){el.setSelectionRange(pos?.start??el.value.length,pos?.end??el.value.length);el.scrollTop=pos?.top??el.scrollHeight}
 if(ui.right!=='search')focus(true)
})
onBeforeUnmount(remember)
function dismiss(){at.value=-1;menu.value=''}
function toggle(tab:Menu){at.value=-1;menu.value=menu.value===tab?'':tab}
function togglePreview(){
 dismiss()
 if(!preview.value)remember()
 preview.value=!preview.value
 if(!preview.value)focus(true)
}
const plan=computed(()=>store.previewSend())
const targets=computed(()=>plan.value.targets)
const conflict=computed(()=>plan.value.conflict&&!plan.value.decision)
const needsSpeaker=computed(()=>!room.value.direct&&plan.value.needsTarget)
const once=computed(()=>plan.value.mentions.length?plan.value.mentions:plan.value.once)
const explicit=computed(()=>plan.value.mode==='mention'&&once.value.length>0&&plan.value.decision!=='default')
const defaults=computed(()=>plan.value.defaults)
const listNames=(ids:string[],relay=false)=>ids.map(label).join(relay?' → ':'、')
const strategy=computed(()=>room.value.mode==='free'?discussions[room.value.discussion||'natural']:modes[room.value.mode])
const byDefault=computed(()=>room.value.mode==='relay'?(listNames(defaults.value.length?defaults.value:store.members.map(m=>m.id),true)+' 接力'):'全员回答')
const speaker=computed(()=>{
 const p=plan.value,names=listNames(targets.value.map(t=>t.personId),p.mode==='relay')
 if(conflict.value)return '确认回复人'
 if(!store.members.length)return '邀请成员'
 if(needsSpeaker.value)return '选回复人'
 if(explicit.value)return '本条只问'+listNames(once.value)
 if(p.mode==='free'&&p.first)return label(p.first)+'先回'
 if(p.mode==='relay')return names?'接力 · '+names:'接力'
 if(p.mode==='all')return '全员回答'
 return names?'问'+names:strategy.value
})
const temporary=computed(()=>!!room.value.temporary.model||!!room.value.temporary.effort||Object.keys(room.value.temporaryByPerson).length>0)
const targetSummary=computed(()=>targets.value.map(c=>label(c.personId)+' · '+modelName(c.model)+(c.effort?' · '+effortName(c.effort):'')).join('\n'))
const nextModel=computed(()=>{
 const first=targets.value[0]
 if(conflict.value)return '本次模型'
 if(!first){
  const t=room.value.temporary
  return t.model?modelName(t.model)+(t.effort?' · '+effortName(t.effort):''):temporary.value?'临时设置':'成员模型'
 }
 if(targets.value.some(t=>t.model!==first.model||t.effort!==first.effort))return '模型各异'
 return modelName(first.model)+(first.effort?' · '+effortName(first.effort):'')
})
const empty=computed(()=>!draft.value.trim()&&!(work.value&&room.value.attachments.length)&&rp.value?.kind!=='continue')
const waiting=computed(()=>store.sending||store.attaching||converting.value)
const trigger=computed(()=>!!plan.value.stopLabel)
const compactStop=computed(()=>store.chatRuns.length>1&&plan.value.stopLabel.startsWith('停止聊天')?'停聊天 '+store.chatRuns.length:plan.value.stopLabel)
const stopping=computed(()=>store.chatRuns.length>0&&store.chatRuns.every(r=>r.stopping))
const hint=computed(()=>ui.key==='enter'?'Enter 发送 · Shift + Enter 换行':'Ctrl + Enter 发送 · Enter 换行')
const sentLabel=computed(()=>store.sending?'检查中…':waiting.value?'正在处理附件':plan.value.interjection?'补充并暂停后续':needsSpeaker.value?'选回复人':rp.value?.kind==='continue'?'继续':'发送')
const descriptions:Record<Mode,string>={mention:'只让点名成员回答',all:'所有成员各答一次',free:'按话题与偏好接话',relay:'按顺序逐一接续'}
const pasted=ref<{start:number;text:string}|null>(null)
const hiddenDraft=ref<string|null>(null)
const pathChoice=computed(()=>{
 const str=draft.value
 if(!work.value||hiddenDraft.value===str)return
 const piece=pasted.value
 if(piece&&str.slice(piece.start,piece.start+piece.text.length)===piece.text){
  const paths=parseLocalPaths(piece.text)
  if(paths.length)return {...piece,paths}
 }
 const paths=parseLocalPaths(str)
 return paths.length?{paths,start:0,text:str}:undefined
})
async function convert(){
 const value=pathChoice.value
 if(!value||waiting.value)return
 converting.value=true
 const original=draft.value
 try{
  const added=await store.attachPaths(value.paths)
  if(added&&current()&&draft.value===original){
   draft.value=original.slice(0,value.start)+original.slice(value.start+value.text.length)
   pasted.value=null;hiddenDraft.value=null
   await nextTick()
   input.value?.setSelectionRange(value.start,value.start)
   focus()
  }
 }finally{converting.value=false}
}
function paste(event:ClipboardEvent){
 // Leave text paste to the native editor. Setting v-model here would
 // normalize whitespace a second time and break native undo.
 const data=event.clipboardData
 if(!data)return
 const text=data.getData('text/plain').replace(/\r\n?/g,'\n'),files=Array.from(data.files)
 if(!work.value){
  if(files.length&&!text){event.preventDefault();notify('请切换到工作模式后添加文件。')}
  return
 }
 if(text){
  hiddenDraft.value=null
  const start=input.value?.selectionStart||0
  pasted.value=parseLocalPaths(text).length?{start,text}:null
  return
 }
 if(!files.length)return
 event.preventDefault()
 void attempt(()=>store.attachFiles(files))
}
async function pickFile(directory=false){
 dismiss()
 if(!work.value||waiting.value)return
 if(directory)await store.pickDirectories()
 else await store.pickAttachments()
 focus()
}
const options=computed(()=>{
 if(at.value<0||room.value.direct||composing.value||!store.members.length)return []
 const keyword=draft.value.slice(at.value+1,cursor.value).toLowerCase()
 return [...store.members,{id:'all',name:'所有人',avatar:'',color:'',role:'全员'}].filter(p=>p.name.toLowerCase().includes(keyword))
})
function detect(){
 const el=input.value
 if(!el||composing.value||room.value.direct)return
 const pos=el.selectionStart,head=el.value.slice(0,pos)
 const start=Math.max(head.lastIndexOf('@'),head.lastIndexOf('＠'))
 cursor.value=pos
 at.value=pos===el.selectionEnd&&start>=0&&pos-start<64&&!/[\n\r]/.test(head.slice(start))&&canMention(el.value,start)?start:-1
 choice.value=0;menu.value=''
}
function insert(value:string,kind:'text'|'mention'|'candidate'='text',keepSelection=false){
 const el=input.value
 if(!el||!current()||composing.value)return
 preview.value=false
 const start=kind==='candidate'&&at.value>=0?at.value:keepSelection?el.selectionEnd:el.selectionStart
 const end=el.selectionEnd,before=draft.value.slice(0,start)
 const prefix=kind==='mention'&&before&&!/\s$/.test(before)?' ':''
 const added=prefix+value
 const proposed=before+added+draft.value.slice(end)
 const outside=kind==='mention'&&!canMention(proposed,start+prefix.length)
 // An avatar is an explicit recipient. Preserve literal code and put the
 // mention on its own first line if the cursor sits in a code span or fence.
 draft.value=outside?value+'\n'+draft.value:proposed
 if(outside)notify('光标在代码中，已将点名放到正文首行。')
 dismiss()
 void nextTick(()=>{
  if(el!==input.value||!current())return
  const pos=outside?value.length:start+added.length
  el.setSelectionRange(pos,pos)
  if(outside)el.scrollTop=0
  focus()
  if(value==='@')detect()
 })
}
function pick(name:string){insert('@'+name+' ','candidate')}
watch(()=>ui.insertKey,()=>{
 if(selectionKey!==ui.insertRoom)return
 insert(ui.insert,ui.insertKind,ui.insertKind==='text')
 ui.insert='';ui.insertRoom=''
})
watch(()=>[room.value.quoteId,room.value.quoteVersion],()=>{
 if(!current())return
 dismiss();preview.value=false;focus()
})
watch(()=>ui.modal,v=>{if(v)dismiss()})
watch(draft,(value,old)=>{
 if(value!==old)hiddenDraft.value=null
 if(!value){preview.value=false;pasted.value=null;at.value=-1}
})
function choose(id?:string){
 if(!id)return
 store.chooseOnce([id])
 dismiss();focus()
}
function chooseAll(){
 store.chooseOnce(store.members.map(m=>m.id));dismiss();focus()
}
function cancel(){
 store.cancelOnce()
 dismiss();focus()
}
function resolve(decision:'mention'|'default'){
 store.resolveConflict(decision)
 dismiss();focus()
}
function toggleTarget(id:string){
 const ids=room.value.targets
 store.setStrategy(room.value.mode,ids.includes(id)?ids.filter(i=>i!==id):[...ids,id])
}
function onCompositionEnd(){
 composing.value=false;ended=performance.now()
 void nextTick(detect)
}
function escape(e:KeyboardEvent){
 if(e.isComposing||e.keyCode===229||composing.value||e.defaultPrevented)return
 if(options.value.length||menu.value){dismiss();focus()}
 else if(preview.value)togglePreview()
 else return
 e.stopPropagation();e.preventDefault()
}
function key(e:KeyboardEvent){
 if(composing.value||e.isComposing||e.keyCode===229||e.altKey)return
 if(e.key==='Enter'&&(e.repeat||ended&&performance.now()-ended<50)){e.preventDefault();return}
 if(menu.value&&e.key==='Enter'){e.preventDefault();return}
 if(options.value.length){
  if(['ArrowUp','ArrowDown'].includes(e.key)){
   e.preventDefault()
   choice.value=(choice.value+(e.key==='ArrowUp'?-1:1)+options.value.length)%options.value.length
   nextTick(()=>suggestions.value?.querySelector('.selected')?.scrollIntoView({block:'nearest'}))
   return
  }
  if(!e.shiftKey&&['Enter','Tab'].includes(e.key)){
   e.preventDefault();pick(options.value[choice.value]?.name||options.value[0].name);return
  }
 }
 if(e.key==='Enter'&&!e.shiftKey&&(ui.key==='enter'||e.ctrlKey||e.metaKey)){
  e.preventDefault()
  void attempt(()=>send())
 }
}
async function send(only=false){
 if(!current()||ui.modal||waiting.value||store.readOnly||composing.value)return
 const p=plan.value
 if(!only&&conflict.value){dismiss();return}
 if(!only&&needsSpeaker.value){if(menu.value!=='speaker')toggle('speaker');return}
 if(empty.value||!(only?p.canOnly:p.canSend)||!only&&!chatReady.value)return
 if(!only&&p.interrupt&&!confirm('发送后会中断此模式中正在进行的聊天回复。确认发送？'))return
 dismiss()
 const ok=await store.send(undefined,{only,key:p.key,decision:p.decision,confirmInterrupt:!only&&!!p.interrupt})
 if(ok&&current()){preview.value=false;focus()}
}
</script>
<template>
<div class="composer-wrap" @keydown.esc="escape">
 <div class="composer" :class="{expanded:!!menu}">
  <div v-if="options.length" ref="suggestions" class="popover suggestions scroll" role="listbox" aria-label="可点名的成员">
   <button v-for="(p,i) in options" :key="p.id" role="option" :aria-selected="i===choice" :class="{selected:i===choice}" @mousedown.prevent @click="pick(p.name)">
    <Portrait v-if="p.avatar" :avatar="p.avatar" :name="p.name" :color="p.color" :size="28"/><UsersRound v-else/>
    <span class="trim">{{p.name}}</span><small class="trim">{{p.role}}</small>
   </button>
  </div>
  <div class="input-context scroll" v-if="!chatReady||quoted||pathChoice||work&&room.attachments.length||conflict||!empty&&(plan.ambiguous||plan.interjection||plan.interrupt||plan.block&&chatReady&&!needsSpeaker)||waiting||rp&&(rp.emotion||rp.action)">
   <div v-if="!chatReady" class="row path-choice" role="status">
    <span class="grow">Codex {{connectionLabel}} · 草稿已保留</span>
    <template v-if="!connecting">
     <button class="link" @click="reconnect">重试</button>
     <button class="link" @click="ui.page='connections'">检查连接</button>
    </template>
   </div>
   <div v-if="quoted" class="row quote-preview">
    <span class="trim grow">引用 {{quoted.author||label(quoted.personId)}}{{quoted.versions.length>1?' · 版本 '+(quoted.version+1):''}} · {{summary(quoted.text)||fileName(quoted.attachments[0])||'消息'}}</span>
    <span v-if="quoted.attachments.length" class="small" :title="quoted.attachments.map(f=>f.path).join('\n')">{{work?'含':'不发送'}} {{quoted.attachments.length}} 项引用</span>
    <button title="取消引用" class="icon tiny" @click="store.quote('')"><X/></button>
   </div>
   <div v-if="pathChoice" class="row path-choice">
    <span class="trim grow">识别到 {{pathChoice.paths.length}} 个本地路径</span>
    <button class="link" :disabled="waiting" @click="attempt(convert)"><Link2 :size="14"/>作为引用</button>
    <button class="icon tiny" title="保留原文" @click="hiddenDraft=draft"><X/></button>
   </div>
   <div v-if="work&&room.attachments.length" class="row attached scroll">
    <FileLink v-for="f of room.attachments" :key="f.id" :file="f" :peers="room.attachments" removable/>
   </div>
   <div v-if="rp&&(rp.emotion||rp.action)" class="row path-choice"><button class="grow trim" @click="toggle('role')">{{[rp.emotion,rp.action].filter(Boolean).join(' · ')}}</button><button class="icon tiny" title="清除神态和动作" @click="rp.emotion='';rp.action=''"><X/></button></div>
   <small class="composer-status" role="status" v-if="waiting">{{store.sending?'正在检查发送内容…':'正在处理文件，完成后即可发送。'}}</small>
   <div class="row conflict-bar" v-if="conflict" role="status">
    <span>点名范围不同，本条</span>
    <button class="link" :title="'仅问'+listNames(once)" @click="resolve('mention')">仅问{{listNames(once)}}</button>
    <button class="link" :title="'仍按'+byDefault" @click="resolve('default')">仍按{{byDefault}}</button>
   </div>
   <small class="composer-status" role="status" v-else-if="plan.ambiguous">{{plan.block}}</small>
   <small class="composer-status" v-else-if="!empty&&plan.interjection">补充并暂停后续接力，点「继续」从剩余成员开始。</small>
   <small class="composer-status" v-else-if="!empty&&plan.interrupt">发送会中断正在进行的聊天回复。</small>
   <small class="composer-status" role="status" v-else-if="plan.block&&chatReady&&!empty&&!needsSpeaker&&!waiting">{{plan.block}}</small>
  </div>
  <div v-if="preview" class="draft-preview scroll"><MessageBody v-if="draft" :text="draft"/><span v-else class="muted small">还没有可预览的文字</span></div>
  <textarea data-composer v-show="!preview" ref="input" spellcheck="false" v-model="draft" rows="1" wrap="soft" aria-label="输入消息" :placeholder="rp?(rp.kind==='continue'?'可留空，让角色自然接话…':'输入'+rpKinds[rp.kind]+'…'):room.direct?'输入消息…':room.mode==='mention'?'输入消息，使用 @ 点名…':'输入消息…'" @beforeinput="store.cancelIdle()" @compositionstart="store.cancelIdle();composing=true;dismiss()" @compositionend="onCompositionEnd" @input="detect" @click="detect" @keyup.left="detect" @keyup.right="detect" @keydown="key" @paste="paste" @blur="remember();at=-1"></textarea>
  <div class="row composer-actions">
   <button class="icon compose-plus" :aria-expanded="menu==='more'" aria-label="更多输入选项" title="更多输入选项" @mousedown.prevent @click="toggle('more')"><Plus/></button>
   <button v-if="preview" class="row context-action" title="继续编辑" @click="togglePreview"><PencilLine :size="14"/><span class="secondary">编辑</span></button>
   <button v-if="rp" class="row context-action kind-picker" aria-label="演绎方式" :title="rpKinds[rp.kind]+' · 神态、动作与场景'" :aria-expanded="menu==='role'" @mousedown.prevent @click="toggle('role')">{{rpKinds[rp.kind]}}<ChevronDown/></button>
   <div v-if="!room.direct" class="row audience" :class="{chosen:explicit||!!plan.decision,needs:needsSpeaker||conflict}">
    <button class="row" aria-label="回复对象与策略" :title="speaker+' · '+strategy" :aria-expanded="menu==='speaker'||menu==='policy'" @mousedown.prevent @click="toggle('speaker')">
     <AtSign class="secondary"/><span class="trim">{{speaker}}</span><ChevronDown v-if="!explicit&&!plan.decision"/>
    </button>
    <button class="icon tiny" v-if="explicit||plan.decision" title="取消本条点名，恢复原策略" @click="cancel"><X/></button>
   </div>
   <button class="row context-action choose-model" :class="{changed:temporary}" aria-label="调整本次回答的模型和思考强度" :title="targetSummary||'调整本次回答的模型和思考强度'" @mousedown.prevent @click="dismiss();dialog('temporary')">
    <SlidersHorizontal class="short-model"/><span class="trim">{{nextModel}}</span><ChevronDown class="secondary"/>
   </button>
   <span class="grow"></span>
   <small class="send-hint" v-if="!trigger&&!waiting">{{ui.key==='enter'?'Enter':'Ctrl + Enter'}} 发送</small>
   <button v-if="room.paused" class="row context-action" title="继续剩余成员的回复" @click="store.resume()"><Play/><span class="secondary">继续</span></button>
   <button v-else-if="store.canPause&&!room.direct&&!stopping" class="row context-action" title="暂停后续回复" @click="store.pause()"><Pause/><span class="secondary">暂停</span></button>
   <button v-if="trigger" class="row stop-chat" :disabled="stopping" :title="stopping?'等待停止回执':plan.stopLabel" :aria-label="stopping?'等待停止回执':plan.stopLabel" @click="attempt(()=>store.stopChat())">
    <Square fill="currentColor"/><span class="stop-wide">{{stopping?'停止中':plan.stopLabel}}</span><span class="stop-tight">{{stopping?'停止中':compactStop}}</span>
   </button>
   <button class="send-circle" :title="sentLabel+' · '+hint" :aria-label="sentLabel" :disabled="store.readOnly||waiting||empty||conflict||(!needsSpeaker&&(!plan.canSend||!chatReady))" @click="attempt(()=>send())"><ArrowUp :size="19" :stroke-width="2.4"/></button>
  </div>

  <template v-if="menu">
   <div class="dismiss" @click="dismiss();focus()"/>
   <div class="popover compose-menu scroll" v-if="menu==='more'">
    <template v-if="work">
     <button :disabled="waiting" @click="attempt(()=>pickFile())"><Paperclip/>添加附件</button>
     <button :disabled="waiting" @click="attempt(()=>pickFile(true))"><FolderPlus/>引用文件夹</button>
    </template>
    <button v-else @click="toggle('faces')"><Smile/>插入表情</button>
    <button v-if="!room.direct" @click="insert('@','mention')"><AtSign/>点名成员</button>
    <button @click="togglePreview"><PencilLine v-if="preview"/><Eye v-else/>{{preview?'继续编辑':'预览格式'}}</button>
    <button v-if="room.direct" :disabled="waiting||empty||!plan.canOnly" title="仅写入历史，之后可能进入上下文" @click="attempt(()=>send(true))"><MessageSquare/>仅发消息</button>
    <small class="menu-hint">{{hint}}</small>
   </div>
   <div class="popover compose-menu scroll" v-else-if="menu==='faces'">
    <div class="emoji-picks">
     <button v-for="face in ['🙂','😄','😂','🥹','😅','😉','🤔','🥺','🤗','😴','🙌','👍','👏','💜','🌿','✨']" :key="face" @click="insert(face)">{{face}}</button>
    </div>
   </div>
   <div class="popover compose-menu scroll" v-else-if="menu==='role'&&rp">
    <div class="stack role-extras">
     <label class="field">演绎方式<select v-model="rp.kind" aria-label="选择演绎方式"><option v-for="(name,k) of rpKinds" :key="k" :value="k">{{name}}</option></select></label>
     <input v-model="rp.emotion" maxlength="24" placeholder="神态（选填）" aria-label="神态">
     <input v-model="rp.action" maxlength="500" placeholder="附加动作（选填）" aria-label="附加动作">
     <div class="row"><button class="link" @click="dialog('scene')">场景设置</button><button class="link grow trim" @click="dialog('identity')">{{rp.identity.name||'我的身份'}}</button><button class="outline" @click="dismiss();focus()">完成</button></div>
    </div>
   </div>
   <div class="popover compose-menu audience-menu scroll" v-else-if="menu==='speaker'">
    <div class="row spread menu-head"><b>本条回复人</b><button class="link" @click="toggle('policy')"><Settings2 :size="14"/>群默认 · {{strategy}}</button></div>
    <button v-if="plan.lastTarget&&needsSpeaker" @click="choose(plan.lastTarget)">继续问{{label(plan.lastTarget)}}</button>
    <div class="row chips">
     <button v-for="p in store.members" :key="p.id" class="chip" :class="{selected:once.includes(p.id)}" @click="choose(p.id)">
      <Portrait :name="p.name" :avatar="p.avatar" :size="23"/><span class="trim">{{p.name}}</span>
     </button>
     <button v-if="store.members.length>1" class="chip" @click="chooseAll"><UsersRound :size="15"/>所有人</button>
     <button v-if="!store.members.length" class="chip" @click="dialog('invite')">邀请成员</button>
    </div>
    <button class="link" v-if="once.length" @click="cancel">清除本条点名</button>
    <button v-if="plan.decision" class="link" @click="store.resolveConflict(undefined);dismiss()">重新选择回复范围</button>
    <button :disabled="waiting||empty||!plan.canOnly" @click="attempt(()=>send(true))"><MessageSquare/>仅发消息</button>
    <small class="menu-hint">仅发消息会保留在聊天记录中，之后可能进入对话上下文。</small>
   </div>
   <div class="popover compose-menu audience-menu scroll" v-else-if="menu==='policy'">
    <div class="row menu-head"><button class="link" @click="menu='speaker'">返回</button><b>群默认策略</b></div>
    <button v-for="(name,k) in modes" :key="k" :class="{selected:k===room.mode}" @click="store.setStrategy(k)">{{name}}<small class="grow">{{descriptions[k]}}</small><Check v-if="room.mode===k"/></button>
    <div class="mode-options stack" v-if="room.mode==='free'">
     <div class="row chips"><button v-for="(title,key) in discussions" :key="key" class="chip" :class="{selected:(room.discussion||'natural')===key}" @click="room.discussion=key">{{title}}</button></div>
     <label v-if="room.discussion==='debate'" class="row">最多讨论 <select :value="room.limit" @change="store.updateRoom({limit:Number(($event.target as HTMLSelectElement).value)})"><option v-for="n in 6" :key="n" :value="n">{{n}} 次</option></select></label>
     <template v-else-if="room.discussion==='friends'">
      <p v-if="room.interaction!=='chat'" class="hint">目前按自然接话。闲聊模式允许主动搭话。</p>
      <template v-else>
       <label class="row">前台安静 <select v-model.number="room.idleMinutes"><option v-for="n in [1,5,10,15,30,60]" :key="n" :value="n">{{n}} 分钟</option></select></label>
       <p class="hint">已在人物库开启的成员可主动搭话。发言后检查一次，最多两次请求。切走或输入即取消。</p>
      </template>
     </template>
     <p class="hint" v-else>通常一人回答，有追问时再接一句。</p>
    </div>
    <div class="mode-options" v-if="['mention','relay'].includes(room.mode)">
     <p class="small">{{room.mode==='mention'?'默认回复人 · 留空每次主动选择':'按选择顺序接力 · 留空按成员列表顺序'}}</p>
     <div class="row chips"><button v-for="p of store.members" :key="p.id" class="chip" :class="{selected:room.targets.includes(p.id)}" @click="toggleTarget(p.id)"><span class="trim">{{room.targets.includes(p.id)?(room.targets.indexOf(p.id)+1)+' ':''}}{{p.name}}</span></button></div>
    </div>
   </div>
  </template>
 </div>
</div>
</template>
