import {computed,ref} from 'vue'
import {ui} from './ui'
export const themes=[
 {id:'iris',name:'鸢尾',rail:'#20233f',accent:'#6554d9',bg:'#f6f7fb'},
 {id:'jade',name:'青玉',rail:'#153537',accent:'#168372',bg:'#e9f1ef'},
 {id:'night',name:'夜色',rail:'#131729',accent:'#9587f1',bg:'#30364f'}
]
export const fonts={
 yahei:{name:'微软雅黑',family:'"Microsoft YaHei UI","Microsoft YaHei",sans-serif'},
 system:{name:'系统默认',family:'system-ui,"Microsoft YaHei",sans-serif'},
 song:{name:'宋体',family:'"Noto Serif CJK SC","SimSun",serif'},
 kai:{name:'楷体',family:'"KaiTi","STKaiti",serif'}
}
export const frames={none:'无边框',outline:'细线',double:'双环',soft:'柔光'}
type Look={accent:string;radius:number;face:keyof typeof fonts;wallpaper:string;frame:keyof typeof frames;spacing:number}
const defaults=():Look=>({accent:'',radius:14,face:'yahei',wallpaper:'',frame:'none',spacing:18})
const storageKey='rt.look.1'
function validate(value:unknown):Look{
 const fail=()=>new Error('主题格式不支持，请选择圆桌导出的主题文件。')
 if(!value||typeof value!=='object')throw fail()
 const v=value as Look
 const frame=v.frame===undefined?'none':v.frame
 const spacing=v.spacing===undefined?18:v.spacing
 if(typeof frame!=='string'||!Object.hasOwn(frames,frame)||!Number.isInteger(spacing)||spacing<8||spacing>36)throw fail()
 if(typeof v.accent!=='string'||(v.accent&&!/^#[a-f\d]{6}$/i.test(v.accent))
  ||!Number.isInteger(v.radius)||v.radius<3||v.radius>24
  ||typeof v.face!=='string'||!Object.hasOwn(fonts,v.face)
  ||typeof v.wallpaper!=='string'||v.wallpaper.length>1200000
  ||(v.wallpaper&&!/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(v.wallpaper)))throw fail()
 return {accent:v.accent,radius:v.radius,face:v.face,wallpaper:v.wallpaper,frame,spacing}
}
function load(){
 try{return validate(JSON.parse(localStorage.getItem(storageKey)||'null'))}
 catch{return defaults()}
}
export const look=ref(load())
export const current=computed(()=>themes.find(t=>t.id===ui.theme)||themes[0])
function save(next:Look){
 try { localStorage.setItem(storageKey,JSON.stringify(next)) }
 catch{throw new Error('本地主题空间不足，请换用更小的背景图。')}
 look.value=next
}
export function changeLook(patch:Partial<Look>){save(validate({...look.value,...patch}))}
export function preset(id:string){
 changeLook({accent:''});ui.theme=id
}
export function resetLook(){
 save(defaults());ui.theme='iris';ui.font=15
}
function contrast(hex:string,dark:boolean){
 // Keep the selected hue while moving very light or dark accents into a legible range.
 const rgb=[1,3,5].map(pos=>parseInt(hex.slice(pos,pos+2),16))
 function luminance(){
  const linear=rgb.map(c=>c<=10?c/3294.6:((c/255+.055)/1.055)**2.4)
  return .2126*linear[0]+.7152*linear[1]+.0722*linear[2]
 }
 for(let i=0;i<40&&(dark?luminance()<.36:luminance()>.17);i++){
  for(let j=0;j<3;j++)rgb[j]=dark?rgb[j]*.94+15.3:rgb[j]*.94
 }
 return 'rgb('+rgb.map(Math.round).join(',')+')'
}
export const themeStyle=computed(()=>{
 const custom=look.value.accent
 const dark=ui.theme==='night'
 return {
  '--message-space':look.value.spacing+'px',
  '--chat-size':ui.font+'px','--bubble-radius':look.value.radius+'px','--reading-face':fonts[look.value.face].family,
  ...(custom?{
   '--accent':contrast(custom,dark),
   '--accent-hover':dark?'color-mix(in srgb,var(--accent),white 14%)':'color-mix(in srgb,var(--accent),black 14%)',
   '--tint':'color-mix(in srgb,var(--accent) '+(dark?'21%':'11%')+',var(--white))',
   '--own':'color-mix(in srgb,var(--accent) '+(dark?'24%':'13%')+',var(--white))',
   '--rail-selected':'color-mix(in srgb,var(--accent) 40%,var(--rail))'
  }:{})
 }
})
// Import accepts only a re-encoded local PNG and explicit scalar preferences.
export async function scalePng(file:Blob){
 if(!file.size||file.size>16*1024*1024)throw new Error('请选择 16 MB 以内的 PNG 背景图。')
 const header=new DataView(await file.slice(0,24).arrayBuffer())
 if(header.byteLength<24||header.getUint32(0)!==0x89504e47||header.getUint32(4)!==0x0d0a1a0a)throw new Error('仅支持 PNG 背景图。')
 if(header.getUint32(16)*header.getUint32(20)>32000000)throw new Error('背景图尺寸过大，请缩小后重试。')
 const source=await createImageBitmap(file)
 try{
  const canvas=document.createElement('canvas')
  const ctx=canvas.getContext('2d')
  if(!ctx)throw new Error('当前环境无法读取图片。')
  for(const edge of [1024,768,560,408]){
   const ratio=Math.min(1,edge/Math.max(source.width,source.height))
   canvas.width=Math.max(1,Math.round(source.width*ratio));canvas.height=Math.max(1,Math.round(source.height*ratio))
   ctx.imageSmoothingQuality='high';ctx.drawImage(source,0,0,canvas.width,canvas.height)
   const result=canvas.toDataURL('image/png')
   if(result.length<=1200000)return result
  }
  throw new Error('背景图过大，请缩小后重试。')
 }finally{source.close()}
}
export function exportTheme(){
 return {schema:'roundtable-theme-1',preset:current.value.id,size:ui.font,...look.value}
}
export async function importTheme(value:unknown){
 const v=value as ReturnType<typeof exportTheme>
 if(!v||v.schema!=='roundtable-theme-1'||!themes.some(t=>t.id===v.preset)||!Number.isInteger(v.size)||v.size<13||v.size>21)throw new Error('请选择圆桌导出的主题文件。')
 const clean=validate(v)
 if(clean.wallpaper){
  const raw=atob(clean.wallpaper.split(',')[1])
  const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0))
  clean.wallpaper=await scalePng(new Blob([bytes],{type:'image/png'}))
 }
 save(clean);ui.theme=v.preset;ui.font=v.size
}
