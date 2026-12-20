import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chunks, router } from '../src/bot.ts'
import { engine } from '../src/agent.ts'
import { extensions } from '../src/tools.ts'
import { createAssistantMessageEventStream } from '@earendil-works/pi-ai'

const config = { allowedUsers: [1,2], groups: { enable: true, mentionOnly: true,
  requireAllMembersAllowed: true, minimumAllowedMembers: 2 } }
const me = { id: 10, username: 'testbot', first_name: 'Test', is_bot: true }
function setup(limit = 3) {
  const calls: any[] = [], sent: string[] = []
  const state = { count: 3, admin: true, change: false, fail: false }
  const api = {
    getChatMemberCount: async () => state.count,
    getChatMember: async (_, id) => ({ user: { id }, status: id === 10 && state.admin ? 'administrator' : 'member' }),
    sendMessage: async (_, text) => sent.push(text)
  }
  const handler = router(config, limit, api as any, me, async (history, prompt) => {
    calls.push({ history, prompt })
    if (state.change) state.count++
    if (state.fail) throw Error('private')
    return 'ok'
  })
  const send = (id = 1, text = '/ask hi', chat = id, extra = {}) =>
    handler.accept({ chat: { id: chat, type: chat < 0 ? 'group' : 'private' }, from: { id }, text, ...extra } as any)
  return { calls, sent, state, send, handler }
}

test('rejects unauthorized users, anonymous senders, other bots and unrelated messages', async () => {
  const { send, calls, sent } = setup()
  await send(3, '/start')
  await send(3, '/ask secrets', -1)
  await send(1, 'hi', -1)
  await send(1, '/ask@other hi', -1)
  await send(1, '/ask hi', -1, { sender_chat: {} })
  await send(1, 'hi', 1, { from: { id: 1, is_bot: true } })
  assert.deepEqual([calls, sent], [[], []])
})
test('group roster, admin and post-inference checks', async () => {
  const { send, calls, sent, state } = setup()
  state.admin = false
  await send(1, '/ask x', -1)
  state.admin = true
  state.count = 4
  await send(1, '/ask x', -1)
  state.count = 3
  state.change = true
  await send(1, '/ask x', -1)
  assert.equal(calls.length, 1)
  assert.deepEqual(sent, [])
})
for (const limit of [0,1,3,20]) test('ordered history limit ' + limit, async () => {
  const { calls, send } = setup(limit)
  await Promise.all([send(),send(),send()])
  assert.equal(calls[2].history.length, Math.min(limit, 4))
  await send(2)
  await send(1, '/reset')
  await send()
  assert.deepEqual([calls[3].history,calls[4].history], [[],[]])
})
test('topic and private histories are isolated and membership events clear shared history', async () => {
  const { calls, send, handler } = setup()
  const topic = { is_topic_message: true, message_thread_id: 8 }
  await send()
  await send(1, '/ask x', -1, topic)
  await send(2, '/ask y', -1, topic)
  await send(1, '/ask z', -1)
  handler.invalidate(-1)
  await send(1, '/ask x', -1, topic)
  assert.deepEqual(calls.map(c => c.history.length), [0,0,2,0,0])
})
test('failure is generic and chunks keep surrogate pairs intact', async () => {
  const { state, sent, send } = setup()
  state.fail = true
  await send()
  assert.deepEqual(sent, ['Unable to answer right now.'])
  assert.deepEqual(chunks('x'.repeat(4095)+'😀'), ['x'.repeat(4095),'😀'])
})
const model = { model: 'test', provider: 'openai-compatible', baseUrl: 'http://localhost' }
function fake(requests: any[], tool = false) {
  return (m, ctx) => {
    requests.push(structuredClone(ctx.messages))
    const stream = createAssistantMessageEventStream()
    const reason = tool ? 'toolUse' : 'stop'
    const content = tool ? [{ type: 'toolCall', id: 'abc', name: 'shell', arguments: {} }]
      : [{ type: 'thinking', thinking: 'private' }, { type: 'text', text: 'ok' }]
    const message = { role: 'assistant', content, stopReason: reason, timestamp: 1, model: m.id,
      api: m.api, provider: m.provider, usage: {} }
    stream.push({ type: 'done', reason, message } as any)
    stream.end(message as any)
    return stream
  }
}
test('real Pi loop, no implicit transcript or reasoning replay', async () => {
  const requests = []
  const run = engine(model,'unused','instructions',[],fake(requests))
  assert.equal(await run([], 'first'), 'ok')
  assert.equal(await run([{ role:'assistant', text:'prior' }], 'second'), 'ok')
  assert.equal(requests[1].length, 3)
  assert.doesNotMatch(JSON.stringify(requests[1]), /first|private/)
  assert.equal(requests[1][0].tools?.length ?? 0, 0)
})
test('unexpected tool request stops without another model call', async () => {
  const requests = []
  await assert.rejects(engine(model,'unused','',[],fake(requests,true))([], 'hi'))
  assert.equal(requests.length, 1)
})
test('MCP allowlist and explicit local tool', async () => {
  const client = { connect: async () => {}, close: async () => {},
    listTools: async () => ['read','write'].map(name => ({ name, inputSchema: { type: 'object' } })),
    callTool: async name => ({ content: [{ type: 'text', text: name }] }) }
  const ext = await extensions(['../examples/clock.ts'], {
    test: { command: '/unused', args: [], allowedTools: ['read'] }
  }, false, () => client as any)
  assert.deepEqual(ext.tools.map(t => t.name), ['clock','test__read'])
  assert.equal((await ext.tools[1].execute('a', {})).content[0].text, 'read')
  await ext.close()
})
test('invalid access or history configuration fails closed', () => {
  for (const allowedUsers of [[], [0], [-1], [1.5]]) {
    assert.throws(() => router({ ...config, allowedUsers }, 0, {} as any, me, async () => ''))
  }
  assert.throws(() => router(config, -1, {} as any, me, async () => ''))
})
