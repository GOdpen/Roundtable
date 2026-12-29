<script setup lang="ts">
import {reactive} from 'vue'
import {ImagePlus,Undo2} from 'lucide-vue-next'
import {store} from '../store'
import {cleanRP} from '../core/interaction'
import {compactImage} from './images'
import {ui,close,sceneHistory} from './ui'
import Portrait from './Portrait.vue'
const room=store.room
const {scene,identity}=reactive(cleanRP(room.rp))
const actor=ui.modal==='identity'
function undo(){
 const previous=sceneHistory.get(room.id)
 if(previous)Object.assign(scene,previous)
}
function commit(){
 if(actor)room.rp.identity={...identity,name:identity.name.trim()}
 else {
  sceneHistory.set(room.id,{...room.rp.scene})
  if(sceneHistory.size>12)sceneHistory.delete(sceneHistory.keys().next().value!)
  room.rp.scene={...scene}
 }
 close()
}
</script>
<template>
<div class="modal-body scroll stack">
 <template v-if="actor">
  <div class="row">
   <Portrait :name="identity.name||'我'" :avatar="identity.avatar" :size="56"/>
   <label class="outline image-button"><ImagePlus :size="15"/>更换头像<input hidden type="file" accept="image/png,image/webp,image/jpeg" @change="compactImage($event,v=>identity.avatar=v)"></label>
   <button v-if="identity.avatar" class="link" @click="identity.avatar=''">移除</button>
  </div>
  <div class="pair">
   <label class="field">我的姓名<input v-model="identity.name" maxlength="40" placeholder="我"></label>
   <label class="field">希望被称呼为<input v-model="identity.address" maxlength="40"></label>
  </div>
  <label class="field">外貌<textarea v-model="identity.appearance" rows="2" maxlength="500"></textarea></label>
  <label class="field">背景<textarea v-model="identity.background" rows="4" maxlength="2000"></textarea></label>
  <p class="hint">仅作用于本会话的 RP。已发送消息保留原署名和头像。</p>
 </template>
 <template v-else>
  <label class="field">地点<input v-model="scene.location" placeholder="例如，街角的深夜书店" maxlength="120"></label>
  <div class="pair">
   <label class="field">时间<input v-model="scene.time" maxlength="120"></label>
   <label class="field">天气<input v-model="scene.weather" maxlength="120"></label>
  </div>
  <label class="field">环境描述<textarea v-model="scene.details" rows="3" maxlength="4000"></textarea></label>
  <div class="row">
   <label class="outline image-button"><ImagePlus :size="15"/>{{scene.image?'更换背景':'导入场景背景'}}<input hidden type="file" accept="image/png,image/webp,image/jpeg" @change="compactImage($event,v=>scene.image=v,1600)"></label>
   <button v-if="scene.image" class="link" @click="scene.image=''">移除</button>
   <label class="row small"><input type="checkbox" v-model="scene.hidden">隐藏场景</label>
  </div>
  <template v-if="scene.image">
   <img class="scene-preview" :src="scene.image" alt="背景预览" :style="{opacity:scene.opacity}">
   <label class="row small">背景不透明度<input type="range" class="grow" min="0" max=".65" step=".01" v-model.number="scene.opacity">{{Math.round(scene.opacity*100)}}%</label>
  </template>
  <p class="hint">背景只在本地展示。隐藏后也不会在后续发言中附加场景描述。</p>
 </template>
</div>
<footer class="modal-footer">
 <button v-if="!actor&&sceneHistory.has(room.id)" class="link" @click="undo"><Undo2 :size="15"/>撤销上次修改</button>
 <div class="grow"></div><button class="outline" @click="close">取消</button><button class="primary" @click="commit">{{actor?'保存身份':'保存场景'}}</button>
</footer>
</template>
<style scoped>.scene-preview{border-radius:10px;display:block;width:100%;max-height:150px;object-fit:cover}</style>
