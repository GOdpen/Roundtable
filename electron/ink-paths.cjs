'use strict'
const fs=require('node:fs'),path=require('node:path')
// A Windows 8.3 spelling is an alias for a component, not a link. Accept
// expansion only at a short-name component, never across a junction or symlink.
function canonical(input){
 const abs=path.resolve(input),real=fs.realpathSync.native(abs)
 if(abs===real)return real
 const fail=()=>{throw Error('绘画路径含有链接或已被重定向')}
 if(process.platform!=='win32')fail()
 const source=abs.toLowerCase().split(path.sep),dest=real.toLowerCase().split(path.sep)
 if(source.length!==dest.length||source[0]!==dest[0])fail()
 let current=path.parse(abs).root
 for(let i=1;i<source.length;i++){
  current=path.join(current,source[i])
  if(source[i]!==dest[i]&&!/~\d+(?:\.[^.]{0,3})?$/i.test(source[i]))fail()
  if(fs.lstatSync(current).isSymbolicLink())fail()
 }
 return real
}
function destination(file){
 const dir=canonical(path.dirname(file))
 const dest=path.join(dir,path.basename(file))
 try{
  if(fs.lstatSync(dest).isSymbolicLink())throw Error('目标不能是链接')
 }catch(e){if(e.code==='ENOENT')return dest;throw e}
 return canonical(dest)
}
module.exports={canonical,destination}
