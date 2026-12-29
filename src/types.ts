export type InteractionMode = 'work' | 'chat' | 'rp'
export type RPKind = 'dialogue' | 'action' | 'narration' | 'aside' | 'continue'
export type ProfileField='name'|'avatar'|'expressions'|'role'|'tone'|'personality'|'agents'|'examples'|'model'
export type ProfileRule='inherit'|'off'|'custom'
export type Expression={name:string;avatar:string}
export type Override = Partial<Pick<Person, Exclude<ProfileField,'expressions'>|'effort'|'agentFileId'>> & {
  rules: Partial<Record<ProfileField,ProfileRule>>
  expressions?:Expression[]
}
export interface Identity { name:string; avatar:string; address:string; appearance:string; background:string }
export interface Scene { location:string; time:string; weather:string; details:string; image:string; opacity:number; hidden:boolean }
export interface RPState {
  scene: Scene
  identity:Identity
  kind: RPKind
  emotion:string
  action:string
}
export interface Signature {
  interaction?:InteractionMode
  author?:string
  face?:string
  role?:string
  color?:string
  action?:string
  emotion?:string
  kind?:RPKind
}
export type Schedule=Pick<Room,'mode'|'targets'|'mentionTargets'|'relayTargets'|'once'|'lastTarget'|'limit'|'temporary'|'temporaryByPerson'|'discussion'|'draft'|'quoteId'|'quoteVersion'>
export type Discussion='natural'|'debate'|'friends'
export interface Initiative { enabled:boolean; topics:string; limit:number; budget:number }
export interface Usage { total:number; input:number; output:number; cached:number; reasoning:number }
export interface Reservation { personId:string; date:string; tokens?:number }
export type Mode = 'mention' | 'all' | 'free' | 'relay'
export type RunStatus = 'queued' | 'running' | 'approval' | 'completed' | 'stopped' | 'failed' | 'interrupted'
export type ChoiceSource = '临时' | '工作流' | '本群成员' | '人物卡' | '连接'
export interface ModelChoice { model: string; effort: string }
export interface ResolvedChoice extends ModelChoice { modelSource: ChoiceSource; effortSource: ChoiceSource }
export type SendDecision='mention'|'default'
export interface SendOptions { only?:boolean; key?:string; decision?:SendDecision; confirmInterrupt?:boolean }
export interface SendPlan {
  key:string
  mode:Mode
  targets:Array<ResolvedChoice & {personId:string}>
  defaults:string[]
  once:string[]
  mentions:string[]
  conflict:boolean
  decision?:SendDecision
  needsTarget:boolean
  ambiguous:boolean
  first?:string
  lastTarget?:string
  limit:number
  interjection:boolean
  interrupt:boolean
  block?:string
  canSend:boolean
  canOnly:boolean
  stopLabel:string
}
export interface Model { id: string; name: string; efforts: string[]; defaultEffort: string; isDefault?: boolean; images?: boolean }
export interface ThreadInfo { id: string; title: string; cwd: string; updatedAt: number; preview?: string }
export interface Person extends ModelChoice {
  workspace?:string
  initiative?: Initiative
  id: string
  name: string
  avatar: string
  portrait?: string
  expressions?: Expression[]
  overrides?: Partial<Record<InteractionMode,Override>>
  color: string
  role: string
  tone: string
  personality: string
  agents: string
  agentFileId?: string
  examples: string
}
export type SavedBranch=Pick<Membership,'sourceThreadId'|'sourceLastTurnId'|'threadId'|'forkLastTurnId'|'readAt'|'readMessageId'> & {roomId:string;personId:string;local:boolean}
export interface Membership extends ModelChoice {
  savedBranch?:SavedBranch
  localBranch?:boolean
  personId: string
  nickname: string
  speaking?: 'priority' | 'normal' | 'mention'
  role: string
  cwd: string
  sourceThreadId: string
  threadId: string
  readAt: number
  readMessageId?: string
  sourceLastTurnId?: string
  forkLastTurnId?: string
}
export interface Member extends Person { membership: Membership }
export interface Attachment {
  originalPath?:string
  id: string
  name: string
  path: string
  size: number
  type: string
  isImage: boolean
  isDirectory?: boolean
  fileRef?: string
  url?: string
  preview?: string
}
export interface Version extends ModelChoice, Signature {
  text: string
  status: RunStatus
  runId: string
  createdAt: number
}
export interface Message extends Version {
  id: string
  roomId: string
  personId: string
  attachments: Attachment[]
  quoteId: string
  quoteVersion?: number
  versions: Version[]
  version: number
}
import type {Receipt,PermissionMode} from './bridge'
export interface Run extends ModelChoice,Receipt {
  historical?:boolean
  requested?:PermissionMode
  submittedAt?:number
  queuedUntil?:number
  visibleAt?:number
  forkAt?:number
  branchType?:'new'|'resume'|'fork'
  reason?:string
  stopReason?:string
  automatic?:boolean
  sent?:boolean
  turnId?:string
  usage?:Usage
  unconfirmed?:boolean
  interaction?: InteractionMode
  id: string
  roomId: string
  personId: string
  messageId: string
  status: RunStatus
  progress: string
  error: string
  startedAt: number
  endedAt: number
  approval?: { id: string; detail: string; title: string }
  cwd?: string
  allowWrite: boolean
  prompt: string
  context?: string
  files?: Attachment[]
  workflow?: Partial<ModelChoice>
  stopping?: boolean
  modelSource?: ChoiceSource
  effortSource?: ChoiceSource
  threadId?: string
  forkLastTurnId?: string
  requestMessageId?: string
  retryOfRunId?: string
  sourceBranch?: string
  visibleThroughId?: string
  unreadFromId?: string
  mode?: Mode
  actualModel?: string
  actualEffort?: string
  rerouted?: {from?:string; to?:string; reason?:string}
}
export interface Workflow {
  id: string
  name: string
  nodes: any[]
  edges: any[]
  viewport?: { x: number; y: number; zoom: number }
  [key: string]: unknown
}
export interface Room {
  blank?:boolean
  discussion?:Discussion
  idleMinutes?:number
  widths?:Record<string,Partial<Record<'left'|'right',number>>>
  interaction: InteractionMode
  schedules: Partial<Record<InteractionMode, Schedule>>
  rp: RPState
  id: string
  name: string
  description: string
  direct: boolean
  demo: boolean
  pinned: boolean
  archived: boolean
  draft: string
  unread: number
  updatedAt: number
  mode: Mode
  targets: string[]
  mentionTargets?:string[]
  relayTargets?:string[]
  once?:string[]
  lastTarget?:string
  limit: number
  workspace: string
  members: Membership[]
  attachments: Attachment[]
  quoteId: string
  quoteVersion?: number
  temporary: ModelChoice
  temporaryByPerson: Record<string, ModelChoice>
  workflows: Workflow[]
  paused: boolean
  writes: Record<string, string[]>
}
export interface NewRoom {
  name: string
  personIds: string[]
  demo: boolean
  direct?: boolean
  workspace?: string
  description?: string
}
export interface RunOptions {
  demo?: boolean
  roomId?: string
  prompt?: string
  workflow?: Partial<ModelChoice>
  choice?: ResolvedChoice
  attachments?: Attachment[]
  quoteId?: string
  quoteVersion?: number
  context?: string
  signal?: AbortSignal
  onRun?: (run: Run) => void
  allowWrite?: boolean
}
export interface Snapshot {
  reservations?:Record<string,Reservation>
  schema: 1
  currentId: string
  rooms: Room[]
  people: Person[]
  history: Message[]
  tasks: Run[]
  defaults: ModelChoice
}


