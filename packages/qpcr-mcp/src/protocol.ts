import readline from 'node:readline';

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpResourceDefinition {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
}

export interface McpServerConfig {
  name: string;
  version: string;
  tools: McpToolDefinition[];
  resources: McpResourceDefinition[];
  callTool: (name: string, args: Record<string, unknown>) => Promise<unknown>;
  readResource: (uri: string) => Promise<{ mimeType: string; text: string }>;
}

const SUPPORTED_PROTOCOL_VERSION = '2024-11-05';

function writeMessage(msg: JsonRpcResponse): void {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

function sendError(id: string | number | null, code: number, message: string, data?: unknown): void {
  writeMessage({
    jsonrpc: '2.0',
    id,
    error: data !== undefined ? { code, message, data } : { code, message },
  });
}

/**
 * 零依赖标准 MCP stdio JSON-RPC 2.0 服务器循环
 * 严格遵守 MCP 规范：stdout 仅输出换行分隔 JSON-RPC 消息，诊断信息仅走 stderr
 */
export function startMcpStdioServer(config: McpServerConfig): void {
  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });

  rl.on('line', async (rawLine) => {
    const line = rawLine.trim();
    if (!line) return;

    let req: JsonRpcRequest;
    try {
      req = JSON.parse(line) as JsonRpcRequest;
    } catch (err) {
      sendError(null, -32700, 'Parse error', (err as Error).message);
      return;
    }

    const isNotification = req.id === undefined;
    const id = req.id ?? null;

    if (req.method === 'notifications/initialized' || req.method === 'notifications/cancelled') {
      return;
    }

    try {
      switch (req.method) {
        case 'initialize': {
          const requestedVersion =
            typeof req.params?.protocolVersion === 'string'
              ? req.params.protocolVersion
              : SUPPORTED_PROTOCOL_VERSION;
          writeMessage({
            jsonrpc: '2.0',
            id,
            result: {
              protocolVersion: requestedVersion || SUPPORTED_PROTOCOL_VERSION,
              capabilities: {
                tools: { listChanged: false },
                resources: { subscribe: false, listChanged: false },
              },
              serverInfo: {
                name: config.name,
                version: config.version,
              },
            },
          });
          return;
        }

        case 'ping': {
          writeMessage({ jsonrpc: '2.0', id, result: {} });
          return;
        }

        case 'tools/list': {
          writeMessage({
            jsonrpc: '2.0',
            id,
            result: { tools: config.tools },
          });
          return;
        }

        case 'tools/call': {
          const toolName = typeof req.params?.name === 'string' ? req.params.name : '';
          const toolArgs =
            req.params?.arguments && typeof req.params.arguments === 'object'
              ? (req.params.arguments as Record<string, unknown>)
              : {};
          if (!toolName) {
            sendError(id, -32602, 'Invalid params: missing tool name');
            return;
          }
          const exists = config.tools.some((t) => t.name === toolName);
          if (!exists) {
            sendError(id, -32601, `Unknown tool: ${toolName}`);
            return;
          }
          try {
            const payload = await config.callTool(toolName, toolArgs);
            writeMessage({
              jsonrpc: '2.0',
              id,
              result: {
                content: [
                  {
                    type: 'text',
                    text: typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2),
                  },
                ],
                isError: false,
              },
            });
          } catch (toolErr) {
            writeMessage({
              jsonrpc: '2.0',
              id,
              result: {
                content: [
                  {
                    type: 'text',
                    text: JSON.stringify(
                      {
                        error: (toolErr as Error).message || String(toolErr),
                      },
                      null,
                      2
                    ),
                  },
                ],
                isError: true,
              },
            });
          }
          return;
        }

        case 'resources/list': {
          writeMessage({
            jsonrpc: '2.0',
            id,
            result: { resources: config.resources },
          });
          return;
        }

        case 'resources/read': {
          const uri = typeof req.params?.uri === 'string' ? req.params.uri : '';
          if (!uri) {
            sendError(id, -32602, 'Invalid params: missing resource uri');
            return;
          }
          const res = await config.readResource(uri);
          writeMessage({
            jsonrpc: '2.0',
            id,
            result: {
              contents: [{ uri, mimeType: res.mimeType, text: res.text }],
            },
          });
          return;
        }

        default: {
          if (!isNotification) {
            sendError(id, -32601, `Method not found: ${req.method}`);
          }
        }
      }
    } catch (err) {
      if (!isNotification) {
        sendError(id, -32603, (err as Error).message || 'Internal error');
      }
    }
  });

  rl.on('close', () => {
    process.exit(0);
  });
}
