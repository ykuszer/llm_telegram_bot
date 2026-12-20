import { McpClient, StdioTransport, StreamableHttpTransport, normalizeMcpInputSchema } from '@earendil-works/pi-mcp'
import type { AgentTool } from '@earendil-works/pi-agent-core'

type Server = { command?: string, args: string[], url?: string, allowedTools: string[] }
export async function extensions(paths: string[], servers: Record<string, Server>, check = false,
  clientFactory = () => new McpClient({ name: 'telegram-agent', version: '1.0.0' })) {
  const clients: McpClient[] = []
  const tools: AgentTool[] = []
  const close = () => Promise.allSettled(clients.map(c => c.close()))
  function add(tool: AgentTool) {
    if (!/^[\w-]{1,64}$/.test(tool.name) || tools.some(t => t.name === tool.name)
        || typeof tool.execute !== 'function' || !tool.parameters) throw Error('Invalid or duplicate tool')
    tools.push(tool)
  }
  try {
    for (const path of paths) add((await import(path)).default)
    for (const [name, s] of Object.entries(servers)) {
      if (!!s.command === !!s.url || !s.allowedTools.length) throw Error('Invalid MCP server')
      const transport = s.command
        ? new StdioTransport({ command: s.command, args: s.args, inheritEnv: false })
        : new StreamableHttpTransport({ url: new URL(s.url!) })
      if (check) continue
      const client = clientFactory()
      clients.push(client)
      await client.connect(transport)
      const available = await client.listTools()
      for (const id of s.allowedTools) {
        const spec = available.find(t => t.name === id)
        if (!spec) throw Error('Unknown MCP tool')
        add({
          name: name + '__' + id, label: id, description: spec.description ?? id,
          parameters: normalizeMcpInputSchema(spec.inputSchema),
          async execute(_, args, signal) {
            const result = await client.callTool(id, args, { signal })
            if (result.isError) throw Error('MCP call failed')
            return { content: result.content.filter(c => c.type === 'text'), details: undefined }
          }
        })
      }
    }
    return { tools, close }
  } catch (error) { await close(); throw error }
}
