<script setup lang="ts">
import {computed} from 'vue'
import {desk,pane,makeDocument,sending} from './room'
import {attempt} from '../components/ui'
const sizes=[['方形',1024,1024],['竖幅',960,1280],['横幅',1280,960],['宽屏',1600,900]] as const
const valid=computed(()=>{const s=desk.value;return [s.width,s.height].every(n=>Number.isInteger(n)&&n>=64&&n<=4096)&&s.width*s.height<=12000000})
async function create(){if(valid.value){const s=desk.value;await makeDocument();if(s===desk.value)pane.value=''}}
</script>
<template>
 <div class="subpanel">
  <div class="sheet-sizes"><button v-for="[label,w,h] in sizes" :key="label" :class="{on:w===desk.width&&h===desk.height}" @click="desk.width=w;desk.height=h"><i :style="{width:w/54+'px',height:h/54+'px'}"/>{{label}}</button></div>
  <div class="row"><label class="grow">宽 · px<input type="number" v-model.number="desk.width" min="64" max="4096"></label><label class="grow">高 · px<input type="number" v-model.number="desk.height" min="64" max="4096"></label></div>
  <small :class="{danger:!valid}">单边 64 至 4096 px，最多 1200 万像素。</small>
  <b>纸色</b>
  <div class="row sheet-colors"><button v-for="c in ['#ffffff','#fffdfa','#f6eee1','#dce3ea','#293044']" :key="c" :class="{on:c===desk.color}" :style="{background:c}" :title="c" @click="desk.color=c"/><input type="color" title="自定纸色" v-model="desk.color"></div>
  <button class="primary" :disabled="!valid||sending" @click="attempt(create)">创建画布</button>
  <small>新建背景、主体、细节三个图层。创建画布不会调用画师。</small>
 </div>
</template>
