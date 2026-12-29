export interface Attachment {
  originalPath?:string
  fileRef?: string
  isDirectory?: boolean
  name: string
  path: string
  size: number
  isImage: boolean
  url?: string
}
export interface ConnectionStatus {
  connected: boolean
  loggedIn?: boolean
  requiresAuth?: boolean
  version?: string
  path?: string
  error?: string
}
export interface ModelInfo {
  id: string
  name: string
  efforts: string[]
  defaultEffort: string
  isDefault: boolean
  images?: boolean
}
export interface ThreadInfo {
  id: string
  name: string
  preview: string
  cwd: string
  updatedAt: number // Unix seconds
}
export interface ForkRequest {
  agentFileId?: string
  agentInline?: string
  threadId: string
  lastTurnId?: string
  cwd?: string
  instructions?: string
  model?: string
}
export type PermissionMode='ask'|'auto'|'full'
export interface PermissionTarget {personId:string;roomId?:string;cwd?:string}
export interface PermissionView {
  mode:PermissionMode; scope:'card'|'room'; granted:boolean; strict:boolean; cwd:string
  reason:string; disabled:Partial<Record<PermissionMode,string>>; revision:string; boundCwd?:string; strictReason?:string
}
export type Access={personId:string;roomId:string;revision:string}
export interface Receipt {
  effective?:'readOnly'|'ask'|'auto'|'full'|'strict'
  accessReason?:string
  lastUsage?:import('./types').Usage
  usageReason?:string
  timing?:{readyAt?:number;threadAt?:number;acceptedAt?:number;firstTextAt?:number;finishedAt?:number;releaseAt?:number;kept?:boolean}
}
export interface HoldInfo {state:'idle'|'waiting'|'held'|'releasing'|'error';reason?:string}
export interface HoldRequest {
  threadId:string; roomId:string; personId:string; cwd:string; model:string; effort:string
  instructions:string; agentFileId?:string; agentInline?:string; interaction:'work'|'chat'|'rp'; access?:Access
}
export interface RunRequest {
  roomId?:string
  personId?:string
  access?:Access
  automatic?: boolean
  interaction?: 'work' | 'chat' | 'rp'
  agentFileId?: string
  agentInline?: string
  runId: string
  threadId?: string
  cwd: string
  model?: string
  effort?: string
  instructions: string
  text: string
  files?: Attachment[]
  allowWrite?: boolean
  ephemeral?: boolean
  memberName?: string
}
export interface RunResult extends Receipt {
  unconfirmed?: boolean
  turnId?: string
  sent?: boolean
  usage?: import('./types').Usage
  threadId: string
  status: 'completed' | 'failed' | 'interrupted'
  text: string
  error?: string
  /** Only explicit per-turn receipts. Omission means the provider did not confirm this value. */
  actualModel?: string
  actualEffort?: string
}
export interface RunEvent extends Receipt {
  type: 'delta' | 'status' | 'approval' | 'thread' | 'error' | 'rerouted' | 'checkActive'
  runId: string
  threadId?: string
  text?: string
  /** An approval opens this ID. A status carrying it closes only this ID. */
  approvalId?: string
  details?: string
  fromModel?: string
  toModel?: string
  reason?: string
}
export interface CapabilityItem {
  name: string
  status: string
  detail?: string
  enabled?: boolean
}
export interface Capabilities {
  skills: CapabilityItem[]
  mcp: CapabilityItem[]
  apps: CapabilityItem[]
  errors: Partial<Record<'skills' | 'mcp' | 'apps', string>>
}
export type StudioStyle = 'soft' | 'pearl' | 'sticker'
export interface StudioRequest {
  id: string
  operation: 'polish' | 'codex' | 'sunburst'
  prompt: string
  style: StudioStyle
  identity: string
}
export interface AgentFile { id: string, name: string, path: string }
export interface InkRegion { x: number; y: number; w: number; h: number }
import type {InkStudio,InkOwner,InkDirection,InkVision,InkStage} from './inkContract'
export type * from './inkContract'
export type * from './artContract'
export interface InkRevision { note: string; region?: InkRegion; strictRegion?:boolean }
export interface InkJob extends InkOwner {
  documentId?:string
  documentRevision?:number
  stages?:InkStage[]
  stageIndex?:number
  vision?:InkVision
  remaining?:number
  id: string
  name: string
  engine: 'oil' | 'dragon' | 'poster' | 'sunburst'
  mode: 'live' | 'replay'
  status: 'starting' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled' | 'interrupted' | 'revision'
  medium: string
  phase: string
  count: number
  total: number
  seq: number
  createdAt: number
  updatedAt: number
  version: number
  parentId?: string
  artist?: string
  source?: string
  output?: string
  project?: string
  error?: string
  external: boolean
  legacy?: boolean
  authorized: boolean
  canControl: boolean
  canSeek: boolean
  canRevise: boolean
  canResume: boolean
  canReplay?: boolean
  speed?: number
  width?: number
  height?: number
  poster?: string
  url?: string
  revision?: InkRevision & { at: number; count: number; received?: boolean }
}
export interface InkEvent { type: 'job' | 'frame'; job: InkJob; url?: string }
export interface InkStart extends InkDirection {
  engine: InkJob['engine'] | 'replay'
  source: string
  prompt?: string
  artist?: string
  model?: string
  effort?: string
  name?: string
  text?: string
  medium?: string
  longEdge?: number
  budget?: number
  parentId?: string
}
export type InkControl = 'pause' | 'resume' | 'cancel' | 'revise' | 'authorize' | 'speed'
export type InkPayload = InkRevision | { speed: number }
/** AI session operations only. The installed implementation delegates to the local Codex app server. */
export interface Provider {
  status(): Promise<ConnectionStatus>
  models(): Promise<ModelInfo[]>
  capabilities(threadId?: string, cwd?: string): Promise<Capabilities>
  threads(cursor?: string): Promise<{items: ThreadInfo[], nextCursor: string | null}>
  turns(threadId: string, cursor?: string): Promise<{items: {id: string, status: string, completedAt?: number}[], nextCursor: string | null}>
  fork(request: ForkRequest): Promise<{threadId: string, lastTurnId?: string}>
  run(request: RunRequest): Promise<RunResult>
  stop(runId: string): Promise<void>
  answer(approvalId: string, allowed: boolean): Promise<void>
  onEvent(listener: (event: RunEvent) => void): () => void
}
export interface DesktopBridge extends Provider {
  art: import('./artContract').ArtBridge
  onArtEvent(listener: (work:import('./artContract').ArtWork)=>void):()=>void
  holdInfo(threadId:string):Promise<HoldInfo>
  holdThread(target:HoldRequest):Promise<HoldInfo>
  releaseThread(threadId:string):Promise<HoldInfo>
  permission(target:PermissionTarget):Promise<PermissionView>
  setPermission(target:PermissionTarget & {mode:PermissionMode|'follow'|'revoke';strict?:boolean;personName:string;roomName?:string;revision:string;affectedRooms?:string[]}):Promise<PermissionView|null>
  clearPermissions(target:{personId?:string;roomId?:string;all?:boolean}):Promise<void>
  allowActive(id:string,ok:boolean):Promise<void>
  copyText(kind: 'remark' | 'prompt' | 'message' | 'code' | 'path', text: string): Promise<void>
  inkList(): Promise<InkJob[]>
  inkStudio: InkStudio
  inkSupport(): Promise<boolean>
  inkWatch(id: string | null): Promise<InkJob | null>
  inkStart(input: InkStart): Promise<InkJob>
  inkControl(id: string, action: InkControl, payload?: InkPayload): Promise<InkJob>
  inkSeek(id: string, count: number): Promise<InkJob>
  inkReplay(id: string): Promise<InkJob>
  inkResume(id: string): Promise<InkJob>
  inkFork(id: string, count: number): Promise<InkJob>
  inkReveal(id: string): Promise<void>
  inkExport(id: string): Promise<boolean>
  inkAttachment(id: string): Promise<Attachment>
  onInkEvent(listener: (event: InkEvent) => void): () => void
  design(op: string, payload?: unknown): Promise<unknown>
  pickAgentFile(): Promise<AgentFile | null>
  agentFileInfo(id: string, verify?: boolean): Promise<AgentFile>
  revealAgentFile(id: string): Promise<void>
  studioAvailability(): Promise<{ sunburst: boolean, reason?: string }>
  studioImage(key: 'identity' | 'full' | StudioStyle): Promise<string>
  startStudio(request: StudioRequest): Promise<{ text?: string, url?: string } | null>
  stopStudio(id: string): Promise<void>
  exportAvatar(name: string, url: string): Promise<boolean>
  load<T = unknown>(): Promise<T | null>
  save(state: unknown): Promise<void>
  onClosing(listener: () => void): () => void
  confirmClose(saved: boolean): void
  attachFiles(files: File[]): Promise<Attachment[]>
  pickDirectories(): Promise<Attachment[]>
  attachPaths(paths: string[]): Promise<Attachment[]>
  previewFile(path: string, maxSize?: number): Promise<string | null>
  previewMarkdown(path:string):Promise<string>
  migration<T=unknown>(op:import('./migrationContract').MigrationOp,payload?:unknown):Promise<T>
  onMigrationProgress(listener:(p:import('./migrationContract').MigrationProgress)=>void):()=>void
  verifyFiles(paths: string[]): Promise<void>
  pickFolder(): Promise<string | null>
  pickFiles(imagesOnly?: boolean): Promise<Attachment[]>
  reveal(path: string): Promise<void>
  exportJson(name: string, data: unknown): Promise<boolean>
  exportText(name: string, text: string): Promise<boolean>
  importJson<T = unknown>(): Promise<T | null>
}

declare global {
  interface Window { roundtable: DesktopBridge }
}

// Vue reactive proxies cannot cross Electron's structured-clone boundary.
function plain<T>(value: T): T { return JSON.parse(JSON.stringify(value)) }
const api = window.roundtable
export const bridge: DesktopBridge = {
  ...api,
  migration: (op,payload)=>api.migration(op,payload===undefined?undefined:plain(payload)),
  art: (op,payload) => api.art(op,plain(payload)),
  inkStudio: (op,payload) => api.inkStudio(op,payload===undefined?undefined:plain(payload)),
  design: (op, payload) => api.design(op, payload === undefined ? undefined : plain(payload)),
  inkStart: input => api.inkStart(plain(input)),
  inkControl: (id, action, payload) => api.inkControl(id, action, payload && plain(payload)),
  save: state => api.save(plain(state)),
  run: request => api.run(plain(request)),
  fork: request => api.fork(plain(request)),
  verifyFiles: paths => api.verifyFiles(plain(paths)),
  attachPaths: paths => api.attachPaths(plain(paths)),
  exportJson: (name, data) => api.exportJson(name, plain(data)),
}

// Syntax only. No file or network access here. Mixed prose stays in the editor.
export function parseLocalPaths(text: string): string[] {
  if (!text || text.length > 32768) return []
  const paths = new Map<string, string>()
  const lines = text.trim().split(/\r?\n/).map(s => s.trim()).filter(Boolean)
  for (const line of lines) {
    const quoted = line.match(/"[^"]+"|'[^']+'/g)
    const parts = quoted && !line.replace(/"[^"]+"|'[^']+'/g, '').trim() ? quoted : [line]
    for (let raw of parts) {
      const md = /^!?\[[^\]]*\]\((.+)\)$/.exec(raw)
      if (md) raw = md[1].trim().replace(/\s+"[^"]*"$/, '').replace(/\\([()])/g, '$1')
      if (/^".*"$|^'.*'$|^<.*>$/.test(raw)) raw = raw.slice(1, -1)
      if (/^file:/i.test(raw)) {
        if (!/^file:\/{1,3}[A-Za-z]:\//i.test(raw)) return []
        try {
          const url = new URL(raw)
          if (url.hostname || url.username || url.password) return []
          raw = decodeURIComponent(url.pathname.slice(1))
        } catch { return [] }
      } else if (md && /%[0-9a-f]{2}/i.test(raw)) {
        try { raw = decodeURIComponent(raw) } catch { return [] }
      }
      if (!/^[a-z]:[\\/]/i.test(raw) || /[:*?"<>|\x00-\x1f]/.test(raw.slice(2))) return []
      const value = raw.replace(/\//g, '\\')
      paths.set(value.toLowerCase(), value)
    }
  }
  return [...paths.values()]
}
