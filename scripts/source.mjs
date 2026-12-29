import fs from 'node:fs'
import path from 'node:path'
import {checkSource,copyEntries,sourceFiles,sourceName,safeFolder,walk,inventory} from './manifest.mjs'

checkSource()
safeFolder('.local')
const folder=path.resolve('.local',sourceName)
const temp=fs.mkdtempSync(path.resolve('.local','new-source-'))
copyEntries('.',temp,sourceFiles)
if(walk(temp).join('\n')!==sourceFiles.join('\n'))throw Error('暂存目录与清单不一致。')
const manifest=await inventory(temp,sourceFiles)
if(manifest!==await inventory('.',sourceFiles))throw Error('暂存期间源文件已变化，请重试。')
if(fs.existsSync(folder)){
  if(fs.lstatSync(folder).isSymbolicLink())throw Error('已有同名链接，未替换。')
  const previous=folder+'-previous-'+Date.now()
  fs.renameSync(folder,previous)
  console.log('上次暂存目录已保留',previous)
}
fs.renameSync(temp,folder)
fs.writeFileSync(folder+'.sha256',manifest)
console.log('供复核源码',sourceFiles.length,'个文件',folder,'\n文件摘要',folder+'.sha256')

