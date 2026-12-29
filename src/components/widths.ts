import {computed,ref,reactive,onUnmounted,watch} from 'vue'
import {layout,layoutId} from './layout'
import {store} from '../store'

export type Side='left'|'right'
export const min={left:214,right:224}
export const max={left:384,right:420}
export function useWidths(){
 const viewport=ref(window.innerWidth)
 const resize=()=>viewport.value=window.innerWidth
 window.addEventListener('resize',resize)
 onUnmounted(()=>window.removeEventListener('resize',resize))
 const key=computed(()=>store.room.interaction+'.'+layoutId.value)
 const draft=reactive<Partial<Record<Side,number>>>({})
 const reset=()=>{delete draft.left;delete draft.right}
 watch(()=>[store.currentId,key.value],reset)
 function limit(side:Side){
  // At narrow sizes the right drawer floats. Otherwise leave the timeline at least 442px.
  return Math.max(min[side],Math.min(max[side],Math.floor(viewport.value<=992?viewport.value*.435:(viewport.value-520)/2)))
 }
 function fit(side:Side,value:number){
  return Math.min(limit(side),Math.max(min[side],Math.round(value)))
 }
 function read(side:Side){
  return fit(side,draft[side]??store.room.widths?.[key.value]?.[side]??layout.value[side])
 }
 function move(side:Side,n:number){draft[side]=fit(side,n)}
 function save(side:Side,value?:number){
  const r=store.room
  r.widths??={}
  const entry=r.widths[key.value]??={}
  if(value===undefined)delete entry[side]
  else entry[side]=fit(side,value)
  delete draft[side]
  void store.flush()
 }
 return reactive({left:computed(()=>read('left')),right:computed(()=>read('right')),limit,move,save,reset})
}
