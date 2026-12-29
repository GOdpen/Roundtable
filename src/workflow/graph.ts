import type { Node, Edge } from '@xyflow/vue'
import type { Attachment, ModelChoice, ResolvedChoice, Workflow } from '../types'
import { uid, emptyChoice } from '../core/entities'
import { mergeFiles } from '../core/references'
import { store } from '../store'

export const kinds = {
  start: '开始', member: '成员任务', parallel: '并行分发', merge: '汇总',
  condition: '条件分支', confirm: '人工确认', review: '评审返工', deliver: '文件交付', end: '结束',
} as const
export type Kind = keyof typeof kinds
export type Step = {
  kind: Kind
  title: string
  task: string
  personId: string
  unassigned?:boolean
  model: string
  effort: string
  write: boolean
  files: Attachment[]
  includeFiles?: boolean
  format?: 'json'|'md'|'txt'
  input: 'previous' | 'brief' | 'both'
  output: string
  returnTo: string
  limit: number
  keyword: string
  mockReject: boolean
  timeout: number
}
export type Stage = Node<Step, 'stage'>
export type Wire = Edge<{ route?: 'yes' | 'no' }>
export type Phase = 'pending' | 'active' | 'approval' | 'done' | 'skipped' | 'error' | 'uncertain' | 'stopped'
export interface Result {
  status: Phase
  text: string
  note: string
  runId?: string
  messageId?: string
  route?: 'yes' | 'no'
  gate?: 'write' | 'confirm' | 'review' | 'limit' | 'deliver'
  model?: string
  effort?: string
  attempts: number
}
export type State = 'running' | 'paused' | 'approval' | 'stopped' | 'failed' | 'completed'
export interface Trace {
  id: string
  roomId: string
  demo: boolean
  started: number
  ended?: number
  state: State
  signature: string
  results: Record<string, Result>
  history: {time: number; title: string; note: string; text?: string; messageId?: string}[]
  feedback: Record<string, string>
  returns: Record<string, number>
  plan?: Record<string, StepChoice>
}
interface StepChoice {
  choice: ResolvedChoice
  next: ResolvedChoice
  group?: ModelChoice
  person?: ModelChoice
  used?: boolean
}
export interface Recipe extends Workflow {
  nodes: Stage[]
  edges: Wire[]
  records: Trace[]
}
export const agent = (d: Step) => d.kind === 'member' || d.kind === 'review' || (d.kind === 'merge' && !!d.personId)
export function stage(kind: Kind, x: number, y: number, overrides: Partial<Step> = {}): Stage {
  return {
    id: uid(), type: 'stage', position: {x, y},
    data: {
      kind, title: kinds[kind], task: '', personId: '', write: false, files: [], ...emptyChoice(),
      input: 'both', output: '', format:'md', returnTo: '', limit: 2, keyword: '', mockReject: false, timeout: 0, ...overrides,
    },
  }
}
export function wire(source: string, target: string, route?: 'yes'|'no'): Wire {
  return {
    id: uid(), source, target, type: 'default', data: {route},
    label: route ? route === 'yes' ? '满足' : '不满足' : undefined,
    labelStyle: { fill: 'var(--text)', fontSize: 12 },
    labelBgStyle: { fill: 'var(--white)' },
    style: { stroke: 'var(--wf-wire)', strokeWidth: 2 },
  }
}
export function template(blank = false): Recipe {
  const members = store.members
  const who = (n: number) => members[n % members.length]?.id || ''
  const start = stage('start', 142, 0, {
    title: '项目简报', task: blank ? '' : '为周五营业到凌晨两点的独立书店做一张夜读海报。隔着马路能读清时间，保留安静和温暖的感觉。',
  })
  const a = stage('member', 0, 134, {title: '文案提案', personId: who(0), task: '写一句让人愿意推门的标题，并给出时间、地点的排版顺序。', output: '标题与信息层级'})
  const b = stage('member', 284, 134, {title: '视觉提案', personId: who(members.length > 2 ? 2 : 1), task: '给出海报主视觉、色彩和纸张方案，考虑夜间透光。', output: '构图与材质'})
  const merge = stage('merge', 142, 268, {title: '汇总两份提案', personId: who(1), task: '取两份提案各自的长处，整理成一份可执行的制作简报。', output: '制作简报'})
  const review = stage('review', 142, 402, {title: '独立评审', personId: who(3), task: '检查三秒可读性、施工难度和活动时间，给出是否可以交付的判断。', returnTo: merge.id})
  const end = stage('end', 142, blank ? 268 : 536, {title: '交付提案'})
  const nodes = blank ? [start, end] : [start,a,b,merge,review,end]
  const edges = blank ? [wire(start.id,end.id)] : [[start,a],[start,b],[a,merge],[b,merge],[merge,review],[review,end]].map(([x,y]) => wire(x.id,y.id))
  return {id: uid(), name: blank ? '新工作流' : '海报提案与评审', nodes, edges, records: []}
}
export const inputs = (flow: Recipe, id: string) => flow.edges.filter(e => e.target === id)
export const outputs = (flow: Recipe, id: string) => flow.edges.filter(e => e.source === id)
export function related(flow: Recipe, id: string, reverse = false) {
  const seen = new Set<string>()
  const queue = [id]
  while (queue.length) {
    const key = queue.shift()!
    if (seen.has(key)) continue
    seen.add(key)
    for (const edge of (reverse ? inputs : outputs)(flow,key)) queue.push(reverse ? edge.source : edge.target)
  }
  return seen
}
// The first eligible stage owns each one-shot selection. Retrying and reworking
// that stage use its workflow-level choice, never the previous one-shot value.
export function modelPlan(flow:Recipe,roomId=store.currentId) {
  const owner=store.rooms.find(room=>room.id===roomId)
  const r=owner&&store.scheduleFor(owner,'work')
  const result:Record<string,StepChoice>={}
  const visited=new Set<string>(), people=new Set<string>()
  let used=false
  while(visited.size<flow.nodes.length){
    const batch=flow.nodes.filter(n=>!visited.has(n.id)&&inputs(flow,n.id).every(e=>visited.has(e.source)))
    if(!batch.length)break
    for(const n of batch){
      visited.add(n.id)
      if(!agent(n.data))continue
      const id=n.data.personId
      const group=!used&&r&&(r.temporary.model||r.temporary.effort)?{...r.temporary}:undefined
      const person=!people.has(id)&&r?.temporaryByPerson[id]?{...r.temporaryByPerson[id]}:undefined
      result[n.id]={
        choice:store.resolveChoice(id,n.data,roomId,{group:!!group,person:!!person}),
        next:store.resolveChoice(id,n.data,roomId,{group:false,person:false}),group,person,
      }
      used=true
      people.add(id)
    }
  }
  return result
}
export function stageFiles(flow:Recipe,n:Stage,trace?:Trace) {
  if(!n.data.includeFiles)return mergeFiles(n.data.files)
  const visible=new Set<string>()
  const queue=[n.id]
  while(queue.length){
    const id=queue.shift()!
    for(const e of inputs(flow,id)){
      if(visible.has(e.source))continue
      const result=trace?.results[e.source]
      if(trace&&(result?.status!=='done'||(result.route&&result.route!==e.data?.route)))continue
      visible.add(e.source)
      queue.push(e.source)
    }
  }
  const sources=flow.nodes.filter(item=>{
    if(item.id===n.id)return false
    if(item.data.kind==='start'&&n.data.input!=='previous')return true
    if(n.data.input==='brief')return false
    return visible.has(item.id)
  })
  return mergeFiles(...sources.map(item=>item.data.files),n.data.files)
}
export function signature(flow: Recipe, roomId: string) {
  const room = store.rooms.find(r => r.id === roomId)
  // Ignore purely visual movement and transient renderer properties.
  const source = JSON.stringify([
    flow.nodes.map(n => [n.id, {...n.data, files: n.data.files.map(f => [f.fileRef||f.id,f.size])}]),
    flow.edges.map(e => [e.source,e.target,e.data?.route]),
    room?.workspace, room?.demo,
    store.getRoomMembers(roomId,'work').map(p => [p.id, p.name, p.role, p.membership.cwd, p.membership.sourceThreadId, p.membership.sourceLastTurnId,p.agentFileId,p.agents,p.tone,p.personality,p.examples]),
  ])
  return source
}
export function check(flow: Recipe, demo: boolean, roomId = store.currentId,trace?:Trace): string[] {
  const room = store.rooms.find(r => r.id === roomId)
  const errors: string[] = []
  const {nodes,edges} = flow
  const starts = nodes.filter(n => n.data.kind === 'start')
  if (!room) return ['会话不存在']
  if (!demo && room.demo) errors.push('演示群仅允许模拟。请在真实群中新建流程。')
  if (starts.length !== 1) errors.push('需要且只能有一个开始节点')
  if (!nodes.some(n => n.data.kind === 'end')) errors.push('缺少结束节点')
  const ids = new Set(nodes.map(n => n.id))
  if (ids.size !== nodes.length || edges.some(e => !ids.has(e.source) || !ids.has(e.target))) errors.push('节点标识重复或连线缺少端点')
  const reachable = related(flow, starts[0]?.id || '')
  const plan=trace?.plan||modelPlan(flow,roomId)
  for (const n of nodes) {
    const d = n.data, incoming = inputs(flow,n.id), outgoing = outputs(flow,n.id)
    const error = (reason: string) => errors.push((d.title || kinds[d.kind]) + ' · ' + reason)
    if (!reachable.has(n.id)) error('无法从开始到达')
    if(d.unassigned&&!d.personId)error('原成员已移除，待重新指派')
    if (!d.title.trim()) error('请填写名称')
    if (d.kind === 'start' && (!d.task.trim() || incoming.length)) error('需要简报，且不能有入线')
    if (d.kind !== 'start' && !incoming.length) error('缺少入线')
    if (d.kind !== 'end' && !outgoing.length) error('未连接后续节点')
    if (d.kind === 'end' && outgoing.length) error('结束节点不能有出线')
    if (d.kind === 'parallel' && outgoing.length < 2) error('请连接至少两条支路')
    if (d.kind === 'condition' && (!d.keyword.trim() || outgoing.length !== 2 || !outgoing.some(e => e.data?.route === 'yes') || !outgoing.some(e => e.data?.route === 'no'))) error('请设置关键词与满足、不满足两条出线')
    if (outgoing.some(e => related(flow, e.target).has(n.id))) error('检测到环路，返工请在评审节点内设置')
    if (agent(d)) {
      const p = store.member(d.personId,roomId,'work')
      if (!p) error('请选择群成员')
      if (!d.task.trim()) error('请填写任务')
      if (!Number.isInteger(d.timeout) || d.timeout < 0 || d.timeout > 1440) error('超时请填写 0 至 1440 分钟')
      if (!demo && p && !['done','skipped'].includes(trace?.results[n.id]?.status||'')) {
        const entry=plan[n.id]
        const choice: ModelChoice = entry?(entry.used?entry.next:entry.choice):store.resolveChoice(p.id,d,roomId)
        const model = store.models.find(m => m.id === choice.model)
        if (store.connecting || !store.online || !model) error('模型不可用，请检查 Codex 连接')
        else if (choice.effort && !model.efforts.includes(choice.effort)) error('所选思考强度不可用')
        if (stageFiles(flow,n).some(f => f.isImage) && !model?.images) error('模型无法接收所选图片')
        if (d.write && !(p.membership.cwd || room.workspace)) error('未指定写入工作区')
      }
    } else if (d.write) error('只有成员任务才能申请写入')
    if (d.kind === 'review' && d.returnTo) {
      const ancestors = related(flow, n.id, true)
      if (!ancestors.has(d.returnTo) || d.returnTo === n.id) error('返工目标必须在评审之前')
      if (nodes.some(t => (t.data.write||t.data.kind==='deliver') && ancestors.has(t.id) && related(flow,d.returnTo).has(t.id))) error('返工会重放写入，请把写入和交付移到评审通过后')
      if (nodes.some(t => t.id!==n.id && ancestors.has(t.id) && related(flow,d.returnTo).has(t.id) &&
          outputs(flow,t.id).some(e=>!ancestors.has(e.target)))) error('返工路径存在旁路，请在评审通过后再分发')
      if (!Number.isInteger(d.limit) || d.limit < 0 || d.limit > 8) error('返工次数应为 0 到 8')
    }
  }
  return [...new Set(errors)]
}
