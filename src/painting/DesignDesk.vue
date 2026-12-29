<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ArrowRight, BookOpen, Check, FileCheck2, FolderOpen, Image, Lightbulb, Search, Sparkles, X, Save } from 'lucide-vue-next'
import { bridge, type Attachment } from '../bridge'
import { store } from '../store'
import MessageBody from '../components/MessageBody.vue'
import { effortName, notify } from '../components/ui'
import { archivedFor, retained, blankArt, checkLabels, design, draft as d, hits, issue, pending, reset, run, save, saved, shelf, step,
  type Asset, type Inspection, type Step, type View } from './designBridge'
import './design.css'
import {output,originalFile,studio} from './room'
const emit=defineEmits<{source:[Attachment]; direction:[string];layers:[string];canvas:[]}>()
const steps=[
  {key:'brief',title:'简报',icon:BookOpen},{key:'research',title:'参考',icon:Search},
  {key:'ideas',title:'选案',icon:Lightbulb},{key:'review',title:'审稿',icon:Image},
  {key:'deliver',title:'交付与归档',icon:FileCheck2},
] as const
const graphic=computed(()=>d.kind==='graphic')
const efforts=computed(()=>(store.models.find(m=>m.id===d.model)||store.models.find(m=>m.isDefault))?.efforts||[])
const image=ref<Inspection>(),view=ref<View>('fit'),manual=ref(''),clear=ref(false)
const asset=ref<Asset>(),preview=ref(''),manualKind=ref('主创自评')
const direction=computed(()=>d.direct?d.fixed:d.pick==='A'?d.a:d.pick==='B'?d.b:'')
const choice=computed(()=>d.direct?'指定方向 · '+d.fixed:'A · '+d.a+'\nB · '+d.b+'\n建议 · '+d.recommend+'\n选定 · '+d.pick)
const first=computed(()=>d.art.opinions.find(x=>x.kind==='独立首判'))
const receipt=computed(()=>{
  if(!graphic.value||!d.title)return null
  const current=d.art.deliveries?.find(x=>x.title.toLowerCase()===d.title.toLowerCase())
  if(current)return current.receipt
  const previous=d.art.receipt
  return previous?.path.split(/[\\/]/).at(-4)?.toLowerCase()===d.title.toLowerCase()?previous:null
})
const evidence=computed(()=>d.selected.map(x=>x.id+' '+x.title+'（'+(x.source||x.rights)+'）').concat(d.notes).filter(Boolean).join('\n'))
const file=computed(()=>d.art.file)
const activeModel=computed(()=>store.models.find(m=>m.id===d.model)||store.models.find(m=>m.isDefault))
const canModel=computed(()=>store.online&&Boolean(activeModel.value)&&(!d.model||activeModel.value?.id===d.model)&&(!d.effort||efforts.value.includes(d.effort)))
const canSubmit=computed(()=>!pending.value&&file.value&&image.value&&d.title&&d.art.final&&d.art.checks.length===checkLabels.length&&!receipt.value)
const showModel=computed(()=>step.value==='ideas'&&!d.direct||step.value==='review')
const isAi=computed(()=>['独立首判','知情复评','构思两案'].includes(pending.value))
function build(){
  return {title:d.title,category:d.category,kind:d.kind,project:d.project,purpose:d.purpose,
    brief:d.brief,required:d.required,references:evidence.value,choice:choice.value,feedback:d.feedback,
    model:d.model,effort:d.effort,path:file.value?.path,checks:d.art.checks,final:d.art.final,
    first:first.value?first.value.kind+' · '+first.value.text:'',second:d.art.opinions.filter(x=>x!==first.value).map(x=>x.kind+' · '+x.text).join('\n')}
}
function go(to:Step){issue.value='';step.value=to}
async function readIndex(){shelf.value=await design('info')}
function project(){
  const m=shelf.value.projects.find(p=>p.id===d.project)
  if(m){d.title=m.title;d.category=m.category;if(m.category==='商业海报')d.kind='graphic'}
}
function kind(){
  d.project=''
  d.category=graphic.value?'商业海报':shelf.value.categories.find(c=>c!=='商业海报')||''
  d.art.final=false
}
function search(){void run('检索设计库',async()=>{
  asset.value=undefined;preview.value=''
  hits.value=await design('search',{mode:d.mode,query:d.query})
  if(!hits.value.length)issue.value='没有找到匹配项，请换一个手法或关键词。'
})}
function choose(x:Asset){
  const n=d.selected.findIndex(a=>a.id===x.id&&a.title===x.title)
  if(n>=0)d.selected.splice(n,1)
  else d.selected.push({id:x.id,title:x.title,source:x.source,rights:x.rights})
}
function refAction(x:Asset,action:string){
  void run('打开参考',async()=>{
    if(action==='preview'){
      asset.value=x;preview.value=''
      if(!x.picture)return
    }
    const result=await design('reference',{key:x.key,action})
    if(action==='use'&&result&&typeof result==='object')emit('source',result)
    if(typeof result==='string')preview.value=result
  })
}
function ideas(){void run('构思两案',async()=>{
  const result=await design('ideas',build())
  Object.assign(d,result,{pick:''})
})}
function create(layers=false){
  if(!direction.value.trim())return
  const text=[d.purpose,d.brief,d.required,direction.value,d.selected.map(x=>x.title).join('、'),d.notes].filter(Boolean).join('\n')
  if(layers)emit('layers',text)
  else emit('direction',text)
}
let serial=0
async function inspect(){
  const id=++serial
  image.value=undefined
  if(!file.value)return
  const art=d.art
  const data=await design('inspect',{path:file.value.path,view:view.value})
  if(id===serial&&d.art===art)image.value=data
}
async function changeArt(a:Attachment,previous=false,sourceKey?:string){
  if(!a?.isImage)throw Error('请选择成图文件')
  const before=d.art
  let data:Inspection|undefined
  try{data=await design('inspect',{path:a.path,view:'fit'})}
  catch(e){
    if(!previous)throw e
    issue.value='无法读取原图，保留本版历史评审。请检查原件。'
  }
  if(before!==d.art)return
  if(sourceKey&&(!studio.design||output.value?.key!==sourceKey))throw Error('当前作品已变化，请重新选择审稿版本。')
  serial++
  const old=previous?d.prior.findIndex(x=>x.file===a):-1
  if(previous&&old<0)return
  const target=old>=0?d.prior.splice(old,1)[0]:{...blankArt(),file:a}
  if(file.value)d.prior.unshift(d.art)
  d.art=target
  manual.value='';view.value='fit';d.archive=archivedFor(target)
  image.value=data
}
function pick(fromJob=false){
  void run('查看作品',async()=>{
    const key=fromJob?output.value?.key:undefined
    const item=fromJob?await originalFile():(await bridge.pickFiles(true))[0]
    if(item)await changeArt(item,false,key)
  })
}
function review(){void run(first.value?'知情复评':'独立首判',async()=>{
  const art=d.art
  const record=await design(first.value?'review':'first',build())
  art.opinions.push(record)
  retained(art)
})}
function addManual(){
  if(!manual.value.trim())return
  d.art.opinions.push({kind:manualKind.value,text:manual.value.trim(),purpose:d.purpose,at:Date.now()})
  manual.value=''
}
function commit(op:'deliver'|'archive'){
  void run(op==='deliver'?'交付检查':'归档核验',async()=>{
    const art=d.art
    const p=build()
    if(op==='archive'&&receipt.value)p.path=receipt.value.path
    const result=await design(op,p)
    if(op==='deliver'){
      ;(art.deliveries??=[]).push({title:p.title,receipt:result})
      if(retained(art))notify('交付已通过检查。请查看中心内的实际成图。')
    }else{
      art.archive={title:p.title,kind:p.kind,receipt:result}
      if(retained(art)&&d.title===p.title&&d.kind===p.kind&&d.project===p.project){
        d.archive=result
        d.project=result.id||''
      }
      await readIndex()
    }
  })
}
function locate(path:string){void run('定位文件',()=>bridge.reveal(path))}
function refresh(){void run('读取设计库',async()=>{try{await readIndex()}catch{hits.value=[];shelf.value={root:'',count:0,categories:[],projects:[]}}
 if(file.value)await inspect()})}
watch(view,()=>{if(!pending.value)void run('读取图片',inspect)})
watch([()=>d.title,()=>d.kind],()=>{d.art.final=false;d.archive=null})
// A remount while the previous request is pending cannot start another
// operation. Restore this view once that request releases the shared lock.
let deferredRefresh=false
watch(pending,label=>{
 if(!label&&deferredRefresh){
  deferredRefresh=false
  if(file.value)void run('读取图片',inspect)
 }
})
onMounted(()=>{if(pending.value)deferredRefresh=true;else refresh()})
</script>

<template>
<section class="design-desk">
  <aside class="dd-nav">
    <h2>设计台</h2>
    <small :title="shelf.root">{{shelf.count}} 项本机资产</small>
    <nav>
      <button v-for="s in steps" :key="s.key" :class="{active:step===s.key}" @click="go(s.key)" :disabled="!!pending">
        <component :is="s.icon" :size="17"/>{{s.title}}
      </button>
    </nav>
    <button class="link" @click="emit('canvas')"><ArrowRight :size="15"/>返回画布</button>
    <div class="dd-actions">
      <button class="outline" @click="save" :disabled="!!pending"><Save :size="14"/>{{saved?'更新本机简报':'保存本机简报'}}</button>
      <small>仅存文字与原件引用。不会写入 Painting 档案。</small>
      <button class="link" @click="clear=true" :disabled="!!pending">清空并新建</button>
      <div v-if="clear" class="dd-note">清空当前简报和本机记录？原档案不变。<div class="row"><button class="link" @click="clear=false">取消</button><button class="danger" @click="reset();clear=false;image=undefined;asset=undefined;manual=''">确认清空</button></div></div>
    </div>
  </aside>
  <main class="dd-main">
    <header class="row spread">
      <h2>{{steps.find(s=>s.key===step)?.title}}</h2>
      <span class="tag trim">{{d.title||'未命名项目'}}</span>
    </header>
    <div v-if="pending" role="status" class="dd-note row spread">{{pending}}…<button v-if="isAi" class="link" @click="design('stop')">停止</button></div>
    <div v-if="issue" role="alert" class="dd-note danger"><button class="icon" style="float:right" @click="issue=''"><X/></button>{{issue}}</div>
    <div v-if="!shelf.root&&!pending" class="dd-note">未连接 Painting 设计库。可使用本地图片和简报，暂不能检索、交付和归档。<button class="link" @click="refresh">重试连接</button></div>
    <fieldset :disabled="!!pending">
    <div v-if="showModel" class="dd-model">
      <select v-model="d.model" aria-label="使用模型" @change="d.effort=''"><option value="">连接默认模型</option><option v-for="m in store.models" :key="m.id" :value="m.id">{{m.name}}</option></select>
      <select v-model="d.effort" aria-label="思考强度"><option value="">默认强度</option><option v-for="e in efforts" :key="e" :value="e">{{effortName(e)}}</option></select>
      <small v-if="!canModel">连接或模型不可用，可手动填写。</small>
    </div>
    <template v-if="step==='brief'">
      <p>先记下第一印象，再去参考库查原作和方法。</p>
      <div class="dd-pair">
        <label>项目名<input v-model="d.title" maxlength="65" :readonly="!!d.project" placeholder="例如，月亮书店开幕"></label>
        <label>作品类型<select v-model="d.kind" @change="kind"><option value="graphic">平面设计</option><option value="other">独立绘画、插画或其他</option></select></label>
      </div>
      <label>实际用途<input v-model="d.purpose" maxlength="250" placeholder="受众、场景与用途。独立首判仅会看到这段文字和成图。"></label>
      <label>创作简报<textarea v-model="d.brief" rows="5" maxlength="2500" placeholder="题材、传播重点、画面想法与交付规格"></textarea></label>
      <label>必须保留的文字与限制<textarea v-model="d.required" rows="3" maxlength="1200" placeholder="原文、画幅、品牌要求、可修改范围"></textarea></label>
      <label class="row"><input type="checkbox" v-model="d.direct">已指定方向、直接执行或仅作局部调整</label>
      <div class="row"><button class="outline" @click="go('research')">查阅参考</button><button class="primary" @click="go('ideas')">{{d.direct?'填写指定方向':'比较方向'}}<ArrowRight :size="14"/></button></div>
    </template>
    <template v-else-if="step==='research'">
      <form class="row" @submit.prevent="search">
        <select v-model="d.mode" aria-label="检索方式"><option value="海报">海报联查</option><option value="搜索">资产搜索</option><option value="参考">风格参考</option></select>
        <input class="grow" v-model="d.query" placeholder="用途、主题或手法，如 书店 负空间" maxlength="160">
        <button class="primary" :disabled="!shelf.root||!d.query.trim()"><Search :size="15"/>检索</button>
      </form>
      <small>本机只读检索。查看出处和使用限制，选入简报不代表获得商用许可。</small>
      <div class="dd-wrap"><button v-for="(item,i) in d.selected" :key="item.id+i" class="chip" :title="item.title" @click="d.selected.splice(i,1)">{{item.id}}<X :size="12"/></button></div>
      <div class="dd-results" v-if="hits.length">
        <div class="dd-list scroll">
          <button v-for="x in hits" :key="x.key" :class="{active:x.key===asset?.key}" @click="refAction(x,'preview')">
            <small>{{x.group}} · {{x.id}}</small><strong class="limit-lines">{{x.title}}</strong>
          </button>
        </div>
        <article class="scroll">
          <template v-if="asset">
            <img v-if="preview" :src="preview" alt="资产预览">
            <p>{{asset.detail}}</p><small>{{asset.author||'作者待核实'}} · {{asset.rights}}</small>
            <div class="dd-source">{{asset.source||'未提供出处'}}</div>
            <div class="dd-wrap">
              <button class="outline" v-if="asset.target" @click="refAction(asset,'locate')">定位原档</button>
              <button class="outline" v-if="asset.source?.startsWith('https://')" @click="refAction(asset,'original')">访问原作</button>
              <button class="primary" @click="choose(asset)">{{d.selected.some(x=>x.id===asset?.id&&x.title===asset.title)?'移出简报':'选入简报'}}</button>
              <button class="outline" v-if="asset.picture" @click="refAction(asset,'use')">引用图片创作</button>
            </div>
          </template>
          <small v-else>选择一项查看原图、出处与使用限制。</small>
        </article>
      </div>
      <label>取舍与观察<textarea v-model="d.notes" placeholder="记录采用或放弃的手法及理由，亦可注明已查的公开原作、作者与链接" rows="3"></textarea></label>
      <button class="primary" @click="go('ideas')">进入选案<ArrowRight :size="14"/></button>
    </template>
    <template v-else-if="step==='ideas'">
      <label class="row"><input type="checkbox" v-model="d.direct">已指定方向，直接制作</label>
      <label v-if="d.direct">指定方向<textarea v-model="d.fixed" rows="6" placeholder="保留什么、只改什么、如何制作"></textarea></label>
      <template v-else>
        <p>比较两种真正不同的画面体验。可自行填写，也可让 Codex 根据简报和已选参考的文字提出两案。</p>
        <button class="outline" :disabled="!canModel||!d.purpose||!d.brief" @click="ideas"><Sparkles :size="15"/>{{d.a||d.b?'重新构思并替换两案':'让 Codex 构思两案'}}</button>
        <div class="dd-pair">
          <label v-for="k in (['a','b'] as const)" :key="k" :class="['dd-plan',{picked:d.pick===k.toUpperCase()}]">
            <b>方案 {{k.toUpperCase()}}</b>
            <textarea rows="7" v-model="d[k]" placeholder="画面、标题、风格、理由与风险" @input="d.pick=''"></textarea>
            <button :disabled="!d[k].trim()" class="outline" @click.prevent="d.pick=k.toUpperCase()"><Check v-if="d.pick===k.toUpperCase()" :size="14"/>{{d.pick===k.toUpperCase()?'已选定':'选定此案'}}</button>
          </label>
        </div>
        <label>独立推荐与依据<textarea v-model="d.recommend" rows="2" placeholder="适合哪种场景，需承担什么风险"></textarea></label>
      </template>
      <button class="primary" :disabled="!direction.trim()" @click="create()">带入画室创作<ArrowRight :size="15"/></button>
      <button class="outline" :disabled="!direction.trim()" @click="create(true)">带入分层画室 · 画师接力</button>
      <small>带入方向、要求与所选参考的标题。图片请另行引用并勾选，确认后才开始绘制。</small>
    </template>
    <template v-else>
      <div class="dd-wrap">
        <button class="outline" @click="pick()"><FolderOpen :size="15"/>选择实际成图</button>
        <button v-if="output" class="outline" @click="pick(true)">使用画布作品 · {{output.label}}</button>
        <select v-if="d.prior.length" aria-label="切换审稿版本" value="" @change="e=>{const el=e.target as HTMLSelectElement;const a=d.prior[Number(el.value)]?.file;el.value='';if(a)run('查看版本',()=>changeArt(a,true))}">
          <option value="" disabled>过往审稿版本</option><option v-for="(old,i) in d.prior" :key="i" :value="i">{{old.version||old.file?.name}} · {{old.opinions.length}} 条评审</option>
        </select>
      </div>
      <template v-if="file">
        <b v-if="d.art.version">{{d.art.version}}</b>
        <button class="link dd-path" @click="locate(file.path)">{{file.path}}</button>
        <div class="dd-wrap">
          <small v-if="image">{{image.width}} × {{image.height}} · {{image.format}} · {{(image.bytes/1024/1024).toFixed(2)}} MB</small>
          <button v-for="mode in (['fit','actual','phone'] as const)" :key="mode" :class="['chip',{active:view===mode}]" @click="view=mode">{{({fit:'全图',actual:'100% 原尺寸',phone:'手机缩图'})[mode]}}</button>
        </div>
        <div v-if="image" :class="['dd-preview','scroll',view]"><img :src="image.url" :alt="file.name"></div>
        <template v-if="step==='review'">
          <label>用途<input v-model="d.purpose" maxlength="250" placeholder="首判只发送用途和成图，不要填写答案或偏好。"></label>
          <div class="dd-note">{{first?'首条记录已保留。复评可对照简报、选择及反馈。':'先看成图和用途。Codex 独立首判使用新的临时会话。手写评审按实际知情程度标注。'}}</div>
          <article class="dd-record" v-for="x in d.art.opinions" :key="x.at"><b>{{x.kind}} · {{new Date(x.at).toLocaleString()}}</b><small>{{x.purpose}}</small><MessageBody :text="x.text"/></article>
          <label v-if="first">修改意见与反馈<textarea v-model="d.feedback" rows="2"></textarea></label>
          <button class="primary" @click="review" :disabled="!image||!canModel||activeModel?.images===false||!d.purpose"><Sparkles :size="14"/>{{first?'请 Codex 知情复评':'请 Codex 独立首判'}}</button>
          <small v-if="activeModel?.images===false">当前模型不支持图像，请选择其他模型。</small>
          <textarea rows="3" v-model="manual" placeholder="手动记录第一印象、画面依据、疑点和下一版建议"></textarea>
          <div class="dd-wrap"><select v-model="manualKind"><option>主创自评</option><option>知情复核</option></select><button class="outline" :disabled="!manual.trim()" @click="addManual">记下判断</button><button class="link" @click="go('deliver')">去核对成果<ArrowRight :size="14"/></button></div>
        </template>
        <template v-else>
          <h3>本版验收</h3>
          <div class="dd-wrap"><label v-for="x in checkLabels" :key="x" class="row"><input type="checkbox" :value="x" v-model="d.art.checks">{{x}}</label></div>
          <div class="dd-pair">
            <label>项目名称<input v-model="d.title" :readonly="!!d.project" maxlength="65"></label>
            <label>作品类型<select v-model="d.kind" @change="kind"><option value="graphic">平面设计</option><option value="other">独立绘画、插画或其他</option></select></label>
          </div>
          <template v-if="graphic">
            <label class="row"><input type="checkbox" v-model="d.art.final">确认本版为平面设计终稿</label>
            <button class="primary" :disabled="!shelf.root||!canSubmit" @click="commit('deliver')">送入交付中心并检查</button>
          </template>
          <div v-else class="dd-note">独立作品直接使用上方原件链接，不送入平面交付中心。</div>
          <article v-if="receipt" class="dd-record">
            <button class="link dd-path" @click="locate(receipt.path)">定位实际交付件 · {{receipt.path}}</button>
            <p>{{receipt.report}}</p>
            <button class="outline" @click="run('查看成品',()=>changeArt(receipt!.item))">打开中心成图复验</button>
          </article>
          <div class="dd-note">
            <h3>项目归档</h3>
            <p>需要时单独授权。更新主档、原件链接和资产索引。平面项目同时按固定模板复盘，保留原有判断。</p>
            <label>原项目<select v-model="d.project" @change="project"><option value="">新建项目档案</option><option v-for="m in shelf.projects" :key="m.id" :value="m.id">{{m.id}} · {{m.title}}</option></select></label>
            <label>作品分类<select v-model="d.category" :disabled="!!d.project"><option v-for="x in shelf.categories" :key="x">{{x}}</option></select></label>
            <button class="outline" :disabled="!shelf.root||!d.title||!d.category||!image" @click="commit('archive')">{{d.project?'续存':'新建'}}主档并核验</button>
            <article v-if="d.archive"><button class="link dd-path" @click="locate(d.archive.path)">{{d.archive.path}}</button><p>{{d.archive.report}}</p></article>
          </div>
        </template>
      </template>
      <small v-else>请使用画室已完成的作品，或从本机选择 PNG、JPEG、WebP 原件。</small>
    </template>
    </fieldset>
  </main>
</section>
</template>
