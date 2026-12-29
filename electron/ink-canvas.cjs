'use strict'
// Separate memory-only session. No preload, Node, cross-window access or network.
// Only bundled static scripts can run. Renderer arguments are data parsed as JSON.
const {BrowserWindow,session}=require('electron')
const path=require('node:path'),{fileURLToPath}=require('node:url')
const {randomUUID}=require('node:crypto')
const folder=path.resolve(__dirname,'../ink/engine')
const commands=new Set(['compose','marked','trace','title','materialStart','materialNext','checkpoint','poster','replayLoad','replayStep','read'])
class Sheet {
 async open(){
  const ses=session.fromPartition('ink-'+randomUUID(),{cache:false})
  ses.setPermissionRequestHandler((_wc,_perm,reply)=>reply(false))
  ses.setPermissionCheckHandler(()=>false)
  ses.webRequest.onBeforeRequest((d,reply)=>{
   let ok=/^(data:image\/|blob:)/i.test(d.url)
   if(d.url.startsWith('file:')){
    try{const p=fileURLToPath(d.url);ok=path.dirname(p)===folder&&/\.(js|html)$/.test(p)}catch{}
   }
   reply({cancel:!ok})
  })
  ses.on('will-download',e=>e.preventDefault())
  const win=this.win=new BrowserWindow({show:false,skipTaskbar:true,webPreferences:{session:ses,sandbox:true,
   nodeIntegration:false,contextIsolation:true,webSecurity:true,devTools:false,backgroundThrottling:false}})
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  win.webContents.on('will-navigate',e=>e.preventDefault())
  await win.loadFile(path.join(folder,'page.html'))
 }
 async call(key,data={}){
  if(!commands.has(key))throw Error('不支持此绘制请求')
  if(this.closed)throw Error('画布已关闭')
  if(!this.win||this.win.isDestroyed())this.loading=this.open()
  await this.loading
  const value=JSON.stringify([key,data])
  return this.win.webContents.executeJavaScript('window.inkCommand(...JSON.parse('+JSON.stringify(value)+'))')
 }
 close(){this.closed=true;if(this.win&&!this.win.isDestroyed())this.win.destroy()}
}
module.exports={Sheet}
