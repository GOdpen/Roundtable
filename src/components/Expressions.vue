<script setup lang="ts">
import {X,ImagePlus} from 'lucide-vue-next'
import {compactImage} from './images'
import Portrait from './Portrait.vue'
import type {Expression} from '../types'
defineProps<{value?:Expression[]}>()
const emit=defineEmits<{change:[list:Expression[]]}>()
</script>
<template>
<div class="stack faces">
 <div class="row" v-for="(entry,i) in value" :key="i">
  <label title="更换表情图片" class="image-button"><Portrait :avatar="entry.avatar" :size="36"/><input hidden type="file" accept="image/png,image/jpeg,image/webp" @change="compactImage($event,v=>entry.avatar=v)"></label>
  <input class="grow" v-model="entry.name" placeholder="表情名称，如微笑" maxlength="16">
  <button class="icon" title="移除此表情" @click="emit('change',value!.filter((_,j)=>i!==j))"><X :size="15"/></button>
 </div>
 <label v-if="(value?.length||0)<16" class="outline image-button"><ImagePlus :size="15"/>添加本地表情<input hidden type="file" accept="image/png,image/jpeg,image/webp" @change="compactImage($event,v=>emit('change',[...value||[],{name:'表情'+((value?.length||0)+1),avatar:v}]))"></label>
</div>
</template>
<style scoped>.faces{gap:5px}.faces input{min-width:0}</style>
