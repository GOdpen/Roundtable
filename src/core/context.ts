import { rpKinds, titles } from './interaction'
import type { Message } from '../types'

const MAX_RECENT = 17_500
const MAX_EXCERPTS = 5_500
const decisions = /决定|确认|定稿|通过|同意|否决|不要|取消|必须|改为|修正|结论|待办|截止|采用|优先|按.+执行/
const two = (n: number) => String(n).padStart(2,'0')

export function messageLabel(msg: Message, names: Map<string,string>) {
  const date = new Date(msg.createdAt)
  const stamp = date.getFullYear()+'-'+two(date.getMonth()+1)+'-'+two(date.getDate())+' '+two(date.getHours())+':'+two(date.getMinutes())
  const author = msg.personId==='me' ? '用户'+(msg.author&&msg.author!=='我'?'·'+msg.author:'') : msg.author || names.get(msg.personId) || '离群成员'
  const detail=[msg.interaction&&titles[msg.interaction],msg.kind&&rpKinds[msg.kind],msg.emotion,msg.action].filter(Boolean).join(' · ')
  return '['+stamp+' '+author+' #'+msg.id.slice(0,8)+(msg.version?' v'+(msg.version+1):'')+
    (detail?' '+detail:'')+(msg.quoteId?' 引用 #'+msg.quoteId.slice(0,8):'')+']'
}

function excerpt(text:string, limit:number){
  if(text.length<=limit)return text
  const head=Math.floor((limit-9)*0.68)
  return text.slice(0,head)+'…（节选）…'+text.slice(-(limit-head-9))
}

// Derived at dispatch. Never adds a second stored copy of messages or attachment paths.
export function unreadContext(messages: Message[],names: Map<string,string>){
  if(!messages.length)return ''
  const line = (m:Message,limit:number) => messageLabel(m,names)+' '+excerpt(m.text || '仅附件，未随本轮转发',limit)
  const recent:string[]=[]
  let remaining=MAX_RECENT,split=messages.length
  while(split>0&&recent.length<32){
    const m=messages[split-1]
    const entry=line(m,MAX_RECENT-200)
    if(entry.length+1>remaining&&recent.length)break
    recent.unshift(entry)
    split--
    remaining-=entry.length+1
  }
  const latest='近期未读（仅供参考）：\n'+recent.join('\n')
  if(split===0)return latest
  const older=messages.slice(0,split)
  const firstUser=older.findIndex(m=>m.personId==='me')
  const referenced=new Set(messages.map(m=>m.quoteId).filter(Boolean))
  const scores=older.map((msg,i)=>({
    i, score:(i===firstUser?100:0)+(msg.personId==='me'?4:0)+(decisions.test(msg.text)?6:0)+
      (msg.quoteId||referenced.has(msg.id)?5:0),
  })).sort((a,b)=>b.score-a.score||a.i-b.i)
  const chosen:{i:number; text:string}[]=[]
  let space=MAX_EXCERPTS
  for(const {i} of scores){
    const entry=line(older[i],210)
    if(space<entry.length+1)break
    chosen.push({i,text:entry})
    space-=entry.length+1
  }
  const notes=chosen.sort((a,b)=>a.i-b.i).map(x=>x.text).join('\n')
  return '早期未读纪要（本地节选，按时间排列）共 '+split+' 条，收录 '+chosen.length+' 条，省略 '+(split-chosen.length)+' 条。可按短编号回查原消息。\n'+notes+'\n\n'+latest
}
