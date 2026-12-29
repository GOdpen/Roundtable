<script setup lang="ts">
import {computed,ref,watch,onBeforeUnmount,onBeforeUpdate,onUpdated} from 'vue'
import {render,copyCode} from './messageFormat'
const props=defineProps<{text:string;streaming?:boolean}>()
const root=ref<HTMLDivElement>()
const source=ref(props.text)
let frame=0
// Collapse bursts into a single paint. Finish synchronously, also when
// selecting an older version, so no cancelled delta can replace the result.
watch(()=>[props.text,props.streaming],()=>{
 if(props.streaming){
  if(!frame)frame=requestAnimationFrame(()=>{frame=0;source.value=props.text})
 }else{
  cancelAnimationFrame(frame);frame=0
  source.value=props.text
 }
},{flush:'sync'})
onBeforeUnmount(()=>cancelAnimationFrame(frame))
const content=computed(()=>render(source.value,!!props.streaming))
const boxes=()=>root.value?.querySelectorAll<HTMLElement>('pre,.table-frame,.katex-display')
let offsets:number[]=[]
onBeforeUpdate(()=>{offsets=Array.from(boxes()||[],el=>el.scrollLeft)})
onUpdated(()=>boxes()?.forEach((el,i)=>{if(offsets[i])el.scrollLeft=offsets[i]}))
</script>
<template><div ref="root" class="markdown" @click="copyCode" v-html="content"></div></template>
