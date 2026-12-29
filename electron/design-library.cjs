'use strict'
const path=require('node:path'),fs=require('node:fs')
const {execFile}=require('node:child_process')
const {randomUUID}=require('node:crypto')
const {canonical}=require('./ink-paths.cjs')
// Restricted to the local Painting installation or a QA fixture selected by
// the launcher. The renderer never selects an executable, script or root.
const configured=process.env.ROUNDTABLE_PAINTING_ROOT
const exe=path.dirname(process.execPath)
const candidates=[path.resolve(__dirname,'../../painting'),path.resolve(exe,'../painting')]
if(path.basename(path.dirname(exe)).toLowerCase()==='release')candidates.push(path.resolve(exe,'../../../painting'))
function installed(dir){
 try{
  return ['08_设计系统/索引/设计资产.jsonl','08_设计系统/管理脚本/设计库.py','01_个人作品库'].every((part,i)=>{
   const p=path.join(dir,part),s=fs.lstatSync(p)
   return (i===2?s.isDirectory():s.isFile())&&!!canonical(p)
  })
 }catch{return false}
}
const selected=configured?(path.isAbsolute(configured)&&installed(configured)?configured:null):candidates.find(installed)
const root=selected?canonical(selected):path.resolve(candidates[0])
const catalog=path.join(root,'08_设计系统','索引','设计资产.jsonl')
const home=path.join(root,'01_个人作品库')
const center=path.join(root,'09_作品交付中心')
const script=path.join(root,'08_设计系统','管理脚本','设计库.py')
const image=/\.(?:png|jpeg|jpg|webp)$/i
const uid=/^P-\d{4,}$/
const inside=(dir,p)=>path.resolve(p).toLowerCase().startsWith(path.resolve(dir).toLowerCase()+path.sep)
function local(p,dir=root){
 const file=path.resolve(root,p)
 if(!inside(dir,file)||fs.realpathSync.native(file).toLowerCase()!==file.toLowerCase())throw Error('只允许本机 Painting 工程内的常规路径')
 return file
}
function run(...args){
 if(fingerprint()!==trusted)throw Error('尚未授权或管理脚本已改变，请重新连接')
 local(script)
 if(!['搜索','参考','海报','交付','交付检查','新建','重建','检查'].includes(args[0]))throw Error('不支持的设计库操作')
 return new Promise((resolve,reject)=>{
  const paths=(process.env.PATH||'').split(path.delimiter).filter(x=>path.isAbsolute(x))
  const python=[process.env.ROUNDTABLE_PYTHON,...paths.map(x=>path.join(x,'python.exe'))]
   .find(x=>x&&path.isAbsolute(x)&&!x.toLowerCase().includes('windowsapps')&&fs.existsSync(x)&&fs.statSync(x).isFile())
  if(!python)return reject(Error('未连接 Python。可设置 ROUNDTABLE_PYTHON 指向可执行文件，或使用本地导出。'))
  const env={...process.env,PYTHONNOUSERSITE:'1'}
  delete env.PYTHONPATH;delete env.PYTHONHOME
  execFile(python,['-X','utf8','-B',script,...args],{cwd:root,shell:false,windowsHide:true,timeout:120000,maxBuffer:2048000,env},(e,out,err)=>{
   if(e)return reject(Error(((out||'')+'\n'+(err||e.message)).trim().slice(-2400)))
   resolve(out.trim())
  })
 })
}
function records(){
 if(!fs.existsSync(catalog))return []
 return fs.readFileSync(local(catalog),'utf8').replace(/^\uFEFF/,'').trim().split(/\r?\n/).filter(Boolean).map(s=>JSON.parse(s))
}
function info(){
 if(!selected||!fs.existsSync(script)||!fs.existsSync(home))throw Error('未连接 Painting 库。可使用本地画室和文件，或设置 ROUNDTABLE_PAINTING_ROOT 后重新启动。')
 const categories=fs.readdirSync(local(home),{withFileTypes:true}).filter(f=>f.isDirectory()).map(f=>f.name)
 const rows=records()
 return {root,categories,count:rows.length,projects:rows.filter(m=>uid.test(m.编号)).map(m=>({id:m.编号,title:m.名称,category:m.类别}))}
}
function text(s,max=1500){
 if(typeof s!=='string')return ''
 return s.replace(/[\x00-\x1f|〈〉]/g,' ').replace(/[\[\]()<>*]/g,x=>'［］（）＜＞＊'['[]()<>*'.indexOf(x)]).trim().slice(0,max)
}
function name(value){
 if(typeof value!=='string'||!/^[\p{L}\p{N}_·.（） -]{1,65}$/u.test(value)||/^[. -]|[. ]$/u.test(value))throw Error('请使用简短项目名，可含文字、数字、空格或下划线')
 return value
}
let trusted
function fingerprint(){
 if(!selected||!installed(root))throw Error('未连接有效的 Painting 库，请核对 ROUNDTABLE_PAINTING_ROOT、索引和管理脚本。')
 return require('node:crypto').createHash('sha256').update(fs.readFileSync(local(script))).digest('hex')
}
async function trust(confirm){
 const id=fingerprint()
 if(trusted===id)return
 await confirm('允许连接此 Painting 设计库？','将运行此库的管理脚本。仅在信任该库时继续。此次授权在关闭圆桌后失效，写入须单独确认。\n'+script,'信任并连接')
 if(fingerprint()!==id)throw Error('管理脚本已变化，请重新确认')
 trusted=id
}
async function search(q,mode){
 if(!['搜索','参考','海报'].includes(mode)||!q||q.startsWith('-'))throw Error('请输入检索关键词')
 if(mode==='搜索'&&!fs.existsSync(catalog))throw Error('请先重建设计资产索引，或用海报联查')
 const args=mode==='海报'?['--数量','3','--经验数量','3']:['--数量','16']
 const output=await run(mode,q,...args)
 const entries=[],rows=records()
 let group=mode,parts=[]
 for(const line of output.split(/\r?\n/)){
  const s=line.trim()
  if(s.startsWith('【')){group=s.slice(1,s.indexOf('】'));parts=[];continue}
  if(!s)continue
  if(!/^(?:[A-Za-z]:[\\/]|https:\/\/)/.test(s)){parts.push(s);continue}
  const detail=parts.join('\n')
  parts=[]
  const link=s.startsWith('https://')?s:undefined
  let target
  if(!link)try{target=local(s)}catch{}
  const row=rows.find(m=>target&&path.resolve(root,m.档案)===target)
  const id=row?.编号||detail.split(' ')[0].slice(0,24)
  const source=row?.来源||link||target
  const pics=(row?.文件||[]).filter(f=>image.test(f)).sort((a,b)=>Number(/封面|预览/.test(b))-Number(/封面|预览/.test(a)))
  let picture
  try{if(target&&image.test(target))picture=target;else if(pics.length)picture=local(pics[0])}catch{}
  entries.push({key:randomUUID(),id,group,detail,title:row?.名称||detail.split('\n')[0],source,author:row?.作者,rights:row?.权限||'仅供参考，商用权限待核实',target,picture})
 }
 return entries
}
function link(dir,file,label){
 let ref=path.relative(dir,file).replaceAll('\\','/').replaceAll(' ','%20').replaceAll('(','%28').replaceAll(')','%29').replaceAll('#','%23')
 if(path.isAbsolute(ref))ref=file.replaceAll('\\','/').replaceAll(' ','%20').replaceAll('(','%28').replaceAll(')','%29').replaceAll('#','%23')
 return '['+label+']('+ref+')'
}
function review(d,id,date,proof){
 const template=fs.readFileSync(local('08_设计系统/JitRL_第一阶段/02_固定总结模板.md'),'utf8').trim()
 const values=[id+' · '+date,'实作',d.purpose,d.required,d.brief,d.references,'?',d.choice,date,d.purpose,d.choice,d.feedback,'?',d.first?'本版首判':'?',id,'?','?','?','未重复计分',
  [d.first,d.second,proof].filter(Boolean).join(' · '),d.feedback,'?','?','根据实际使用场景复核正文和焦点，未验证项保留疑问。','?']
 let i=0
 if((template.match(/〈[^〉\n]*〉/g)||[]).length!==values.length)throw Error('复盘模板已更新，请核对字段。')
 return template.replace(/〈[^〉\n]*〉/g,()=>values[i++]||'?')
}
async function archive(payload,file){
 const title=name(payload.title),category=payload.category,graphic=payload.kind==='graphic'
 const d=Object.fromEntries(['purpose','brief','required','choice','references','feedback','first','second','checks'].map(k=>[k,text(payload[k],3200)]))
 const projects=info()
 if(!projects.categories.includes(category))throw Error('请选择已有分类')
 if(!graphic&&category==='商业海报')throw Error('请选用独立作品分类')
 let item
 if(payload.project){
  item=records().find(x=>uid.test(x.编号)&&x.编号===payload.project)
  if(!item||item.类别!==category||item.名称!==title)throw Error('续档的编号、名称或类别不一致')
 }else{
  if(projects.projects.some(m=>m.title===title))throw Error('已有同名档案，请选择原项目续档')
  await run('新建','P',category,title,...(graphic?['--平面设计']:[]))
  item=records().find(x=>uid.test(x.编号)&&x.名称===title&&x.类别===category)
 }
 if(!item)throw Error('没有找到新建主档，先核对项目目录，再决定是否续档')
 const id=item.编号,doc=local(item.档案,home),dir=path.dirname(doc)
 if(path.basename(doc)!=='项目档案.md'||!path.basename(dir).startsWith(id+'_'))throw Error('主档路径与编号不匹配')
 const original=fs.readFileSync(doc,'utf8')
 if(!new RegExp('^- \\*\\*编号\\*\\*[^\\S\\r\\n]+'+id+'\\s*$','m').test(original))throw Error('请核实主档编号')
 const date=new Date().toLocaleDateString('sv-SE')
 const proof=(d.checks||'未核对')+' · '+link(dir,file,payload.delivered?'中心成品':'原件')
 const summary=['## 圆桌版本 · '+date,'- 用途　'+(d.purpose||'?'),'- 需求与限制　'+[d.brief,d.required].filter(Boolean).join(' · '),
  '- 参考与取舍　'+(d.references||'—'),'- 选案　'+(d.choice||'—'),'- 成果　'+proof,'- 评审　'+([d.first,d.second].filter(Boolean).join(' · ')||'未评审'),
  '- 反馈　'+(d.feedback||'?')].join('\n')
 let docText=original.trimEnd()
 if(!payload.project){
  docText=docText.replace('**状态**　待确认','**状态**　已完成归档').replace('**来源**　待确认','**来源**　圆桌本机工程').replace('**标签**　待补充','**标签**　'+category)
 }
 if(graphic){
  const heading='## 设计复盘 v0.1',start=docText.indexOf(heading)
  if(start===-1)docText+='\n\n'+review(d,id,date,proof)
  else{
   const end=docText.indexOf('\n## ',start+heading.length)
   const body=docText.slice(start,end===-1?undefined:end)
   const revised=!payload.project||body.includes('〈独立委托号／项目号／版本／日期〉')?
    review(d,id,date,proof):body.trimEnd()+'\n- 后续补证　'+date+' · '+[d.choice,d.first,d.second,proof,'保留上版判断，未重复计分'].filter(Boolean).join(' · ')+'\n'
   docText=docText.slice(0,start)+revised+(end===-1?'':docText.slice(end))
  }
 }
 if(payload.project){
  const backup=path.join(dir,'主档历史-'+Date.now()+'.txt')
  fs.writeFileSync(backup,original,{flag:'wx'})
 }
 if(fs.readFileSync(doc,'utf8')!==original)throw Error('档案已被其他应用改动，已停止写入')
 const draft=doc+'.'+randomUUID()+'.tmp'
 fs.writeFileSync(draft,docText.trimEnd()+'\n\n'+summary+'\n',{flag:'wx'})
 fs.renameSync(draft,doc)
 try{
  const build=await run('重建')
  const check=await run('检查',...(graphic?['--平面归档',id]:[]))
  return {path:doc,id,report:build+'\n'+check}
 }catch(e){throw Error('主档已保存，核验未通过。请核对 '+doc+'，勿重复归档。\n'+e.message)}
}
async function deliver(title,source){
 const project=name(title)
 let staging,file=source,temp
 try{
  if(!inside(root,file)||inside(center,file)){
   const stageRoot=local('00_工作台')
   staging=fs.mkdtempSync(path.join(stageRoot,'.圆桌交付-'))
   file=temp=path.join(staging,path.basename(source))
   await fs.promises.copyFile(source,file,fs.constants.COPYFILE_EXCL)
  }
  const report=await run('交付',project,'--成品',file)
  const result=report.match(/^成品\s+(.+?)\r?$/m)
  if(!result)throw Error('交付命令已运行，请核对此次交付单，勿重复交付')
  const output=local(result[1],center)
  let check
  try{check=await run('交付检查')}catch(e){throw Error('文件已交付但检查失败，请勿重复提交。\n'+output+'\n'+e.message)}
  if(fs.statSync(output).size!==fs.statSync(source).size)throw Error('交付件大小不一致')
  return {path:output,report:report+'\n'+check}
 }finally{
  if(temp&&fs.existsSync(temp))fs.unlinkSync(temp)
  if(staging)fs.rmdirSync(staging)
 }
}
module.exports={trust,info,search,deliver,archive,text,name,root,center,inside,local}
