import { cleanRP } from './interaction'
import type { Attachment, Membership, Message, ModelChoice, NewRoom, Person, Room, Version } from '../types'

export const uid = (): string => crypto.randomUUID()
export const emptyChoice = (): ModelChoice => ({ model: '', effort: '' })
export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))
export const membership = (personId: string): Membership => ({
  personId, ...emptyChoice(), nickname: '', role: '', cwd: '', sourceThreadId: '', threadId: '', readAt: 0,
})
export function newRoom(input: NewRoom): Room {
  const ids = [...new Set(input.personIds)].slice(0, input.direct ? 1 : undefined)
  return {
    interaction:'work', schedules:{}, rp:cleanRP(),
    id: uid(), name: input.name.trim() || '新群聊', description: input.description?.trim() || '',
    direct: !!input.direct, demo: input.demo, pinned: false, archived: false, draft: '', unread: 0,
    updatedAt: Date.now(), mode: 'mention', targets: input.direct ? ids : [], limit: 4,discussion:'natural',idleMinutes:15,
    workspace: input.workspace?.trim() || '', members: ids.map(membership), attachments: [], quoteId: '',
    temporary: emptyChoice(), temporaryByPerson: {}, workflows: [], paused: false, writes: {},
  }
}
export function newMessage(room: Room, personId: string, text: string, attachments: Attachment[] = [], quoteId = '', createdAt = Date.now()): Message {
  return {
    interaction:room.interaction, id: uid(), personId, roomId: room.id, text, attachments, quoteId, createdAt,
    status: 'completed', runId: '', ...emptyChoice(), versions: [], version: 0,
  }
}
export function versionOf(msg: Message): Version {
  const { text, status, runId, model, effort, createdAt, interaction, author, face, role, color, emotion, action, kind } = msg
  return { text, status, runId, model, effort, createdAt, interaction, author, face, role, color, emotion, action, kind }
}
export const active = (entry: { status: string }) => ['queued', 'running', 'approval'].includes(entry.status)
export const errorText = (error: unknown) => error instanceof Error ? error.message : String(error)
// Preserve UTF-16 offsets for textarea selections. An unfinished code block is
// still code while the user types. Never schedule recipients from examples.
function prose(text:string){
  return text.replace(/(^[ \t]{0,3}(\x60{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]{0,3}\2[ \t]*\r?$|(?![\s\S]))|^(?: {4}|\t)[^\n]*|(\x60+)[\s\S]*?(?:\3(?!\x60)|(?![\s\S])))/gm,
    s=>' '.repeat(s.length))
}
function boundary(text:string,at:number){
  if(!/[@＠]/.test(text[at]||''))return false
  if(!at||/[\s，。！？、：；“‘（【《〈「『,!?;:([{"']/u.test(text[at-1]))return true
  // “请@小青” is common Chinese prose. Keep a dotted email domain out
  // of the recipient picker even if the mailbox itself is Chinese.
  return /\p{Script=Han}/u.test(text[at-1])&&!/^[\p{L}\p{N}_-]+\.[\p{L}\p{N}]/u.test(text.slice(at+1))
}
export function canMention(text:string,at:number){return boundary(prose(text),at)}
export function mentionRanges(text:string,people:Person[],ambiguous?:()=>void){
  const visible=prose(text), sorted=[...people].filter(p=>p.name).sort((a,b)=>b.name.length-a.name.length)
  const result:Array<{start:number;end:number;id:string}>=[]
  let previous=-1
  for(const match of visible.matchAll(/[@＠]/g)){
    const start=match.index!
    if(start<previous||start!==previous&&!boundary(visible,start))continue
    const endOf=(name:string)=>start+1+name.length
    const fits=(name:string)=>visible.startsWith(name,start+1)&&!/^[\p{L}\p{N}\p{M}_-]/u.test(visible.slice(endOf(name),endOf(name)+2))
    const person=sorted.find(p=>fits(p.name))
    const all=!person&&visible.slice(start+1,start+5).match(/^(?:所有人|全体成员|全员|all)/i)?.[0]
    const name=person?.name||(all&&fits(all)?all:'')
    if(!name){
      if(/^[\p{L}\p{N}_]/u.test(visible.slice(start+1,start+3)))ambiguous?.()
      continue
    }
    previous=endOf(name)
    result.push({start,end:previous,id:person?.id||''})
  }
  return result
}
export function mentions(text: string, people: Person[],ambiguous?:()=>void): string[] {
  const set=new Set<string>()
  for(const {id} of mentionRanges(text,people,ambiguous)){
    if(!id)return people.map(p=>p.id)
    set.add(id)
  }
  return [...set]
}

// A workspace grant covers its entire tree, so ancestor and descendant locks conflict.
export function overlaps(a: string, b: string): boolean {
  const normalize = (v: string) => v.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() + '/'
  return normalize(a).startsWith(normalize(b)) || normalize(b).startsWith(normalize(a))
}

