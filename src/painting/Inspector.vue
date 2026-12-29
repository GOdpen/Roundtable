<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { Copy, Download, FolderOpen, Images, MessageSquarePlus, NotebookPen, Send, Unlink } from 'lucide-vue-next'
import { bridge, type Attachment, type InkJob, type InkRegion } from '../bridge'
import { store } from '../store'
import {pane,externalDrafts as drafts} from './room'
import { attempt, notify } from '../components/ui'
import { active, engines, localTrack, mediumLabel, originLabel, phaseLabel, statusLabel, useInkJobs } from './jobs'
import { annotations, record, validRegion, type Annotation } from './annotations'
import {titles} from '../core/interaction'
import VisionPanel from './VisionPanel.vue'
const strict=ref(false)
const ink = useInkJobs()
const props = defineProps<{ job: InkJob; region?: InkRegion }>()
const emit = defineEmits<{ clear: []; reference: [attachment: Attachment] }>()
const pinned = computed(() => ink.ownerOf(props.job.id))
const roomId = ref('')
const room = computed(() => store.rooms.find(r => r.id === roomId.value&&!r.archived&&!r.blank))
const pinnedMode=computed(()=>ink.modeOf(props.job.id))
const here=computed(()=>!!pinned.value&&roomId.value===pinned.value&&room.value?.interaction===pinnedMode.value)
watch(() => props.job.id, () => { roomId.value = pinned.value || store.currentId }, { immediate: true })
const waiting = computed(() => ink.working.has(props.job.id))

const note = computed({
  get: () => drafts.get(props.job.id) || '',
  set: value => drafts.set(props.job.id, value),
})
const actual = computed(() => props.job.mode === 'live' && active(props.job))
const writable = computed(() => !props.job.external || props.job.authorized)
const fixed = computed(() => localTrack(props.job))
const history = ref<Annotation[]>([])
watch(() => props.job.id, () => {
  history.value = []
  if (fixed.value) {
    try { history.value = annotations(props.job) }
    catch { notify('无法读回本机备注，原记录已保留。', true) }
  }
}, { immediate: true })
const notes = computed(() => {
  const old = props.job.revision
  return fixed.value && old ? [...history.value,old] : history.value
})
const ready = computed(() => props.job.status === 'completed' && props.job.mode === 'live')
const family = computed(() => {
  const ids = new Set([props.job.id])
  for (let i=0; i<ink.jobs.length; i++) {
    const n = ids.size
    for (const j of ink.jobs) if (j.parentId && (ids.has(j.parentId) || ids.has(j.id))) {
      ids.add(j.id); ids.add(j.parentId)
    }
    if (n===ids.size) break
  }
  return ink.jobs.filter(j => ids.has(j.id) && j.mode !== 'replay')
})
function regionName(r: InkRegion) {
  return [r.x, r.y, r.w, r.h].map(n => (n*100).toFixed(1)+'%').join(' · ')
}
async function copy(item: Annotation) {
  const lines = [props.job.name + ' · v' + props.job.version + ' · 第 ' + item.count + (props.job.engine==='poster'?' 步':' 笔')]
  if (item.region) lines.push('选区（左、上、宽、高） ' + regionName(item.region))
  lines.push(item.note)
  await bridge.copyText('remark', lines.join('\n'))
  notify('备注已复制，可用于重新规划。')
}
function receipt(job: InkJob) {
  if(statusLabel(job)==='已有新版')return '已有新版'
  if (job.revision?.received) return '画师已接收'
  if (job.legacy) return '旧稿保留意见'
  if (job.external) return '等待原画师领取'
  return job.canResume ? '待确认续画新版' : '尚未确认接收'
}
async function revise() {
  const id = props.job.id, text = note.value.trim()
  if (!text) return
  if (!validRegion(props.region)) return notify('选区无效，请重新框选。', true)
  if (fixed.value) {
    try { history.value = record(props.job, text, props.region) }
    catch { return notify('备注保存失败，请检查本机存储。原稿已保留。', true) }
    drafts.delete(id)
    emit('clear')
    return notify('已记录，固定轨迹需重新规划。')
  }
  if (!actual.value || !writable.value || !props.job.canRevise) return
  const result = await ink.control(id, 'revise', { note: text, region: props.region,strictRegion:!!props.region&&strict.value&&!props.job.external })
  if (!result || result.id !== id || !result.revision || result.revision.note !== text) {
    if (result) notify('未确认画师收到本次意见，已保留草稿。', true)
    return
  }
  if (drafts.get(id)?.trim() === text) drafts.delete(id)
  if (props.job.id === id) emit('clear')
  notify(receipt(result))
}
async function exportImage() {
  const saved = await bridge.inkExport(props.job.id)
  if (saved) notify('已保存图片。')
}
function bind() {
  if(!room.value)return
  if (here.value) ink.pin(pinned.value,'',pinnedMode.value)
  else ink.pin(roomId.value,props.job.id)
  ink.room = pinned.value
}
</script>

<template>
  <section class="info">
    <div class="row spread">
      <h3>创作详情</h3>
      <span class="tag">{{originLabel(job)}}</span>
    </div>
    <dl>
      <dt>{{fixed || job.mode==='replay' || job.engine==='sunburst'?'工具':'画师'}}</dt><dd>{{job.artist || engines[job.engine]}}</dd>
      <dt>画材</dt><dd>{{mediumLabel(job)}}</dd>
      <template v-if="job.width && job.height"><dt>画幅</dt><dd>{{job.width}} × {{job.height}}</dd></template>
      <dt>状态</dt><dd>{{statusLabel(job)}} · v{{job.version}}</dd>
      <dt>阶段</dt><dd>{{phaseLabel(job) || '等待反馈'}}</dd>
    </dl>
    <VisionPanel v-if="job.engine==='dragon'&&job.mode==='live'" :job="job"/>
    <p v-if="job.error" class="danger">{{job.error}}</p>
    <template v-if="actual && !writable && !job.legacy">
      <button class="outline full" :disabled="waiting" @click="ink.control(job.id,'authorize')">参与修改</button>
      <small>外部画师仍在独立工作。参与后才能对该作业提出意见或操作绘制。</small>
    </template>
    <template v-else-if="fixed || (actual && job.canRevise)">
      <h4>{{fixed?'保留改稿备注':'交给原画师'}}</h4>
      <small v-if="fixed">备注仅保存在这台电脑，不会暂停绘制或改变原轨迹。</small>
      <small v-else>{{job.external?'提交后停在绘制边界，等待原画师在原会话领取。':'提交后保留当前手稿，再确认续画才会调用 Codex。'}}</small>
      <small v-if="region">选区 · 左、上、宽、高<br>{{regionName(region)}}</small>
      <label class="row" v-if="region&&!fixed&&!job.external&&job.source==='codex'"><input type="checkbox" v-model="strict">严格裁切，选区外不落笔</label>
      <small v-if="region&&!strict&&!fixed">选区仅作提示，画师仍可修改其他区域。</small>
      <textarea v-model="note" rows="4" maxlength="800" placeholder="拖动框选局部，或直接写整幅修改意见"/>
      <button class="primary full" :disabled="!note.trim() || waiting || (!fixed && !!(job.revision && !job.revision.received))" @click="revise">
        <component :is="fixed ? NotebookPen : Send" :size="15"/>{{fixed?'保存备注':region?'提交区域改稿':'提交修改意见'}}
      </button>
    </template>
    <small v-else-if="actual && !job.canRevise && job.engine!=='sunburst'">该阶段不接收改稿。固定轨迹需重新规划，原版本会保留。</small>
    <div v-for="(item,n) in notes" :key="item.at+'-'+n" class="revision">
      <b>v{{job.version}} · 第 {{item.count}} {{job.engine==='poster'?'步':'笔'}}</b>
      <p>{{item.note}}</p>
      <small v-if="item.region">选区 · {{regionName(item.region)}}<br></small>
      <small>已记录，固定轨迹需重新规划。</small>
      <button class="link" data-copy-text="remark" @click="attempt(()=>copy(item))"><Copy :size="13"/>复制备注</button>
    </div>
    <div v-if="job.revision && !fixed" class="revision">
      <b>v{{job.version}} · 第 {{job.revision.count}} 笔 · {{receipt(job)}}</b>
      <p>{{job.revision.note}}</p>
      <small v-if="job.revision.region">{{regionName(job.revision.region)}} · {{job.revision.strictRegion?'严格裁切':'提示选区'}}</small>
    </div>
    <template v-if="family.length>1">
      <h4>版本记录</h4>
      <button v-for="other in family" :key="other.id" class="row version" :class="{selected:other.id===job.id}" @click="ink.openJob(other.id)">
        v{{other.version}} <span class="grow trim">{{other.name}}</span><small>{{statusLabel(other)}}</small>
      </button>
    </template>
    <template v-if="job.mode==='live'">
      <h4>会话小画布</h4>
      <small v-if="pinned">已停靠 · {{store.rooms.find(r=>r.id===pinned)?.name}} / {{titles[pinnedMode]}}
        <button v-if="!here" class="link" @click="ink.pin(pinned,'',pinnedMode);ink.room=''">解除停靠</button></small>
      <select v-model="roomId" aria-label="关联会话"><option value="">选择会话</option>
        <option v-for="r in store.rooms.filter(r=>!r.archived&&!r.blank)" :key="r.id" :value="r.id">{{r.name}} · {{titles[r.interaction]}}</option>
      </select>
      <button class="outline full" :disabled="!room" @click="bind">
        <Unlink v-if="here" :size="15"/>
        {{here?'解除停靠':ink.jobForRoom(roomId)?'替换会话画布':'停靠到会话'}}
      </button>
      <button v-if="ready" class="outline full" @click="pane='return'"><MessageSquarePlus :size="15"/>加入会话草稿</button>
    </template>
    <small v-if="job.external">外部任务 · {{job.id}}{{job.status==='interrupted'?' · 原会话已结束或失去连接':''}}</small>
    <h4>原件与输出</h4>
    <small v-for="path in [...new Set([job.source,job.project,job.output,job.poster].filter(p=>p&&p!=='codex'))]" :key="path" class="path" :title="path">{{path}}</small>
    <div v-if="job.engine!=='sunburst'||ready" class="row buttons">
      <button class="outline" @click="attempt(()=>bridge.inkReveal(job.id))"><FolderOpen :size="15"/>位置</button>
      <button class="outline" @click="attempt(exportImage)"><Download :size="15"/>{{ready?'导出':'存预览'}}</button>
    </div>
    <button v-if="ready" class="link" @click="attempt(async()=>emit('reference',await bridge.inkAttachment(job.id)))"><Images :size="16"/>作为下一幅的参考</button>
  </section>
</template>

<style scoped>
.info{display:flex;flex-direction:column;gap:10px;color:var(--text);font-size:13px}
.info h4{border-top:1px solid var(--line);padding-top:13px;margin-top:3px}
dl{display:grid;grid-template-columns:42px 1fr;gap:8px;margin:0;font-size:13px}
dt{color:var(--muted)}
dd{margin:0}
p,dd,.path{overflow-wrap:anywhere}
.path{user-select:text}
.buttons{flex-wrap:wrap}
.buttons button{flex:1;padding-inline:8px}
.revision{font-size:12px;background:var(--light);border-radius:10px;padding:11px;line-height:1.65}
.revision p{white-space:pre-wrap;user-select:text}
.revision .link{margin-top:6px}
.version{padding:6px;border-radius:7px}
.version:hover{background:var(--light)}
</style>
