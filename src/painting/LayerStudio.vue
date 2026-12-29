<script setup lang="ts">
import {computed,ref} from 'vue'
import {bridge,type Attachment,type InkStart} from '../bridge'
import {media} from './jobs'
import {GitFork,RefreshCw} from 'lucide-vue-next'
import {paper,preview,busy,editTab,showFrame,apply,fork,commitMaterial} from './atelier'
import {desk,live,syncPaper,touch,work,studio,job,exportPaused,exportClean,unknown,sending,flushArt} from './room'
import {attempt} from '../components/ui'
import {store} from '../store'
import LayerTools from './LayerTools.vue'
import BrushTools from './BrushTools.vue'
import ArtistTools from './ArtistTools.vue'
import CreationForm from './CreationForm.vue'
import PaperOutput from './PaperOutput.vue'
const tabs=[['layers','图层'],['brush','笔压'],['artist','阶段'],['output','输出']] as const
const count=ref(0)
const operation=ref<'oil'|'poster'|'dragon'|'replay'>('oil'),file=ref<Attachment>()
const caption=ref(''),medium=ref('oil'),longEdge=ref(2000),budget=ref(14000),launching=ref(false)
const isJson=computed(()=>/\.json$/i.test(file.value?.path||''))
const methods={oil:'图片规划笔路或笔迹着色',poster:'底图题字',dragon:'固定轨迹绘制',replay:'独立回放'}
const invalid=computed(()=>{
 const src=file.value
 if(!src)return '选择本机原件，不会自动使用对话参考图。'
 if(operation.value==='dragon'||operation.value==='replay')return isJson.value?'':'请选择龙墨笔迹工程 JSON。'
 if(!isJson.value&&!/\.(png|webp|jpe?g)$/i.test(src.path))return '请选择 PNG、JPEG、WebP 图片或相应工程 JSON。'
 if(operation.value==='poster'&&!isJson.value&&!caption.value.trim())return '请填写题字内容。'
 if(operation.value==='oil'&&!isJson.value&&(!Number.isInteger(longEdge.value)||longEdge.value<512||longEdge.value>5000||!Number.isInteger(budget.value)||budget.value<2000||budget.value>500000))return '长边 512 至 5000 像素，笔数预算 2000 至 50 万。'
 return ''
})
async function chooseLocal(){
 const list=await bridge.pickFiles()
 if(list.length>1)throw Error('此工具一次只处理一份原件。')
 if(list.length)file.value=list[0]
}
async function runLocal(){
 const src=file.value,owner=desk.value
 if(!src||invalid.value||launching.value||sending.value||live.value||unknown.value||studio.working.has('new'))return
 const request:InkStart={source:src.path,engine:operation.value}
 if(operation.value==='poster'&&!isJson.value)request.text=caption.value.trim()
 if(operation.value==='oil'){
  request.medium=medium.value
  if(!isJson.value){request.longEdge=longEdge.value;request.budget=budget.value}
 }
 launching.value=true
 try{
  await flushArt()
  if(owner!==desk.value||sending.value||live.value||unknown.value)return
  await studio.start(request,'')
 }finally{launching.value=false}
}
const validRooms=()=>store.rooms.filter(r=>!r.blank&&!r.archived&&r.interaction==='work')
function bind(id:string){
 if(job.value?.id&&desk.value.roomId&&studio.jobForRoom(desk.value.roomId,'work')?.id===job.value.id)studio.pin(desk.value.roomId,'','work')
 desk.value.roomId=id;touch()
 if(id&&job.value?.id)studio.pin(id,job.value.id,'work')
}
</script>
<template>
<div class="layer-studio">
 <details class="old-list" :open="desk.tool==='image'">
  <summary>画面要求与会话关联</summary>
  <div class="subpanel">
   <textarea v-model="desk.brief" :disabled="live" @input="touch" rows="5" maxlength="4000" placeholder="用于后续对话的创作要求"/>
   <label>群内画布<select :disabled="live" :value="desk.roomId" @change="bind(($event.target as HTMLSelectElement).value)"><option value="">不关联会话</option><option v-for="r in validRooms()" :key="r.id" :value="r.id">{{r.name}}</option></select></label>
   <small>只同步作业进度，不在会话中发送消息。</small>
   <small v-if="work">本机作品 · {{work.workId}}</small>
   <small v-if="desk.tool==='image'">仅使用 Sunburst。选中旧版成图后，可基于该版继续修改。服务端内部改写未知。</small>
  </div>
 </details>
 <template v-if="desk.tool==='stroke'">
  <details class="old-list">
   <summary>本机加工与回放</summary>
   <fieldset class="subpanel" :disabled="launching||live||!!unknown||sending||studio.working.has('new')">
    <small>单独创建本机作业，不调用画师、不发送到群或修改当前作品。作业可在作品库中查看。</small>
    <label>本机工具<select v-model="operation"><option v-for="(name,id) in methods" :key="id" :value="id">{{name}}</option></select></label>
    <small v-if="operation==='poster'">在图片上添加题字，也可读取 PosterInk-2 题字工程。</small>
    <small v-else-if="operation==='oil'">OilInk 可从图片规划笔路，也能为单层笔迹 JSON 独立着色。</small>
    <small v-else>选择龙墨笔迹工程 JSON。</small>
    <button class="outline" @click="attempt(chooseLocal)">{{file?'重新选择原件':'选择原件'}}</button>
    <b class="trim" v-if="file" :title="file.path">{{file.name}}</b>
    <label v-if="operation==='poster'&&!isJson">题字内容<textarea v-model="caption" maxlength="600" rows="3"/></label>
    <template v-if="operation==='oil'">
     <label>着色画材<select v-model="medium"><option v-for="(name,id) in media" :value="id" :key="id">{{name}}</option></select></label>
     <div class="row" v-if="!isJson"><label class="grow">长边像素<input type="number" min="512" max="5000" v-model.number="longEdge"></label><label class="grow">笔数预算<input type="number" min="2000" max="500000" v-model.number="budget"></label></div>
    </template>
    <small v-if="invalid">{{invalid}}</small>
    <button class="primary" :disabled="!!invalid" @click="attempt(runLocal)">{{launching?'正在准备…':operation==='replay'?'开始本机回放':'开始本机加工'}}</button>
   </fieldset>
  </details>
  <CreationForm v-if="!paper"/>
  <template v-else>
   <div class="row">
    <small class="grow">{{paper.width}} × {{paper.height}} · v{{paper.revision}} · {{paper.count}} 笔</small>
    <button class="icon tiny" :disabled="!!busy" @click="attempt(syncPaper)" title="刷新画稿"><RefreshCw/></button>
   </div>
   <small v-if="paper.missing.length" class="danger">原件缺失，请在输出页重新定位。</small>
   <button v-if="exportPaused" class="outline" @click="exportClean">导出干净原图 · v{{paper.revision}}</button>
   <small v-if="live||desk.marks.length">当前稿件受保护。请结束绘制并处理批注后再编辑图层。</small>
   <div class="row" v-if="preview">
    <button v-if="preview.kind==='paint'" class="primary" @click="commitMaterial">确认画材</button>
    <span class="grow">{{preview.kind==='replay'?('回看第 '+preview.at+' 笔'):'临时预览'}}</span>
    <button class="link" @click="preview=undefined">退出预览</button>
   </div>
   <fieldset :disabled="live||!!desk.marks.length" class="subpanel">
    <div class="row">
     <button class="link" :disabled="!!preview||!paper.canUndo" @click="apply({action:'undo'})">撤销</button>
     <button class="link" :disabled="!!preview||!paper.canRedo" @click="apply({action:'redo'})">重做</button>
     <span class="grow"/>
     <button class="link" :disabled="!!busy||!!preview&&preview.kind!=='replay'" @click="fork"><GitFork :size="14"/>另存新版</button>
    </div>
    <label class="slider" v-if="paper.count">回看<input type="range" v-model.number="count" min="0" :max="paper.count" @change="showFrame(count)"><span>{{count}}</span></label>
    <nav class="sheet-tabs">
     <button v-for="[key,label] in tabs" :key="key" :class="{on:editTab===key}" @click="editTab=key">{{label}}</button>
    </nav>
    <LayerTools v-if="editTab==='layers'"/>
    <BrushTools v-else-if="editTab==='brush'"/>
    <ArtistTools v-else-if="editTab==='artist'"/>
    <PaperOutput v-else/>
   </fieldset>
  </template>
 </template>
</div>
</template>
<style>
.workroom .layer-studio{display:grid;grid-template-columns:minmax(0,1fr);gap:13px}
.workroom .subpanel{display:grid;grid-template-columns:minmax(0,1fr);align-content:start;gap:11px;min-width:0;margin:0;border:none;line-height:1.55}
.workroom .subpanel>*{min-width:0}
.layer-studio fieldset{padding:0;flex:none}
.layer-studio .sheet-inspector{min-height:0;flex:1}

.workroom .art-pane :is(input,textarea,select){max-width:100%;min-width:0;font-size:13px}
.workroom .art-pane :is(input:not([type]),input[type=number],select,textarea){width:100%;padding:7px 9px}
.workroom .subpanel label:not(.row):not(.slider){display:grid;grid-template-columns:minmax(0,1fr);gap:4px;font-size:12px}
.layer-studio .slider{display:grid;grid-template-columns:auto minmax(0,1fr) 38px;align-items:center;gap:8px;font-size:12px}
.layer-studio .slider input{width:100%;padding:0}
.layer-studio .slider span{text-align:right;font-variant-numeric:tabular-nums}
.layer-studio .split-rule{height:1px;background:var(--line)}
.layer-studio :is(.row,.link){gap:6px}
.layer-studio .link{display:inline-flex;align-items:center;justify-content:center;line-height:1.6}
.workroom .subpanel .hint{color:var(--accent);padding:9px;background:var(--tint);border-radius:8px}
.layer-studio small{overflow-wrap:anywhere}
.sheet-head,.sheet-tabs{height:46px;flex:none;border-bottom:1px solid var(--line);padding:0 13px}
.layer-studio .sheet-name{border:1px solid transparent;font-weight:600;background:none;min-width:40px}
.layer-studio .sheet-name:hover{border-color:var(--line)}
.sheet-tabs,.sheet-sizes{display:flex;justify-content:space-between;align-items:center;gap:4px}
.sheet-tabs button,.sheet-sizes button{display:flex;align-items:center;justify-content:center;gap:4px;font-size:12px;color:var(--text);flex:1;border-radius:7px;padding:7px 1px}
.sheet-tabs button:hover,.sheet-sizes button:hover{background:var(--light)}
.sheet-tabs .on,.sheet-sizes .on{background:var(--tint);color:var(--accent);font-weight:600}
.sheet-sizes button{flex-direction:column;justify-content:flex-end;height:57px}
.sheet-sizes i{border:1.5px solid currentColor;border-radius:3px}
.sheet-colors>*{width:28px;height:28px;border:1px solid var(--line);padding:1px;border-radius:7px}
.sheet-colors .on{outline:2px solid var(--accent);outline-offset:1px}

</style>
