<script setup lang="ts">
import {computed,ref,onMounted} from 'vue'
import {Search,RefreshCw,Check} from 'lucide-vue-next'
import {store} from '../store'
import {date} from './ui'
import type {ThreadInfo} from '../types'
defineProps<{ids:string[]}>()
defineEmits<{pick:[thread:ThreadInfo]}>()
const query=ref(''),loading=ref(false)
const list=computed(()=>store.threads.filter(t=>[t.title,t.cwd,t.preview,t.id].join(' ').toLowerCase().includes(query.value.trim().toLowerCase())))
async function load(more=false){loading.value=true;await store.refreshThreads(more);loading.value=false}
onMounted(()=>{if(!store.threads.length)void load()})
</script>
<template>
<div class="stack">
 <div class="row"><label class="search grow"><Search :size="15"/><input placeholder="按标题或工作区筛选已加载的旧聊" v-model="query"></label><button class="icon" title="刷新旧聊" @click="load()"><RefreshCw :class="{spin:loading}"/></button></div>
 <div class="pick-list scroll">
  <button v-for="t in list" :key="t.id" class="row pick-row" :class="{selected:ids.includes(t.id)}" @click="$emit('pick',t)">
   <div class="grow"><strong class="trim">{{t.title}}</strong><small class="trim" :title="t.cwd">{{t.cwd || '默认工作区'}}</small></div><small>{{date(t.updatedAt,true)}}</small><Check v-if="ids.includes(t.id)" :size="15"/>
  </button>
  <p class="hint" v-if="!list.length">{{loading?'正在读取 Codex 会话…':'没有匹配的旧聊。请检查 AI 连接，或加载更多会话。'}}</p>
  <button v-if="store.moreThreads" class="outline full" :disabled="loading" @click="load(true)">加载更多</button>
 </div>
</div>
</template>
