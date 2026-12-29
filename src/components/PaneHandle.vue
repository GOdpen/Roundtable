<script setup lang="ts">
import {ref,watch} from 'vue'
import {type Side,min,useWidths} from './widths'
import {roomKey,layoutId} from './layout'
const props=defineProps<{side:Side;widths:ReturnType<typeof useWidths>}>()
const start=ref<{id:number;x:number;value:number}>()
const sign=props.side==='left'?1:-1
watch([roomKey,layoutId],()=>{start.value=undefined;props.widths.reset()})
function down(e:PointerEvent){
 if(e.button!==0||!e.isPrimary)return
 const el=e.currentTarget as HTMLElement
 el.focus({preventScroll:true})
 el.setPointerCapture(e.pointerId)
 start.value={id:e.pointerId,x:e.clientX,value:props.widths[props.side]}
}
function move(e:PointerEvent){
 const s=start.value
 if(s?.id===e.pointerId)props.widths.move(props.side,s.value+(e.clientX-s.x)*sign)
}
function up(e:PointerEvent){
 if(start.value?.id!==e.pointerId)return
 move(e)
 if(e.clientX!==start.value.x)props.widths.save(props.side,props.widths[props.side])
 start.value=undefined;props.widths.reset()
}
function key(e:KeyboardEvent){
 if(e.key==='Home')props.widths.save(props.side)
 else if(e.key==='ArrowRight'||e.key==='ArrowLeft')props.widths.save(props.side,props.widths[props.side]+(e.key==='ArrowRight'?1:-1)*sign*(e.shiftKey?16:4))
 else return
 e.preventDefault();e.stopPropagation()
}
</script>
<template>
<div role="separator" tabindex="0" aria-orientation="vertical" :aria-label="side==='left'?'调整消息列表宽度':'调整概览与任务宽度'"
 :aria-valuemin="min[side]" :aria-valuemax="widths.limit(side)" :aria-valuenow="widths[side]" title="拖动或按左右键调整宽度，双击或 Home 还原"
 class="grip" :class="[side,{dragging:start}]" @pointerdown.prevent.stop="down" @pointermove="move" @pointerup="up"
 @lostpointercapture="start=undefined;widths.reset()" @dblclick.prevent="widths.save(side)" @keydown="key" @dragstart.prevent.stop/>
</template>
<style scoped>
.grip{position:absolute;inset-block:0;width:9px;cursor:col-resize;touch-action:none;user-select:none;z-index:4;outline:none}
.grip.left{right:-5px}.grip.right{left:-5px}
.grip:is(:hover,:focus-visible,.dragging)::after{content:"";position:absolute;inset:0 3px;border-radius:4px;background:var(--accent)}
</style>
