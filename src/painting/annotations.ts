import type { InkJob, InkRegion, InkRevision } from '../bridge'

// Plain annotations are user notes, not requests to an external process. Each
// version keeps its own short records. No frame, path or model prompt is stored.
export type Annotation = InkRevision & { count: number; at: number }
const key = (job: InkJob) => 'rt.ink.remarks.' + job.id + '.' + job.version
export function validRegion(region?: InkRegion) {
  if (region === undefined) return true
  if (!region || typeof region !== 'object') return false
  const { x, y, w, h } = region
  return [x,y,w,h].every(Number.isFinite) && x >= 0 && y >= 0 && w > 0 && h > 0 && x+w <= 1 && y+h <= 1
}
export function annotations(job: InkJob): Annotation[] {
  const items: unknown = JSON.parse(localStorage.getItem(key(job)) || '[]')
  if (!Array.isArray(items) || !items.every(a => typeof a?.note==='string' && a.note.length <= 800 &&
      Number.isSafeInteger(a.at) && Number.isSafeInteger(a.count) && a.count >= 0 && validRegion(a.region)))
    throw new Error('无法读取本机改稿备注。为避免覆盖原数据，请先检查本地存储。')
  return items
}
export function record(job: InkJob, note: string, region?: InkRegion): Annotation[] {
  const history = annotations(job)
  if (!Number.isSafeInteger(job.count) || job.count < 0 || !note.trim() || note.length > 800 || !validRegion(region))
    throw new Error('无法保存当前备注，请检查内容或重新框选。')
  history.unshift({ at: Date.now(), note, count: job.count, region })
  localStorage.setItem(key(job), JSON.stringify(history))
  return history
}
