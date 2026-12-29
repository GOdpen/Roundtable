<script setup lang="ts">
import {ref,computed,reactive,watch} from 'vue'
import {Search,X} from 'lucide-vue-next'
import type {Capabilities, CapabilityItem} from '../bridge'
const props=defineProps<{catalog:Capabilities}>()
const categories={skills:'技能',mcp:'MCP 服务',apps:'应用'}
type Category=keyof typeof categories
const search=ref('')
const expanded=reactive({skills:false,mcp:false,apps:false})
const limit=reactive({skills:50,mcp:50,apps:50})
const ordered=computed(()=>{
 function entries(key:Category){
  return props.catalog[key].slice().sort((a,b)=>Number(!!b.enabled)-Number(!!a.enabled))
    .map(item=>({item,needle:[item.name,item.detail,item.status].join(' ').toLowerCase()}))
 }
 return {skills:entries('skills'),mcp:entries('mcp'),apps:entries('apps')}
})
const visible=computed(()=>{
 const q=search.value.toLowerCase().trim()
 function filter(key:Category){
  const items=ordered.value[key]
  return q?items.filter(({needle})=>needle.includes(q)):items
 }
 return {skills:filter('skills'),mcp:filter('mcp'),apps:filter('apps')}
})
watch([search,()=>props.catalog],()=>{limit.skills=limit.mcp=limit.apps=50})
function toggle(key:Category,e:Event){
 expanded[key]=(e.currentTarget as HTMLDetailsElement).open
 if(!expanded[key])limit[key]=50
}
function status(item:CapabilityItem,key:Category){
 if(key==='apps'&&item.enabled)return '已启用'
 return item.status||'目录已列出'
}
</script>
<template>
<div class="caps stack">
 <p class="hint">以下为 Codex 返回的目录与状态。实际调用还取决于会话权限和账号授权。</p>
 <label class="search"><Search :size="16"/><input v-model="search" type="search" placeholder="筛选技能、MCP 服务和应用" aria-label="筛选工具与技能"><button v-if="search" class="icon tiny" title="清除" @click="search=''"><X/></button></label>
 <details v-for="(name,key) in categories" :key="key" @toggle="toggle(key,$event)">
  <summary>{{name}} <small>{{visible[key].length}}{{search?' / '+catalog[key].length:''}}</small></summary>
  <template v-if="expanded[key]">
   <p v-if="catalog.errors[key]" class="danger break">{{catalog.errors[key]}}</p>
   <p v-if="!visible[key].length&&!catalog.errors[key]" class="hint">{{search?'暂无匹配项':'目录中没有此类项目'}}</p>
   <div class="scroll cap-items" :key="search">
    <div v-for="({item},i) in visible[key].slice(0,limit[key])" :key="i" class="model-row">
     <div class="row"><strong class="trim grow" :title="item.name">{{item.name}}</strong><span :class="item.enabled?'tag':'muted small'">{{status(item,key)}}</span></div>
     <small v-if="item.detail" class="break">{{item.detail}}</small>
    </div>
   </div>
   <button v-if="limit[key]<visible[key].length" class="link more" @click="limit[key]+=50">加载更多 · 已显示 {{limit[key]}} / {{visible[key].length}}</button>
  </template>
 </details>
</div>
</template>
<style scoped>
.caps{gap:10px}
summary{padding:7px 0;font-weight:600}
summary small{margin-left:5px;font-weight:400}
.cap-items{max-height:36vh;padding-right:7px}
.more{margin:10px 0}
</style>
