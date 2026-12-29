import type { Attachment, Snapshot } from '../types'
import { uid } from './entities'

type Picked = Pick<Attachment,'path'|'name'|'size'|'isImage'> & Partial<Attachment>
const keyOf = (file: Picked) => file.path ? file.path.replace(/\\/g,'/').toLowerCase() : file.id || file.fileRef || uid()

// A positive allowlist also strips legacy data URLs, bytes and clipboard previews.
export function reference(raw: Picked): Attachment {
  if(!raw || typeof raw.path!=='string' || typeof raw.name!=='string')throw new Error('无效的附件引用。')
  return {
    id:raw.fileRef||raw.id||uid(), fileRef:raw.fileRef, name:raw.name, path:raw.path,
    ...(!raw.path&&typeof raw.originalPath==='string'?{originalPath:raw.originalPath}:{}),
    size:Number(raw.size)||0, isImage:!!raw.isImage, isDirectory:!!raw.isDirectory,
    type:raw.isDirectory?'directory':raw.isImage?'image':'file',
  }
}
export function mergeFiles(...groups: (readonly Picked[]|undefined)[]) {
  const unique = new Map<string,Attachment>()
  for (const files of groups) for (const file of files||[]) unique.set(keyOf(file), reference(file))
  return [...unique.values()]
}
export type PackedSnapshot = Omit<Snapshot,'rooms'|'history'|'tasks'> & {
  rooms: unknown[]
  history: unknown[]
  tasks: unknown[]
  fileIndex: Attachment[]
  faceIndex?:string[]
}

// The file index belongs to a single snapshot. Unused links disappear on the next save.
export function pack(snapshot: Snapshot): PackedSnapshot {
  const index = new Map<string,Attachment>()
  const faces=new Map<string,number>()
  const doc=snapshot.rooms.length===1&&snapshot.rooms[0].blank?{...snapshot,rooms:[],currentId:''}:snapshot
  const value: PackedSnapshot = JSON.parse(JSON.stringify(doc, (key,item) => {
    if((key==='face'||key==='avatar')&&typeof item==='string'&&item.startsWith('data:image/')){
      if(!faces.has(item))faces.set(item,faces.size)
      return '@rt-face:'+faces.get(item)
    }
    if ((key==='attachments'||key==='files') && Array.isArray(item)) {
      return mergeFiles(item).map(file => {
        const key = keyOf(file)
        const old = index.get(key)
        if(!old)index.set(key,file)
        return old?.id || file.id
      })
    }
    return item
  }))
  if(faces.size)value.faceIndex=Array.from(faces.keys())
  value.fileIndex = Array.from(index.values())
  return value
}

// Local and imported snapshots may predate the shared index. Decode only known attachment slots.
export function unpack(raw: PackedSnapshot|Snapshot) {
  const index = new Map<string,Attachment>()
  if('fileIndex' in raw)for(const item of raw.fileIndex){
    if(!item?.id || index.has(item.id)) throw new Error('附件索引冲突，请核对备份。')
    index.set(item.id,reference(item))
  }
  const pool = new Map<string,Attachment>()
  function read(items: (Attachment|string)[]) {
    const files=items.map(file => {
      const source=typeof file==='string'?index.get(file):file
      if(!source)throw new Error('备份缺少附件索引，已暂停读取。')
      const key=keyOf(source)
      const previous=pool.get(key)
      if(previous)return previous
      const item=reference(source)
      pool.set(key,item)
      return item
    })
    return Array.from(new Set(files))
  }
  const doc=raw as Snapshot
  if('faceIndex' in raw&&Array.isArray(raw.faceIndex)){
    const faces=raw.faceIndex
    const readFace=(v:string)=>typeof v==='string'&&/^@rt-face:\d+$/.test(v)?faces[Number(v.slice(9))]||'':v
    for(const p of doc.people)for(const card of [p,...Object.values(p.overrides||{})]){
      if(card?.avatar)card.avatar=readFace(card.avatar)
      if(Array.isArray(card?.expressions))for(const e of card.expressions)if(e?.avatar)e.avatar=readFace(e.avatar)
    }
    for(const r of doc.rooms)if(r.rp?.identity?.avatar)r.rp.identity.avatar=readFace(r.rp.identity.avatar)
    for(const msg of doc.history)for(const item of [msg,...msg.versions])if(item.face)item.face=readFace(item.face)
  }
  for(const room of doc.rooms){
    room.attachments=read(room.attachments)
    for(const flow of room.workflows)for(const node of flow.nodes){
      node.data.files=read(node.data.files||[])
      node.data.timeout??=0
    }
  }
  for(const msg of doc.history) msg.attachments=read(msg.attachments)
  for(const task of doc.tasks) if(task.files)task.files=read(task.files)
  return doc
}
