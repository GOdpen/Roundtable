<script setup lang="ts">
import type { Room } from '../types'
import { store } from '../store'
import Portrait from './Portrait.vue'
import { BookOpen, Stars, Compass, Layers3, MessagesSquare } from 'lucide-vue-next'
import { computed } from 'vue'
const props=withDefaults(defineProps<{room:Room;size?:number}>(),{size:44})
const person=computed(()=>store.person(props.room.members[0]?.personId || ''))
const motifs=[
 {icon:BookOpen,bg:'#5751a4',fg:'#f8df92'},
 {icon:Stars,bg:'#e2a381',fg:'#fff8e4'},
 {icon:Compass,bg:'#308787',fg:'#d2fff7'},
 {icon:Layers3,bg:'#718ec8',fg:'#ebf5ff'},
 {icon:MessagesSquare,bg:'#9973b5',fg:'#fff5fb'}
]
const motif=computed(()=>motifs[props.room.name.includes('书店')?0:1+Math.max(0,store.rooms.findIndex(r=>r.id===props.room.id))%4])
</script>
<template>
<Portrait v-if="room.direct" :size="size" :name="person?.name||room.name" :avatar="person?.avatar" :color="person?.color"/>
<span v-else class="room-icon" :style="{width:size+'px',height:size+'px',background:motif.bg,color:motif.fg}">
 <component :is="motif.icon" :size="size*.54" :stroke-width="1.9"/>
 <svg v-if="motif.icon===BookOpen" width="12" height="12" viewBox="0 0 12 12" style="position:absolute;top:8%;right:11%"><path d="M10 7A5 5 0 0 1 4 1A5 5 0 1 0 10 7" fill="currentColor"/></svg>
</span>
</template>
<style scoped>
.room-icon{flex:none;display:inline-grid;place-items:center;border-radius:33%;position:relative}
</style>
