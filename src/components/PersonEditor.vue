<script setup lang="ts">
import {computed,reactive,ref,onMounted} from 'vue'
import {ImagePlus,Send,Paperclip,FolderOpen,Unlink,Image as Photo} from 'lucide-vue-next'
import {bridge,type AgentFile} from '../bridge'
import Permissions from './Permissions.vue'
import {clone,uid} from '../core/entities'
import {profile,modes,titles} from '../core/interaction'
import Expressions from './Expressions.vue'
import ProfileMode from './ProfileMode.vue'
import type {InteractionMode,Person} from '../types'
import {store} from '../store'
import {ui,close,attempt,notify,readImage,modelName,effortName} from './ui'
import Choice from './Choice.vue'
import Portrait from './Portrait.vue'
import {localImages,loadLocalImages} from '../studio/references'
onMounted(loadLocalImages)
const props=defineProps<{embedded?:boolean}>()
const emit=defineEmits<{complete:[id:string];cancel:[]}>()
const original=props.embedded?undefined:store.person(ui.selected)
const p=reactive<Person>(original?clone(original):{id:'',name:'',avatar:'avatar-5',role:'',color:'#7566e8',personality:'',tone:'',agents:'',examples:'',model:'',effort:''})
const tab=ref('形象'),demo=ref(true),input=ref('请介绍一下自己。'),answer=ref(''),busy=ref(false)
p.overrides??={}
for(const mode of modes)p.overrides[mode]??={rules:{}}
const variant=ref<InteractionMode>(store.room.interaction)
const view=computed(()=>['模式','试聊'].includes(tab.value)?profile(p,variant.value):p)
const linked=ref<AgentFile>()
const loadingPortrait=ref(false)
async function loadPortrait(event:Event){
 const el=event.target as HTMLInputElement,file=el.files?.[0]
 el.value=''
 if(!file||loadingPortrait.value)return
 loadingPortrait.value=true
 try{
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>24*1024*1024)throw new Error('请选择 24 MB 以内的 PNG、JPEG 或 WebP 立绘。')
  const image=await createImageBitmap(file)
  try{
   const ratio=Math.min(1,960/image.width,1440/image.height)
   const canvas=document.createElement('canvas')
   canvas.width=Math.max(1,Math.round(image.width*ratio));canvas.height=Math.max(1,Math.round(image.height*ratio))
   const ctx=canvas.getContext('2d')
   if(!ctx)throw new Error('无法读取图片。')
   ctx.imageSmoothingQuality='high'
   ctx.drawImage(image,0,0,canvas.width,canvas.height)
   const data=canvas.toDataURL('image/webp',.9)
   if(!data.startsWith('data:image/webp;')||data.length>4000000)throw new Error('立绘尺寸过大，请缩小后重试。')
   p.portrait=data
  }finally{image.close()}
 }catch(error){notify(error instanceof Error?error.message:'无法读取立绘。',true)}
 finally{loadingPortrait.value=false}
}
onMounted(async()=>{
 const id=p.agentFileId
 if(!id)return
 const info=await attempt(()=>bridge.agentFileInfo(id))
 if(id===p.agentFileId)linked.value=info
})
async function associate(){
 const file=await attempt(()=>bridge.pickAgentFile())
 if(file){p.agentFileId=file.id;linked.value=file}
}
function detach(){p.agentFileId=undefined;linked.value=undefined}
const permission=ref<InstanceType<typeof Permissions>>()
const cardId=original?.id||uid(),saving=ref(false),visited=ref(false)
async function save(){
 if(saving.value)return
 if(!p.name.trim())return
 if(store.people.some(item=>item.name===p.name.trim()&&item.id!==p.id)){notify('人物名称重复，会影响点名，请换一个名字。',true);return}
 saving.value=true
 try{
 if(permission.value&&!await permission.value.save())return
 const saved=store.savePerson(p,cardId)
 if(props.embedded)emit('complete',saved.id)
 else close()
 notify('人物卡已保存')
 }catch(e){
  if(!original)await attempt(()=>bridge.clearPermissions({personId:cardId}))
  notify(String(e),true)
 }finally{saving.value=false}
}
async function trial(){
 if(busy.value||!input.value.trim())return
 answer.value='';busy.value=true
 await attempt(async()=>{answer.value=await store.trial({...view.value},input.value,demo.value,variant.value)})
 busy.value=false
}
</script>
<template>
<div class="scroll modal-body person-editor-scroll">
<div class="person-editor">
 <aside class="art-column">
  <div class="row spread"><h3>人物立绘</h3><button v-if="p.portrait" class="link" :disabled="loadingPortrait" @click="p.portrait=undefined">移除立绘</button></div>
  <div class="art-window" :style="{'--person-color':p.color}">
   <img v-if="p.portrait" :src="p.portrait" alt="人物立绘">
   <template v-else><Photo :size="30" :stroke-width="1.4"/><span>暂无立绘</span></template>
  </div>
  <label class="outline image-button"><ImagePlus :size="15"/>{{loadingPortrait?'处理中…':p.portrait?'更换立绘':'导入立绘'}}<input hidden aria-label="人物立绘" type="file" :disabled="loadingPortrait" accept="image/png,image/jpeg,image/webp" @change="loadPortrait"></label>
  <small>立绘仅用于展示，聊天头像独立设置。</small>
 </aside>
 <div class="stack role-fields">
  <div class="filters"><button v-for="i in ['形象','设定','权限','模式','试聊']" :key="i" :class="{chosen:tab===i}" @click="tab=i;if(i==='权限')visited=true">{{i}}</button></div>
  <div v-if="tab==='模式'||tab==='试聊'" class="row chips"><button v-for="m in modes" :key="m" :disabled="busy" :class="['chip',{selected:variant===m}]" @click="variant=m;answer=''">{{titles[m]}}</button></div>
  <Permissions v-if="visited" v-show="tab==='权限'" ref="permission" :person-id="cardId" :person-name="p.name" :cwd="p.workspace||''" @folder="v=>p.workspace=v"/>
  <ProfileMode v-if="tab==='模式'" :person="p" :mode="variant" :key="variant"/>
  <template v-else-if="tab==='形象'">
   <div class="pair"><label class="field">名称<input v-model="p.name" maxlength="24" placeholder="输入姓名"></label><label class="field">职责<input v-model="p.role" maxlength="40" placeholder="如视觉设计师"></label></div>
   <div class="field">头像<div class="avatar-choices">
    <button v-for="n in 8" :key="n" :aria-label="'头像 '+n" :class="{chosen:p.avatar==='avatar-'+n}" @click="p.avatar='avatar-'+n"><Portrait :avatar="'avatar-'+n" :size="48"/></button>
    <button v-if="localImages.soft" aria-label="白龙" :class="{chosen:p.avatar==='white-dragon'}" @click="p.avatar='white-dragon'"><Portrait avatar="white-dragon" :size="48"/></button>
    <label class="image-button" title="选择本地图片"><ImagePlus :size="21"/><input hidden aria-label="聊天头像" type="file" accept="image/png,image/jpeg,image/webp" @change="readImage($event,v=>p.avatar=v)"></label>
   </div></div>
   <label class="row small">人物色<input type="color" v-model="p.color"></label>
   <details><summary class="small">基础表情组 · {{p.expressions?.length||0}} 张</summary><Expressions :value="p.expressions" @change="v=>p.expressions=v"/></details>
   <Choice :value="p" :fallback="store.defaults.model" hint="跟随连接" @change="v=>Object.assign(p,v)"/>
  </template>
  <template v-else-if="tab==='设定'">
   <label class="field">性格与背景<textarea v-model="p.personality" rows="3" placeholder="他是谁，关心什么？"></textarea></label>
   <label class="field">说话语气<textarea v-model="p.tone" rows="2" placeholder="表达方式、用词或口头禅"></textarea></label>
   <label class="field">行为指令 · AGENTS<textarea v-model="p.agents" rows="4" placeholder="回答和执行任务时的具体要求"></textarea></label>
   <section class="role-file">
    <div class="row spread">
     <button class="link" :disabled="busy" @click="associate"><Paperclip :size="14"/>{{p.agentFileId?'重新选择':'关联 AGENTS.md'}}</button>
     <div v-if="p.agentFileId" class="row">
      <button v-if="linked" class="link" @click="attempt(()=>bridge.revealAgentFile(linked!.id))"><FolderOpen :size="14"/>查看位置</button>
      <button class="link" :disabled="busy" @click="detach"><Unlink :size="14"/>解除关联</button>
     </div>
    </div>
    <div v-if="linked" class="break" :title="linked.path"><b>{{linked.name}}</b><small>{{linked.path}}</small></div>
    <small v-else-if="p.agentFileId" class="danger">文件关联不可用，请重新选择。</small>
    <small>可选一个本机 UTF-8 .md 文件。正式发言和 Codex 试聊会将原文作为附加指令发送，不修改工作区规则。分享和备份不含该关联。</small>
   </section>
   <label class="field">示例对话<textarea v-model="p.examples" rows="3"></textarea></label>
  </template>
  <template v-else-if="tab==='试聊'">
   <label class="field">试聊方式<select v-model="demo" :disabled="busy"><option :value="true">本地演示 · 模拟回复</option><option :value="false">Codex · 临时只读会话</option></select></label>
   <p class="hint">{{demo?'仅预览消息样式，模拟回复不代表模型表现。':'使用独立空白工作区和人物卡设置，会消耗模型额度。每次试聊独立进行。'}}</p>
   <label class="field">试聊内容<textarea rows="3" v-model="input"></textarea></label>
   <button class="outline" :disabled="busy||!input.trim()" @click="trial"><Send :size="15"/>{{busy?'等待回复…':'试聊一次'}}</button>
   <div v-if="answer" class="note break">{{answer}}</div>
  </template>
 </div>
 <aside class="role-preview">
  <h3>群成员卡预览</h3>
  <div class="row card-sample">
   <Portrait :name="view.name" :color="p.color" :avatar="view.avatar" :size="43"/>
   <div class="grow">
    <strong class="trim">{{view.name||'未命名人物'}}</strong>
    <p class="trim">{{view.role||'暂无职责'}}</p>
    <small class="trim">{{modelName(view.model||store.defaults.model)}} · {{effortName(view.effort||store.defaults.effort)}}</small>
   </div>
  </div>
  <div class="row sample-byline"><Portrait :avatar="view.avatar" :name="view.name" :color="p.color" :size="27"/><strong class="trim">{{view.name||'未命名人物'}}</strong></div>
  <div class="bubble sample-line">{{tab==='试聊'&&answer?answer:view.examples||'填写示例对话，在这里预览发言。'}}</div>
  <small v-if="tab==='模式'||tab==='试聊'">{{titles[variant]}} · {{view.agentFileId?'已关联行为指令':view.agents?'使用卡内行为指令':'未载入行为指令'}}</small>
  <small v-else>{{p.agentFileId?(linked?'已关联 '+linked.name:'请检查指令文件'):p.agents?'使用卡内行为指令':'尚未填写行为指令'}}</small>
 </aside>
</div>
</div>
<footer class="modal-footer"><small class="grow">保存将更新所有使用这张卡的会话。群内单独设置的字段保留。</small><button class="outline" @click="embedded?emit('cancel'):close()">取消</button><button class="primary" :disabled="saving||!p.name.trim()||loadingPortrait" @click="save">保存人物卡</button></footer>
</template>
<style scoped>
.role-file>.row,.role-file>.row>.row{flex-wrap:wrap}
.role-file{display:grid;grid-template-columns:minmax(0,1fr);gap:7px;padding:11px 12px;background:var(--light);border:1px solid var(--line);border-radius:9px;min-width:0}
.role-file small{display:block;line-height:1.55}
.role-file b{font-size:13px;color:var(--text)}
.art-column,.role-preview{display:flex;flex-direction:column;gap:12px;min-width:0}
.art-window{display:flex;justify-content:center;align-items:center;gap:8px;flex-direction:column;height:clamp(208px,36vh,340px);border-radius:13px;background:color-mix(in srgb,var(--person-color) 9%,var(--white));color:var(--muted);font-size:12px;overflow:hidden}
.art-window img{object-fit:contain;width:100%;height:100%}
.role-preview{border-left:1px solid var(--line);padding-left:20px;overflow-wrap:anywhere}
.card-sample{padding:13px 11px;gap:11px;border:1px solid var(--line);border-radius:12px}
.card-sample strong,.card-sample small{display:block}
.card-sample p{font-size:12px;color:var(--text);margin:2px 0}
.sample-byline{margin-top:11px;font-size:12px}
.sample-line{max-height:210px;overflow:auto;white-space:pre-wrap;font-size:min(15px,var(--chat-size))}
@media(max-width:1020px){.role-preview{grid-column:1/-1;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);grid-auto-rows:max-content;align-items:start;padding:15px 0 0;border-left:0;border-top:1px solid var(--line)}.role-preview h3,.role-preview small{grid-column:1/-1}.sample-byline{display:none}}
@media(max-width:720px){.role-preview{grid-template-columns:minmax(0,1fr)}.art-column{display:grid;grid-template-columns:116px 1fr;align-items:center}.art-window{grid-column:1;grid-row:1/4;height:132px}}
</style>
