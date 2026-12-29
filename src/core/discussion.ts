import type {Member, Person, Run, Reservation} from '../types'
import {mentions} from './entities'

export const discussions={natural:'自然接话',debate:'自主讨论',friends:'群友模式'} as const
export const talkLimit=(mode:string|undefined,n:number)=>mode==='debate'?Math.max(1,Math.min(6,Math.floor(n)||4)):2
const fields:[RegExp,RegExp][]=[
 [/配色|颜色|色调|色彩|画面|构图|插画|海报|视觉|美术|排版|设计稿|界面|UI/i,/美术|绘画|画师|设计|插画|视觉|配色|UI/i],
 [/代码|程序|技术|开发|编程|接口|数据[库表]|调试|bug|性能|前端|后端|脚本|算法|怎么实现/i,/技术|工程|程序|开发|架构|算法|前端|后端/],
 [/校对|评审|审稿|验收|审查|风险|审核|质疑|缺陷|测试|挑错|审阅|漏洞/,/评审|审稿|审查|审核|质检|校对|测试|验收|编辑/],
 [/方案|计划|流程|目标|排期|策划|需求|产品|定价|市场/,/产品|策划|项目|运营|市场/],
 [/措辞|文案|文笔|故事|文章|标题|写作|台词|脚本/,/作者|文案|编辑|作家|编剧|写作/],
]
function relevant(p:Member,text:string){
 const topics=(p.initiative?.topics||'').split(/[、,，/\s;；]+/).filter(Boolean)
 if(fields.some(([q,a])=>q.test(text)&&a.test(p.role)))return 10
 if(topics.some(t=>text.toLowerCase().includes(t.toLowerCase())))return 7
 if(fields.some(([q,a])=>q.test(text)&&a.test(p.personality)))return 4
 return 0
}
export function chooseSpeaker(people:Member[],text:string,order:string[],busy:(id:string)=>boolean,recent:string[],user:boolean){
 const directed=mentions(text,people)
 const candidates=people.filter(p=>p.id!==order.at(-1)&&
   ((user&&directed.includes(p.id))||(p.membership.speaking!=='mention'&&!busy(p.id))))
 const named=directed.find(id=>candidates.some(p=>p.id===id))
 if(named)return {id:named,reason:user?'用户点名':'同伴邀请'}
 if(!user&&directed.length)return
 const rest=candidates.filter(p=>!order.includes(p.id))
 if(!rest.length)return
 const ranked=rest.map(p=>{
   const match=relevant(p,text)
   const priority=p.membership.speaking==='priority'
   const used=recent.indexOf(p.id)
   return {id:p.id,score:match+(priority?2:0)-(used<0?0:1/(used+1)),
     reason:match?'话题与职责或兴趣匹配':priority?'本群优先发言':'最近较少发言'}
 }).sort((a,b)=>b.score-a.score)
 return ranked[0]
}
export function unpackReply(text:string){
 const marker=text.match(/\[\[(PASS|END|WAIT)\]\]\s*$/)
 return {control:marker?.[1]||'',text:marker?text.slice(0,marker.index).trimEnd():text}
}
export function stopReason(control:string,text:string,previous:string[],natural:boolean,people:Member[]){
 if(control==='PASS'||!text.trim())return '成员暂无补充'
 if(control==='WAIT'||/[@＠](用户|群主|我)(?:[，。！？：\s]|$)|(?:请你|需要你|等你|由你|你来|请用户)(?:确认|决定|选择|拍板)|你(?:想要|希望|更喜欢|更倾向|更想|选哪|愿意)/.test(text))return '等待用户决定'
 if(control==='END'||/讨论结束|已经解决|无需补充|已达成一致|没有(?:更多|其他)补充/.test(text))return '问题已收束'
 const norm=(s:string)=>s.replace(/[\s\p{P}]+/gu,'').toLowerCase()
 if(previous.some(s=>norm(s)===norm(text)))return '没有新增内容'
 if(natural&&!mentions(text,people).length&&!/[?？]|谁来补充|大家怎么看/.test(text))return '本轮没有追问'
 return ''
}
export function day(now=new Date()){return [now.getFullYear(),now.getMonth()+1,now.getDate()].join('-')}
export function quota(p:Person,ledger:Record<string,Reservation>,except?:string){
 const date=day(),config=p.initiative
 const entries=Object.entries(ledger).filter(([key,r])=>key!==except&&r.personId===p.id&&r.date===date)
 const unknown=entries.some(([,r])=>r.tokens===undefined)
 const tokens=entries.reduce((n,[,r])=>n+(r.tokens??0),0)
 const reason=!config?.enabled?'已关闭':entries.length>=config.limit?'今日次数已用完':
   config.budget&&unknown?'主动用量未知，已暂停':config.budget&&tokens>=config.budget?'今日预算已用完':''
 return {count:entries.length,tokens,unknown,reason}
}
export function usageOf(runs:Run[],id:string){
 const seen=new Set<string>()
 let tokens=0,unknown=0
 for(const r of runs){
  if(r.personId!==id||r.sent===false||r.model==='local-demo'||!r.endedAt)continue
  const key=r.threadId&&r.turnId?r.threadId+'/'+r.turnId:r.id
  if(seen.has(key))continue
  seen.add(key)
  if(r.usage&&Number.isSafeInteger(r.usage.total)&&r.usage.total>=0)tokens+=r.usage.total
  else unknown++
 }
 return {tokens,unknown}
}
