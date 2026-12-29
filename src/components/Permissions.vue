<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {bridge,type PermissionMode,type PermissionView} from '../bridge'
import {store} from '../store'
import {attempt,notify} from './ui'
import {errorText} from '../core/entities'

const props=defineProps<{personId:string;personName:string;roomId?:string;roomName?:string;cwd:string;fallback?:string;readonlyMode?:boolean}>()
const emit=defineEmits<{folder:[value:string]}>()
const location=computed(()=>props.cwd||props.fallback||'')
const view=ref<PermissionView>(),problem=ref(''),busy=ref(false)
const pending=ref<PermissionMode|'follow'|'revoke'>(),limit=ref(false)
const labels={ask:'请求批准',auto:'代我审批',full:'完全访问权限'}
const modes:PermissionMode[]=['ask','auto','full']
const mode=computed(()=>pending.value==='revoke'?'ask':pending.value==='follow'?card.value?.mode:pending.value||view.value?.mode||'ask')
const card=ref<PermissionView>()
const target=()=>({personId:props.personId,roomId:props.roomId,cwd:location.value})
const scope=computed(()=>!props.roomId?'人物卡默认':view.value?.scope==='room'?'本会话单独设置':'跟随人物卡')
const actual=computed(()=>{
 const v=view.value
 if(problem.value)return problem.value
 if(!v)return '正在核对本机授权…'
 if(props.readonlyMode)return '当前模式只读，以下配置仅用于工作模式'
 if(!v.granted)return '只读 · '+(v.reason||'尚未授权')
 if(v.mode==='full')return '可访问工作区外的文件及网络 · 常规操作免审批'
 if(v.strict)return '仅当前目录可写 · 越界拒绝'
 return '工作区可写 · '+labels[v.mode]
})
let generation=0
async function refresh(reset=true){
 const seq=++generation
 problem.value=''
 if(reset){pending.value=undefined;limit.value=false}
 try{
  const result=await bridge.permission(target())
  if(seq!==generation)return
  view.value=result
  if(!pending.value)limit.value=result.strict
 }catch(e){if(seq===generation){view.value=undefined;problem.value='无法核实 · '+errorText(e)}}
}
watch(location,()=>refresh(false),{immediate:true})
function choose(key:PermissionMode){
 pending.value=key
 if(key==='full')limit.value=false
}
async function follow(){
 const result=await attempt(()=>bridge.permission({...target(),roomId:undefined}))
 if(result){card.value=result;pending.value='follow';limit.value=result.strict}
}
async function save(){
 if(!pending.value)return true
 const mode=pending.value,v=view.value
 if(!v||busy.value||problem.value)return false
 const strict=(mode==='ask'||mode==='auto')&&limit.value
 if(strict&&!location.value){notify('请先选择限定写入的目录。',true);return false}
 busy.value=true
 try{
  const request={...target(),mode,strict,revision:v.revision,personName:props.personName.trim(),roomName:props.roomName} as const
  if(mode!=='revoke'){
   await store.flush()
   if(store.saveError||store.readOnly)throw new Error('本地存档未就绪，未申请权限。')
  }
  const result=await bridge.setPermission(request)
  if(!result){await refresh();return false}
  store.invalidatePermissions(props.personId,props.roomId)
  view.value=result;pending.value=undefined;limit.value=result.strict
  return true
 }catch(e){notify(errorText(e),true);await refresh();return false}
 finally{busy.value=false}
}
async function pick(){
 const path=await attempt(()=>bridge.pickFolder())
 if(path)emit('folder',path)
}
defineExpose({save})
</script>
<template>
<section class="stack permissions">
 <div class="row spread"><h3>工作区与权限</h3><small>{{scope}}</small></div>
 <div class="auth-options" role="group" aria-label="工作权限">
  <button v-for="key in modes" :key="key" class="outline" :disabled="busy||!view||!!view.disabled?.[key]" :aria-pressed="key===mode" :title="view?.disabled?.[key]" @click="choose(key)">{{labels[key]}}</button>
 </div>
 <template v-for="key in modes" :key="key"><small v-if="view?.disabled?.[key]">{{labels[key]}} · {{view.disabled[key]}}</small></template>
 <p class="hint">{{mode==='full'?'可读取、改写、删除目录外文件并访问网络。起始目录只决定从哪里开始工作。':mode==='auto'?'Codex 审核需要批准的操作，可能批准越界请求。审核失败时不放行。':'工作区内常规操作直接执行，需要批准时由你决定。'}}</p>
 <div class="note break">实际生效 · {{actual}}<div v-if="pending">保存后{{pending==='follow'?'恢复跟随人物卡':pending==='revoke'?'撤销授权':('申请 '+labels[pending])}}</div></div>
 <label class="field">{{mode==='full'?'起始目录':'工作区'}}</label>
 <div class="row"><button class="outline grow" :title="location" :disabled="busy" @click="pick"><span class="trim">{{location||'未指定，使用圆桌默认目录'}} · 选择…</span></button><button v-if="cwd" class="link" @click="emit('folder','')">{{roomId?'跟随默认':'清空'}}</button></div>
 <label v-if="mode!=='full'" class="row small"><input type="checkbox" :disabled="!location||!view||busy||!!view.strictReason" v-model="limit" @change="choose(mode==='auto'?'auto':'ask')">仅写入此目录，越界直接拒绝</label>
 <small v-if="mode!=='full'&&view?.strictReason">{{view.strictReason}}</small>
 <small v-if="mode!=='full'&&limit">仅限制写入，不保证外部文件不可读。</small>
 <div class="row"><button v-if="roomId" class="link" :disabled="!view||busy" @click="follow">恢复跟随</button><button class="link danger" :disabled="!view||busy" @click="pending='revoke';limit=false">撤销</button><button class="link" :disabled="busy" @click="refresh()">重新核对</button></div>
</section>
</template>
<style scoped>
.auth-options{display:grid;grid-template-columns:1fr 1fr 1.25fr;gap:5px}
.auth-options button{padding:8px 2px;white-space:normal;min-width:0;font-size:13px}
.auth-options [aria-pressed=true]{background:var(--accent);color:white;border-color:var(--accent)}
.permissions .grow{min-width:0}
</style>
