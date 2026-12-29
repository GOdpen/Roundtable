// Bundle only allowlisted application files and the locked local Electron runtime.
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import {checkSource,appInventory,coreFiles,copyEntries,bundleFiles,targetName,zipName,runtimeFile,sha256,safeFolder} from './manifest.mjs'
import path from 'node:path'
import electron from 'electron'
import { NtExecutable, NtExecutableResource, Resource, Data } from 'resedit'
import { ico } from './icon.mjs'

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'))
const { name, version, productName, main, type } = readJson('package.json')
if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('请使用 Windows x64 构建便携包。')
if (!fs.existsSync('dist/index.html')) throw new Error('请先运行 npm run build。')
checkSource()
safeFolder('.local')
const root = path.resolve('release')
const dest = path.join(root, targetName)
const zip = path.join(root, zipName)
const shortcut = path.resolve('打开圆桌-'+version+'.lnk')
const target = path.join(dest, productName + '.exe')
fs.mkdirSync(root, { recursive: true })
if (fs.realpathSync.native(root).toLowerCase() !== root.toLowerCase()) throw new Error('发布目录必须在项目内。')
// Preflight before staging. Never repurpose a different version or a user shortcut.
function checkDestination() {
  for (const item of [dest,zip,shortcut]) {
    const stat=fs.lstatSync(item,{throwIfNoEntry:false})
    if (stat && (stat.isSymbolicLink() || !(item===dest?stat.isDirectory():stat.isFile())))
      throw Error('发布路径含链接或同名冲突，未覆盖：'+item)
  }
  if(fs.existsSync(dest)){
    const file=path.join(dest,'resources','app','package.json')
    if(!fs.existsSync(file)||fs.realpathSync.native(file).toLowerCase()!==file.toLowerCase())
      throw Error('已有目录无法核对程序版本，已保留。')
    const old=readJson(file)
    if(old.name!==name||old.version!==version||old.productName!==productName||old.main!==main)
      throw Error('已有目录不属于本版本，已保留。')
  }
}
checkDestination()
const temp = fs.mkdtempSync(path.join(root, '.roundtable-'))
const stage = path.join(temp, path.basename(dest))
const stagedZip = path.join(temp, path.basename(zip))
const app = path.join(stage, 'resources', 'app')
const runtime = path.dirname(electron)
const expectedRuntime = readJson('package-lock.json').packages['node_modules/electron'].version
const actualRuntime = fs.readFileSync(path.join(runtime,'version'),'utf8').trim()
if (actualRuntime !== expectedRuntime || readJson('package.json').devDependencies.electron !== expectedRuntime)
  throw Error('Electron 运行时为 '+actualRuntime+'，项目锁定 '+expectedRuntime+'，请在干净工作目录执行 npm ci 再打包。')

fs.cpSync(runtime, stage, {
  recursive: true,
  filter: file => {
    const rel = path.relative(runtime, file).replaceAll('\\', '/')
    return !fs.lstatSync(file).isSymbolicLink() && (!rel || rel === 'locales' || runtimeFile.test(rel))
  },
})
fs.mkdirSync(app, { recursive: true })
fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name, version, productName, main, type }, null, 2))
copyEntries('.',app,[...coreFiles,...bundleFiles()])
copyEntries('.',stage,['README.md','使用说明.md'])
const exe = NtExecutable.from(fs.readFileSync(electron), { ignoreCert: true })
const res = NtExecutableResource.from(exe)
const icons = Data.IconFile.from(ico).icons.map(icon => icon.data)
const groups = Resource.IconGroupEntry.fromEntries(res.entries)
if (!groups.length || !icons.length) throw new Error('未找到可替换的 Windows 图标资源。')
for (const group of groups) Resource.IconGroupEntry.replaceIconsForResource(res.entries, group.id, group.lang, icons)
for (const vi of Resource.VersionInfo.fromEntries(res.entries)) {
  const [a, b, c] = version.split('.').map(Number)
  vi.setFileVersion(a, b, c, 0, 1033)
  vi.setProductVersion(a, b, c, 0, 1033)
  for (const lang of vi.getAllLanguagesForStringValues()) {
    vi.setStringValues(lang, { FileDescription: productName, ProductName: productName, InternalName: name,
      CompanyName: productName, OriginalFilename: productName + '.exe' })
  }
  vi.outputToResourceEntries(res.entries)
}
res.outputResource(exe)
fs.writeFileSync(path.join(stage, productName + '.exe'), Buffer.from(exe.generate()))

// Keep Electron LICENSE and LICENSES.chromium.html from its official distribution.
// Include the shipped frontend packages' original license text where distributed.
const notices = []
for (const [dir, info] of Object.entries(readJson('package-lock.json').packages)) {
  if (!dir || info.dev || !fs.existsSync(dir)) continue
  const pkg = readJson(path.join(dir, 'package.json'))
  notices.push(pkg.name + ' ' + pkg.version + ' · ' + (pkg.license || 'See package sources'))
  for (const file of fs.readdirSync(dir).filter(f => /^(license|licence|notice)(\..+)?$/i.test(f))) {
    if (fs.statSync(path.join(dir, file)).isFile()) notices.push(fs.readFileSync(path.join(dir, file), 'utf8'))
  }
}
fs.writeFileSync(path.join(stage, 'THIRD-PARTY-NOTICES.txt'), notices.join('\n\n'))

const ps = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
function windowsStep(action) {
  const script = fs.readFileSync('scripts/release-windows.ps1', 'utf8')
  execFileSync(ps, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], {
    windowsHide: true, stdio: 'inherit',
    env: { ...process.env, RT_STEP: action, RT_DIR: stage, RT_ARCHIVE: stagedZip, RT_SHORTCUT: shortcut, RT_EXE: target },
  })
}
windowsStep('check')
appInventory(stage)
windowsStep('archive')

// Preserve changed or unrecognized files in the previous build. For identical
// files, move the original over its new byte-for-byte copy after publishing.
async function reuseUnchanged(old, current) {
  for (const entry of fs.readdirSync(old, { withFileTypes: true })) {
    const src = path.join(old, entry.name)
    const dst = path.join(current, entry.name)
    if (entry.isSymbolicLink() || !fs.existsSync(dst) || fs.lstatSync(dst).isSymbolicLink()) continue
    if (entry.isDirectory() && fs.statSync(dst).isDirectory()) await reuseUnchanged(src, dst)
    if (!entry.isFile() || !fs.statSync(dst).isFile() || fs.statSync(src).size !== fs.statSync(dst).size) continue
    if (await sha256(src) === await sha256(dst)) fs.renameSync(src, dst)
  }
}
const previous = path.resolve('.local', 'previous-' + Date.now())
const manifest = path.resolve('.local', 'portable-'+version+'.sha256')
if(fs.lstatSync(manifest,{throwIfNoEntry:false})?.isSymbolicLink())throw Error('摘要文件不可为链接。')
const previousDigest = fs.existsSync(manifest) ? fs.readFileSync(manifest, 'utf8').trim() : ''
const stagedDigest = await sha256(stagedZip)
checkDestination()
if(fs.existsSync(zip)&&(!previousDigest||previousDigest!==await sha256(zip)))
  throw Error('同名压缩包与本机上次构建摘要不符，已保留原件和本次暂存目录：'+temp)
if (fs.existsSync(dest) || fs.existsSync(zip)) {
  fs.mkdirSync(previous, { recursive: true })
  if (fs.realpathSync.native(previous).toLowerCase() !== previous.toLowerCase()) throw new Error('旧版备份目录必须在项目内。')
}
if (fs.existsSync(dest)) {
  if (fs.lstatSync(dest).isSymbolicLink() || readJson(path.join(dest, 'resources', 'app', 'package.json')).name !== name)
    throw new Error('已有同名目录，已保留临时构建。')
  const old = path.join(previous, path.basename(dest))
  fs.renameSync(dest, old)
  try { fs.renameSync(stage, dest) }
  catch (error) { fs.renameSync(old, dest); throw error }
  try { await reuseUnchanged(old, dest) }
  catch { console.warn('部分文件仍在使用，已保留旧副本。') }
  console.log('已保留原版本的差异文件', previous)
} else fs.renameSync(stage, dest)
fs.renameSync(stagedZip, zip)
fs.mkdirSync(path.dirname(manifest), { recursive: true })
fs.writeFileSync(manifest, stagedDigest)
console.log('SHA256', stagedDigest)
fs.rmdirSync(temp)
windowsStep('shortcut')
console.log('便携包', target, '\n压缩包', zip, '\n项目快捷方式', shortcut)
