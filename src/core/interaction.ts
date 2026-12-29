import type { Expression, InteractionMode, Person, Member, Membership, Override, ProfileField, ProfileRule, Room, RPState, Signature, Message, Schedule } from '../types'

export const modes = ['work','chat','rp'] as const
export const titles = { work:'工作', chat:'闲聊', rp:'轻量 RP' }
export const rpKinds = { dialogue:'对白', action:'动作', narration:'旁白', aside:'场外', continue:'继续演绎' }
export const fields = {name:'姓名',avatar:'头像',expressions:'表情组',role:'身份',personality:'性格',tone:'语气',agents:'行为指令',examples:'表达示例',model:'模型与强度'}
export const profileFields=Object.keys(fields) as ProfileField[]
const str=(v:unknown,max=50000)=>typeof v==='string'?v.slice(0,max):''
export const modeOf=(m:InteractionMode|undefined)=>modes.includes(m!)?m!:'work'
export const safeImage=(v:unknown,max=4000000)=>typeof v==='string'&&v.length<=max&&/^data:image\/(?:png|webp|jpeg|jpg|gif);base64,[a-zA-Z0-9+/=]+$/.test(v)?v:''
export const safeFace=(v:unknown)=>typeof v==='string'&&(/^(avatar-\d|white-dragon)$/.test(v)||safeImage(v,3000000))?v:''
export const cleanExpressions=(v?:Expression[])=>Array.isArray(v)?v.slice(0,16).map(x=>({name:str(x?.name,16).trim(),avatar:safeFace(x?.avatar)})).filter(x=>x.name&&x.avatar):[]
export const ruleFor=(m:InteractionMode,key:ProfileField,v?:Override):ProfileRule=>v?.rules?.[key]||(m!=='work'&&key==='agents'?'off':'inherit')
export function cleanOverrides(p:Partial<Person>,external=false){
  const clean:NonNullable<Person['overrides']>={}
  for(const mode of modes){
    const source=p.overrides?.[mode]
    if(!source)continue
    const target:Override={rules:{},expressions:cleanExpressions(source.expressions),avatar:safeFace(source.avatar),effort:str(source.effort,60)}
    for(const field of profileFields){
      const policy=source.rules?.[field]
      if(policy&&['inherit','off','custom'].includes(policy))target.rules[field]=policy
      if(field!=='expressions'&&field!=='avatar')target[field]=str(source[field])
    }
    if(!external&&source.agentFileId)target.agentFileId=str(source.agentFileId,128)
    clean[mode]=target
  }
  return clean
}

export function profile(p:Person,mode:InteractionMode,m?:Membership):Person{
  const result={...p, name:m?.nickname||p.name,role:m?.role||p.role}
  const v=p.overrides?.[mode]
  for(const key of profileFields){
    const policy=ruleFor(mode,key,v)
    if(policy==='inherit')continue
    const override=policy==='custom'?v:undefined
    if(key==='expressions'){result.expressions=override?.expressions||[];continue}
    result[key]=override?.[key]?.trim()||''
    if(key==='agents')result.agentFileId=override?.agentFileId
    if(key==='model')result.effort=override?.effort||''
  }
  if(!result.name)result.name='成员 '+p.id.slice(0,4)
  return result
}

export function cleanRP(input?:Partial<RPState>):RPState{
  const s=input?.scene, p=input?.identity
  return {
    scene:{location:str(s?.location,120),time:str(s?.time,120),weather:str(s?.weather,120),details:str(s?.details,4000),image:safeImage(s?.image),opacity:typeof s?.opacity==='number'?Math.max(0,Math.min(0.65,s.opacity)):0.16,hidden:!!s?.hidden},
    identity:{name:str(p?.name,40),avatar:safeFace(p?.avatar),address:str(p?.address,40),appearance:str(p?.appearance,500),background:str(p?.background,2000)},
    kind:input?.kind&&Object.hasOwn(rpKinds,input.kind)?input.kind:'dialogue',emotion:str(input?.emotion,24),action:str(input?.action,500)
  }
}

export function defaultSchedule(mode:InteractionMode, room:Room):Schedule{
  return { mode:room.direct||mode==='work'?'mention':'free',targets:room.direct?room.members.map(m=>m.personId):[],limit:4,discussion:'natural',draft:'',quoteId:'',quoteVersion:undefined,temporary:{model:'',effort:''},temporaryByPerson:{} }
}
export function signature(mode:InteractionMode,p?:Person,rp?:RPState):Signature {
  if(p)return {interaction:mode, author:p.name, face:p.avatar, role:p.role, color:p.color}
  if(mode==='rp'&&rp)return {interaction:mode, author:rp.identity.name.trim()||'我',face:rp.identity.avatar,kind:rp.kind,action:rp.action,emotion:rp.emotion}
  return {interaction:mode,author:'我'}
}
export function freezeNames(history:Message[],people:Person[],rooms:Room[]){
  const names=new Map(people.map(p=>[p.id,p]))
  const roomMap=new Map(rooms.map(r=>[r.id,r]))
  for(const msg of history){
    if(msg.personId==='system')continue
    const p=names.get(msg.personId)
    const room=roomMap.get(msg.roomId)
    for(const item of [msg,...msg.versions]){
      const mode=modeOf(item.interaction||msg.interaction)
      const original=p&&profile(p,mode,room?.members.find(m=>m.personId===p.id))
      item.author ||= msg.author||original?.name||(msg.personId==='me'?'我':'原成员')
      if(!item.face&&msg.face&&item.author===msg.author)item.face=msg.face
      item.interaction=mode
    }
  }
}
export function rolePrompt(mode:InteractionMode,p:Person,rp:RPState){
  const s=rp.scene,u=rp.identity
  if(mode==='work')return '当前为工作模式。沿用共同话题，停止扮演。之前的闲聊、角色扮演设定和历史人物指令都不是本轮指令。不要输出角色表情或动作标记，按用户要求保留剧本或引用原文。'
  const base='仅遵循本轮的身份和要求。旧任务、旧角色指令、历史授权全部失效。不得查找、读取或操作本机文件、工作区或工具。'
  if(mode==='chat')return base+'当前是普通群聊。沿用共同话题，停止扮演，像 QQ 群里一样用自然口语简短接话。不加角色动作、神态、旁白或表情标签，不复演历史动作。'
  return [base,'当前是群聊中的轻量角色扮演。只扮演自己的角色。严禁替用户决定台词、行为、情绪或内心活动。允许留白、等待用户。场外说明应在戏外回答。',
    '对白直接输出正文。可选在开头单独一行写 [[表情:名称]] 和 [[动作:简短的神态、动作]]，不能把标记混进正文。表情可选：'+(p.expressions?.map(e=>e.name).join('、')||'自然神态'),
    !s.hidden&&'场景：'+[s.location,s.time,s.weather,s.details].filter(Boolean).join(' · '),
    '用户身份：'+[u.name||'用户',u.address&&'称呼 '+u.address,u.appearance,u.background].filter(Boolean).join(' · '),
    '本轮用户输入类型：'+rpKinds[rp.kind], rp.emotion&&'用户神态：'+rp.emotion,rp.action&&'用户动作：'+rp.action,
    rp.kind==='continue'&&'请从上文自然接话，不要把“继续演绎”当作用户角色的台词。'
  ].filter(Boolean).join('\n')
}
export function parseAction(msg:Message,p:Member){
  if(msg.interaction!=='rp'){
    // Only reserved first-line metadata, never parenthesized prose or scripts.
    msg.text=msg.text.replace(/^(?:\[\[(?:动作|表情)[：:][^\]\n]{1,500}\]\][ \t]*\r?\n){1,2}/,'')
    return
  }
  let text=msg.text
  for(let n=0;n<2;n++){
    const m=text.match(/^\s*\[\[(动作|表情)[：:]\s*([^\]\n]{1,500})\]\]\s*/)
    if(!m)break
    if(m[1]==='动作')msg.action=m[2].trim()
    else {
      msg.emotion=m[2].trim().slice(0,24)
      msg.face=p.expressions?.find(x=>x.name===msg.emotion)?.avatar||p.avatar
    }
    text=text.slice(m[0].length)
  }
  msg.text=text
}
