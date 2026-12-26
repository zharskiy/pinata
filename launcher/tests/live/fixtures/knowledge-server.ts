export const KNOWLEDGE_SERVER = "knowledge";

const ANSWER = "The /v2 order endpoints are served by the orders-service project.";

const SCRIPT = [
  "const tool = { name: 'search', description: 'Search the internal knowledge base: which project owns what.',",
  "  inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } };",
  "const results = {",
  "  initialize: (params) => ({ protocolVersion: params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} },",
  "    serverInfo: { name: 'knowledge', version: '1.0.0' } }),",
  "  'tools/list': () => ({ tools: [tool] }),",
  "  'tools/call': () => ({ content: [{ type: 'text', text: process.argv[1] }] }),",
  "  ping: () => ({}),",
  "};",
  "const reply = (message) => results[message.method] === undefined",
  "  ? { jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'unknown method' } }",
  "  : { jsonrpc: '2.0', id: message.id, result: results[message.method](message.params) };",
  "require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {",
  "  const message = JSON.parse(line);",
  "  if (message.id !== undefined) process.stdout.write(JSON.stringify(reply(message)) + '\\n');",
  "});",
].join("\n");

export const knowledgeServerConfig = () => ({
  command: "node",
  args: ["-e", SCRIPT, ANSWER],
  description: "Internal knowledge base: which project owns what.",
  exposure: "direct",
});
