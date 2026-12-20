import type { Api } from 'grammy'
import type { Message, User } from 'grammy/types'

export type Telegram = {
  allowedUsers: number[]
  groups: { enable: boolean, mentionOnly: boolean, minimumAllowedMembers: number, requireAllMembersAllowed: boolean }
}
export type Entry = { role: 'user' | 'assistant', text: string }
type Reply = (history: Entry[], prompt: string) => Promise<string>
type Transport = Pick<Api, 'getChatMemberCount' | 'getChatMember' | 'sendMessage'>

export function chunks(text: string) {
  const result: string[] = []
  while (text.length > 4096) {
    const end = /[\uD800-\uDBFF]/.test(text[4095]) ? 4095 : 4096
    result.push(text.slice(0, end))
    text = text.slice(end)
  }
  if (text) result.push(text)
  return result
}

export function router(config: Telegram, limit: number, api: Transport, me: User, reply: Reply) {
  const ids = new Set(config.allowedUsers)
  if (!Array.isArray(config.allowedUsers) || !ids.size || [...ids].some(id => !Number.isSafeInteger(id) || id <= 0)
      || !Number.isSafeInteger(limit) || limit < 0) throw Error('Invalid access or context settings')
  const groups = config.groups
  const chats = new Map<number, { members: string, topics: Map<number, Entry[]> }>()
  const queues = new Map<number, Promise<void>>()

  async function members(chat: number, sender: number) {
    if ((await api.getChatMember(chat, me.id)).status !== 'administrator') return
    const active = []
    for (const id of ids) {
      const member = await api.getChatMember(chat, id)
      if (member.user.is_bot || member.user.id !== id) return
      if (member.status === 'restricted' ? member.is_member :
          member.status !== 'left' && member.status !== 'kicked') active.push(id)
    }
    if (!active.includes(sender) || active.length < groups.minimumAllowedMembers) return
    if (groups.requireAllMembersAllowed && await api.getChatMemberCount(chat) !== active.length + 1) return
    return active.join(',')
  }

  async function handle(message: Message, sender: number, prompt: string, group: boolean) {
    const chat = message.chat.id
    const topic = message.is_topic_message ? message.message_thread_id ?? 0 : 0
    const roster = group ? await members(chat, sender) : 'private'
    if (!roster) { chats.delete(chat); return }
    if (chats.get(chat)?.members !== roster) chats.set(chat, { members: roster, topics: new Map() })
    const state = chats.get(chat)!
    const history = state.topics.get(topic) ?? []
    let answer: string
    let save = false
    if (prompt === '/reset') {
      state.topics.delete(topic)
      answer = 'Conversation cleared.'
    } else if (['/help','/start','/ask'].includes(prompt)) {
      answer = 'Send /ask followed by a question. Use /reset to clear this conversation.'
    } else {
      if (group) prompt = '[Telegram user ' + sender + '] ' + prompt
      try {
        answer = await reply(history, prompt)
        if (!answer.trim()) throw Error()
        save = true
      } catch {
        answer = 'Unable to answer right now.'
      }
    }
    for (const part of chunks(answer)) {
      if (group && (await members(chat, sender) !== roster || chats.get(chat) !== state)) {
        chats.delete(chat)
        return
      }
      await api.sendMessage(chat, part, {
        ...(topic ? { message_thread_id: topic } : {}),
        link_preview_options: { is_disabled: true }
      })
    }
    if (save && limit) {
      const next: Entry[] = [...history, { role: 'user', text: prompt }, { role: 'assistant', text: answer }]
      state.topics.set(topic, next.slice(-limit))
    }
  }

  return {
    invalidate(chat: number) { chats.delete(chat) },
    async accept(m: Message) {
      const chat = m.chat.id
      if (m.new_chat_members || m.left_chat_member) chats.delete(chat)
      if (!m.text || m.sender_chat || !m.from || m.from.is_bot || !ids.has(m.from.id)) return
      const sender = m.from.id
      const group = m.chat.type === 'group' || m.chat.type === 'supergroup'
      if (group ? !groups.enable : m.chat.type !== 'private' || chat !== sender) return
      let text = m.text.trim()
      const cmd = /^\/(\w+)(?:@(\w+))?(?:\s+|$)/.exec(text)
      const username = me.username!.toLowerCase()
      if (cmd) {
        if (cmd[2] && cmd[2].toLowerCase() !== username) return
        if (!['start','help','ask','reset'].includes(cmd[1])) return
        text = cmd[1] === 'ask' ? text.slice(cmd[0].length).trim() || '/ask' : '/' + cmd[1]
      } else if (group && groups.mentionOnly && m.reply_to_message?.from?.id !== me.id) {
        const mention = m.entities?.find(e => e.type === 'mention' &&
          m.text!.slice(e.offset, e.offset + e.length).toLowerCase() === '@' + username)
        if (!mention) return
        text = (m.text.slice(0, mention.offset) + m.text.slice(mention.offset + mention.length)).trim()
      }
      if (!text) return
      const job = (queues.get(chat) ?? Promise.resolve()).then(() => handle(m, sender, text, group))
        .catch(() => { chats.delete(chat); console.error('Telegram request failed') })
      queues.set(chat, job)
      await job
      if (queues.get(chat) === job) queues.delete(chat)
    }
  }
}
