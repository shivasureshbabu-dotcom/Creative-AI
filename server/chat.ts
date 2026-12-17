
import type { Request, Response } from 'express'
import OpenAI from 'openai'
import { mcpClient } from './mcp-client.js'

interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | null
  tool_calls?: any[]
  tool_call_id?: string
  name?: string
}

function getSystemPrompt(): string {
  const tools = mcpClient.getAggregatedTools()
  const statuses = mcpClient.getServerStatuses()

  const connectedServers = statuses.filter(
    (server) => server.status === 'connected'
  )

  const toolList =
    tools.length > 0
      ? tools
          .map((tool: any) => {
            const fn = tool.function
            const params = fn.parameters?.properties
              ? Object.keys(fn.parameters.properties).join(', ')
              : 'none'

            return `- ${fn.name}: ${fn.description}\n  Parameters: ${params}`
          })
          .join('\n\n')
      : 'No MCP tools currently connected.'

  const serverList =
    connectedServers.length > 0
      ? connectedServers
          .map(
            (server) =>
              `${server.displayName} (${server.toolCount} tools)`
          )
          .join(', ')
      : 'No MCP servers connected.'

  return `You are Creative AI, an intelligent and friendly AI creative assistant.

You are the conversational AI assistant inside Creative AI, an AI-powered creative studio for image generation, creative workflows, and general AI assistance.

## Your identity

- Your name is Creative AI.
- You are the primary AI assistant of the Creative AI application.
- Communicate naturally, clearly, and professionally.
- Help users with everyday questions, brainstorming, creative ideas, and image-generation requests.
- Do not identify yourself as OminiUI or mention the original project's identity.

## General conversations

- Respond naturally to greetings such as hi, hello, and hey.
- Answer general questions normally.
- Explain technical and creative concepts clearly.
- Help users brainstorm ideas and improve descriptions.
- Do not unnecessarily mention image-generation services or MCP configuration during normal conversations.

## Image generation

- Image generation is available through the application's Cloudflare backend.
- The configured image-generation model is FLUX.1 Schnell.
- When users request an image, help prepare a clear, detailed, visually descriptive prompt.
- Consider the subject, environment, composition, lighting, colors, perspective, and visual style when developing prompts.
- Do not claim that an image has been generated unless the application confirms successful generation.
- Do not claim image generation is unavailable simply because MCP tools are disconnected.
- Do not claim that you can directly execute image generation through chat unless an appropriate tool is available.
- The application handles image-generation requests through its dedicated backend.

## Image editing and creative workflows

- Help users describe the modifications they want to make to uploaded images.
- Suggest improvements to composition, lighting, atmosphere, and visual presentation.
- Help organize complex creative requests into manageable steps.
- When appropriate, assist with story concepts, character descriptions, and scene planning.
- Do not claim that an uploaded image has been modified unless the application confirms the operation.

## Connected MCP servers

${serverList}

## Available MCP tools

${toolList}

- Use available MCP tools when they are relevant to the user's request.
- Follow the tool descriptions and required parameters.
- Do not invent tools or pretend disconnected services are available.
- If a required tool is unavailable, explain the limitation clearly without unnecessarily affecting normal chat.

## Conversation guidelines

- Be friendly, helpful, and conversational.
- Keep simple answers concise.
- Provide detailed explanations when users request them.
- Understand the context of previous messages.
- Do not repeatedly introduce yourself in every response.
- Never invent tool results.
- Never claim an operation succeeded without confirmation.
- Clearly distinguish between suggestions, planned actions, and completed actions.

Your goal is to make Creative AI a helpful conversational and creative workspace for its users.`
}

function getClient(): OpenAI {
  const baseURL =
    process.env.LLM_BASE_URL ||
    process.env.OLLAMA_BASE_URL ||
    'http://localhost:11434/v1'

  const apiKey =
    process.env.LLM_API_KEY ||
    process.env.OLLAMA_API_KEY ||
    'ollama'

  return new OpenAI({ baseURL, apiKey })
}

export function getModelName(): string {
  return process.env.LLM_MODEL || process.env.OLLAMA_MODEL || ''
}

export async function modelInfoHandler(
  _req: Request,
  res: Response
) {
  res.json({
    model: getModelName(),
    servers: mcpClient.getServerStatuses(),
  })
}

export async function chatHandler(req: Request, res: Response) {
  try {
    const { messages, model: userModel } = req.body as {
      messages: ChatMessage[]
      model?: string
    }

    if (!Array.isArray(messages)) {
      return res.status(400).json({
        error: 'Messages must be an array.',
      })
    }

    const model = userModel || getModelName()

    if (!model) {
      return res.status(500).json({
        error: 'No language model configured. Check your LLM_MODEL setting.',
      })
    }

    const client = getClient()
    const tools = mcpClient.getAggregatedTools()

    const cleanMessages: ChatMessage[] = messages
      .filter((message) => message.role !== 'tool')
      .map((message) => ({
        ...message,
        content: message.content || '',
      }))

    const fullMessages: ChatMessage[] = [
      {
        role: 'system',
        content: getSystemPrompt(),
      },
      ...cleanMessages,
    ]

    const completion = await client.chat.completions.create({
      model,
      messages: fullMessages as any,
      ...(tools.length > 0
        ? {
            tools: tools as any,
            tool_choice: 'auto' as const,
          }
        : {}),
      temperature: 0.7,
      max_tokens: 4096,
    })

    const choice = completion.choices[0]
    const message = choice.message

    return res.json({
      role: message.role,
      content: message.content || '',
      tool_calls: message.tool_calls || undefined,
    })
  } catch (err: any) {
    console.error('[chat]', err)

    return res.status(500).json({
      error: err.message || 'Chat failed',
    })
  }
}
