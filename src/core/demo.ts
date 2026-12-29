import type { Person, Snapshot, Run, Room } from '../types'
import { emptyChoice, newMessage, newRoom, versionOf } from './entities'

export function initialState(): Snapshot {
  const people: Person[] = [
    {
      id: 'linxi', name: '林夕', role: '产品策划', avatar: 'avatar-1', color: '#CF8232',
      tone: '像和同行喝咖啡一样自然，先讲人，再讲方案。', personality: '好奇，敏锐，善于发现人会停下脚步的理由。',
      agents: '澄清目标和受众，给出一句可以直接使用的文案，再提出一个关键取舍。', examples: '先想一想，最后一班地铁到站时，谁还想绕路进来？',
      ...emptyChoice(),
    },
    {
      id: 'jiangyu', name: '江屿', role: '工程师', avatar: 'avatar-2', color: '#4175CB',
      tone: '简练、务实，必要时列出具体尺寸或步骤。', personality: '喜欢动手验证，留意成本和失败条件。',
      agents: '判断落地可行性。注明假设，给出可以低成本验证的最小方案。', examples: '先打张 A4 小样，贴在玻璃里侧，晚上从马路对面看一次。',
      ...emptyChoice(),
    },
    {
      id: 'suhe', name: '苏禾', role: '视觉设计师', avatar: 'avatar-3', color: '#C96C8A',
      tone: '有画面感，少用形容词，多讲构图、材质和光线。', personality: '细腻，偏爱纸张、留白和有点意外的视觉关系。',
      agents: '从视觉叙事、色彩和阅读动线给建议。区分概念提案与已完成的设计。', examples: '让窗格里漏出的光，刚好够照亮一行字。',
      ...emptyChoice(),
    },
    {
      id: 'chenmo', name: '陈墨', role: '独立评审', avatar: 'avatar-4', color: '#418A78',
      tone: '温和直接，有疑问就说清原因。', personality: '独立、谨慎，会代入第一次接触项目的人。',
      agents: '找出最容易被忽略的风险，提出具体的反例和可复核的验收条件。', examples: '如果只给路人看三秒，他能说出时间和地点吗？',
      ...emptyChoice(),
    },
  ]
  const ids = people.map(person => person.id)
  const create = (name: string, description: string, personIds: string[], direct = false) =>
    newRoom({ name, description, personIds, demo: true, direct })
  const main = create('深夜书店', '夏季夜读计划 · 海报与文案', ids)
  const field = create('周末采集计划', '城市散步与声音档案', ['linxi', 'jiangyu', 'chenmo'])
  const dm = create('苏禾', '聊聊色彩和纸张', ['suhe'], true)
  const notes = create('小刊编辑室', '独立刊物《沿街》第一期', ['chenmo', 'suhe', 'linxi'])
  const history: Snapshot['history'] = []
  const now = Date.now()
  function add(room: Room, minutes: number, personId: string, text: string, quoteId = '') {
    const msg = newMessage(room, personId, text, [], quoteId, now - minutes * 60_000)
    if (personId !== 'me') {
      msg.model = 'local-demo'
      msg.versions.push(versionOf(msg))
    }
    room.updatedAt = msg.createdAt
    history.push(msg)
    for (const m of room.members) {
      if (m.personId === personId) { m.readAt = msg.createdAt; m.readMessageId = msg.id }
    }
    return msg
  }
  add(notes, 1520, 'chenmo', '创刊号就用「那些还开着的店」吧。每家店只收一张照片、一段对话。')
  add(notes, 1445, 'linxi', '想把目录做成一条可以照着走的路线。')
  add(dm, 248, 'me', '上次说的那两种纸，你更喜欢哪一种？')
  add(dm, 210, 'suhe', '我投米白的那张一票，铅笔线留在上面特别好看。')
  add(field, 88, 'jiangyu', '录音路线从旧码头开始，经过菜市，最后到桥下。')
  add(field, 45, 'linxi', '要不要也收一段清晨卷帘门拉开的声音？')
  field.unread = 2
  add(main, 19, 'me', '这周五，书店破例开到凌晨两点。想做一张贴在橱窗里的海报，能让错过末班车的人停一下。')
  const slogan = add(main, 17, 'linxi', '那就把海报写给一个人吧。\n\n**「末班车走了，还有一盏灯。」**\n\n下面只留时间和店名。让人知道，推门进来坐坐也可以。')
  add(main, 14, 'suhe', '我想把一本摊开的书画成两扇窗。整张纸是深靛蓝，只有右边一页亮着，像楼上有人还没睡。', slogan.id)
  add(main, 9, 'me', '喜欢这个画面。要是把那页亮着的纸真的做成透光的呢？')
  add(main, 6, 'jiangyu', '可以在蓝色卡纸上开一道窗，背面贴硫酸纸，借店里现成的灯光。先做一张 A4 小样，天黑后站到街对面看。')
  add(main, 3, 'suhe', '那就让光从书页里透出来。把 **02:00** 印在半透明的纸上，远远看过去，时间也在发亮。')
  main.pinned = true
  return { schema: 1, rooms: [main,field,dm,notes], currentId: main.id, people, history, tasks: [], defaults: emptyChoice() }
}

// Deliberately offline. No file reads, tool calls or invented side effects.
export function demoReply(person: Person, run: Run, room: Room, revision: number, turn: number): string {
  const topic = run.prompt.replace(/[@＠][^\s，。！？、：]+/g, '').trim()
  const sample = topic.length > 36 ? topic.slice(0, 36) + '…' : topic
  const style = ['linxi', 'jiangyu', 'suhe', 'chenmo'].indexOf(person.id)
  const choose = (...choices: string[]) => choices[Math.max(0, style)]!
  const alternate = (revision + turn) % 2 === 1
  if(run.interaction==='chat')return choose('我在呢。今天有什么值得记一笔的小事？','刚泡了杯茶，正好陪你坐会儿。','那就先聊一会儿吧。窗边这个位置，留给你。','慢慢说，我听着。')
  if(run.interaction==='rp'){
    const action=choose('朝窗边挪了挪，留出一张椅子。','轻轻放下手里的杯子。','在灯下翻开一本小册子。','抬起眼，安静地等了片刻。')
    return '[[表情:'+(person.expressions?.[0]?.name||'微笑')+']]\n[[动作:'+action+']]\n'+choose('想听一个故事吗？','要不要来点热茶？','看，这里还留着一片叶子。','我也刚到。')
  }
  if (run.files?.length) return '看到了附件名「' + run.files[0]!.name + '」。演示里我读不到文件内容。可以把最想讨论的那一段贴到对话里。'
  if (/^(你好|嗨|在吗|你是谁|介绍一下自己|hello|hi)[。!！?？\s]*$/i.test(topic)) {
    return '你好，我是' + person.name + '。' + (person.role ? '我在这里做' + person.role + '。' : '') + (person.examples || '你想先聊什么？')
  }
  if (/书店|海报|夜读|灯|窗|文案|书页|末班|配色|亮|透光|凌晨|标题/.test(topic) || (room.name === '深夜书店' && /继续|还有呢|再来|总结|细说|怎么做/.test(topic))) {
    if (alternate) return choose(
      '另一版可以更像门口的一张便条。\n\n**「进来吧，我们还没打烊。」**\n\n周五夜读，灯亮到凌晨两点。',
      '还有个更便宜的做法。先拿旧书的护封试切一个窗，用长尾夹固定在台灯前。确认透光效果，再决定要不要做整张。',
      '把灯画小一点试试。画面上方留出大片夜色，底部只放一条窄窄的人行道，书页的光刚好落在路人脚边。',
      '我会留一版不用灯也能读的。书店白天也要营业，如果逆光时字消失了，路过的人就记不住周五的活动。')
    return choose(
      '我想再加一行很小的字。\n\n**「不买书也可以坐一会儿。」**\n\n它能替门外犹豫的人，先把门推开一点。',
      '先测两件事。\n\n1. 从街对面能不能读清 **02:00**。\n2. 正面玻璃的反光会不会把书页盖住。\n\n第二点可以试着把小样往后挪十厘米。',
      '我会只用两种颜色，夜空用 **#182743**，书页用 **#FFE2A6**。把书脊对准橱窗中缝，像有人刚把这座城市翻到下一页。',
      '站在第一次路过的人那边，我有个疑问。**02:00 是开始还是结束？** 在数字前补一个「至」，就不用让他猜了。')
  }
  if (style < 0) return [person.name + ' · ' + (person.role || '讨论成员'), person.examples || person.tone || person.personality, '关于「' + (sample || '这个想法') + '」，你最希望先解决哪一点？'].filter(Boolean).join('\n\n')
  return (sample ? '说到「' + sample + '」，' : '') + (alternate ? choose(
    '我想先听一个真实场景。什么人会在什么时候用到它？这会影响第一句话该怎么写。',
    '我会把它拆成今天能验证的部分，以及等结果出来再做的部分。先找一个最容易失败的环节，花十分钟试一下。',
    '换个角度看，可以先做一版只用黑白的草图。去掉装饰，看看最重要的信息还在不在。',
    '我会先找一个会让这个方案失效的例子，再看它出现得够不够频繁。') : choose(
    '我想先把目标缩小到一个动作。看完之后，你希望对方记住一句话，还是立刻去做一件事？',
    '我建议先选一个最小样例，写清楚输入和期望结果。用这个例子走通一遍，再考虑更多情况。',
    '我脑子里有两版。第一版只留一个视觉中心，第二版用三个连续的细节讲故事。你更想让人一眼看懂，还是慢慢发现？',
    '有个值得先确认的问题。我们怎么知道它真的有用？可以请一个没听过前情的人试一下，再听他复述。'))
}
