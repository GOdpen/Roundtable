import type {Run} from '../types'
export const rights={readOnly:'只读',ask:'请求批准',auto:'代我审批',full:'完全访问权限',strict:'仅当前目录可写 · 越界拒绝'}
const valid=(v:number)=>Number.isSafeInteger(v)&&v>=0
const fmt=(n:number)=>n.toLocaleString('zh-CN')
function pct(cached:number,input:number){
 const n=cached/input*100
 return cached>0&&n<.05?'<0.1%':n.toFixed(1)+'%'
}
export function cacheIssue(r:Run){
 if(r.sent===false)return '未发出'
 if(r.unconfirmed)return '执行结果尚未确认'
 if(r.usageReason)return r.usageReason
 if(!r.turnId||!r.threadId)return '缺少回合或分支标识'
 if(!r.usage)return '缺少同分支计量基线或服务回执'
 const {input,cached,total,output,reasoning}=r.usage
 if(![input,cached,total,output,reasoning].every(valid))return '计数缺失、倒退或异常'
 if(input===0)return '本轮输入为零'
 if(cached>input)return '缓存数超过输入'
 if(total<input||total<output||reasoning>output)return '计量字段不一致'
 return ''
}
export function cacheLine(r:Run){
 const issue=cacheIssue(r)
 if(issue)return '输入缓存命中率未知 · '+issue
 const {cached,input}=r.usage!
 return '输入缓存命中率 '+pct(cached,input)+' · 未命中 '+fmt(input-cached)+' · 命中 '+fmt(cached)
}
export function aggregate(runs:Run[]){
 let missing=0,known=0,input=0,cached=0
 const seen=new Set<string>()
 for(const r of runs){
  if(r.sent===false||r.model==='local-demo'||['queued','running','approval'].includes(r.status))continue
  if(cacheIssue(r)){missing++;continue}
  const key=r.threadId+'|'+r.turnId
  if(seen.has(key))continue
  seen.add(key);known++;input+=r.usage!.input;cached+=r.usage!.cached
 }
 if(!known&&!missing)return ''
 return '输入加权命中率 '+(input&&valid(input)&&valid(cached)?pct(cached,input):'未知')+' · 已知 '+known+' 轮 · 缺失 '+missing+' 轮'
}
export function elapsed(r:Run,end?:number){
 const start=r.submittedAt||r.startedAt
 return start&&end&&Number.isFinite(end)&&end>=start?((end-start)/1000).toFixed(1)+' 秒':'未知'
}
