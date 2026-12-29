import {shallowRef} from 'vue'
import {bridge,type StudioStyle} from '../bridge'

type RefKey=StudioStyle|'identity'|'full'
type Library=Partial<Record<RefKey,string>>
export const localImages=shallowRef<Library>({})
let loading:Promise<void>|undefined
export function loadLocalImages(){
 return loading??=bridge.studioAvailability().then(status=>{
  localImages.value=(status as {previews?:Library}).previews||{}
 }).catch(()=>{loading=undefined})
}
