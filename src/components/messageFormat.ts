import MarkdownIt from 'markdown-it'
import {ref} from 'vue'
import {attempt,notify} from './ui'
import {bridge} from '../bridge'

const md=new MarkdownIt({html:false,breaks:true,linkify:false,typographer:false})
// No remote image fetches, HTML, external links or unsafe KaTeX commands in chat.
md.disable(['image','link','autolink'])
const escaped=md.utils.escapeHtml
let renderFormula: typeof import('katex').renderToString | undefined
let loading=false
const loaded=ref(false)
function formula(source:string,block:boolean){
 const math=source.trim()
 if(!renderFormula&&!loading){
  loading=true
  void Promise.all([import('katex'),import('katex/dist/katex.min.css')]).then(([k])=>{
   renderFormula=k.default.renderToString
   loaded.value=true
  }).catch(()=>{loading=false})
 }
 if(renderFormula&&math.length<=12000){
  try{return renderFormula(math,{displayMode:block,trust:false,strict:'ignore',throwOnError:true,maxSize:30,maxExpand:600})}
  catch{ /* Keep invalid and streaming expressions readable as text. */ }
 }
 return '<code class="math-source">'+escaped(math)+'</code>'
}
// The rules operate inside Markdown's parser, after backtick spans and fences
// have claimed their text. No string rewriting of generated HTML.
// Until a matching delimiter arrives, preserve punctuation literally. Do
// not invent closing syntax or change the string stored in the conversation.
md.inline.ruler.before('backticks','pending_ticks',(state,silent)=>{
 if(!state.env?.streaming||state.src[state.pos]!=='`')return false
 let start=state.pos,end=start
 while(end<state.posMax&&state.src[end]==='`')end++
 const width=end-start
 let cursor=end
 while(cursor<state.posMax){
  const mark=state.src.indexOf('`',cursor)
  if(mark<0||mark>=state.posMax)break
  cursor=mark+1
  while(cursor<state.posMax&&state.src[cursor]==='`')cursor++
  if(cursor-mark===width)return false
 }
 if(!silent)state.push('pending_source','',0).content=state.src.slice(start,state.posMax)
 state.pos=state.posMax
 return true
})
md.renderer.rules.pending_source=(tokens,i)=>'<span class="pending-source">'+escaped(tokens[i].content)+'</span>'
md.inline.ruler.before('escape','math',(state,silent)=>{
 const {src,pos}=state
 const opener=src.startsWith('$$',pos)?'$$':src[pos]==='$'?'$':src.startsWith('\\(',pos)?'\\(':src.startsWith('\\[',pos)?'\\[':''
 if(!opener)return false
 const start=pos+opener.length
 if(opener==='$'&&/\s/.test(src[start]||''))return false
 const closer=opener==='\\('? '\\)':opener==='\\['?'\\]':opener
 let end=src.indexOf(closer,start)
 while(end>0&&src[end-1]==='\\'&&src[end-2]!=='\\')end=src.indexOf(closer,end+closer.length)
 if(end<0||end+closer.length>state.posMax){
  if(!state.env?.streaming&&opener[0]!=='\\')return false
  const limit=opener==='$'?src.indexOf('\n',start):-1
  const stop=limit<0?state.posMax:Math.min(limit,state.posMax)
  if(!silent)state.push('pending_source','',0).content=src.slice(pos,stop)
  state.pos=stop
  return true
 }
 if(end===start||end-start>12000)return false
 if(opener==='$'&&(/\s/.test(src[end-1])||/\d/.test(src[end+1]||'')||src.slice(start,end).includes('\n')))return false
 if(!silent){
  const token=state.push(opener==='$$'||opener==='\\['?'display_math':'inline_math','',0)
  token.content=src.slice(start,end)
 }
 state.pos=end+closer.length
 return true
})
// Markdown-it accepts a separator row after its first dash. If that
// partial row is the current stream tail, keep both lines visible until the
// table is unambiguous. Avoid parsing a partial header as a setext heading.
md.block.ruler.before('table','pending_table',(state,start,end,silent)=>{
 if(!state.env?.streaming||end!==start+2||state.sCount[start]-state.blkIndent>=4)return false
 const head=state.src.slice(state.bMarks[start]+state.tShift[start],state.eMarks[start])
 if(!head.includes('|'))return false
 const last=state.src.slice(state.bMarks[start+1],state.eMarks[start+1])
 if(!/^[\s:|-]+$/.test(last)||!/[|:-]/.test(last)||state.src.endsWith('\n'))return false
 if(silent)return true
 const token=state.push('pending_source','',0)
 token.content=head+'\n'+last
 token.map=[start,end]
 state.line=end
 return true
})
md.block.ruler.before('paragraph','display_math',(state,start,end,silent)=>{
 if(state.sCount[start]-state.blkIndent>=4)return false
 const index=state.bMarks[start]+state.tShift[start]
 const open=state.src.slice(index,index+2)
 if(open!=='$$'&&open!=='\\[')return false
 const close=open==='$$'?'$$':'\\]'
 const stop=state.src.indexOf(close,index+2)
 if(stop<0||stop-index>12000)return false
 let line=start
 while(line<end&&state.eMarks[line]<stop+2)line++
 if(line>=end||state.src.slice(stop+2,state.eMarks[line]).trim())return false
 if(silent)return true
 const token=state.push('display_math','',0)
 token.content=state.src.slice(index+2,stop)
 token.map=[start,line+1]
 state.line=line+1
 return true
},{alt:['paragraph','reference','blockquote','list']})
md.renderer.rules.display_math=(tokens,index)=>formula(tokens[index].content,true)
md.renderer.rules.inline_math=(tokens,index)=>formula(tokens[index].content,false)
md.renderer.rules.table_open=()=>'<div class="table-frame" tabindex="0" role="region" aria-label="表格"><table>'
md.renderer.rules.table_close=()=>'</table></div>\n'
function codeBlock(code:string,language:string){
 return '<div class="code-pane"><div class="row spread"><small class="trim">'+escaped(language||'代码')+'</small><button type="button" data-copy-code data-copy-text="code">复制代码</button></div><pre tabindex="0"><code>'+escaped(code)+'</code></pre></div>'
}
md.renderer.rules.code_block=(tokens,i)=>codeBlock(tokens[i].content,'')
md.renderer.rules.fence=(tokens,i,_options,env)=>{
 const token=tokens[i],lang=token.info.trim().split(/\s+/)[0]
 const last=token.map&&env?.lines?.[token.map[1]-1]?.trim()
 const partial=env?.streaming&&(!last||!last.startsWith(token.markup)||token.map&&token.map[1]===token.map[0]+1)
 if(lang==='math'&&!partial)return formula(token.content,true)
 return codeBlock(token.content,partial?(lang||'代码')+' · 接收中':lang)
}
export function render(text:string,streaming=false){
 void loaded.value
 try{return md.render(text,{streaming,lines:streaming?text.split(/\r\n?|\n/):undefined})}
 catch{return '<div class="pending-source">'+escaped(text)+'</div>'}
}
export function summary(text:string){
 if(!text)return ''
 const output:string[]=[]
 const add=(tokens:ReturnType<typeof md.parse>)=>{
  for(const t of tokens){
   if(t.children)add(t.children)
   else if(t.content)output.push(t.content)
   if(t.type.endsWith('break')||t.block)output.push(' ')
  }
 }
 add(md.parse(text.slice(0,800),{}))
 return output.join('').replace(/\s+/g,' ').trim().slice(0,180)
}
export function copyCode(event:MouseEvent){
 const code=(event.target as HTMLElement).closest('button[data-copy-code]')?.closest('.code-pane')?.querySelector('pre code')
 if(code)void attempt(async()=>{await bridge.copyText('code',code.textContent||'');notify('已复制代码')})
}
