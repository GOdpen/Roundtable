<script setup lang="ts">
import {computed,ref,watch,nextTick,onBeforeUnmount} from 'vue'
import {fileName,directoryHint} from './fileNames'
import {Copy,Folder,FileText,Image as Photo,X,Paperclip,FolderOpen,Eye,Link2} from 'lucide-vue-next'
import type {Attachment} from '../types'
import {bridge} from '../bridge'
import {store} from '../store'
import {attempt,dialog,notify,fileSize,ui} from './ui'
import MessageBody from './MessageBody.vue'
const props=defineProps<{file:Attachment;peers?:Attachment[];removable?:boolean;compact?:boolean;previewOnly?:boolean}>()
const name=computed(()=>fileName(props.file))
const folder=computed(()=>directoryHint(props.file,props.peers))
const markdown=computed(()=>!props.file.isDirectory&&/\.md$/i.test(props.file.path))
const available=computed(()=>store.room.interaction==='work'&&!store.readOnly&&!store.room.archived&&!store.room.blank&&!store.savingChange)
const visible=ref(false),modal=ref<HTMLDialogElement>()
const body=ref<string>(),error=ref(''),referencing=ref(false)
let sequence=0
function reveal(){void attempt(()=>bridge.reveal(props.file.path))}
function copyPath(){void attempt(async()=>{await bridge.copyText('path',props.file.path);notify('已复制本机路径')})}
function close(){
 sequence++
 modal.value?.close()
 visible.value=false
 body.value=undefined
 error.value=''
}
watch(()=>[props.file.id,props.file.path,store.currentId,store.room.interaction,ui.page],()=>{if(visible.value)close()},{flush:'sync'})
onBeforeUnmount(close)
function choose(){
 if(markdown.value)void open()
 else if(props.file.isImage)dialog('attachment',name.value,props.file.path)
 else reveal()
}
function readable(e:unknown){
 return String(e instanceof Error?e.message:e).replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/,'')
}
async function open(){
 if(!markdown.value||visible.value)return
 const path=props.file.path,key=++sequence
 visible.value=true
 await nextTick()
 if(key!==sequence||!modal.value)return
 modal.value.showModal()
 try{
  const content=await bridge.previewMarkdown(path)
  if(sequence===key)body.value=content
 }catch(e){if(sequence===key)error.value=readable(e)}
}
async function reuse(){
 if(!available.value||referencing.value)return
 const file=props.file,path=file.path,room=store.currentId,key=sequence
 referencing.value=true
 try{
  await bridge.verifyFiles([path])
  if(key!==sequence||!available.value||store.currentId!==room||props.file!==file||file.path!==path)return
  store.reuseAttachment(file)
  if(visible.value)close()
  notify('已引用到「'+store.room.name+'」的工作草稿')
 }catch(e){
  if(key===sequence){
   if(visible.value)error.value=readable(e)
   else notify(readable(e),true)
  }
 }finally{referencing.value=false}
}
function rebind(){void attempt(async()=>{if(await store.rebindAttachment(props.file.id))notify('已绑定原件')})}
</script>
<template>
<button v-if="previewOnly&&markdown" class="outline" @click="open"><Eye :size="15"/>预览</button>
<span v-else-if="!previewOnly" class="file-link" :class="{compact}" :title="file.path||file.originalPath||'未绑定原件'">
 <button class="file-anchor row" :disabled="!file.path" @click="choose" :aria-label="(file.isImage||markdown?'预览 ':'定位 ')+name">
  <Folder v-if="file.isDirectory" :size="15"/><Photo v-else-if="file.isImage" :size="15"/><FileText v-else :size="15"/>
  <span class="trim">{{name}}</span><small v-if="folder" class="folder-hint trim">{{folder}}</small><small v-if="file.path&&!compact&&!removable&&!file.isDirectory">{{fileSize(file.size)}}</small>
 </button>
 <button v-if="!file.path" class="link" :disabled="store.readOnly||store.savingChange" title="缺少原件，请重新选择" @click="rebind"><Link2 :size="13"/>重新绑定</button>
 <button v-if="markdown" class="link preview-link" :title="'本机查看 '+name" @click="open">预览</button>
 <button class="icon tiny" v-if="(file.isImage&&!removable||markdown)&&file.path" title="在文件夹中定位" @click="reveal"><FolderOpen/></button>
 <button v-if="!compact&&file.path" class="icon tiny" title="复制路径" data-copy-text="path" :aria-label="'复制路径 '+name" @click="copyPath"><Copy/></button>
 <button class="icon tiny" v-if="removable" :aria-label="'移除引用 '+name" title="移除引用" @click="store.removeAttachment(file.id)"><X/></button>
 <button v-else-if="!compact&&file.path" :disabled="!available||referencing" class="icon tiny" :title="available?'再次引用':'请切到工作模式引用'" :aria-label="'再次引用 '+name" @click="reuse"><Paperclip/></button>
</span>
<Teleport v-if="visible" to=".roundtable">
 <dialog ref="modal" data-md-preview class="md-reader" aria-label="Markdown 本机查看" @keydown.stop @cancel.prevent="close" @click.self="close">
  <section>
   <header class="row"><FileText :size="18"/><h2 class="grow trim" :title="file.path">{{name}}</h2><span class="tag">本机查看</span><button class="icon" autofocus title="关闭预览" aria-label="关闭预览" @click="close"><X/></button></header>
   <div class="scroll reader-body" tabindex="0">
    <p v-if="error" class="danger break" role="alert">{{error}}</p>
    <MessageBody v-else-if="body" :text="body"/>
    <p v-else class="muted" role="status">{{body===undefined?'正在读取原件…':'文件内容为空。'}}</p>
   </div>
   <footer class="row">
    <button class="link" title="在文件夹中定位" @click="reveal"><FolderOpen :size="15"/>定位</button>
    <button class="link" data-copy-text="path" @click="copyPath"><Copy :size="15"/>复制路径</button>
    <span class="grow muted">{{removable?'已在工作草稿中':available?'只引用原件，不会发送':'请切到工作模式引用'}}</span>
    <button v-if="!removable" class="primary" :disabled="!available||referencing||body===undefined||!!error" @click="reuse">引用到工作草稿</button>
   </footer>
  </section>
 </dialog>
</Teleport>
</template>
<style scoped>
.file-link{max-width:100%;min-width:0;display:inline-flex;gap:2px;align-items:center;font-size:13px;background:var(--white);border:1px solid var(--line);border-radius:9px;padding:4px 5px 4px 9px;vertical-align:middle;margin:3px 0}
.file-link+.file-link{margin-left:3px}
.file-link.compact{width:100%;margin:0;color:var(--text);padding-inline:5px;font-size:12px}
.file-link .file-anchor{min-width:0;flex:1;gap:6px;line-height:23px}
.file-link .link{font-size:12px;padding-inline:4px;white-space:nowrap}
.file-link .link,.file-link .icon{flex:none}
.file-anchor .trim{max-width:24em}
.file-anchor>svg,.file-anchor:hover{color:var(--accent)}
.file-anchor small{white-space:nowrap}
.file-anchor .folder-hint{max-width:40%;padding:0 5px;background:var(--light);font-size:11px;border-radius:5px;flex:none;line-height:19px}
.md-reader{width:min(820px,93vw);color:var(--ink);background:var(--white);border:1px solid var(--line);box-shadow:var(--shadow);border-radius:18px;padding:0;overflow:hidden}
.md-reader::backdrop{background:#11182c63}
.md-reader section{display:flex;flex-direction:column;max-height:85vh}
.md-reader header,.md-reader footer{padding:12px 18px;gap:12px;flex:none}
.md-reader footer{flex-wrap:wrap;font-size:12px}
.md-reader footer span{text-align:right;min-width:105px}
.reader-body{min-height:6em;padding:18px 24px;overflow-x:hidden;border-block:1px solid var(--line);font-size:var(--chat-size);font-family:var(--reading-face)}
@container(max-width:470px){.file-anchor small{display:none}}
</style>

