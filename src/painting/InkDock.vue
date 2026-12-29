<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Brush, Maximize2, Pause, Play, X } from 'lucide-vue-next'
import { useInkJobs, useInkSurface, active, statusLabel, phaseLabel, originLabel, progress, subtitle } from './jobs'

const props = defineProps<{ roomId: string }>()
const emit = defineEmits<{ open: []; close: [] }>()
const ink = useInkJobs()
const job = computed(() => ink.jobForRoom(props.roomId))
const picture = useInkSurface(() => job.value?.id || '')
const frozen = ref('')
watch(() => job.value?.id, () => { frozen.value = '' })
function expand() {
  ink.openRoomJob(props.roomId)
  emit('open')
}
</script>

<template>
  <section class="ink-dock">
    <header class="row">
      <b class="grow limit-lines" :title="job?.name">{{job?.name || '尚未关联作品'}}</b>
      <button class="icon tiny" title="打开创作画室" @click="expand"><Maximize2/></button>
      <button class="icon tiny" title="收起画布，作业继续" @click="emit('close')"><X/></button>
    </header>
    <template v-if="job">
      <button class="surface" title="放大同一作业" @click="expand">
        <img v-if="frozen || picture" :src="frozen || picture" alt="当前作业画布">
        <span v-else>{{ink.frameError || job.error || phaseLabel(job) || '等待首帧'}}</span>
        <b>{{frozen ? '已暂停观看' : job.external ? originLabel(job) : subtitle(job)}}</b>
      </button>
      <div class="row">
        <small class="grow trim" :title="phaseLabel(job)">{{[job.stages?.[job.stageIndex??0]?.name,job.artist,'v'+job.version].filter(Boolean).join(' · ')}} · {{statusLabel(job)}} {{progress(job)}}</small>
        <button v-if="picture && (active(job) || frozen)" class="icon tiny" :title="frozen?'返回实时画面':'暂停观看，绘制继续'" @click="frozen=frozen?'':picture">
          <Play v-if="frozen"/><Pause v-else/>
        </button>
      </div>
    </template>
    <template v-else>
      <button class="surface vacant" @click="expand"><Brush :size="23"/><strong>关联创作画布</strong><small>在画室为当前会话新建或选择作业</small></button>
    </template>
    <small v-if="ink.otherCount(roomId)>0">另有 {{ink.otherCount(roomId)}} 项作业进行中</small>
  </section>
</template>

<style scoped>
.ink-dock{display:flex;flex-direction:column;gap:5px;padding:1px 2px 3px;min-width:0;font-size:13px;overflow:auto;max-height:100%}
.ink-dock header{color:var(--text);gap:5px}
.ink-dock header b{overflow-wrap:anywhere;line-height:1.4}
.surface{position:relative;display:grid;place-items:center;min-height:116px;aspect-ratio:4/3;width:100%;max-height:32vh;border-radius:10px;background:var(--soft);overflow:hidden;border:1px solid var(--line)}
.surface:hover{border-color:var(--accent)}
.surface img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
.surface span{padding:25px 12px 12px;overflow-wrap:anywhere;color:var(--muted)}
.surface b{position:absolute;top:8px;left:9px;border-radius:7px;padding:3px 7px;background:#161d35b5;color:#fff;font-size:11px;font-weight:500}
.vacant{gap:6px;align-content:center;color:var(--accent);text-align:center;padding:12px;aspect-ratio:auto;min-height:135px}
</style>
