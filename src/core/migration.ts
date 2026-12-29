import {bridge} from '../bridge'
import {saveBeforeMigration,withMigration,suspendSaving} from '../store'
import {ui} from '../components/ui'
import {look} from '../components/theme'
import {attributes,folds} from '../components/layout'
import type {PackedSnapshot} from './references'
import type {Batch,ConfigKey,MigrationPreview,MigrationProgress,Result,Selection,Source,Summary} from '../migrationContract'
export type * from '../migrationContract'

type Settings=Record<string,unknown>
type Changes=Record<string,{before:unknown;after:unknown}>
type Prepared={id:string;doc:PackedSnapshot;result:Result;changes:Changes}|{result:Result}
const storage:Record<string,string>={key:'rt.key',font:'rt.font',theme:'rt.theme',look:'rt.look.1',layout:'rt.workspaces.v1'}
const preferences=()=>({key:ui.key,font:ui.font,theme:ui.theme,look:look.value,layout:attributes})
function write(values:Settings){
  // Reverse only successful writes, restoring absent keys as absent. No
  // reactive changes before the transaction has definitely committed.
  const saved=new Map<string,string|null>()
  function rollback(){
    for(const [key,v] of [...saved].reverse())if(v===null)localStorage.removeItem(key);else localStorage.setItem(key,v)
  }
  try{
    for(const [k,value] of Object.entries(values)){
      if(!Object.hasOwn(storage,k))continue
      const key=storage[k],old=localStorage.getItem(key)
      const text=k==='layout'||k==='look'?JSON.stringify(value):String(value)
      if(old!==text){localStorage.setItem(key,text);saved.set(key,old)}
    }
  }catch{
    rollback()
    throw Error('本地设置写入失败，请检查磁盘空间。未合并资料。')
  }
  return rollback
}
function display(values:Settings){
  if(typeof values.key==='string')ui.key=values.key
  if(typeof values.font==='number')ui.font=values.font
  if(typeof values.theme==='string')ui.theme=values.theme
  if(values.look)look.value=values.look as typeof look.value
  if(values.layout){Object.assign(attributes,values.layout);folds.clear()}
}
export async function recoverPreferences(p:{id:string;before:Settings}){
  write(p.before)
  display(p.before)
  await bridge.migration('abort',{id:p.id})
}
function change(request:{batchId:string}|{token:string;selection:Selection}){
  return withMigration(async stage=>{
    const item=await bridge.migration<Prepared>('prepare',{...request,preferences:preferences()})
    if(!('id' in item))return item.result
    const {doc,id,changes}=item
    const values=Object.fromEntries(Object.entries(changes).map(([key,v])=>[key,v.after]))
    let rollback:(()=>void)|undefined,submitted=false
    let publish:()=>void
    try{
      publish=stage(doc)
      rollback=write(values)
      submitted=true
      await bridge.migration('commit',{id})
    }catch(error){
      try{
        // A lost IPC response is not evidence that SQLite rolled back.
        if(submitted&&await bridge.migration<boolean>('committed',{id})){
          throw Error('资料已保存，界面未能刷新。请重新打开圆桌。')
        }
        rollback?.()
        await bridge.migration('abort',{id})
      }catch{
        suspendSaving()
        throw Error('无法确认本次操作的结果，已暂停编辑。请重新打开圆桌核对。')
      }
      throw error
    }
    publish()
    display(values)
    return item.result
  })
}
export const migration={
  discover:()=>bridge.migration<Source[]>('discover'),
  async pick(kind:'directory'|'file'|'cards'){
    await saveBeforeMigration()
    return bridge.migration<MigrationPreview|null>('pick',{kind})
  },
  async open(id:string){
    await saveBeforeMigration()
    return bridge.migration<MigrationPreview>('open',{id})
  },
  close:(token:string)=>bridge.migration<void>('close',{token}),
  estimate:(token:string,selection:Selection)=>bridge.migration<Summary>('estimate',{token,selection,preferences:preferences()}),
  apply:(token:string,selection:Selection)=>change({token,selection}),
  last:()=>bridge.migration<Batch|null>('last'),
  undo:(batchId:string)=>change({batchId}),
  async exportConfig(config:ConfigKey[],people:string[]){
    await saveBeforeMigration()
    return bridge.migration<boolean>('export',{people,config,preferences:preferences()})
  },
  onProgress:(listener:(p:MigrationProgress)=>void)=>bridge.onMigrationProgress(listener),
}
