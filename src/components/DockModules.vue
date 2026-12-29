<script setup lang="ts">
import {computed} from 'vue'
import {Plus,AtSign,ChevronRight,ChevronDown,FolderClosed,LockKeyhole,Workflow,ArrowRight,PencilLine} from 'lucide-vue-next'
import {layout,icons,applicable,foldKey,folds,type Block,type Zone} from './layout'
import {ui,dialog,mention,modelName,effortName,label,jump,statuses} from './ui'
import {showFlow,go,badges} from './navigation'
import {store} from '../store'
import {mergeFiles} from '../core/references'
import Portrait from './Portrait.vue'
import FileLink from './FileLink.vue'
import InkDock from '../painting/InkDock.vue'
import {useInkJobs} from '../painting/jobs'
const props=defineProps<{zone:Zone}>()
const ink=useInkJobs()
const room=computed(()=>store.room)
const runs=computed(()=>store.runs.slice().reverse())
const files=computed(()=>mergeFiles(store.messages.flatMap(m=>m.attachments)).reverse())
const scene=computed(()=>room.value.rp.scene),identity=computed(()=>room.value.rp.identity)
const visible=computed(()=>layout.value.zones[props.zone].filter(b=>
 applicable(b.id,room.value.interaction)&&(!b.linkedOnly||!!ink.jobForRoom(room.value.id))
))
function folded(b:Block){return folds.get(foldKey(b.id))??b.collapsed}
function toggle(b:Block){folds.set(foldKey(b.id),!folded(b))}
</script>
<template>
<div v-if="visible.length" class="dock-modules" :class="'dock-'+zone">
 <section v-for="b in visible" :key="b.id" class="dock-block" :data-block="b.id">
  <header class="row">
   <button class="row grow dock-toggle" :aria-expanded="!folded(b)" @click="toggle(b)">
    <component :is="icons[b.icon]" :size="15"/>
    <h3 class="trim">{{b.title}}</h3>
    <small v-if="b.id==='members'">{{store.members.length}}</small>
    <ChevronDown :size="13" :class="{folded:folded(b)}"/>
   </button>
   <button class="icon tiny" v-if="b.id==='members'&&!room.direct" title="邀请成员" @click="dialog('invite')"><Plus :size="16"/></button>
   <button class="link" v-if="b.id==='workspace'" @click="dialog('settings')">管理</button>
   <button class="link" v-if="b.id==='tasks'" @click="ui.right='runs'">全部</button>
   <button class="link" v-if="b.id==='files'" @click="go('files')">全部</button>
   <button class="link" v-if="b.id==='scene'||b.id==='identity'" @click="dialog(b.id)"><PencilLine :size="14"/>编辑</button>
  </header>
  <div class="dock-content scroll" v-if="!folded(b)" :style="{maxHeight:b.height+'px'}">
   <template v-if="b.id==='members'">
  <div v-for="p in store.members" :key="p.id" class="row person-row">
   <button class="photo-link" :title="'点名 '+p.name" @click="mention(p.name)"><Portrait :avatar="p.avatar" :name="p.name" :color="p.color" :size="38"/><AtSign :size="17"/></button>
   <button class="grow person-main" :title="'查看 '+p.name+' 的本群设置'" @click="dialog('member',p.id)">
    <strong>{{p.name}}</strong><span class="trim">{{p.role||'成员'}}</span>
    <small class="trim">{{modelName(store.resolveChoice(p.id).model)}} · {{effortName(store.resolveChoice(p.id).effort)}}</small>
   </button>
   <button v-if="badges.has(p.id)" class="member-badge" :class="{urgent:badges.get(p.id)?.level===5}" @click="badges.get(p.id)?.open()">{{badges.get(p.id)?.label}}</button>
   <button v-else class="icon tiny" :title="'调整 '+p.name+' 的模型和权限'" @click="dialog('member',p.id)"><ChevronRight :size="15"/></button>
  </div>
  <button class="outline full" @click="dialog('temporary')">调整本次模型</button>

   </template>
   <template v-else-if="b.id==='workspace'">
  <button class="workspace" :title="room.workspace||'设置工作区'" @click="dialog('settings')"><FolderClosed :size="16"/><span class="trim">{{room.workspace || (room.demo?'演示空间':'选择文件夹')}}</span></button>
  <div class="row muted small"><LockKeyhole :size="13"/>{{room.interaction==='work'?'点成员查看工作权限':'当前模式只读'}}</div>

   </template>
   <template v-else-if="b.id==='tasks'">
  <button v-for="r in runs.slice(0,3)" :key="r.id" class="recent-run" @click="r.status==='approval'?dialog('approval',r.id):jump(r.messageId)">
   <span class="dot" :class="r.status"></span><span class="trim grow">{{label(r.personId)}} · {{r.prompt||r.progress||'对话'}}</span><small>{{r.stopping?'停止中':statuses[r.status]}}</small>
  </button>
  <p v-if="!runs.length" class="muted small">当前没有执行中的任务</p>

   </template>
   <template v-else-if="b.id==='workflow'">
    <button v-for="f of room.workflows" :key="f.id" class="recent-run" @click="showFlow(room.id,f.id)"><Workflow :size="14"/><span class="trim">{{f.name}}</span></button>
    <button class="row workflow-link" @click="go('workflow')">打开工作流<ArrowRight :size="14"/></button>
   </template>
   <template v-else-if="b.id==='files'">
    <FileLink v-for="file of files" :file="file" :peers="files" :key="file.id" compact/>
    <p class="hint" v-if="!files.length">暂无会话资料</p>
   </template>
   <button v-else-if="b.id==='scene'" class="full" @click="dialog('scene')">
    <p class="break">{{scene.hidden?'场景已隐藏':[scene.location,scene.time,scene.weather].filter(Boolean).join(' · ')||'设置地点、时间和天气'}}</p>
    <small class="break" v-if="!scene.hidden">{{scene.details}}</small>
   </button>
   <button v-else-if="b.id==='identity'" class="row full" @click="dialog('identity')">
    <Portrait :name="identity.name||'我'" :avatar="identity.avatar" :size="38"/>
    <div class="grow"><strong class="trim">{{identity.name||'我'}}</strong><p class="trim muted small">{{identity.address||identity.appearance||identity.background||'设置身份与称呼'}}</p></div>
   </button>
   <InkDock v-else-if="b.id==='canvas'" :key="room.id" :room-id="room.id" @close="toggle(b)" @open="ui.page='painting'"/>
  </div>
 </section>
</div>
<div v-else-if="zone==='right'" class="empty"><button class="link" @click="dialog('layout')">选择要显示的模块</button></div>
</template>
