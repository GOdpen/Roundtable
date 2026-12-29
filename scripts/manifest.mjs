// Positive list shared by source staging and the portable application.
// Review changes here before adding files, including generated artwork.
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'

export const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
if(path.resolve('.')!==root) throw Error('请在项目根目录运行此脚本。')
export const readJson = file => JSON.parse(fs.readFileSync(file,'utf8'))
export const {name,productName,version}=readJson('package.json')
if(!/^\d+\.\d+\.\d+$/.test(version)||name!=='roundtable-desktop'||productName!=='圆桌') throw Error('请核对应用名和版本。')
const groups = {
  '':'.gitignore README.md 使用说明.md index.html package.json package-lock.json tsconfig.json vite.config.ts',
  scripts:'dev.mjs icon.mjs portable.mjs release-windows.ps1 manifest.mjs audit.mjs source.mjs',
  public:'night-reading.png roundtable.svg',
  electron:'access.cjs art.cjs catalog.cjs design-library.cjs design.cjs ink-canvas.cjs ink-director.cjs ink-documents.cjs ink-execution.cjs ink-paths.cjs ink-records.cjs ink-transfer.cjs ink-vision.cjs ink.cjs main.cjs migration.cjs migration-config.cjs migration-data.cjs planner.cjs preload.cjs roundtable.png rpc.cjs runs.cjs storage.cjs studio.cjs sunburst.cjs',
  ink:'LICENSE NOTICE.md package.json',
  'ink/engine':'brush.js compositor.js force.js hanzi.js mark-fields.js media.js oil.js page.html pen.js psd.js stroke-limits.js title.js trace.js watercolor.js xuan.js',
  'ink/licenses':'ag-psd-LICENSE.txt base64-js-LICENSE.txt hanzi-writer-data-ARPHICPL.TXT.txt pako-LICENSE.txt',
  'ink/live':'job.cjs registry.cjs',
  'ink/live/examples':'moon.json',
  src:'App.vue artContract.ts bridge.ts inkContract.ts main.ts migrationContract.ts store.ts types.ts',
  'src/components':[
    'CapabilityList.vue ChatDesk.vue Choice.vue Composer.vue DeleteRecord.vue Dialogs.vue DockModules.vue Expressions.vue FileLink.vue fileNames.ts images.ts',
    'Initiative.vue Invite.vue layout.ts LayoutEditor.vue Library.vue MemberSettings.vue MessageBody.vue messageFormat.ts MigrationDesk.vue navigation.ts PaneHandle.vue',
    'Permissions.vue PersonEditor.vue Portrait.vue Preview.vue ProfileMode.vue RoleSettings.vue RoomIcon.vue Switcher.vue theme.ts ThemeEditor.vue Threads.vue Timeline.vue Tools.vue ui.ts widths.ts',
  ].join(' '),
  'src/core':'context.ts demo.ts discussion.ts entities.ts interaction.ts metrics.ts migration.ts references.ts restore.ts',
  'src/painting':[
    'room.ts StudioChat.vue studio.css ArtCrop.vue ArtVision.vue',
    'annotations.ts ArtistTools.vue atelier.ts BrushTools.vue CreationForm.vue CreativeStudio.vue design.css designBridge.ts DesignDesk.vue DrawingSurface.vue',
    'InkDock.vue Inspector.vue jobs.ts LayerStudio.vue LayerTools.vue PaperLibrary.vue PaperOutput.vue PressureGraph.vue Timeline.vue VisionPanel.vue',
  ].join(' '),
  'src/studio':'canvas.ts references.ts',
  'src/styles':'base.css chat.css composer.css tools.css workbench.css',
  'src/workflow':'FlowStudio.vue graph.ts runner.ts studio.css',
}
export const sourceFiles=Object.entries(groups).flatMap(([folder,names])=>names.split(' ').map(n=>folder?folder+'/'+n:n)).sort()
export const coreFiles=sourceFiles.filter(f=>/^(?:electron|ink)\//.test(f))
export const targetName=productName+'-'+version+'-win32-x64'
export const sourceName='source-'+version
export const outDir=path.join(root,'release',targetName)
export const zipName=productName+'-'+version+'-Windows-x64.zip'
export function regular(file){
  const actual=path.resolve(file)
  if(!actual.startsWith(root+path.sep)||!fs.lstatSync(actual).isFile()||fs.realpathSync.native(actual).toLowerCase()!==actual.toLowerCase())
    throw Error('清单只允许项目内普通文件 '+file)
}
export function safeFolder(dir){
  const expected=path.resolve(dir)
  if(!expected.startsWith(root+path.sep))throw Error('目录不在项目内。')
  fs.mkdirSync(expected,{recursive:true})
  if(fs.realpathSync.native(expected).toLowerCase()!==expected.toLowerCase())throw Error('拒绝目录链接。')
}
export function walk(dir,relative=''){
  const result=[]
  for(const e of fs.readdirSync(path.join(dir,relative),{withFileTypes:true})){
    const file=relative?relative+'/'+e.name:e.name
    if(e.isDirectory()&&!e.isSymbolicLink())result.push(...walk(dir,file))
    else if(e.isFile())result.push(file)
    else throw Error('目录中发现链接或特殊文件 '+file)
  }
  return result.sort()
}
export function assertClean(file) {
  regular(file)
  if(!/\.(?:ts|vue|m?js|cjs|json|css|svg|html|md|ps1)$/i.test(file))return
  const body=fs.readFileSync(file,'utf8')
  if(/(?:^|[^a-z])[a-z]:[\\/]+(?:users|documents and settings|aiagent|windows|program files(?: \(x86\))?)[\\/]|\/(?:home|Users)\/[\w.-]+\/|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\b(?:sk-[a-zA-Z0-9_-]{28,}|gh[pousr]_[a-zA-Z0-9]{34,})\b/im.test(body))
    throw Error('疑似本机路径或凭据，请单独检查 '+file)
}
export function checkSource() {
  for(const file of sourceFiles)assertClean(file)
  const extras=['src','electron','ink','scripts'].flatMap(folder=>walk(folder).map(f=>folder+'/'+f)).filter(f=>!sourceFiles.includes(f))
  if(extras.length)throw Error('发现未审文件，请先核对清单：'+extras.join('、'))
  if(readJson('ink/package.json').type!=='commonjs')throw Error('画室运行时必须保留 commonjs。')
  const lock=readJson('package-lock.json')
  if(version!==lock.version||version!==lock.packages[''].version)throw Error('锁文件版本不一致。')
}
export function copyEntries(from,to,files) {
  for(const file of files){
    const destination=path.join(to,file),src=path.join(from,file)
    regular(src)
    fs.mkdirSync(path.dirname(destination),{recursive:true})
    fs.copyFileSync(src,destination,fs.constants.COPYFILE_EXCL)
  }
}
export function bundleFiles() {
  const rows=readJson('dist/.vite/roundtable-files.json')
  const must=['index.html','night-reading.png','roundtable.svg']
  if(!Array.isArray(rows)||!must.every(k=>rows.includes(k))||!rows.some(f=>f.endsWith('.js')))throw Error('前端构建记录不完整。')
  for(const f of rows){
    if(!must.includes(f)&&!/^assets\/[\w.-]+\.(?:css|js|woff2?|ttf|svg|png|jpg)$/.test(f))
      throw Error('前端构建记录中出现未知资源 '+f)
    assertClean(path.join('dist',f))
  }
  return rows.map(f=>'dist/'+f)
}
export const runtimeFile= /^(?:locales\/[\w-]+\.pak|LICENSE|LICENSES\.chromium\.html|version|vk_swiftshader_icd\.json|[\w-]+\.(?:bin|dat|dll|pak))$/
export async function sha256(file){
  const hash=createHash('sha256')
  for await (const bytes of fs.createReadStream(file))hash.update(bytes)
  return hash.digest('hex')
}
export async function inventory(dir,files){
  const lines=[]
  for(const file of files)lines.push(await sha256(path.join(dir,file))+'  '+file)
  return lines.join('\n')+'\n'
}
export function appInventory(folder){
  const files=walk(folder)
  const base='resources/app/'
  const mainFiles=['package.json',...coreFiles,...bundleFiles()]
  const allowed=new Set(['README.md','使用说明.md','THIRD-PARTY-NOTICES.txt',productName+'.exe',...mainFiles.map(f=>base+f)])
  for(const file of files){
    if(!allowed.has(file)&&!runtimeFile.test(file))throw Error('便携包存在额外文件 '+file)
    allowed.delete(file)
  }
  if(allowed.size)throw Error('便携包缺少 '+[...allowed].join('、'))
  for(const file of ['locales/zh-CN.pak','resources.pak','LICENSE','LICENSES.chromium.html','version']){
    if(!files.includes(file))throw Error('Electron 缺少 '+file)
  }
  const expected=readJson('package-lock.json').packages['node_modules/electron'].version
  if(fs.readFileSync(path.join(folder,'version'),'utf8').trim()!==expected)throw Error('便携目录的 Electron 版本不符合锁文件。')
  return files
}
