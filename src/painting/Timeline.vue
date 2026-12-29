<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Pause, Play, History, SkipForward, Square, GitFork } from 'lucide-vue-next'
import type { InkJob } from '../bridge'
import {store} from '../store'
import { attempt } from '../components/ui'
import { useInkJobs, active, progress, phaseLabel } from './jobs'

const props = defineProps<{ job: InkJob; frozen: boolean; image: boolean }>()
const emit = defineEmits<{ freeze: [] }>()
const ink = useInkJobs()
const play = computed(() => props.job.mode === 'replay')
const original = computed(() => ink.jobs.find(j => j.id === props.job.parentId))
const seeking = ref(false), target = ref<number>(), cancelling = ref(false)
const working = computed(() => ink.working.has(props.job.id) || seeking.value)
const control = computed(() => props.job.canControl && !working.value)
const originalArt = computed(() => !props.job.external && props.job.mode==='live' && props.job.source==='codex')
const missingArtist=computed(()=>props.job.stages?.some(s=>s.artistId&&!store.people.some(p=>p.id===s.artistId)))
const interrupted = computed(() => props.job.source==='codex' && ['failed','interrupted','cancelled'].includes(props.job.status))
watch(() => props.job.id, () => { cancelling.value = false; target.value = undefined })
async function jump() {
  if (target.value === undefined || !props.job.canSeek || seeking.value) return
  const id = props.job.id
  seeking.value = true
  try { await ink.seek(id, target.value) }
  finally { seeking.value = false; if (props.job.id === id) target.value = undefined }
}
function speed(event: Event) {
  const select = event.target as HTMLSelectElement
  const value = Number(select.value)
  select.value = String(props.job.speed || 1)
  void ink.control(props.job.id,'speed',{speed:value})
}
</script>

<template>
  <footer class="ink-timeline">
    <div class="row totals">
      <strong v-if="job.engine==='sunburst'">服务出图</strong>
      <template v-else>
        <strong>{{target??job.count}}{{job.total>0?' / '+job.total:''}} {{job.engine==='poster'?'步':'笔'}}</strong>
        <input v-if="play && job.total>0" type="range" aria-label="定位回放笔数" min="0" :max="job.total" :value="target??job.count"
            :disabled="!job.canSeek || !control" @input="target=Number(($event.target as HTMLInputElement).value)" @change="attempt(jump)">
        <div v-else-if="job.total>0" class="track grow"><div :style="{width:progress(job)}"/></div>
        <small v-else-if="active(job)">总笔数待定</small>
        <b v-if="job.total>0">{{progress(job)}}</b>
      </template>
      <span v-if="!job.total" class="grow"></span>
      <small class="trim" :title="phaseLabel(job)">{{phaseLabel(job)}}</small>
    </div>
    <div class="buttons row">
      <button v-if="!play && image && (active(job)||frozen)" class="outline" @click="emit('freeze')">
        <component :is="frozen?SkipForward:Pause" :size="14"/>{{frozen?'返回最新画面':'暂停观看'}}
      </button>
      <button v-if="play && original" class="outline" @click="ink.openJob(original.id)"><SkipForward :size="14"/>返回{{active(original)?'实况':'原稿'}}</button>
      <button v-if="!play && job.canReplay" class="outline" :disabled="working" @click="ink.replay(job.id)"><History :size="14"/>回放工程</button>
      <select v-if="play" title="回放速度" :value="job.speed||1" :disabled="!control" @change="speed">
        <option v-for="n in [.5,1,2,4]" :key="n" :value="n">{{n}}×</option>
      </select>
      <button v-if="play && job.project && job.count>0" class="outline" :disabled="working" title="使用已回放笔迹，新版按龙墨笔迹绘制" @click="ink.fork(job.id,job.count)"><GitFork :size="14"/>从此处开新版</button>
      <button v-if="job.canResume && !job.external" class="primary" :disabled="working||missingArtist" @click="ink.resume(job.id)"><GitFork :size="14"/>{{originalArt?(job.status==='revision'?'按意见续画新版':'从手稿续画新版'):'从检查点续画'}}</button>
      <template v-if="job.canControl">
        <button v-if="job.engine!=='sunburst'" class="outline" :disabled="!control" @click="ink.control(job.id,job.status==='paused'?'resume':'pause')">
          <component :is="job.status==='paused'?Play:Pause" :size="14"/>{{job.status==='paused'?'继续':'暂停'}}{{play?'回放':'绘制'}}
        </button>
        <button v-if="!cancelling" class="icon" :title="play?'结束回放':'取消绘制'" :disabled="!control" @click="cancelling=true"><Square/></button>
        <template v-else>
          <button class="outline danger" :disabled="!control" @click="cancelling=false;ink.control(job.id,'cancel')">确认{{play?'结束回放':'取消绘制'}}</button>
          <button class="link" @click="cancelling=false">返回</button>
        </template>
      </template>
      <small v-if="working">等待确认…</small>
      <small v-else-if="frozen">已暂停观看，绘制继续</small>
      <small v-else-if="missingArtist&&job.canResume">原画师已移除。请在分层画室重新选择画师。</small>
      <small v-else-if="originalArt && job.canResume">确认后才会再次调用 Codex，当前手稿保留。</small>
      <small v-else-if="interrupted && job.canReplay && !job.canResume">未验证的旧手稿可回放，续画请重新选择工程。</small>
      <small v-else-if="job.engine!=='sunburst'&&!job.project&&!active(job)&&!job.canResume">暂无可用的笔迹工程或检查点</small>
    </div>
  </footer>
</template>

<style scoped>
.ink-timeline{padding:13px 17px 15px;border-top:1px solid var(--line);background:var(--white);max-height:34%;overflow:auto}
.totals{font-size:12px;color:var(--text);font-variant-numeric:tabular-nums}
.totals b{color:var(--accent)}
.totals small{max-width:42%}
.totals strong{white-space:nowrap}
.track{background:var(--soft);height:5px;border-radius:4px;min-width:42px;overflow:hidden}
.track div{height:5px;border-radius:4px;background:var(--accent)}
.buttons{flex-wrap:wrap;gap:6px}
.buttons:not(:empty){margin-top:11px}
input{flex:1;min-width:55px;margin:0;padding:0}
.buttons button,.buttons select{font-size:12px;padding:6px 9px}
.buttons .icon{padding:4px}
</style>
