export type ConfigKey='model'|'effort'|'key'|'font'|'theme'|'look'|'layout'
export interface Source {id:string;name:string;kind:'current'|'official'|'preview'|'backup'|'custom';modified:number;current:boolean}
export interface Selection {rooms:string[];people:string[];config:ConfigKey[]}
export interface Summary {rooms:number;people:number;messages:number;tasks?:number;files:number;existing:number;config?:ConfigKey[];conflicts:string[];warnings:string[]}
export interface MigrationPreview {
  token:string;name:string;format:string;version:string;current:boolean
  rooms:Array<{id:string;name:string;direct:boolean;count:number;start?:number;end?:number;people:string[]}>
  people:Array<{id:string;name:string;role:string}>
  config:Partial<Record<ConfigKey,string>>
  warnings:string[];summary:Summary
}
export interface Result {roomId?:string;personId?:string;batchId?:string;rooms:number;people:number;messages:number;tasks?:number;skipped:number;warnings:string[]}
export interface Batch {id:string;at:number;name:string;rooms:number;people:number;messages:number;tasks?:number;config:ConfigKey[]}
export interface MigrationProgress {stage:string;percent:number}
export type MigrationOp='discover'|'pick'|'open'|'estimate'|'prepare'|'commit'|'committed'|'abort'|'recover'|'last'|'export'|'close'
