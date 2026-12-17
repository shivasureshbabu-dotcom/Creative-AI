
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { EventEmitter } from 'events'
import type { ServerConfig } from './mcp-config.js'

export interface ToolMapping {
  namespacedName: string
  serverName: string
  originalName: string
  displayName: string
  description: string
  inputSchema: Record<string, unknown>
}

export interface McpServerStatus {
  name: string
  displayName: string
  url: string
  status: 'connected' | 'connecting' | 'error' | 'disconnected' | 'retrying'
  toolCount: number
  lastError?: string
  enabled: boolean
}

interface McpServerConnection {
  client: Client
  config: ServerConfig
  tools: any[]
  status: McpServerStatus['status']
  lastError?: string
  retryCount: number
  retryTimer?: ReturnType<typeof setTimeout>
}

class McpClientManagerImpl extends EventEmitter {
  private servers = new Map<string, McpServerConnection>()
  private toolRegistry = new Map<string, ToolMapping>()
  private healthTimer: ReturnType<typeof setInterval> | null = null

  // Connect to all enabled MCP servers and wait for initial attempts.
  async connectAll(configs: ServerConfig[]): Promise<void> {
    const enabled = configs.filter((config) => config.enabled)

    console.log(
      `[mcp-client] Connecting to ${enabled.length} enabled MCP server(s)...`
    )

    const results = await Promise.allSettled(
      enabled.map((config) => this.connectServer(config))
    )

    results.forEach((result, index) => {
      const config = enabled[index]

      if (result.status === 'rejected') {
        console.error(
          `[mcp-client] Connection failed for ${config.displayName}:`,
          result.reason
        )
      }
    })

    console.log(
      `[mcp-client] Initial connection attempts finished. Available tools: ${this.toolRegistry.size}`
    )
  }

  async connectServer(config: ServerConfig): Promise<void> {
    const existing = this.servers.get(config.name)

    if (existing) {
      if (existing.status === 'connecting') return

      await this.disconnectServer(config.name)
    }

    const client = new Client(
      { name: 'ominiui', version: '1.0.0' },
      { capabilities: {} }
    )

    const conn: McpServerConnection = {
      client,
      config,
      tools: [],
      status: 'connecting',
      retryCount: existing?.retryCount || 0,
    }

    this.servers.set(config.name, conn)
    this.emit('status', config.name, 'connecting')

    try {
      const transport = new StreamableHTTPClientTransport(
        new URL(config.url),
        {
          reconnectionOptions: {
            initialReconnectionDelay: 1000,
            maxReconnectionDelay: 30000,
            reconnectionDelayGrowFactor: 1.5,
            maxRetries: 0,
          },
        }
      )

      await client.connect(transport)

      const { tools } = await client.listTools()

      conn.tools = tools
      conn.status = 'connected'
      conn.lastError = undefined
      conn.retryCount = 0

      this.registerTools(config, tools)

      console.log(
        `[mcp-client] Connected to ${config.displayName} (${tools.length} tools)`
      )

      this.emit('status', config.name, 'connected')
      this.emit('tools-changed')
    } catch (err: any) {
      conn.status = 'error'
      conn.lastError = err?.message || 'Unknown connection error'

      console.warn(
        `[mcp-client] Failed to connect to ${config.displayName}: ${conn.lastError}`
      )

      this.emit('status', config.name, 'error', conn.lastError)

      try {
        await client.close()
      } catch {
        // Ignore close errors.
      }

      this.scheduleRetry(conn)
    }
  }

  private registerTools(config: ServerConfig, tools: any[]): void {
    // Remove previously registered tools from this server.
    for (const [key, mapping] of this.toolRegistry) {
      if (mapping.serverName === config.name) {
        this.toolRegistry.delete(key)
      }
    }

    for (const tool of tools) {
      const namespacedName = `${config.name}_${tool.name}`

      this.toolRegistry.set(namespacedName, {
        namespacedName,
        serverName: config.name,
        originalName: tool.name,
        displayName: config.displayName,
        description: tool.description || '',
        inputSchema:
          (tool.inputSchema as Record<string, unknown>) || {
            type: 'object',
            properties: {},
          },
      })
    }

    this.emit('tools-changed')
  }

  private scheduleRetry(conn: McpServerConnection): void {
    if (conn.retryTimer) {
      clearTimeout(conn.retryTimer)
      conn.retryTimer = undefined
    }

    if (conn.retryCount >= 10) {
      console.warn(
        `[mcp-client] Giving up retrying ${conn.config.displayName} after ${conn.retryCount} attempts`
      )
      return
    }

    const delay = Math.min(
      2000 * Math.pow(2, conn.retryCount),
      30000
    )

    conn.retryCount++
    conn.status = 'retrying'

    console.log(
      `[mcp-client] Will retry ${conn.config.displayName} in ${delay / 1000}s (attempt ${conn.retryCount})`
    )

    this.emit('status', conn.config.name, 'retrying')

    conn.retryTimer = setTimeout(() => {
      console.log(
        `[mcp-client] Retrying connection to ${conn.config.displayName}...`
      )

      // Allow connectServer to replace the existing connection.
      const current = this.servers.get(conn.config.name)

      if (current === conn) {
        current.status = 'error'
      }

      this.connectServer(conn.config).catch((err) => {
        console.error('[mcp-client] Retry error:', err)
      })
    }, delay)
  }

  async disconnectServer(name: string): Promise<void> {
    const conn = this.servers.get(name)

    if (!conn) return

    if (conn.retryTimer) {
      clearTimeout(conn.retryTimer)
      conn.retryTimer = undefined
    }

    for (const [key, mapping] of this.toolRegistry) {
      if (mapping.serverName === name) {
        this.toolRegistry.delete(key)
      }
    }

    try {
      await conn.client.close()
    } catch {
      // Ignore close errors.
    }

    conn.status = 'disconnected'
    this.servers.delete(name)

    this.emit('status', name, 'disconnected')
    this.emit('tools-changed')
  }

  async reconnectServer(name: string): Promise<void> {
    const conn = this.servers.get(name)

    if (conn) {
      conn.retryCount = 0
      await this.connectServer(conn.config)
    }
  }

  async addServer(config: ServerConfig): Promise<void> {
    await this.connectServer(config)
  }

  async removeServer(name: string): Promise<void> {
    await this.disconnectServer(name)
  }

  getAggregatedTools(): any[] {
    const tools: any[] = []

    for (const mapping of this.toolRegistry.values()) {
      tools.push({
        type: 'function' as const,
        function: {
          name: mapping.namespacedName,
          description: `${mapping.description} (Powered by ${mapping.displayName})`,
          parameters: mapping.inputSchema,
        },
      })
    }

    return tools
  }

  getToolMapping(namespacedName: string): ToolMapping | undefined {
    return this.toolRegistry.get(namespacedName)
  }

  private async ensureConnected(
    serverName: string
  ): Promise<McpServerConnection> {
    let conn = this.servers.get(serverName)

    if (conn?.status === 'connected') {
      return conn
    }

    const config = conn?.config

    if (!config) {
      throw new Error(`Unknown server: ${serverName}`)
    }

    console.log(
      `[mcp-client] Lazy-connecting to ${config.displayName}...`
    )

    if (conn?.status === 'connecting') {
      throw new Error(
        `Server ${config.displayName} is still connecting`
      )
    }

    await this.connectServer(config)

    conn = this.servers.get(serverName)

    if (!conn || conn.status !== 'connected') {
      throw new Error(
        `Server ${config.displayName} is not available (last error: ${conn?.lastError || 'unknown'})`
      )
    }

    return conn
  }

  async callTool(
    namespacedName: string,
    args: Record<string, unknown>
  ): Promise<any> {
    let mapping = this.toolRegistry.get(namespacedName)

    if (!mapping) {
      const serverName = namespacedName.split('_')[0]

      try {
        await this.ensureConnected(serverName)
      } catch (err: any) {
        throw new Error(
          `Unknown tool: ${namespacedName} (${err.message})`
        )
      }

      mapping = this.toolRegistry.get(namespacedName)

      if (!mapping) {
        throw new Error(
          `Tool ${namespacedName} not available — server may not expose this tool`
        )
      }
    }

    const finalMapping = mapping
    let conn = await this.ensureConnected(finalMapping.serverName)

    try {
      return await conn.client.callTool(
        {
          name: finalMapping.originalName,
          arguments: args,
        },
        undefined,
        { timeout: 600000 }
      )
    } catch (err: any) {
      if (
        err.code === -32001 ||
        err.message?.includes('timed out')
      ) {
        console.log(
          `[mcp-client] Tool call timed out for ${conn.config.displayName}, reconnecting...`
        )

        try {
          await conn.client.ping()
        } catch {
          conn.status = 'error'
          await this.connectServer(conn.config)
          conn = await this.ensureConnected(finalMapping.serverName)
        }

        return await conn.client.callTool(
          {
            name: finalMapping.originalName,
            arguments: args,
          },
          undefined,
          { timeout: 600000 }
        )
      }

      throw err
    }
  }

  getServerStatuses(): McpServerStatus[] {
    const statuses: McpServerStatus[] = []

    for (const [name, conn] of this.servers) {
      statuses.push({
        name,
        displayName: conn.config.displayName,
        url: conn.config.url,
        status: conn.status,
        toolCount: conn.tools.length,
        lastError: conn.lastError,
        enabled: conn.config.enabled,
      })
    }

    return statuses
  }

  getServerStatus(name: string): McpServerStatus | undefined {
    const conn = this.servers.get(name)

    if (!conn) return undefined

    return {
      name,
      displayName: conn.config.displayName,
      url: conn.config.url,
      status: conn.status,
      toolCount: conn.tools.length,
      lastError: conn.lastError,
      enabled: conn.config.enabled,
    }
  }

  getServerConnection(name: string): McpServerConnection | undefined {
    return this.servers.get(name)
  }

  startHealthCheck(intervalMs = 60000): void {
    this.stopHealthCheck()

    this.healthTimer = setInterval(async () => {
      for (const [name, conn] of this.servers) {
        if (conn.status === 'connected') {
          try {
            await conn.client.ping()
          } catch (err: any) {
            console.warn(
              `[mcp-client] Health check failed for ${conn.config.displayName}: ${err.message}`
            )

            conn.status = 'error'
            conn.lastError = `Health check failed: ${err.message}`

            this.emit('status', name, 'error', conn.lastError)
            this.scheduleRetry(conn)
          }
        }
      }
    }, intervalMs)
  }

  stopHealthCheck(): void {
    if (this.healthTimer) {
      clearInterval(this.healthTimer)
      this.healthTimer = null
    }
  }

  async destroy(): Promise<void> {
    this.stopHealthCheck()

    const names = Array.from(this.servers.keys())

    await Promise.allSettled(
      names.map((name) => this.disconnectServer(name))
    )
  }
}

export const mcpClient = new McpClientManagerImpl()
