import type { Snapshot, Person, Room, Message, ModelChoice, Run, Schedule } from '../types'
import { cleanExpressions, cleanOverrides, cleanRP, defaultSchedule, modeOf, modes, safeFace, rpKinds } from './interaction'
import { active, emptyChoice, membership, uid, newRoom } from './entities'
import { unpack, type PackedSnapshot } from './references'

const string = (v: unknown) => typeof v === 'string' ? v : ''
const limit=(n:unknown,max:number,fallback:number)=>Number.isSafeInteger(n)&&Number(n)>=1?Math.min(max,Number(n)):fallback
const discussion=(v:Room['discussion'])=>v==='friends'||v==='debate'?v:'natural'
const validId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(v) && !(v in Object.prototype)
const choice = (v?: Partial<ModelChoice>): ModelChoice => ({ model: string(v?.model), effort: string(v?.effort) })
export function cleanPerson(input: Partial<Person>, id = uid(), external=false): Person {
  const avatar = string(input.avatar)
  const portrait = string(input.portrait)
  return {
    id, workspace:external?'':string(input.workspace), name: string(input.name).trim() || '新人物',
    initiative:{enabled:!external&&input.initiative?.enabled===true,topics:string(input.initiative?.topics).slice(0,300),
      limit:limit(input.initiative?.limit,50,2),budget:limit(input.initiative?.budget,10000000,0)},
    portrait: portrait.length<=4000000 && /^data:image\/(webp|jpeg|png);base64,[a-zA-Z0-9+/]+={0,2}$/.test(portrait) ? portrait : undefined,
    avatar: /^data:image\/(png|webp|jpeg|jpg|gif);base64,[a-zA-Z0-9+/=]+$/.test(avatar) ||
      (avatar.length <= 40 && !/[:/\\<>]/.test(avatar)) ? avatar : 'avatar-1',
    color: /^#[0-9a-f]{6}$/i.test(input.color || '') ? input.color! : '#7566C8',
    role: string(input.role), tone: string(input.tone), personality: string(input.personality),
    agents: string(input.agents), agentFileId: !external&&string(input.agentFileId) || undefined,
    expressions:cleanExpressions(input.expressions), overrides:cleanOverrides(input,external),
    examples: string(input.examples), ...choice(input),
  }
}
function assertValid(value: unknown): asserts value {
  if (!value) throw new Error('备份格式不符或记录不完整，请使用圆桌导出的完整备份。')
}
function interrupt(item: {status:string}) {
  if (active(item)) item.status = 'interrupted'
}
function ids(items: {id:string}[]) {
  assertValid(Array.isArray(items))
  const result = new Set<string>()
  for (const item of items) {
    assertValid(item && validId(item.id) && !result.has(item.id))
    result.add(item.id)
  }
  return result
}
function restoreMessage(msg: Message, external: boolean) {
  assertValid(typeof msg.text === 'string' && Array.isArray(msg.versions) && Array.isArray(msg.attachments))
  for(const item of [msg,...msg.versions]){
    item.interaction=modeOf(item.interaction||msg.interaction)
    item.face=safeFace(item.face)
    item.author=string(item.author)
    item.role=string(item.role)
    item.action=string(item.action)
    item.emotion=string(item.emotion)
    if(item.kind&&!Object.hasOwn(rpKinds,item.kind))delete item.kind
    if(!/^#[0-9a-f]{6}$/i.test(item.color||''))delete item.color
  }
  interrupt(msg)
  for (const version of msg.versions) interrupt(version)
  if (external) msg.attachments = msg.attachments.map(file => ({
    id: uid(), path: '', size: Number(file.size) || 0, name: string(file.name), type: string(file.type), isImage: false,
  }))
}
function restoreRun(run: Run, external: boolean) {
  run.interaction=modeOf(run.interaction)
  if(!external&&active(run)&&(run.stopping||run.sent!==false&&!run.automatic&&run.model!=='local-demo'))run.unconfirmed=true
  if (active(run)) {
    run.status = 'interrupted'
    run.progress = '应用关闭时任务未完成，未自动重发'
    run.endedAt = 0
  }
  delete run.approval
  delete run.stopping
  if(external)delete run.sourceBranch
  if (external) { delete run.lastUsage;delete run.usage;delete run.turnId;delete run.timing;delete run.effective;delete run.requested;delete run.accessReason;delete run.files; delete run.cwd; delete run.threadId; delete run.forkLastTurnId;delete run.unconfirmed; run.allowWrite = false }
}
function restoreRoom(room: Room, people: Set<string>, external: boolean) {
  delete room.blank
  assertValid(typeof room.name === 'string' && typeof room.demo === 'boolean' && Array.isArray(room.members))
  assertValid(Array.isArray(room.workflows) && Array.isArray(room.targets) && Array.isArray(room.attachments))
  assertValid(['mention','free','all','relay'].includes(room.mode))
  const memberIds = new Set<string>()
  room.members = room.members.map(original => {
    assertValid(people.has(original.personId) && !memberIds.has(original.personId))
    memberIds.add(original.personId)
    const member = { ...membership(original.personId), ...original }
    if (member.speaking!=='priority' && member.speaking!=='mention') member.speaking='normal'
    if (external || room.demo) {
      delete member.savedBranch;delete member.localBranch
      member.threadId = member.sourceThreadId = ''
      delete member.sourceLastTurnId
      delete member.forkLastTurnId
      if (external) member.cwd = ''
    }
    return member
  })
  const idsInRoom=(v?:string[])=>[...new Set(Array.isArray(v)?v.filter(id=>memberIds.has(id)):[])]
  function recipients(s:Schedule,source:Schedule) {
    s.targets=idsInRoom(source.targets)
    s.mentionTargets=idsInRoom(s.mode==='mention'?s.targets:source.mentionTargets)
    s.relayTargets=idsInRoom(s.mode==='relay'?s.targets:source.relayTargets)
    s.once=external?[]:idsInRoom(source.once)
    s.lastTarget=!external&&source.lastTarget&&memberIds.has(source.lastTarget)?source.lastTarget:undefined
  }
  recipients(room,room)
  room.interaction=modeOf(room.interaction)
  room.discussion=discussion(room.discussion)
  room.idleMinutes=limit(room.idleMinutes,180,15)
  room.widths=Object.fromEntries(Object.entries(room.widths||{}).filter(([key,v])=>/^(work|chat|rp)\.[\w-]+$/.test(key)&&v&&typeof v==='object').map(([key,v])=>[key,{left:Number.isFinite(v.left)?v.left:undefined,right:Number.isFinite(v.right)?v.right:undefined}]))
  room.rp=cleanRP(room.rp)
  const saved=room.schedules
  room.schedules={}
  for(const mode of modes){
    const v=saved?.[mode]
    if(!v||mode===room.interaction)continue
    const schedule=defaultSchedule(mode,room)
    schedule.discussion=discussion(v.discussion)
    schedule.draft=string(v.draft)
    schedule.quoteId=string(v.quoteId)
    schedule.quoteVersion=Number.isSafeInteger(v.quoteVersion)?v.quoteVersion:undefined
    if(['free','all','relay','mention'].includes(v.mode))schedule.mode=v.mode
    schedule.limit=Math.min(6,Math.max(1,Math.floor(Number(v.limit)||schedule.limit)))
    recipients(schedule,v)
    if(!external){schedule.temporary=choice(v.temporary);schedule.temporaryByPerson=v.temporaryByPerson||{}}
    room.schedules[mode]=schedule
  }
  room.paused = false
  room.writes = {}
  room.limit = Math.min(6, Math.max(1, Math.floor(Number(room.limit) || 6)))
  room.temporary = external ? emptyChoice() : choice(room.temporary)
  room.temporaryByPerson = external ? {} : room.temporaryByPerson || {}
  room.draft = string(room.draft)
  if (external) {
    room.workspace = ''
    room.attachments = []
    for (const workflow of room.workflows) {
      assertValid(validId(workflow.id) && typeof workflow.name === 'string' && Array.isArray(workflow.nodes) && Array.isArray(workflow.edges))
      const nodeIds = ids(workflow.nodes)
      ids(workflow.edges)
      for (const node of workflow.nodes) {
        assertValid(node.type==='stage' && typeof node.data?.title==='string' && typeof node.data.task==='string' &&
          ['start','member','parallel','merge','condition','confirm','review','deliver','end'].includes(node.data.kind))
        assertValid(Number.isFinite(node.position?.x) && Number.isFinite(node.position?.y))
        node.data.files=[]
        node.data.write=false
        node.data.timeout??=0
        delete node.style
        delete node.class
      }
      for (const edge of workflow.edges) {
        assertValid(nodeIds.has(edge.source) && nodeIds.has(edge.target))
        edge.style={stroke:'var(--wf-wire)',strokeWidth:2}
        delete edge.class
      }
      if (!Array.isArray(workflow.records)) workflow.records=[]
      else for (const trace of workflow.records) {
        assertValid(trace && typeof trace.id==='string' && trace.results && Array.isArray(trace.history))
        if(trace.state!=='completed') trace.state='stopped'
        trace.signature=''
      }
    }
  }
}

// File imports never restore live authority, selected local files or previous thread handles.
export function restore(raw: Snapshot | PackedSnapshot, external = false): Snapshot {
  assertValid(raw && raw.schema === 1 && Array.isArray(raw.rooms))
  const value = unpack(raw)
  assertValid(value && value.schema === 1 && Array.isArray(value.rooms))
  const people = ids(value.people), rooms = ids(value.rooms)
  assertValid(!people.has('me') && !people.has('system'))
  ids(value.history)
  ids(value.tasks)
  for (const room of value.rooms) restoreRoom(room, people, external)
  for (const msg of value.history) { assertValid(rooms.has(msg.roomId)); restoreMessage(msg, external) }
  for (const run of value.tasks) { assertValid(rooms.has(run.roomId)); restoreRun(run, external) }
  const reservations=Object.fromEntries(Object.entries(value.reservations||{}).filter(([key,v])=>!external&&validId(key)&&v&&people.has(v.personId)&&typeof v.date==='string'))
  if(!value.rooms.length)value.rooms.push({...newRoom({name:'新会话',personIds:[],demo:false}),blank:true})
  return {
    reservations,
    schema: 1, rooms: value.rooms, currentId: rooms.has(value.currentId) ? value.currentId : value.rooms[0].id,
    defaults: choice(value.defaults), people: value.people.map(card =>
      cleanPerson(external ? { ...card, agentFileId: undefined } : card, card.id, external)),
    history: value.history, tasks: value.tasks,
  }
}
