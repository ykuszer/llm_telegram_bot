import { readFileSync } from 'node:fs'
import { Bot } from 'grammy'
import { router } from './bot.ts'
import { engine } from './agent.ts'
import { extensions } from './tools.ts'

function read(path: string) {
  const text = readFileSync(path, 'utf8').trim()
  if (!text) throw Error('Empty file')
  return text
}

async function main() {
  const [, , path, mode] = process.argv
  if (!path || mode && !['--check', '--ids'].includes(mode)) {
    console.error('Usage: telegram-agent CONFIG.json [--check | --ids]')
    process.exitCode = 1
    return
  }
  const c = JSON.parse(read(path))
  const check = mode === '--check'
  if (mode === '--ids') {
    const bot = new Bot(read(c.telegram.tokenFile))
    bot.on('message', ctx => {
      if (ctx.chat.type === 'private' && !ctx.from.is_bot) console.log(ctx.from.id)
    })
    await bot.start({ allowed_updates: ['message'] })
    return
  }
  if (!['http:', 'https:'].includes(new URL(c.llm.baseUrl).protocol)) throw Error()
  const prompt = [c.instructions.system, c.instructions.agents].filter(Boolean)
    .map(p => readFileSync(p, 'utf8').trim()).join('\n\n')
  const bot = new Bot(check ? '1:test' : read(c.telegram.tokenFile))
  const key = !check && c.llm.apiKeyFile ? read(c.llm.apiKeyFile) : 'unused'
  const { tools, close } = await extensions(c.tools, c.mcpServers, check)
  try {
    if (!check) await bot.init()
    const handler = router(c.telegram, c.context.maxMessages, bot.api,
      check ? { id: 1, first_name: 'test', is_bot: true, username: 'test' } : bot.botInfo,
      engine(c.llm, key, prompt, tools))
    if (check) return
    bot.on(['chat_member','my_chat_member'], ctx => handler.invalidate(ctx.chat.id))
    bot.on('message', ctx => handler.accept(ctx.message))
    bot.catch(() => console.error('Update failed'))
    for (const signal of ['SIGINT','SIGTERM']) process.once(signal, () => void bot.stop())
    await bot.start({ allowed_updates: ['message','chat_member','my_chat_member'] })
  } finally { await close() }
}

main().catch(() => {
  console.error('Bot failed. Check configuration, credential files, extensions and Telegram connectivity.')
  process.exitCode = 1
})
