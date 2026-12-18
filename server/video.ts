
import type { Request, Response } from 'express'
import OpenAI from 'openai'
import ffmpegPath from 'ffmpeg-static'
import { spawn } from 'child_process'
import { randomUUID } from 'crypto'
import path from 'path'
import os from 'os'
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
const MAX_CLIP_BYTES = 20 * 1024 * 1024
const MAX_SCENES = 3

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
    throw new Error(
      'No AI model is configured. Configure your LLM environment settings.',
    )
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
    {
      signal: AbortSignal.timeout(20000),
    },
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
      (hit.videos.medium?.url || hit.videos.small?.url),
  )

  cache[normalizedQuery] = {
    expiresAt: Date.now() + CACHE_DURATION,
    hits,
  }

  await saveCache()

  return hits
}

function getSafeVideoUrls(video: PixabayVideo): string[] {
  const urls = [
    video.videos.medium?.url,
    video.videos.small?.url,
  ].filter((url): url is string => Boolean(url))

  const safeUrls = urls.filter((url) => {
    try {
      const parsed = new URL(url)

      return (
        parsed.protocol === 'https:' &&
        parsed.hostname === 'cdn.pixabay.com'
      )
    } catch {
      return false
    }
  })

  return [...new Set(safeUrls)]
}

async function downloadClip(
  url: string,
  destination: string,
): Promise<void> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(45000),
  })

  if (!response.ok) {
    throw new Error(
      `Unable to download a video clip (${response.status}).`,
    )
  }

  const contentLength = Number(
    response.headers.get('content-length') || 0,
  )

  if (contentLength > MAX_CLIP_BYTES) {
    await response.body?.cancel()
    throw new Error('Video clip is larger than 20 MB. Trying another clip.')
  }

  if (!response.body) {
    throw new Error('The video download returned an empty response.')
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let totalBytes = 0

  try {
    while (true) {
      const { done, value } = await reader.read()

      if (done) break
      if (!value) continue

      totalBytes += value.byteLength

      if (totalBytes > MAX_CLIP_BYTES) {
        await reader.cancel()
        throw new Error(
          'Video clip exceeded 20 MB while downloading. Trying another clip.',
        )
      }

      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  if (totalBytes === 0) {
    throw new Error('The downloaded video clip is empty.')
  }

  const buffer = Buffer.concat(
    chunks.map((chunk) => Buffer.from(chunk)),
  )

  await writeFile(destination, buffer)
}

async function downloadBestClip(
  video: PixabayVideo,
  destination: string,
): Promise<void> {
  const urls = getSafeVideoUrls(video)

  if (urls.length === 0) {
    throw new Error('No supported Pixabay video format is available.')
  }

  let lastError: unknown

  for (const url of urls) {
    try {
      await downloadClip(url, destination)
      return
    } catch (error) {
      lastError = error
      console.warn(
        `[video-generation] Skipping format for Pixabay video ${video.id}:`,
        error instanceof Error ? error.message : error,
      )
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Could not download this Pixabay video.')
}

function runFfmpeg(args: string[]): Promise<void> {
  if (!ffmpegPath) {
    return Promise.reject(
      new Error('FFmpeg executable is unavailable on this system.'),
    )
  }

  return new Promise((resolve, reject) => {
    const process = spawn(ffmpegPath, args, {
      windowsHide: true,
    })

    let stderr = ''

    process.stderr.on('data', (chunk) => {
      stderr += chunk.toString()

      if (stderr.length > 6000) {
        stderr = stderr.slice(-6000)
      }
    })

    const timeout = setTimeout(() => {
      process.kill()
      reject(new Error('Video rendering timed out.'))
    }, 120000)

    process.on('error', (error) => {
      clearTimeout(timeout)
      reject(error)
    })

    process.on('close', (code) => {
      clearTimeout(timeout)

      if (code === 0) {
        resolve()
      } else {
        reject(
          new Error(
            `FFmpeg rendering failed: ${stderr.slice(-1500)}`,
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
      '5',
      '-map',
      '0:v:0',
      '-vf',
      'scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,fps=24,setsar=1,format=yuv420p',
      '-an',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '28',
      '-pix_fmt',
      'yuv420p',
      segmentPath,
    ])

    segments.push(segmentPath)
  }

  const listPath = path.join(workDir, 'concat-list.txt')

  const listContent = segments
    .map((file) => {
      const safePath = file.replace(/\\/g, '/').replace(/'/g, "'\\''")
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
    const selectedScenes: VideoScene[] = []
    const usedIds = new Set<number>()
    const clipPaths: string[] = []

    for (const scene of scenes) {
      const results = await searchPixabay(scene.searchQuery)

      let downloaded = false

      for (const video of results) {
        if (usedIds.has(video.id)) continue

        const clipPath = path.join(
          workDir,
          `clip-${clipPaths.length + 1}.mp4`,
        )

        try {
          await downloadBestClip(video, clipPath)

          clipPaths.push(clipPath)
          selectedVideos.push(video)
          selectedScenes.push(scene)
          usedIds.add(video.id)
          downloaded = true

          console.log(
            `[video-generation] Selected Pixabay video ${video.id}`,
          )

          break
        } catch (error) {
          console.warn(
            `[video-generation] Skipping Pixabay video ${video.id}:`,
            error instanceof Error ? error.message : error,
          )
        }
      }

      if (!downloaded) {
        console.warn(
          `[video-generation] No suitable clip found for scene: ${scene.searchQuery}`,
        )
      }
    }

    if (clipPaths.length < 2) {
      throw new Error(
        'Could not find at least two downloadable video clips. Please try another prompt or try again later.',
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
      scenes: selectedScenes,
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
