'use strict'
const { contextBridge, ipcRenderer, webUtils } = require('electron')

const methods = [
  'migration','previewMarkdown',
  'holdInfo', 'holdThread', 'releaseThread', 'allowActive', 'permission', 'setPermission', 'clearPermissions',
  'inkList', 'inkSupport', 'inkWatch', 'inkControl', 'inkStart', 'inkSeek', 'inkReplay', 'inkResume',
  'inkReveal', 'inkExport', 'inkAttachment', 'inkFork', 'inkStudio', 'design', 'art',
  'pickAgentFile', 'agentFileInfo', 'revealAgentFile',
  'studioAvailability', 'studioImage', 'startStudio', 'stopStudio', 'exportAvatar',
  'pickDirectories', 'attachPaths', 'previewFile', 'verifyFiles',
  'load', 'save', 'status', 'models', 'capabilities', 'threads', 'turns', 'fork',
  'run', 'stop', 'answer', 'pickFolder', 'pickFiles', 'reveal', 'exportJson', 'importJson', 'exportText',
]
const api = {}
api.onMigrationProgress=listener=>{
  const notify=(_event,payload)=>listener(payload)
  ipcRenderer.on('roundtable:migrationProgress',notify)
  return ()=>ipcRenderer.removeListener('roundtable:migrationProgress',notify)
}
for (const method of methods) api[method] = (...args) => ipcRenderer.invoke('roundtable:' + method, ...args)
// Capture native pointer and keyboard button activation in the isolated
// world. A synthetic event, another UI element, or a later task cannot write.
let copyClick
window.addEventListener('click', event => {
  copyClick = undefined
  if (!event.isTrusted || !(event.target instanceof Element)) return
  const button = event.target.closest('button[data-copy-text]:enabled')
  if (!button) return
  copyClick = { event, kind: button.dataset.copyText }
  setTimeout(() => { if (copyClick?.event === event) copyClick = undefined }, 0)
}, true)
api.copyText = async (kind, text) => {
  const click = copyClick
  copyClick = undefined
  if (!click || click.kind !== kind || click.event.eventPhase === 0 || typeof text !== 'string')
    throw new Error('请点击相应的复制按钮。')
  return ipcRenderer.invoke('roundtable:copyText', kind, text)
}
api.attachFiles = async files => {
  const items = []
  let bytes = 0
  if (files.length > 24) throw new Error('每次最多添加 24 个文件。')
  for (const file of files) {
    const path = webUtils.getPathForFile(file)
    if (path) items.push({ path })
    else {
      bytes += file.size
      if (bytes > 24 * 1024 * 1024) throw new Error('无原路径的附件每次最多粘贴 24 MB。')
      items.push({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })
    }
  }
  return ipcRenderer.invoke('roundtable:attachFiles', items)
}
api.onClosing = listener => {
  const notify = () => listener()
  ipcRenderer.on('roundtable:closing', notify)
  return () => ipcRenderer.removeListener('roundtable:closing', notify)
}
api.onArtEvent = listener => {
  const forward = (_event, payload) => listener(payload)
  ipcRenderer.on('roundtable:art', forward)
  return () => ipcRenderer.removeListener('roundtable:art', forward)
}
api.onInkEvent = listener => {
  const forward = (_event, payload) => listener(payload)
  ipcRenderer.on('roundtable:ink', forward)
  return () => ipcRenderer.removeListener('roundtable:ink', forward)
}
api.confirmClose = saved => ipcRenderer.send('roundtable:confirmClose', saved)
api.onEvent = listener => {
  const forward = (_event, payload) => listener(payload)
  ipcRenderer.on('roundtable:event', forward)
  return () => ipcRenderer.removeListener('roundtable:event', forward)
}
contextBridge.exposeInMainWorld('roundtable', api)
