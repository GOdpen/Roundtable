import { computed, onActivated, onDeactivated, onMounted, onUnmounted, reactive, ref, shallowReactive, watch } from 'vue'
import { bridge, type InkJob, type InkStart, type InkControl, type InkPayload } from '../bridge'
import { store } from '../store'
import type { InteractionMode } from '../types'
import { notify } from '../components/ui'

export const engines = { oil: 'OilInk', dragon: '龙墨', poster: 'PosterInk', sunburst: 'Sunburst' }
export const media: Record<string, string> = {
  oil: '油画', ink: '水墨', watercolor: '水彩', pastel: '粉彩', charcoal: '炭笔',
  hatching: '排线', pointillism: '点彩', woodcut: '木刻',
}
export const stages: Record<InkJob['status'], string> = {
  starting: '准备中', running: '进行中', paused: '已暂停', completed: '已完成', failed: '失败',
  cancelled: '已取消', interrupted: '已中断', revision: '改稿中',
}
export const active = (job: InkJob) => ['starting', 'running', 'paused'].includes(job.status)
export const localTrack = (job: InkJob) => (!job.external || job.legacy === true) && job.mode === 'live' && job.engine !== 'sunburst' && job.source !== 'codex'
export const originLabel = (job: InkJob) => job.legacy ? '旧作 · 仅观看' : job.external ?
  (job.authorized ? '外部 · 已参与' : '外部 · 仅观看') : job.mode === 'replay' ? '回放' : '本机作业'
export const mediumLabel = (job: InkJob) => {
  if (job.engine === 'dragon') return media[job.vision?.medium||job.medium]||'龙墨笔迹'
  if (job.engine === 'poster') return '题字与底图合成'
  if (job.engine === 'sunburst') return 'GPT Image'
  return media[job.medium] || '油画'
}
export const statusLabel = (job: InkJob) => {
  if (job.status !== 'revision') return stages[job.status]
  if (localTrack(job)) return '仅本地备注'
  if ([...records.values()].some(j=>j.parentId===job.id&&j.mode==='live'&&j.count>0))return '已有新版'
  if (job.revision?.received) return '已接收'
  if (job.legacy) return '已保留'
  return job.external ? '待领取' : '待续画'
}
export const phaseLabel = (job: InkJob) => job.status === 'revision' && localTrack(job)
  ? '固定轨迹需重新规划' : job.phase
export const subtitle = (job: InkJob) => {
  if (job.engine === 'sunburst') return '服务出图'
  if (job.mode === 'replay') return '工程回放'
  if (job.engine === 'oil') return '规划轨迹 · 实际着色'
  if (job.engine === 'poster') return '题字与合成'
  return localTrack(job) ? '龙墨 · 固定笔迹' : '龙墨实况'
}
export const progress = (job: InkJob) => job.total > 0
  ? Math.min(100, Math.floor(job.count / job.total * 100)) + '%' : ''
export const readable = (err: unknown) => String(err instanceof Error ? err.message : err)
  .replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, '')

// One metadata record per job, a single frame for the visible canvas. No
// pixels enter localStorage, conversation snapshots or per-frame history.
const records = shallowReactive(new Map<string, InkJob>())
const jobs = computed(() => [...records.values()].sort((a, b) => b.createdAt - a.createdAt))
export const frameRevision=ref<number>()
const frame = ref(''), watched = ref(''), failed = ref(''), frameError = ref('')
const workshop=ref(false), entrance=ref(0),fromMessage=ref<{id:string;version:number}>()
const selectedId = ref(''), room = ref(''), creating = ref(true), design = ref(false)
const selected = computed(() => records.get(selectedId.value))
const working = reactive(new Set<string>())
const links = reactive(new Map<string, string>())
const key = 'rt.ink.pins'
try {
  for (const pair of JSON.parse(localStorage.getItem(key) || '[]')) {
    if (Array.isArray(pair) && pair.length === 2 && pair.every(x => typeof x === 'string')) links.set(pair[0], pair[1])
  }
} catch {}
const modeIn=(roomId:string)=>store.rooms.find(r=>r.id===roomId)?.interaction||'work'
const slot=(roomId:string,mode:InteractionMode)=>mode==='work'?roomId:roomId+'/'+mode
function pin(roomId: string, id: string, mode:InteractionMode=modeIn(roomId)) {
  if (!roomId || (id && !store.rooms.some(r=>r.id===roomId&&!r.blank&&!r.archived))) return
  const address=slot(roomId,mode)
  if (id) {
    // Never silently mirror a different room's job.
    for (const [owner, before] of links) if (before === id) links.delete(owner)
    links.set(address, id)
  } else links.delete(address)
  try { localStorage.setItem(key, JSON.stringify([...links])) }
  catch { notify('本次关联有效，但未能保存至下次启动。', true) }
}
function detachRoom(roomId:string){
  for(const mode of ['work','chat','rp'] as const)if(links.has(slot(roomId,mode)))pin(roomId,'',mode)
  if(room.value===roomId)room.value=''
}
function jobForRoom(roomId:string,mode:InteractionMode=modeIn(roomId)){
  if(!roomId||!store.rooms.some(r=>r.id===roomId&&!r.blank))return
  const id=links.get(slot(roomId,mode))
  return id?records.get(id):undefined
}
const binding=(id:string)=>[...links].find(([, value])=>value===id)?.[0]?.split('/')
const ownerOf=(id:string)=>binding(id)?.[0]||''
const modeOf=(id:string)=>(binding(id)?.[1]||'work') as InteractionMode
function openJob(id: string) {
  if (!id) return
  fromMessage.value=undefined
  entrance.value++
  workshop.value=false
  selectedId.value = id
  room.value = ownerOf(id)
  creating.value = false
  design.value = false
}
function create(roomId = '', source?:{id:string;version:number}) {
  fromMessage.value=source
  entrance.value++
  selectedId.value=''
  workshop.value=false
  room.value = roomId
  creating.value = true
  design.value = false
}
function openRoomJob(roomId: string) {
  const current=jobForRoom(roomId)
  if(current)openJob(current.id)
  else create(roomId)
}
function receive(item: InkJob, image?: string) {
  if (!item?.id) return
  const { url, ...job } = item
  const last = records.get(item.id)
  if (last && last.updatedAt > job.updatedAt && last.seq >= job.seq) return
  records.set(job.id, job)
  const data = image || url
  if (data && job.id === watched.value && /^data:image\/(?:png|jpe?g|webp);base64,/.test(data)) {
    frameRevision.value=job.documentRevision
    frame.value = data
    frameError.value = ''
  }
}
let subscribed = false, pending: Promise<void> | undefined
async function refresh() {
  try {
    if (!subscribed) {
      bridge.onInkEvent(event => receive(event.job, event.url))
      subscribed = true
    }
    for (const job of await bridge.inkList()) receive(job)
    failed.value = await bridge.inkSupport() ? '' : '本机未加载 InkLab。仍可使用 GPT Image。'
  } catch (err) { failed.value = '绘制服务暂不可用。' + readable(err) }
}
function init() { return pending ??= refresh() }

// A smaller dock can be hidden by navigation or KeepAlive. Only the front
// surface requests previews. Unsubscribing has no effect on the painter.
const surfaces = new Map<symbol, string>()
let epoch = 0
async function subscribe(force = false) {
  const id = [...surfaces.values()].filter(Boolean).at(-1) || ''
  if (watched.value === id && !force) return
  const token = ++epoch
  if (watched.value !== id) frame.value = ''
  watched.value = id
  frameError.value = ''
  try {
    const result = await bridge.inkWatch(id || null)
    if (token === epoch && result) receive(result)
  } catch (err) { if (token === epoch) frameError.value = readable(err) }
}
export function useInkSurface(id: () => string) {
  const identity = Symbol('canvas')
  let visible = false
  function attach() {
    visible = true
    void init()
    surfaces.set(identity, id())
    void subscribe()
  }
  function detach() {
    visible = false
    surfaces.delete(identity)
    void subscribe()
  }
  onMounted(attach)
  onActivated(attach)
  onUnmounted(detach)
  onDeactivated(detach)
  watch(id, () => { if (visible) attach() })
  return computed(() => id() && watched.value === id() ? frame.value : '')
}
async function transact(key: string, fn: () => Promise<InkJob>, bind?: string, mode?:InteractionMode) {
  if (working.has(key)) return
  working.add(key)
  try {
    const result = await fn()
    receive(result)
    if (bind !== undefined) {
      if (bind&&store.rooms.some(r=>r.id===bind)) pin(bind, result.id,mode)
      openJob(result.id)
    }
    return result
  } catch (err) { notify(readable(err), true) }
  finally { working.delete(key) }
}
function start(input:InkStart, roomId:string){
  const owner=store.rooms.find(r=>r.id===roomId&&!r.archived&&!r.blank)
  if(roomId&&!owner){notify('原会话已移除，请重新选择。',true);return}
  const request:InkStart={...input,roomId:owner?.id,interaction:owner?.interaction||'work'}
  return transact('new',()=>bridge.inkStart(request),roomId,request.interaction)
}
function continuePainting(jobId:string,settings:{model?:string;effort?:string;strokesOnly?:boolean}){
  return transact(jobId,()=>bridge.inkStudio('resume',{jobId,...settings}),ownerOf(jobId),modeOf(jobId))
}
const control = (id: string, action: InkControl, payload?: InkPayload) =>
  transact(id, () => bridge.inkControl(id, action, payload))
async function seek(id: string, count: number) {
  const result = await bridge.inkSeek(id, count)
  if (watched.value === id) receive(result)
  return result
}
const replay = (id: string) => transact(id, () => bridge.inkReplay(id), '')
const resume = (id: string) => transact(id, () => bridge.inkResume(id), ownerOf(id),modeOf(id))
const fork = (id: string, count: number) => transact(id, () => bridge.inkFork(id, count), ownerOf(id),modeOf(id))
const activeCount = computed(() => jobs.value.filter(active).length)
function otherCount(roomId: string) {
  const mine = jobForRoom(roomId)
  return activeCount.value - (mine && active(mine) ? 1 : 0)
}
const service = reactive({
  jobs, selected, selectedId, room, creating, design, working, receive, entrance,fromMessage, activeCount, failed, frameError,
  workshop,continuePainting,init, refresh, pin, detachRoom,jobForRoom, ownerOf,modeOf, openJob, openRoomJob, create, otherCount, start,
  control, seek, replay, resume, fork, reconnect: () => subscribe(true),
})
export function useInkJobs() { return service }
