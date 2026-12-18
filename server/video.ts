
import type { Request, Response } from 'express'
import OpenAI from 'openai'
import ffmpegPath from 'ffmpeg-static'
import { spawn } from 'child_process'
import { randomUUID } from 'crypto'
import path from 'path'
import os from 'os'
import { Readable, Transform } from 'stream'
import { pipeline } from 'stream/promises'
import { createWriteStream } from 'fs'
import {
  mkdir,
  readFile,
  writeFile,
  rm,
  stat,
  mkdtemp,
} from 'fs/promises'

interface VideoScene {
  description: string
  searchQuery: string
}

interface PixabayVideo {
  id: number
  tags: string
  duration: number
  user: string
  pageURL: string
  videos: {
    medium?: { url: string }
    small?: { url: string }
    large?: { url: string }
  }
}

interface CachedSearch {
  expiresAt: number
  hits: PixabayVideo[]
}

const CACHE_FILE = path.resolve(
  process.cwd(),
  'data',
  'pixabay-video-cache.json',
)

const OUTPUT_DIR = path.resolve(
  process.cwd(),
  'results',
  'videos',
)

const CACHE_DURATION = 24 * 60 * 60 * 1000
const MAX_CLIP_BYTES = 15 * 1024 * 1024
const MAX_SCENES = 3
const OUTPUT_WIDTH = 854
const OUTPUT_HEIGHT = 480

let searchCache: Record<string, CachedSearch> | null = null

function getModelClient(): OpenAI {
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

function getModelName(): string {
  return (
    process.env.LLM_MODEL ||
    process.env.OLLAMA_MODEL ||
    ''
  )
}

async function loadCache(): Promise<Record<string, CachedSearch>> {
  if (searchCache) return searchCache

  try {
    const content = await readFile(CACHE_FILE, 'utf8')
    searchCache = JSON.parse(content)
  } catch {
    searchCache = {}
  }

  return searchCache!
}

async function saveCache(): Promise<void> {
  if (!searchCache) return

  await mkdir(path.dirname(CACHE_FILE), {
    recursive: true,
  })

  await writeFile(
    CACHE_FILE,
    JSON.stringify(searchCache),
    'utf8',
  )
}

async function planScenes(
  prompt: string,
): Promise<VideoScene[]> {
  const model = getModelName()

  if (!model) {
    throw new Error('No AI model is configured for video planning.')
  }

  const client = getModelClient()

  const completion = await client.chat.completions.create({
    model,
    messages: [
      {
        role: 'system',
        content: [
          'You are a professional video storyboard planner.',
          'Create exactly three visually distinct scenes for a short stock-footage video.',
          'Each scene must have a practical Pixabay video search query.',
          'Use concrete visual subjects rather than abstract concepts.',
          'Do not request copyrighted characters, logos, or identifiable real people.',
          'Return valid JSON only.',
          'Required format: {"scenes":[{"description":"...","searchQuery":"..."}]}',
        ].join(' '),
      },
      {
        role: 'user',
        content: `Create three scenes for this video topic: ${prompt}`,
      },
    ],
    temperature: 0.6,
    max_tokens: 700,
  })

  const content =
    completion.choices[0]?.message?.content || ''

  const cleaned = content
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim()

  let parsed: any

  try {
    parsed = JSON.parse(cleaned)
  } catch {
    throw new Error(
      'The AI scene planner returned an invalid response. Please try another prompt.',
    )
  }

  if (!Array.isArray(parsed.scenes)) {
    throw new Error('The AI scene planner returned no scenes.')
  }

  const scenes: VideoScene[] = parsed.scenes
    .slice(0, MAX_SCENES)
    .map((scene: any) => ({
      description: String(scene.description || '').trim(),
      searchQuery: String(scene.searchQuery || '')
        .trim()
        .slice(0, 100),
    }))
    .filter(
      (scene: VideoScene) =>
        scene.description && scene.searchQuery,
    )

  if (scenes.length < 2) {
    throw new Error(
      'The AI planner could not create enough usable video scenes.',
    )
  }

  return scenes
}

async function searchPixabay(
  query: string,
): Promise<PixabayVideo[]> {
  const apiKey = process.env.PIXABAY_API_KEY

  if (!apiKey) {
    throw new Error(
      'PIXABAY_API_KEY is not configured on the server.',
    )
  }

  const normalizedQuery = query.toLowerCase().trim()
  const cache = await loadCache()
  const cached = cache[normalizedQuery]

  if (cached && cached.expiresAt > Date.now()) {
    return cached.hits
  }

  const params = new URLSearchParams({
    key: apiKey,
    q: normalizedQuery,
    video_type: 'film',
    safesearch: 'true',
    order: 'popular',
    per_page: '8',
  })

  const response = await fetch(
    `https://pixabay.com/api/videos/?${params.toString()}`,
    { signal: AbortSignal.timeout(20000) },
  )

  if (!response.ok) {
    if (response.status === 429) {
      throw new Error(
        'Pixabay API rate limit reached. Please try again later.',
      )
    }

    throw new Error(
      `Pixabay video search failed (${response.status}).`,
    )
  }

  const data = await response.json() as {
    hits?: PixabayVideo[]
  }

  const hits = (data.hits || []).filter(
    (hit) =>
      hit.id &&
      hit.videos &&
      (hit.videos.small?.url || hit.videos.medium?.url),
  )

  cache[normalizedQuery] = {
    expiresAt: Date.now() + CACHE_DURATION,
    hits,
  }

  await saveCache()
  return hits
}

function getSafeVideoUrl(video: PixabayVideo): string {
  // Prefer the smaller file to reduce download and memory usage.
  const url =
    video.videos.small?.url ||
    video.videos.medium?.url

  if (!url) {
    throw new Error('Pixabay returned a video without a download URL.')
  }

  const parsed = new URL(url)

  if (
    parsed.protocol !== 'https:' ||
    parsed.hostname !== 'cdn.pixabay.com'
  ) {
    throw new Error('Pixabay returned an unexpected video URL.')
  }

  return url
}

async function downloadClip(
  url: string,
  destination: string,
): Promise<void> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(45000),
  })

  if (!response.ok || !response.body) {
    throw new Error(
      `Unable to download a video clip (${response.status}).`,
    )
  }

  const contentLength = Number(
    response.headers.get('content-length') || 0,
  )

  if (contentLength > MAX_CLIP_BYTES) {
    throw new Error('Video clip is larger than the 15 MB limit.')
  }

  let downloadedBytes = 0

  const sizeLimiter = new Transform({
    transform(chunk, encoding, callback) {
      const buffer = Buffer.isBuffer(chunk)
        ? chunk
        : Buffer.from(chunk, encoding)

      downloadedBytes += buffer.length

      if (downloadedBytes > MAX_CLIP_BYTES) {
        callback(
          new Error('Video clip exceeded the 15 MB download limit.'),
        )
        return
      }

      callback(null, buffer)
    },
  })

  try {
    await pipeline(
      Readable.fromWeb(response.body as any),
      sizeLimiter,
      createWriteStream(destination),
    )

    if (downloadedBytes === 0) {
      throw new Error('Pixabay returned an empty video file.')
    }
  } catch (error) {
    await rm(destination, { force: true }).catch(() => {})
    throw error
  }
}

function runFfmpeg(args: string[]): Promise<void> {
  if (!ffmpegPath) {
    return Promise.reject(
      new Error('FFmpeg executable is unavailable on this system.'),
    )
  }

  return new Promise((resolve, reject) => {
    const process = spawn(
      ffmpegPath,
      [
        '-threads',
        '1',
        '-filter_threads',
        '1',
        ...args,
      ],
      { windowsHide: true },
    )

    let stderr = ''
    let settled = false

    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timeout)

      if (error) reject(error)
      else resolve()
    }

    const timeout = setTimeout(() => {
      process.kill()
      finish(new Error('Video rendering timed out.'))
    }, 90000)

    process.stderr.on('data', (chunk) => {
      stderr += chunk.toString()

      if (stderr.length > 4000) {
        stderr = stderr.slice(-4000)
      }
    })

    process.on('error', (error) => finish(error))

    process.on('close', (code) => {
      if (code === 0) {
        finish()
      } else {
        finish(
          new Error(
            `FFmpeg rendering failed: ${stderr.slice(-1200)}`,
          ),
        )
      }
    })
  })
}

async function renderVideo(
  clipPaths: string[],
  workDir: string,
  outputPath: string,
): Promise<void> {
  const segments: string[] = []

  // Render one clip at a time to keep peak memory usage lower.
  for (let i = 0; i < clipPaths.length; i++) {
    const segmentPath = path.join(
      workDir,
      `segment-${i + 1}.mp4`,
    )

    await runFfmpeg([
      '-y',
      '-i',
      clipPaths[i],
      '-t',
      '4',
      '-map',
      '0:v:0',
      '-vf',
      `scale=${OUTPUT_WIDTH}:${OUTPUT_HEIGHT}:force_original_aspect_ratio=decrease,pad=${OUTPUT_WIDTH}:${OUTPUT_HEIGHT}:(ow-iw)/2:(oh-ih)/2,fps=20,format=yuv420p`,
      '-an',
      '-c:v',
      'libx264',
      '-threads',
      '1',
      '-preset',
      'ultrafast',
      '-crf',
      '30',
      '-pix_fmt',
      'yuv420p',
      segmentPath,
    ])

    segments.push(segmentPath)
  }

  const listPath = path.join(workDir, 'concat-list.txt')

  const listContent = segments
    .map((file) => {
      const safePath = file
        .replace(/\\/g, '/')
        .replace(/'/g, "'\\''")

      return `file '${safePath}'`
    })
    .join('\n')

  await writeFile(listPath, listContent, 'utf8')

  await runFfmpeg([
    '-y',
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    listPath,
    '-c',
    'copy',
    '-movflags',
    '+faststart',
    outputPath,
  ])

  const outputStats = await stat(outputPath)

  if (outputStats.size < 1000) {
    throw new Error('The rendered video file is empty or incomplete.')
  }
}

export async function videoGenerateHandler(
  req: Request,
  res: Response,
): Promise<void> {
  let workDir = ''

  try {
    const prompt =
      typeof req.body?.prompt === 'string'
        ? req.body.prompt.trim()
        : ''

    if (!prompt) {
      res.status(400).json({
        error: 'Please provide a topic or prompt for your video.',
      })
      return
    }

    if (prompt.length > 1000) {
      res.status(400).json({
        error: 'Video prompts must be 1000 characters or fewer.',
      })
      return
    }

    if (!process.env.PIXABAY_API_KEY) {
      res.status(503).json({
        error: 'Pixabay video service is not configured.',
      })
      return
    }

    const scenes = await planScenes(prompt)

    await mkdir(OUTPUT_DIR, { recursive: true })

    workDir = await mkdtemp(
      path.join(os.tmpdir(), 'creative-ai-video-'),
    )

    const selectedVideos: PixabayVideo[] = []
    const clipPaths: string[] = []
    const usedIds = new Set<number>()

    // Try alternate Pixabay results when a clip is too large or unavailable.
    for (const scene of scenes) {
      const results = await searchPixabay(scene.searchQuery)
      let sceneDownloaded = false

      for (const video of results) {
        if (usedIds.has(video.id)) continue

        const clipPath = path.join(
          workDir,
          `clip-${clipPaths.length + 1}.mp4`,
        )

        try {
          await downloadClip(
            getSafeVideoUrl(video),
            clipPath,
          )

          selectedVideos.push(video)
          clipPaths.push(clipPath)
          usedIds.add(video.id)
          sceneDownloaded = true
          break
        } catch (error: any) {
          console.warn(
            `[video-generation] Skipping Pixabay clip ${video.id}:`,
            error?.message || error,
          )
        }
      }

      if (!sceneDownloaded) {
        console.warn(
          `[video-generation] No suitable clip found for scene: ${scene.searchQuery}`,
        )
      }
    }

    if (clipPaths.length < 2) {
      throw new Error(
        'Not enough small video clips could be downloaded. Please try another prompt.',
      )
    }

    const fileName = `${randomUUID()}.mp4`
    const outputPath = path.join(OUTPUT_DIR, fileName)

    await renderVideo(
      clipPaths,
      workDir,
      outputPath,
    )

    const videoSources = selectedVideos.map((video) => ({
      id: video.id,
      creator: video.user,
      pageURL: video.pageURL,
      tags: video.tags,
    }))

    res.json({
      ok: true,
      videoUrl: `/results/videos/${fileName}`,
      videoPath: outputPath,
      prompt,
      description:
        'Your video was assembled from Pixabay stock footage using AI-planned scenes.',
      videoSources,
      scenes,
    })
  } catch (error: any) {
    console.error(
      '[video-generation]',
      error?.message || error,
    )

    res.status(500).json({
      error:
        error?.message ||
        'Video creation failed. Please try again.',
    })
  } finally {
    if (workDir) {
      await rm(workDir, {
        recursive: true,
        force: true,
      }).catch(() => {})
    }
  }
}
