import type {Attachment} from '../types'
function clipboard(f:Attachment){
 return /[\\/]clipboard[\\/][a-f\d]{16}-[^\\/]+$/i.test(f.path)
}
export function fileName(f?:Attachment){
 if(!f)return ''
 if(!clipboard(f))return f.name
 const raw=f.name.replace(/^[a-f\d]{16}-(?:[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}-)?/i,'')
 return raw.replace(/^(?:image|clipboard|blob)(?=\.|$)/i,'剪贴板截图')||'剪贴板文件'
}
function directories(path:string){return path.replace(/[\\/]+$/,'').split(/[\\/]/).slice(0,-1)}
export function directoryHint(f:Attachment,peers?:Attachment[]){
 if(!f.path)return ''
 const peersWithName=peers?.filter(other=>fileName(other).toLowerCase()===fileName(f).toLowerCase())||[]
 if(clipboard(f)){
  const copies=peersWithName.filter(clipboard)
  return copies.length>1?'截图 '+(copies.findIndex(item=>item.id===f.id)+1):'剪贴板'
 }
 const parts=directories(f.path)
 if(!peers)return parts.at(-1)||''
 const others=peersWithName.filter(item=>item.path&&item.path!==f.path)
 if(!others.length)return ''
 for(let depth=1;depth<=parts.length;depth++){
  const label=parts.slice(-depth).join('/')
  if(others.every(other=>directories(other.path).slice(-depth).join('/').toLowerCase()!==label.toLowerCase()))return label
 }
 return parts.join('/')
}
