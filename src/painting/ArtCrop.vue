<script setup lang="ts">
import {computed,reactive,ref,shallowRef,watch,onBeforeUnmount} from 'vue'
import {store} from '../store'
import {attempt,notify} from '../components/ui'
import {decode,frame,renderAvatar,resizeFile} from '../studio/canvas'
import {desk,pane} from './room'
import Portrait from '../components/Portrait.vue'
const p=defineProps<{source:string}>()
const target=ref(desk.value.avatarTargetId),locked=!!target.value,busy=ref(false)
const person=computed(()=>store.person(target.value))
const image=shallowRef<HTMLImageElement>()
const fileInput=ref<HTMLInputElement>(),selected=ref(''),loading=ref(false)
let generation=0
onBeforeUnmount(()=>{generation++;image.value=undefined})
const crop=reactive({zoom:1,x:0,y:0}),error=ref('')
function reset(){Object.assign(crop,{zoom:1,x:0,y:0})}
// Commit the candidate and its crop together, only after a complete decode.
// A cancelled picker or a bad file leaves the previous candidate untouched.
async function choose(file?:File){
 const src=p.source,seq=++generation
 loading.value=true;error.value=''
 try{
  if(!file&&!src)return
  const value=await decode(file?await resizeFile(file):src)
  if(seq!==generation||!file&&src!==p.source)return
  image.value=value;selected.value=file?.name||'';reset()
 }catch(e){
  if(seq===generation)error.value=e instanceof Error?e.message:'无法读取所选图片。'
 }finally{if(seq===generation)loading.value=false}
}
function localFile(files:FileList|null|undefined){
 if(busy.value||loading.value||!files?.length)return
 if(files.length!==1){error.value='请一次选择一张图片。';return}
 void choose(files[0])
}
function pick(e:Event){
 const input=e.currentTarget as HTMLInputElement
 localFile(input.files)
 input.value=''
}
watch(()=>p.source,()=>{
 if(selected.value)return
 image.value=undefined
 void choose()
},{immediate:true})
const style=computed(()=>{
 if(!image.value)return {}
 const a=frame(image.value,crop)
 return {left:a.left*100+'%',top:a.top*100+'%',width:a.width*100+'%',height:a.height*100+'%'}
})
let pos:number[]=[]
function down(e:PointerEvent){
 const el=e.currentTarget as HTMLElement
 el.setPointerCapture(e.pointerId)
 pos=[e.clientX,e.clientY,crop.x,crop.y,el.clientWidth]
}
function move(e:PointerEvent){
 if(!(e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)||!pos.length)return
 crop.x=pos[2]+(e.clientX-pos[0])/pos[4];crop.y=pos[3]+(e.clientY-pos[1])/pos[4]
}
async function apply(){
 const actor=person.value,art=desk.value,img=image.value
 if(!img||!actor||busy.value||loading.value||store.readOnly||locked&&actor.id!==art.avatarTargetId)return
 const id=actor.id,next=renderAvatar(img,crop,512)
 busy.value=true
 try{
  if(store.person(id)!==actor||image.value!==img||desk.value!==art)throw Error('人物或成图已变化。')
  await store.saveAvatar(actor,next)
  if(store.person(id)?.avatar!==next)throw Error('人物已移除或更新。请核对最新头像。')
  if(art===desk.value){pane.value=''}
  notify('已更新「'+actor.name+'」的头像。')
 }finally{busy.value=false}
}
</script>
<template>
 <div class="crop-art" @dragover.stop.prevent @drop.stop.prevent="localFile($event.dataTransfer?.files)">
  <div v-if="person" class="row"><Portrait :name="person.name" :avatar="person.avatar" :size="35"/><b>{{person.name}}</b><small>原头像</small></div>
  <select v-if="!locked" v-model="target" aria-label="目标人物" :disabled="busy"><option value="">选择头像所属人物</option><option v-for="a in store.people" :key="a.id" :value="a.id">{{a.name}} · {{a.role}}</option></select>
  <small v-else-if="!person" class="danger">原人物已删除。作品仍保留，无法替换头像。</small>
  <small v-if="!locked&&!store.people.length">目前还没有人物卡。可先预览图片，创建人物后再应用。</small>
  <div class="row">
   <input ref="fileInput" hidden aria-label="头像候选图" type="file" accept="image/png,image/jpeg,image/webp" @change="pick">
   <button class="outline grow" :disabled="busy||loading" @click="fileInput?.click()">选择本地图片</button>
   <button v-if="selected&&source" :disabled="busy||loading" class="link" @click="choose()">使用画布原图</button>
  </div>
  <small class="trim" :title="selected">{{loading?'正在读取图片…':selected||(image?'画布原图':'支持 32 MB 以内的 PNG、JPEG、WebP')}}</small>
  <div class="round-crop" @pointerdown="down" @pointermove="move">
   <img v-if="image" :src="image.src" :style="style" draggable="false" alt="圆形头像预览">
   <small v-else>{{loading?'读取中…':'头像预览'}}</small>
  </div>
  <div class="row"><span>缩放</span><input class="grow" type="range" aria-label="头像缩放" v-model.number="crop.zoom" min="1" max="4" step=".01"><button class="link" @click="reset">复位</button></div>
  <small v-if="error" class="danger">{{error}}{{image?' 已保留上一张图。':''}}</small>
  <small v-if="image">拖动图片调整位置。应用后只替换人物头像。</small>
  <small v-else>本地图片仅用于裁切，不会发送给画师。</small>
  <button class="primary" :disabled="!person||!image||busy||loading||store.readOnly" @click="attempt(apply)">{{busy?'正在保存…':'应用头像'}}</button>
  <button class="outline" @click="pane=''" :disabled="busy">取消</button>
 </div>
</template>
<style scoped>
.crop-art{display:grid;gap:15px;grid-template-columns:minmax(0,1fr)}
.round-crop{display:grid;place-items:center;margin:6px auto;width:min(86%,252px);aspect-ratio:1;position:relative;border-radius:50%;background:var(--soft);box-shadow:0 0 0 5px var(--tint);overflow:hidden;touch-action:none;cursor:grab}
.round-crop img{position:absolute;pointer-events:none;max-width:none;max-height:none}
@media(max-height:730px){
 .crop-art{gap:8px}
 .round-crop{width:min(75%,27vh)}
}
</style>
