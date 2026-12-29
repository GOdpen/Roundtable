<script setup lang="ts">
import {ref,computed,shallowRef} from 'vue'
import {File,Folder,Paperclip,Image as Photo,FolderOpen,RefreshCw,Upload,Download,Search,History,ImagePlus,ArrowUpRight,MessagesSquare,FileInput,Link2} from 'lucide-vue-next'
import {bridge,type Capabilities} from '../bridge'
import {store} from '../store'
import {ui,connecting,connected,connectionLabel,dialog,fileSize,date,jump,attempt,notify,effortName,readImage} from './ui'
import {fileName,directoryHint} from './fileNames'
import Choice from './Choice.vue'
import FileLink from './FileLink.vue'
import CapabilityList from './CapabilityList.vue'
import ThemeEditor from './ThemeEditor.vue'
import MigrationDesk from './MigrationDesk.vue'
const transfer=ref<InstanceType<typeof MigrationDesk>>()
const query=ref(''),scope=ref(''),busy=ref(false)
const files=computed(()=>store.history.slice().reverse().filter(m=>!scope.value||scope.value===m.roomId).flatMap(m=>m.attachments.filter(f=>[fileName(f),f.path||f.originalPath].join(' ').toLowerCase().includes(query.value.toLowerCase())).map(f=>({m,f,room:store.rooms.find(r=>r.id===m.roomId)}))))
const caps=shallowRef<Capabilities>()
async function inspect(){
 busy.value=true
 await attempt(async()=>{caps.value=await bridge.capabilities()})
 busy.value=false
}
async function refresh(){
 busy.value=true;caps.value=undefined
 await store.refresh()
 busy.value=false
}
async function restore(){
 if(!confirm('整库替换将清除本机授权，用备份覆盖当前会话、消息、人物卡和工作流。\n\n如需保留当前记录，请取消并使用「找回旧聊天」。建议先导出当前备份。仍要选择替换文件吗？'))return
 await attempt(async()=>{if(await store.importBackup())notify('备份已恢复')})
}
function logo(data:string){
 void attempt(()=>{localStorage.setItem('rt.logo',data);ui.logo=data})
}
</script>
<template>
<section class="tool-page">
 <header class="page-heading row">
  <div class="grow"><h1>{{ui.page==='files'?'会话文件':ui.page==='connections'?'AI 连接':'设置'}}</h1>
   <p>{{ui.page==='files'?'查找发送过的附件，或回到原消息。':ui.page==='connections'?'管理本机 Codex 连接和模型默认值。':'调整外观、输入方式和本地数据。'}}</p>
  </div>
  <button v-if="ui.page==='connections'" class="outline" :disabled="busy||connecting" @click="refresh"><RefreshCw :size="15" :class="{spin:busy}"/>检查连接</button>
 </header>
 <div class="tool-body scroll">
  <template v-if="ui.page==='files'">
   <div class="panel stack">
    <div class="row"><label class="search grow"><Search :size="15"/><input placeholder="按文件名搜索" v-model="query"></label>
     <select aria-label="筛选会话" v-model="scope"><option value="">全部会话</option><option v-for="r in store.rooms" :key="r.id" :value="r.id">{{r.name}}</option></select>
    </div>
    <div v-if="!files.length" class="empty"><img class="file-art" src="/night-reading.png" alt=""><b>{{query?'没有匹配的文件':'暂无附件'}}</b><p>拖入聊天窗口或使用回形针引用本机文件。</p></div>
    <div v-for="{m,f,room} in files" :key="m.id+f.id" class="file-row row">
     <button v-if="f.isImage" class="icon" :disabled="!f.path" title="预览图片" @click="dialog('attachment',fileName(f),f.path)"><Photo/></button><Folder v-else-if="f.isDirectory" :size="23"/><File v-else :size="23"/>
     <div class="grow" :title="f.path||f.originalPath||'未绑定原文件'"><strong class="trim">{{fileName(f)}}</strong><small class="trim">{{f.path?directoryHint(f):'待绑定'+(f.originalPath?' · 原位置 '+f.originalPath:'')}} · {{f.isDirectory?'文件夹':fileSize(f.size)}} · {{room?.name}} · {{date(m.createdAt,true)}}</small></div>
     <button v-if="!f.path" class="outline" :disabled="store.readOnly||store.savingChange" title="选取原件，更新指向它的未绑定引用" @click="attempt(async()=>{if(await store.rebindAttachment(f.id))notify('已绑定原件')})"><Link2 :size="15"/>重新绑定</button>
     <template v-else>
     <FileLink v-if="!f.isDirectory&&/\.md$/i.test(f.path)" :file="f" preview-only/>
     <button class="outline" :disabled="!f.path||store.room.blank||store.room.interaction!=='work'||!store.members.length" :title="'引用到工作模式的「'+store.room.name+'」'" @click="store.reuseAttachment(f);notify('已引用到「'+store.room.name+'」的输入框')"><Paperclip :size="15"/>引用</button>
     <button class="outline" :disabled="!f.path" @click="attempt(()=>bridge.reveal(f.path))"><FolderOpen :size="15"/>定位文件</button>
     </template>
     <button class="link" @click="jump(m.id,m.roomId)">原消息<ArrowUpRight :size="15"/></button>
    </div>
   </div>
  </template>
  <template v-else-if="ui.page==='connections'">
   <div class="panel stack">
    <div class="row"><h2>Codex</h2><span class="tag" :class="{warn:!connected}">{{connectionLabel}}</span><small>{{store.connection.version}}</small></div>
    <p class="hint break">{{store.connection.path||'本地 Codex'}}</p>
    <p v-if="store.connection.error" class="danger break">{{store.connection.error}}</p>
    <p class="hint" v-if="!store.online&&!connecting">请确认本机 Codex 已安装并登录，随后点击「检查连接」。</p>
    <h3>连接默认值</h3>
    <Choice :value="store.defaults" hint="Codex 默认" @change="store.setDefaults"/>
    <p class="hint">本次选择优先，其次依次是工作流节点、群内身份、人物卡和连接默认值。</p>
   </div>
   <div class="panel stack">
    <h2>模型目录 · {{store.models.length}}</h2>
    <div v-for="m in store.models" :key="m.id" class="model-row row"><div class="grow"><strong>{{m.name}}</strong><small>{{m.id}}</small></div><span v-if="m.images" class="tag">图片</span><small>{{m.efforts.map(effortName).join(' / ')||'未提供强度选项'}}</small></div>
   </div>
   <div class="panel stack"><div class="row spread"><h2>工具与技能</h2><button class="outline" :disabled="busy||!store.online" @click="inspect">{{busy?'读取中…':'读取能力'}}</button></div>
    <CapabilityList v-if="caps" :catalog="caps"/>
   </div>
  </template>
  <template v-else>
   <div class="panel stack transfer-panel">
    <div class="row spread"><h2>备份和恢复</h2><button class="link" @click="transfer?.start('undo')"><History :size="15"/>上次合并与撤销</button></div>
    <p class="hint">从旧版、预览版或备份找回聊天。先预览，再勾选会话、人物卡和设置。合并会保留本机记录。</p>
    <div class="row transfer-actions">
     <button class="primary" @click="transfer?.start('sources')"><MessagesSquare :size="16"/>找回旧聊天</button>
     <button class="outline" @click="transfer?.start('file')"><FileInput :size="15"/>选备份文件</button>
     <button class="outline" @click="transfer?.start('directory')"><FolderOpen :size="15"/>选资料目录</button>
    </div>
    <div class="row transfer-actions transfer-secondary">
     <button class="link" @click="transfer?.start('cards')"><Upload :size="15"/>导入人物卡或配置</button>
     <button class="link" @click="transfer?.start('export')"><Download :size="15"/>导出配置与人物卡</button>
     <span class="grow"/>
     <button class="outline" @click="attempt(async()=>{if(await store.exportBackup())notify('备份已导出')})"><Download :size="15"/>导出备份</button>
    </div>
    <details class="replace-all">
     <summary>高级 · 整库替换</summary>
     <p class="hint">备份包含人物、消息、任务、工作流及本地路径，请妥善保管。整库替换会覆盖当前记录并清除本机授权，原线程连接、工作区和附件路径不会恢复。</p>
     <button class="outline danger" :disabled="store.readOnly||store.savingChange" @click="restore"><Upload :size="15"/>从备份替换整库</button>
    </details>
   </div>
   <MigrationDesk ref="transfer"/>
   <div class="panel stack">
    <ThemeEditor/>
    <div class="row"><h3 class="grow">侧栏标志</h3><label class="outline image-button"><ImagePlus :size="15"/>替换图片<input hidden type="file" accept="image/png,image/jpeg,image/webp" @change="readImage($event,logo)"></label><button class="link" @click="logo('')">恢复默认</button></div>
    <label class="row"><strong class="grow">发送快捷键</strong><select v-model="ui.key"><option value="enter">Enter 发送，Shift + Enter 换行</option><option value="ctrl">Ctrl + Enter 发送，Enter 换行</option></select></label>
   </div>
  </template>
 </div>
</section>
</template>
<style scoped>
.transfer-panel{gap:12px}
.transfer-panel .link,.replace-all{font-size:13px}
.transfer-actions{flex-wrap:wrap;gap:10px}
.transfer-secondary{border-top:1px solid var(--line);padding-top:12px;gap:16px}
.replace-all{color:var(--text)}
.replace-all p{padding:8px 0 11px}
</style>
