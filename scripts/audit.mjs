import fs from 'node:fs'
import path from 'node:path'
import {checkSource,coreFiles,bundleFiles,appInventory,outDir,inventory,safeFolder,sha256,zipName,version,sourceFiles,readJson} from './manifest.mjs'

checkSource()
safeFolder('.local')
const files=appInventory(outDir)
const app=path.join(outDir,'resources','app')
const pkg=readJson(path.join(app,'package.json'))
const source=readJson('package.json')
for(const key of ['name','productName','main','version','type']){
  if(pkg[key]!==source[key])throw Error('打包元数据不匹配：'+key)
}
for(const f of ['README.md','使用说明.md']){
  if(await sha256(f)!==await sha256(path.join(outDir,f)))throw Error('打包说明与源文件不一致：'+f)
}
for(const f of [...coreFiles,...bundleFiles()]){
  if(await sha256(f)!==await sha256(path.join(app,f)))throw Error('已打包文件不同于本次构建 '+f)
}
const zip=path.join('release',zipName)
const digest=await sha256(zip)
if(digest!==fs.readFileSync('.local/portable-'+version+'.sha256','utf8').trim())throw Error('ZIP 摘要不一致。')
const target=path.resolve('.local','audit-'+version)
fs.writeFileSync(target+'-files.sha256',await inventory(outDir,files))
fs.writeFileSync(target+'-source.sha256',await inventory('.',sourceFiles))
fs.writeFileSync(target+'-zip.sha256',digest+'  '+zipName+'\n')
console.log('源码',sourceFiles.length,'个文件。便携目录',files.length,'个文件。版本',readJson(path.join(app,'package.json')).version)
console.log('本地核对记录',target+'-*.sha256')
