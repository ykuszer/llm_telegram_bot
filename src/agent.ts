import { Agent, type AgentTool, type StreamFn } from '@earendil-works/pi-agent-core'
import { streamSimple } from '@earendil-works/pi-ai/api/openai-completions'
import type { Model, Message } from '@earendil-works/pi-ai'
import type { Entry } from './bot.ts'

export type Llm = { provider: string, model: string, baseUrl: string, temperature?: number, maxTokens?: number }

export function engine(llm: Llm, apiKey: string, systemPrompt: string, tools: AgentTool[], stream: StreamFn = streamSimple) {
  const model: Model<'openai-completions'> = {
    id: llm.model, name: llm.model, api: 'openai-completions', provider: llm.provider,
    baseUrl: llm.baseUrl, input: ['text'], reasoning: false, contextWindow: 32768,
    maxTokens: llm.maxTokens ?? 4096,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
  }
  return async (history: Entry[], prompt: string) => {
    const messages: Message[] = history.map(({ role, text }) => role === 'user'
      ? { role, content: text, timestamp: Date.now() }
      : { role, content: [{ type: 'text', text }], timestamp: Date.now(), model: model.id,
          api: model.api, provider: model.provider, stopReason: 'stop',
          usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
            cost: { ...model.cost, total: 0 } } })
    let calls = 0
    const agent = new Agent({
      initialState: { model, tools, systemPrompt, messages },
      streamFn: (model, context, opts) => {
        if (++calls > (tools.length ? 10 : 1)) throw Error('Turn limit')
        return stream(model, context, { ...opts, apiKey, temperature: llm.temperature ?? undefined,
          maxTokens: llm.maxTokens ?? undefined })
      }
    })
    const timer = setTimeout(() => agent.abort(), 120000)
    try {
      await agent.prompt(prompt)
      const last = agent.state.messages.at(-1)
      if (last?.role !== 'assistant' || !['stop','length'].includes(last.stopReason)) throw Error('Inference failed')
      return last.content.filter(c => c.type === 'text').map(c => c.text).join('\n')
    } finally { clearTimeout(timer) }
  }
}
