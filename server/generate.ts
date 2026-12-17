
import type { Request, Response } from 'express'
import { v4 as uuid } from 'uuid'
import { EventEmitter } from 'events'
import fs from 'fs'
import path from 'path'
import { mcpClient } from './mcp-client.js'
import { fal } from '@fal-ai/client'

const RESULTS_DIR = path.resolve(process.env.RESULTS_DIR || path.join('results'))
fs.mkdirSync(RESULTS_DIR, { recursive: true })

// In-memory job store for SSE streaming
const jobs = new Map<string, EventEmitter>()

function timestampFilename(ext = 'png'): string {
  const now = new Date()
  const pad = (n: number, w = 2) => String(n).padStart(w, '0')
  const ts = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  const rand = Math.random().toString(36).slice(2, 8)
  return `img_${ts}_${rand}.${ext}`
}

function saveImageToResults(base64Data: string, mimeType = 'image/png'): string {
  const ext = mimeType.includes('jpeg') || mimeType.includes('jpg') ? 'jpg' : 'png'
  const filename = timestampFilename(ext)
  const filepath = path.join(RESULTS_DIR, filename)
  fs.writeFileSync(filepath, Buffer.from(base64Data, 'base64'))
  console.log(`[generate] Saved -> ${filepath}`)
  return filepath
}

/**
 * Copy a local file into the results directory.
 */
function copyFileToResults(sourcePath: string): string | null {
  try {
    if (!fs.existsSync(sourcePath)) {
      console.warn(`[generate] Source file not found: ${sourcePath}`)
      return null
    }

    const ext = path.extname(sourcePath).replace('.', '') || 'png'
    const filename = timestampFilename(ext)
    const destPath = path.join(RESULTS_DIR, filename)
    fs.copyFileSync(sourcePath, destPath)
    console.log(`[generate] Copied -> ${destPath}`)
    return destPath
  } catch (err: any) {
    console.warn(`[generate] Failed to copy file: ${err.message}`)
    return null
  }
}

/**
 * Download an image URL and save it locally.
 */
async function downloadUrlToResults(url: string): Promise<string | null> {
  try {
    const resp = await fetch(url)

    if (!resp.ok) {
      console.warn(`[generate] Failed to fetch ${url}: HTTP ${resp.status}`)
      return null
    }

    const contentType = resp.headers.get('content-type') || 'image/png'

    const ext = contentType.includes('jpeg') || contentType.includes('jpg') ? 'jpg'
      : contentType.includes('webp') ? 'webp'
      : contentType.includes('gif') ? 'gif'
      : 'png'

    const filename = timestampFilename(ext)
    const filepath = path.join(RESULTS_DIR, filename)

    const buffer = Buffer.from(await resp.arrayBuffer())
    fs.writeFileSync(filepath, buffer)

    console.log(`[generate] Downloaded -> ${filepath} (${(buffer.length / 1024).toFixed(1)}KB)`)

    return filepath
  } catch (err: any) {
    console.warn(`[generate] Failed to download image: ${err.message}`)
    return null
  }
}

interface ToolExecuteParams {
  toolName: string
  args: Record<string, unknown>
  attachedImages?: string[]
}

/**
 * Generic tool execution through MCP client.
 */
export async function executeToolCall(
  params: ToolExecuteParams
): Promise<{ image?: string; imagePath?: string; result: any }> {
  const { toolName, args, attachedImages } = params

  const mapping = mcpClient.getToolMapping(toolName)

  if (!mapping) {
    throw new Error(`Unknown tool: ${toolName}`)
  }

  // Inject attached images into arguments when supported.
  const finalArgs = { ...args }

  if (attachedImages && attachedImages.length > 0) {
    const schema = mapping.inputSchema as any
    const props = schema?.properties || {}

    if (props.image) {
      finalArgs.image = attachedImages[0]
    }

    if (props.images) {
      finalArgs.images = attachedImages
    }

    if (props.refs_b64) {
      finalArgs.refs_b64 = attachedImages
    }

    if (props.ref_images) {
      finalArgs.ref_images = attachedImages
    }
  }

  console.log(`[generate] Executing ${toolName} on ${mapping.displayName}`)

  const mcpResult = await mcpClient.callTool(toolName, finalArgs)

  let image: string | undefined
  let imagePath: string | undefined

  if (mcpResult?.content && Array.isArray(mcpResult.content)) {
    for (const block of mcpResult.content) {

      // Format 1: Standard MCP image block.
      if (block.type === 'image' && block.data) {
        image = block.data
        imagePath = saveImageToResults(block.data, block.mimeType || 'image/png')
        break
      }

      if (block.type === 'text' && block.text) {
        try {
          const parsed = JSON.parse(block.text)

          // Format 2: Base64 image.
          if (parsed.image) {
            image = parsed.image
            imagePath = saveImageToResults(parsed.image)
            break
          }

          // Format 3: Asset URL.
          if (parsed.asset_url) {
            const assetUrl: string = parsed.asset_url

            if (assetUrl.startsWith('/') || assetUrl.match(/^[A-Za-z]:\\/)) {
              const localPath = copyFileToResults(assetUrl)

              if (localPath) {
                imagePath = localPath
                image = fs.readFileSync(localPath).toString('base64')
                break
              }
            }

            const localPath = await downloadUrlToResults(assetUrl)

            if (localPath) {
              imagePath = localPath
              image = fs.readFileSync(localPath).toString('base64')
              break
            }
          }

          // Format 4: Inline preview.
          if (parsed.inline_preview_base64) {
            image = parsed.inline_preview_base64
            imagePath = saveImageToResults(parsed.inline_preview_base64)
            break
          }

          // Format 5: Multiple assets.
          if (Array.isArray(parsed.assets) && parsed.assets.length > 0) {
            const firstAsset = parsed.assets[0]

            if (firstAsset.asset_url) {
              const assetUrl: string = firstAsset.asset_url

              if (assetUrl.startsWith('/') || assetUrl.match(/^[A-Za-z]:\\/)) {
                const localPath = copyFileToResults(assetUrl)

                if (localPath) {
                  imagePath = localPath
                  image = fs.readFileSync(localPath).toString('base64')
                  break
                }
              } else {
                const localPath = await downloadUrlToResults(assetUrl)

                if (localPath) {
                  imagePath = localPath
                  image = fs.readFileSync(localPath).toString('base64')
                  break
                }
              }
            }

            if (firstAsset.image || firstAsset.base64) {
              image = firstAsset.image || firstAsset.base64
              imagePath = saveImageToResults(image)
              break
            }
          }

        } catch {
          // Not JSON: check for a bare image file path.
          const text = block.text.trim()

          if (isImageFilePath(text)) {
            const localPath = copyFileToResults(text)

            if (localPath) {
              imagePath = localPath
              image = fs.readFileSync(localPath).toString('base64')
              break
            }
          }
        }

        // Check for a bare file path.
        const text = block.text.trim()

        if (!image && isImageFilePath(text)) {
          const localPath = copyFileToResults(text)

          if (localPath) {
            imagePath = localPath
            image = fs.readFileSync(localPath).toString('base64')
            break
          }
        }
      }
    }
  }

  return { image, imagePath, result: mcpResult }
}

/**
 * Check whether a string looks like an image file path.
 */
function isImageFilePath(text: string): boolean {
  const imageExts = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp']
  const lower = text.toLowerCase()

  return imageExts.some((ext) => lower.endsWith(ext)) &&
    (
      text.startsWith('/') ||
      text.match(/^[A-Za-z]:\\/) ||
      text.startsWith('.\\') ||
      text.startsWith('./')
    )
}

/**
 * SSE streaming endpoint for progress.
 */
export async function streamHandler(req: Request, res: Response) {
  const { jobId } = req.params
  const emitter = jobs.get(jobId)

  if (!emitter) {
    res.status(404).json({ error: 'Unknown job' })
    return
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  })

  const onProgress = (data: any) => {
    res.write(`data: ${JSON.stringify({ type: 'progress', ...data })}\n\n`)
  }

  const onDone = (result: any) => {
    res.write(`data: ${JSON.stringify({ type: 'done', ...result })}\n\n`)
    res.end()
  }

  const onError = (msg: string) => {
    res.write(`data: ${JSON.stringify({ type: 'error', message: msg })}\n\n`)
    res.end()
  }

  emitter.on('progress', onProgress)
  emitter.on('done', onDone)
  emitter.on('error', onError)

  req.on('close', () => {
    emitter.off('progress', onProgress)
    emitter.off('done', onDone)
    emitter.off('error', onError)
  })
}

/**
 * Direct MCP tool execution endpoint.
 */
export async function executeHandler(req: Request, res: Response) {
  const params = req.body as ToolExecuteParams
  const jobId = uuid()
  const emitter = new EventEmitter()

  jobs.set(jobId, emitter)

  try {
    const result = await executeToolCall(params)

    emitter.emit('done', result)
    jobs.delete(jobId)

    res.json({ jobId, ...result })
  } catch (err: any) {
    console.error('[generate] Error:', err.message)

    jobs.delete(jobId)

    res.status(500).json({
      error: err.message || 'Generation failed'
    })
  }
}

/**
 * fal.ai image generation endpoint.
 * Uses FLUX Schnell for text-to-image generation.
 */
export async function generateHandler(req: Request, res: Response) {
  try {
    const { prompt, mode } = req.body

    if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
      res.status(400).json({ error: 'Please provide a valid prompt' })
      return
    }

    if (mode && mode !== 'create') {
      res.status(400).json({
        error: 'Currently only text-to-image generation is supported.'
      })
      return
    }

    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID
    const apiToken = process.env.CLOUDFLARE_API_TOKEN

    if (!accountId || !apiToken) {
      res.status(500).json({
        error: 'Cloudflare account ID or API token is missing from .env'
      })
      return
    }

    console.log('[Cloudflare] Starting image generation...')

    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/black-forest-labs/flux-1-schnell`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
          'Accept': 'image/png'
        },
        body: JSON.stringify({
          prompt: prompt.trim()
        })
      }
    )

    if (!response.ok) {
      const errorText = await response.text()
      throw new Error(`Cloudflare API error (${response.status}): ${errorText}`)
    }

    const contentType = response.headers.get('content-type') || ''
    let imageBase64: string

    if (contentType.includes('image/')) {
      imageBase64 = Buffer.from(await response.arrayBuffer()).toString('base64')
    } else {
      const data: any = await response.json()
      const imageData = data.result?.image || data.result || data.image

      if (typeof imageData !== 'string') {
        throw new Error('Cloudflare did not return a valid image')
      }

      imageBase64 = imageData.replace(/^data:image\/\w+;base64,/, '')
    }

    const imagePath = saveImageToResults(imageBase64, 'image/png')

    console.log('[Cloudflare] Image generated successfully')

    res.json({
      image: imageBase64,
      imagePath
    })
  } catch (err: any) {
    console.error('[Cloudflare] Generation error:', err)
    res.status(500).json({
      error: err.message || 'Image generation failed'
    })
  }
}

export { jobs }
