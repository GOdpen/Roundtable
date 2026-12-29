'use strict'
// Data crossing the migration boundary is rebuilt field by field. In
// particular, never copy a Local Storage dump, a model connection or grants.
const {digest}=require('./storage.cjs')
const keys=['model','effort','key','font','theme','look','layout']
const modes=['work','chat','rp']
const isObject=v=>v&&typeof v==='object'&&!Array.isArray(v)
const validId=v=>typeof v==='string'&&/^[\w-]{1,120}$/.test(v)&&!(v in Object.prototype)
const string=(v,max=50000)=>typeof v==='string'?v.slice(0,max):''
const num=(v,min,max,def)=>Number.isInteger(v)&&v>=min&&v<=max?v:def
function check(ok,reason='格式无效或缺少必要字段'){if(!ok){const e=Error(reason);e.public=true;throw e}}
const model=v=>typeof v==='string'&&/^[\w./:+-]{1,120}$/.test(v)&&!v.includes('..')&&!v.includes(':')&&!/^sk-/i.test(v)?v:''
const choice=v=>({model:model(v?.model),effort:model(v?.effort)})
const color=v=>/^#[a-f0-9]{6}$/i.test(string(v))?v:''
function picture(v,limit=3000000){
  return typeof v==='string'&&v.length<=limit&&/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[a-z0-9+/]+=*$/i.test(v)?v:''
}
const avatar=v=>/^(avatar-[1-8]|white-dragon)$/.test(string(v))?v:picture(v)
const expressions=v=>(Array.isArray(v)?v:[]).slice(0,16).map(e=>({name:string(e?.name,16).trim(),avatar:avatar(e?.avatar)})).filter(e=>e.name&&e.avatar)
function card(p){
  check(isObject(p)&&string(p.name).trim()&&typeof p.personality==='string','人物卡需要非空名称 name 及文本 personality。')
  const overrides={}
  for(const mode of modes){
    const o=p.overrides?.[mode]
    if(!isObject(o))continue
    const rules={},values={}
    for(const k of ['name','role','personality','tone','examples','agents','model','avatar','expressions']){
      if(['inherit','off','custom'].includes(o.rules?.[k]))rules[k]=o.rules[k]
      values[k]=k==='expressions'?expressions(o[k]):k==='avatar'?avatar(o[k]):k==='model'?model(o[k]):string(o[k])
    }
    overrides[mode]={rules,...values,effort:model(o.effort).slice(0,60)}
  }
  const init=p.initiative
  return {name:p.name.trim(),role:string(p.role,Infinity),personality:p.personality,tone:string(p.tone,Infinity),
    agents:string(p.agents,Infinity),examples:string(p.examples,Infinity),avatar:avatar(p.avatar)||'avatar-1',
    portrait:picture(p.portrait,4000000)||undefined,color:color(p.color)||'#7566C8',expressions:expressions(p.expressions),
    ...choice(p),overrides,initiative:{enabled:false,topics:string(init?.topics,300),limit:num(init?.limit,1,50,2),budget:num(init?.budget,0,10000000,0)}}
}
const heights={members:[112,620],workspace:[68,270],tasks:[60,480],workflow:[64,420],files:[70,410],scene:[56,260],identity:[62,220],canvas:[155,570]}
const icons=['members','room','files','folder','brush','workflow','tasks','actor','star','chat','work','magic']
const label=s=>string(s,24).replace(/[<>\\/:\x00-\x1f]/g,'').trim()
function layout(v){
  check(v?.version===1&&isObject(v.zones),'布局格式或版本不支持。')
  const zones={},seen=new Set()
  for(const zone of ['left','center','right','hidden']){
    check(Array.isArray(v.zones[zone])&&v.zones[zone].length<=32,'布局分区无效。')
    zones[zone]=v.zones[zone].map(b=>{
      check(isObject(b)&&typeof b.id==='string'&&Object.hasOwn(heights,b.id)&&!seen.has(b.id),'布局模块未知或重复。')
      seen.add(b.id)
      const [min,max]=heights[b.id]
      return {id:b.id,title:label(b.title),icon:icons.includes(b.icon)?b.icon:'room',collapsed:b.collapsed===true,
        height:num(b.height,min,max,min),...(b.id==='canvas'&&b.linkedOnly===true?{linkedOnly:true}:{})}
    })
  }
  check(seen.size,'布局没有有效模块。')
  return {version:1,name:label(v.name)||'导入布局',left:num(v.left,214,384,266),right:num(v.right,224,420,264),zones}
}
function layouts(v,local){
  if(v?.version===1&&v.zones){
    const item=layout(v),id='custom-'+digest(JSON.stringify(item)).slice(0,24)
    return {saved:{[id]:item},defaults:{work:id},rooms:{}}
  }
  check(isObject(v?.saved)&&isObject(v.defaults),'布局配置无效。')
  const saved={},defaults={},rooms={}
  const known=id=>typeof id==='string'&&(['standard','role','minimal','creative'].includes(id)||Object.hasOwn(saved,id))
  for(const [id,item] of Object.entries(v.saved)){
    check(validId(id)&&id.startsWith('custom-'),'布局编号无效。')
    saved[id]=layout(item)
  }
  for(const m of modes)if(known(v.defaults[m]))defaults[m]=v.defaults[m]
  if(local)for(const [key,id] of Object.entries(v.rooms||{}))
    if(/^[\w-]+\.(work|chat|rp)$/.test(key)&&known(id))rooms[key]=id
  return {saved,defaults,rooms}
}
function mergeLayouts(before,value){
  const merged=structuredClone(before||{saved:{},defaults:{},rooms:{}})
  const rename=new Map()
  for(const [key,item] of Object.entries(value.saved)){
    const match=Object.keys(merged.saved).find(id=>JSON.stringify(merged.saved[id])===JSON.stringify(item))
    const id=match||(!merged.saved[key]?key:'custom-'+require('node:crypto').randomUUID())
    rename.set(key,id)
    merged.saved[id]=item
  }
  for(const [m,id] of Object.entries(value.defaults))merged.defaults[m]=rename.get(id)||id
  return merged
}
function settings(raw,local=false){
  const next={}
  for(const k of keys){
    if(!Object.hasOwn(raw||{},k))continue
    const v=raw[k]
    if(k==='key'&&['enter','ctrl'].includes(v))next.key=v
    else if(k==='theme'&&['iris','jade','night'].includes(v))next.theme=v
    else if(k==='font'&&num(v,13,21))next.font=v
    else if(k==='model'||k==='effort'){check(v===''||model(v),'模型或强度标识无效。');next[k]=v}
    else if(k==='layout')next.layout=layouts(v,local)
    else if(k==='look'&&isObject(v)){
      const {face,radius,frame='none',spacing=18,wallpaper='',accent=''}=v
      check(['yahei','system','song','kai'].includes(face)&&['none','outline','double','soft'].includes(frame)&&num(radius,3,24)&&num(spacing,8,36)&&
        (accent===''||color(accent))&&(wallpaper===''||picture(wallpaper,1200000)&&wallpaper.startsWith('data:image/png;base64,iVBORw0KGgo')),'主题设置无效。')
      next.look={face,radius,frame,spacing,wallpaper,accent}
    }else check(false,'配置含不支持的设置值。')
  }
  return next
}
function describe(config){
  return Object.fromEntries(Object.entries(config).map(([k,v])=>[k,k==='look'?'配色、字体、背景和消息外观':k==='layout'?Object.keys(v.saved).length+' 个自定义布局及模式默认值':k==='key'?(v==='enter'?'Enter':'Ctrl + Enter'):String(v||'跟随默认')]))
}
module.exports={keys,modes,isObject,validId,string,num,check,choice,color,picture,avatar,card,settings,mergeLayouts,describe}
