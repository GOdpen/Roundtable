<script setup lang="ts">
import {onMounted,onBeforeUnmount,ref} from 'vue'
import {bridge} from '../bridge'
import {attempt,ui} from './ui'
import {FolderOpen} from 'lucide-vue-next'
const src=ref(''),loading=ref(true),error=ref('')
const path=ui.source,name=ui.selected
let active=true
onMounted(async()=>{
 try{
  const data=await bridge.previewFile(path,1400)
  if(active&&data)src.value=data
 }catch(e){error.value=e instanceof Error?e.message:String(e)}
 finally{loading.value=false}
})
onBeforeUnmount(()=>{active=false;src.value=''})
</script>
<template>
<div class="modal-body scroll stack">
 <img v-if="src" class="preview" :src="src" :alt="name">
 <p v-else class="hint break">{{loading?'读取图片中…':error||'无法预览图片，请检查原文件。'}}</p>
 <p class="hint break">{{path}}</p>
 <button class="outline" @click="attempt(()=>bridge.reveal(path))"><FolderOpen :size="15"/>在文件夹中定位</button>
</div>
</template>
<style scoped>.preview{max-width:100%;max-height:61vh;object-fit:contain;border-radius:10px}</style>
