import type { Attachment, InkRegion, InkStage, InkVision, RunResult } from './bridge'

export type ArtTool = 'stroke' | 'image'
export type ArtAction = 'talk' | 'draw' | 'continue' | 'generate' | 'edit'
export type ArtStatus = 'waiting' | 'submitted' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled' | 'unknown' | 'stale'
/** Origin at top left, width relative to the shorter side. */
export interface ArtMark { color:string; width:number; points:[number,number][] }
export interface ArtReference extends Attachment { messageId?:string; version?:number; digest?:string }
export interface ArtRequest {
  requestId:string; action:ArtAction; status:ArtStatus; text:string; artistId:string; artist:string
  tool:ArtTool; revision:number; feedbackVersion:number; at:number; updatedAt:number
  jobId?:string; baseJobId?:string; reply?:string; error?:string; prompt?:string; submittedAt?:number
  model?:string; effort?:string; actualModel?:string; actualEffort?:string; usage?:RunResult['usage']
  attached?:boolean; marked?:boolean; canRebuild?:boolean
  size?:string; quality?:string
}
export interface ArtSummary {
  workId:string; name:string; tool:ArtTool; artistId:string; documentId?:string
  roomId?:string; avatarTargetId?:string; updatedAt:number; revision:number; feedbackVersion:number
  jobId?:string; latestJobId?:string; activeRequestId?:string; seq:number
}
export interface ArtWork extends ArtSummary {
  handover?:string
  brief:string; draft:string; references:ArtReference[]; marks:ArtMark[]; markJobId?:string
  markRevision?:number; requests:ArtRequest[]; baseJobId?:string
}
export type ArtSave = Pick<ArtWork,'workId'> & Partial<Pick<ArtWork,
  'name'|'tool'|'artistId'|'documentId'|'revision'|'roomId'|'avatarTargetId'|'brief'|'draft'|'references'|
  'marks'|'markJobId'|'markRevision'|'baseJobId'|'handover'>> & { confirmReplacement?:boolean }
export interface ArtSend {
  workId:string; requestId:string; action:ArtAction; text:string; revision:number; feedbackVersion:number
  baseJobId?:string; stages?:InkStage[]; region?:InkRegion; strictRegion?:boolean; strokesOnly?:boolean
  /** Explicitly include the current canvas even on a discussion turn. */
  includePicture?:boolean
}
export type ArtVision = Omit<InkVision,'medium'> & {
  id:string; workId:string; requestId?:string; at:number; artist?:string; artistId?:string; replied:boolean
  marked?:boolean; jobId?:string; feedbackVersion?:number; sourceId?:string; medium:InkVision['medium']|'image'
}
export interface ArtPreview { url?:string; crop?:string; marked?:string; vision?:ArtVision; favorites:ArtVision[] }
type Key = {workId:string}
type Task = Key & {requestId:string}
export interface ArtCommands {
  list:[Record<string,never>, ArtSummary[]]
  open:[Key,ArtWork]
  save:[ArtSave,ArtWork]
  send:[ArtSend,ArtWork]
  hold:[Key & {marking?:boolean},ArtWork]
  stop:[Task,ArtWork]
  recover:[Task & {acknowledge?:boolean},ArtWork]
  rebuild:[Task & {handover?:string},ArtWork]
  vision:[Key & {id?:string},ArtPreview]
  favorite:[Key & {id:string; keep:boolean},ArtPreview]
}
export type ArtBridge = <K extends keyof ArtCommands>(op:K, payload:ArtCommands[K][0])=>Promise<ArtCommands[K][1]>
