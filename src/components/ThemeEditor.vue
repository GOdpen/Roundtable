<script setup lang="ts">
import {ImagePlus,Upload,Download,Check,RotateCcw} from 'lucide-vue-next'
import {bridge} from '../bridge'
import {ui,notify,attempt} from './ui'
import Portrait from './Portrait.vue'
import {frames,fonts,look,themes,changeLook,scalePng,preset,current,resetLook,exportTheme,importTheme} from './theme'
function color(e:Event){void attempt(()=>changeLook({accent:(e.target as HTMLInputElement).value}))}
function radius(e:Event){void attempt(()=>changeLook({radius:Number((e.target as HTMLInputElement).value)}))}
function face(e:Event){void attempt(()=>changeLook({face:(e.target as HTMLSelectElement).value as keyof typeof fonts}))}
function frame(e:Event){void attempt(()=>changeLook({frame:(e.target as HTMLSelectElement).value as keyof typeof frames}))}
function spacing(e:Event){void attempt(()=>changeLook({spacing:Number((e.target as HTMLInputElement).value)}))}
function background(e:Event){
 const input=e.target as HTMLInputElement,file=input.files?.[0]
 input.value=''
 if(file)void attempt(async()=>changeLook({wallpaper:await scalePng(file)}))
}
function restore(){
 if(confirm('恢复鸢尾主题、默认聊天字体、头像框、消息间距和气泡，并移除自定义背景？'))void attempt(resetLook)
}
async function load(){
 await attempt(async()=>{
  const value=await bridge.importJson()
  if(value===null)return
  await importTheme(value)
  notify('已应用主题')
 })
}
async function save(){
 await attempt(async()=>{
  if(await bridge.exportJson('圆桌主题.json',exportTheme()))notify('主题已导出')
 })
}
</script>
<template>
 <div class="row"><h2 class="grow">界面主题</h2><button class="link" @click="load"><Upload :size="14"/>导入</button><button class="link" title="包含当前聊天背景" @click="save"><Download :size="14"/>导出</button></div>
 <div class="themes">
  <button v-for="t in themes" :key="t.id" :class="{chosen:ui.theme===t.id}" @click="attempt(()=>preset(t.id))">
   <span class="theme-swatch" :style="{background:t.bg,borderColor:t.rail}"><i :style="{background:ui.theme===t.id&&look.accent?'var(--accent)':t.accent}"></i></span>
   <span class="row spread">{{t.name}}<Check v-if="ui.theme===t.id" :size="15"/></span>
  </button>
 </div>
 <div class="theme-preview">
  <img v-if="look.wallpaper" :src="look.wallpaper" alt="">
  <div class="row preview-line"><Portrait avatar="avatar-1" :size="34"/><span class="bubble">今晚，书店开到几点？</span></div>
  <div class="own row preview-line"><span class="bubble">凌晨两点，给你留盏灯。</span><Portrait name="我" color="var(--accent)" :size="34"/></div>
 </div>
 <div class="theme-controls">
  <label class="row spread">聊天字体<select :value="look.face" @change="face"><option v-for="(item,key) in fonts" :key="key" :value="key">{{item.name}}</option></select></label>
  <label class="row"><span class="grow">聊天字号</span><input type="range" v-model.number="ui.font" min="13" max="21"><span>{{ui.font}} px</span></label>
  <div class="row"><label class="row grow spread">强调色<input aria-label="强调色" type="color" :value="look.accent||current.accent" @change="color" title="自动调整对比度"></label><button class="link" @click="attempt(()=>changeLook({accent:''}))">还原</button></div>
  <label class="row"><span class="grow">气泡圆角</span><input type="range" min="3" max="24" :value="look.radius" @input="radius"><span>{{look.radius}} px</span></label>
 </div>
 <div class="theme-controls">
  <label class="row spread">头像框<select aria-label="头像框" :value="look.frame" @change="frame"><option v-for="(label,key) in frames" :key="key" :value="key">{{label}}</option></select></label>
  <label class="row"><span class="grow">消息间距</span><input type="range" aria-label="消息间距" min="8" max="36" :value="look.spacing" @input="spacing"><span>{{look.spacing}} px</span></label>
 </div>
 <div class="row"><strong class="grow">聊天背景</strong><label class="outline image-button"><ImagePlus :size="15"/>选择 PNG<input type="file" hidden accept="image/png" @change="background"></label><button class="link" @click="attempt(()=>changeLook({wallpaper:''}))">恢复默认</button></div>
 <div class="row spread"><small>导出包含缩小的聊天背景，不含侧栏标志和会话内容。</small><button class="link" @click="restore"><RotateCcw :size="13"/>重置主题</button></div>
</template>
<style scoped>
.themes{margin-bottom:0}
.theme-controls{display:grid;grid-template-columns:1fr 1fr;gap:13px 8%;font-size:13px;font-weight:600}
.theme-controls input[type=range]{width:44%;padding-inline:0}
.theme-controls input[type=color]{padding:2px;width:45px;height:29px;cursor:pointer}
.theme-controls .row>span:last-child{font-weight:400;color:var(--muted);min-width:36px;text-align:right}
.theme-preview{background:var(--white);position:relative;isolation:isolate;overflow:hidden;border:1px solid var(--line);border-radius:11px;display:flex;flex-direction:column;align-items:flex-start;padding:17px 22px;gap:var(--message-space)}
.preview-line{gap:12px}
.theme-preview img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:-1;opacity:.22}
.theme-preview .own{align-self:flex-end}
.theme-preview .bubble{display:inline-block}
@media(max-width:980px){.theme-controls{grid-template-columns:1fr}}
</style>
