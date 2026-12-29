<script setup lang="ts">
import { computed,watch } from 'vue'
import {localImages,loadLocalImages} from '../studio/references'
const props = withDefaults(defineProps<{ avatar?: string; name?: string; color?: string; size?: number }>(), { size: 40 })
watch(()=>props.avatar,v=>{if(v==='white-dragon')void loadLocalImages()},{immediate:true})
const picture = computed(() => /^(data:image\/(png|jpg|jpeg|webp|gif);base64,|blob:)/i.test(props.avatar || '') ? props.avatar : '')
const styleId = computed(() => Number(/^avatar-([1-8])$/.exec(props.avatar || '')?.[1]))
const palettes = [
 ['#ffdf9a','#583436','#ad5943','#fffbdb','#dc732e','#ffd1ac'],
 ['#b3d6ff','#243251','#3c5080','#4281da','#d9edff','#ffceae'],
 ['#ffc8cd','#542b4a','#a44763','#f6eadd','#e24969','#ffcfb3'],
 ['#a5dfd1','#153739','#396167','#31665d','#f2e9c8','#eaa37b'],
 ['#cfc3ff','#433266','#9378cd','#8179de','#fff4f1','#f9c1a1'],
 ['#ffd0a1','#6c3a2b','#cd7047','#fff3df','#f4924a','#bd7854'],
 ['#f3ccfc','#232342','#4b4377','#5b4d88','#f4d477','#ebb28d'],
 ['#caeaac','#334435','#829063','#e6f7db','#397b62','#ffd0ab']
]
const p = computed(() => palettes[styleId.value - 1] || palettes[0])
</script>
<template>
<span class="portrait" :style="{width:size+'px',height:size+'px',background:color || '#8c8baf',fontSize:size*.42+'px'}" role="img" :aria-label="name">
<img v-if="avatar==='white-dragon'&&localImages.soft" :src="localImages.soft" alt=""><img v-else-if="picture" :src="picture" alt="">
<svg v-else-if="styleId" viewBox="0 0 96 96" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
 <rect width="96" height="96" :fill="p[0]"/>
 <path d="M0 60Q40 35 96 48V96H0Z" fill="#fff" opacity=".23"/>
 <g :transform="styleId%2===0?'translate(96 0) scale(-1 1)':''">
 <g :fill="p[1]">
 <path v-if="styleId%2" d="M16 82Q9 72 15 55C16 34 12 9 44 8Q74 6 77 39C75 62 92 63 81 82Z"/>
 <path v-else d="M22 51Q10 35 22 20L19 15L35 14Q49 3 63 10L61 6Q84 16 77 42L73 56L29 65Z"/>
 <circle v-if="styleId===1 || styleId===5" cx="23" cy="20" r="15"/>
 </g>
 <path d="M10 97Q13 78 39 74L62 74Q85 79 90 97" :fill="p[3]"/>
 <path d="M29 78L46 96H59L69 77L56 73L40 73Z" :fill="p[4]"/>
 <path d="M39 60L38 76Q50 88 59 75L58 61Z" :fill="p[5]"/>
 <path d="M39 65L58 65L58 73Q46 74 39 68Z" fill="#ad503e" opacity=".4"/>
 <circle cx="26" cy="48" r="8" :fill="p[5]"/>
 <path d="M27 39Q33 17 54 19C74 21 76 37 73 54Q71 69 57 71Q42 74 31 60Z" :fill="p[5]"/>
 <g fill="#c85952" opacity=".36"><ellipse cx="39" cy="55" rx="6" ry="3"/><ellipse cx="70" cy="54" rx="4" ry="2.5"/></g>
 <g :fill="p[1]">
 <path v-if="styleId===1||styleId===7" d="M21 39C19 24 27 14 48 14Q74 15 75 42Q64 36 61 25L64 37Q51 33 48 26Q42 38 32 42L30 53Z"/>
 <path v-else-if="styleId===3||styleId===5" d="M17 41Q11 7 52 8Q76 12 76 41L64 38L60 27L59 38L39 38L40 28L33 41L28 69Q16 60 17 41Z"/>
 <path v-else d="M19 32Q28 10 49 13Q72 10 78 35Q68 34 60 27Q57 33 47 36L49 29Q44 35 31 39L29 50L24 38Z"/>
 <ellipse cx="43" cy="48" rx="2.4" ry="3.8"/><ellipse cx="66" cy="47" rx="2.2" ry="3.5"/>
 </g>
 <g stroke-linecap="round" fill="none" stroke-width="2">
 <path d="M37 42L46 41M62 40L69 41" :stroke="p[1]"/>
 <path d="M56 48L58 54H55M49 60Q55 64 61 59" stroke="#b36051"/>
 <path d="M29 24Q36 16 48 16M52 16L56 17" :stroke="p[2]" stroke-width="4"/>
 <g v-if="[2,5,8].includes(styleId)" :stroke="p[1]" stroke-width="2.6"><circle cx="42" cy="48" r="9"/><circle cx="66" cy="47" r="9"/><path d="M51 47H57M33 46L25 43"/></g>
 <path v-if="styleId===1" d="M17 27L25 15" stroke="#fbab50" stroke-width="5"/>
 <path v-if="styleId===3||styleId===7" d="M21 35L29 29M23 40L31 34" stroke="#ffeaba" stroke-width="3"/>
 <path v-if="styleId===4" d="M37 62Q57 82 70 58L64 68Q47 78 37 62" :stroke="p[1]" stroke-width="3"/>
 </g>
 <circle v-if="styleId%2" cx="25" cy="56" r="3.5" fill="#fff9d2"/>
 <path d="M22 96L23 87M76 96L76 88" stroke="#111" opacity=".14" stroke-width="3" stroke-linecap="round"/>
 </g>
</svg>
<template v-else>{{name?.slice(0,1)||'我'}}</template>
</span>
</template>
<style scoped>
.portrait{flex:none;display:inline-grid;place-items:center;color:white;border-radius:50%;overflow:hidden;vertical-align:middle;font-weight:600}
.portrait svg,.portrait img{width:100%;height:100%;object-fit:cover}
</style>
