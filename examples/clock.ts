export default {
  name: 'clock',
  label: 'UTC clock',
  description: 'Read the current UTC time',
  parameters: { type: 'object', properties: {}, additionalProperties: false },
  async execute() {
    return { content: [{ type: 'text', text: new Date().toISOString() }], details: undefined }
  }
}
