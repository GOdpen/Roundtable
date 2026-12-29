import type { Attachment,InkJob,InkRegion } from './bridge'
export type InkPoint=[number,number]
export type InkMedium='dragon'|'oil'|'watercolor'|'ink'|'pastel'|'charcoal'|'hatching'|'pointillism'|'woodcut'
export interface InkStroke {
  points:InkPoint[];color:string;width:number;opacity:number;kind:'pen'|'eraser'|'line'
  pressure?:number[];pressureCurve?:InkPoint[]
}
export interface InkSettings {
  grain?:number; load?:number; water?:number; relief?:number; flex?:number; spacing?:number
}
export interface InkLayer {
  id:string;name:string;visible:boolean;locked:boolean;opacity:number;medium:InkMedium;settings:InkSettings;count:number
}
export interface InkStage {
  name:string;artist?:string;artistId?:string;model?:string;effort?:string
  layerId:string;task?:string;batches:number
}
export interface InkOwner {
  workId?:string;requestId?:string;feedbackVersion?:number
  roomId?:string;interaction?:'work'|'chat'|'rp';artistId?:string
}
export interface InkVision {
  usage?:{total:number;input:number;output:number;cached:number;reasoning:number};actualModel?:string;actualEffort?:string
  count:number;revision:number;stage:number;layerId:string;layerName:string;medium:InkMedium
  attached:boolean;crop:boolean;batch:number;reason?:string;elapsedMs?:number
}
export interface InkDocumentInfo {
  id:string;revision:number;name:string;width:number;height:number;count:number;updatedAt:number
  paperColor?:string;background?:string;references:string[];missing:string[];parentId?:string
}
export interface InkDocument extends InkDocumentInfo {
  url:string;layers:InkLayer[];canUndo:boolean;canRedo:boolean;notice?:string
}
export interface InkTarget {id:string;revision:number}
export type InkEdit=InkTarget & (
  | {action:'add';name:string;medium?:InkMedium}
  | {action:'update';layerId:string;patch:Partial<Omit<InkLayer,'id'|'count'>>;preview?:boolean}
  | {action:'move';layerId:string;index:number}
  | {action:'remove';layerId:string}
  | {action:'pressure';layerId:string;index:number;pressure?:number[];pressureCurve?:InkPoint[]}
  | {action:'undo'|'redo'}
  | {action:'rename';name:string}
  | {action:'paperColor';paperColor:string}
  | {action:'references';paths:string[]}
  | {action:'relink';old:string;path:string}
)
export interface InkPackage {bytes:number;files:string[];missing:string[];documents:number;ticket:string}
export interface InkCommands {
  list:[undefined,InkDocumentInfo[]]
  create:[{name:string;width?:number;height?:number;paperColor?:string;background?:string;references?:string[]},InkDocument]
  open:[{id:string},InkDocument]
  import:[{path?:string;jobId?:string},InkDocument]
  edit:[InkEdit,InkDocument]
  strokeInfo:[InkTarget&{layerId:string;index:number},InkStroke]
  sample:[{stroke:InkStroke;medium:InkMedium;settings:InkSettings;width:number;height:number},string]
  replay:[InkTarget&{count:number},string]
  layer:[InkTarget&{layerId:string},string]
  fork:[InkTarget&{count?:number},InkDocument]
  export:[InkTarget&{format:'png'|'json'},boolean]
  attachment:[InkTarget,Attachment]
  vision:[{jobId:string},{url?:string;crop?:string;vision?:InkVision}]
  resume:[{jobId:string;model?:string;effort?:string;strokesOnly?:boolean},InkJob]
  packInfo:[{ids:string[]},InkPackage]
  pack:[{ticket:string},boolean]
  unpack:[undefined,InkDocumentInfo[]]
}
export type InkStudio=<K extends keyof InkCommands>(action:K,payload?:InkCommands[K][0])=>Promise<InkCommands[K][1]>
export interface InkDirection extends InkOwner {
  documentId?:string;revision?:number;stages?:InkStage[];strokesOnly?:boolean
  prompt?:string;region?:InkRegion;strictRegion?:boolean;references?:string[]
}
