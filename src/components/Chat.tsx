import { useState, useRef, useEffect, useCallback } from 'react'
import MessageBubble from './MessageBubble'

interface StoryScene {
  sceneNumber: number
  title: string
  description: string
  characters: string[]
  setting: string
  mood: string
  cameraAngle: string
  imagePrompt: string
}

interface StoryCharacter {
  name: string
  description: string
  visualNotes: string
}

interface StoryPlan {
  title: string
  synopsis: string
  style: string
  characters: StoryCharacter[]
  scenes: StoryScene[]
}

interface Props {
  sessionId: string
  messages: any[]
  onUpdateMessages: (msgs: any[]) => void
  onPersistMessage: (msg: any) => void
  onNewChat: () => void
}

const WELCOME_CHIPS = [
  'A cat astronaut floating in space',
  'A cyberpunk city at sunset, neon lights',
  'A fantasy landscape with dragons',
  'Turn this sketch into a realistic photo',
]

/*
 * Image intent detection:
 * Explicit image-generation instructions always generate.
 * Short descriptive prompts such as "Barbie doll" also generate.
 * Questions and ordinary chat remain normal chat.
 */
function isImageGenerationRequest(text: string): boolean {
  const value = text.toLowerCase().trim()

  if (!value) return false

  if (WELCOME_CHIPS.some((chip) => chip.toLowerCase() === value)) {
    return true
  }

  // Questions should normally go to chat.
  if (
    value.includes('?') ||
    /^(what|why|when|where|who|how|explain|tell me about|describe what|define|compare|translate|summarize|summarise|calculate|debug|fix this|help me understand)\b/.test(value)
  ) {
    return false
  }

  // Explicit instructions to create a visual.
  const explicitImageIntent =
    /\b(generate|create|draw|render|design|illustrate|paint|visualize|visualise|make|produce)\b/.test(value) ||
    /\b(show me|picture of|image of|photo of|portrait of|illustration of|artwork of)\b/.test(value)

  if (explicitImageIntent) return true

  // Clearly conversational messages should remain chat.
  const conversationalPatterns = [
    /^(hi|hello|hey|hii|good morning|good afternoon|good evening)\b/,
    /^(thanks|thank you|thx|okay|ok|alright|yes|no|sure|great|cool)\b/,
    /^(how are you|what's up|whats up)\b/,
    /^(i need help|can you help|help me with|i want to know)\b/,
    /^(write|draft|rewrite|summarize|summarise|translate|explain|teach|calculate|solve|debug)\b/,
  ]

  if (conversationalPatterns.some((pattern) => pattern.test(value))) {
    return false
  }

  // Avoid treating obvious programming or study questions as image prompts.
  const informationTerms =
    /\b(tutorial|meaning|definition|history|explanation|steps|guide|documentation|code|programming|javascript|typescript|python|java|react|sql|algorithm|formula|notes|essay|paragraph|email|resume|interview|answer|question|assignment|homework)\b/

  if (informationTerms.test(value)) return false

  // Short standalone descriptions are treated as image prompts.
  // This allows new subjects without adding them to a keyword list.
  const words = value.split(/\s+/).filter(Boolean)

  if (words.length >= 1 && words.length <= 30) {
    return true
  }

  // Longer descriptions can still be image prompts if they contain
  // visual language or an explicit visual subject.
  const visualLanguage =
    /\b(doll|toy|character|portrait|landscape|city|building|house|room|animal|cat|dog|robot|car|vehicle|fashion|dress|clothing|flower|forest|beach|mountain|ocean|space|galaxy|sunset|sunrise|fantasy|cyberpunk|cinematic|photorealistic|illustration|painting|3d render|wallpaper|poster|logo|product|sculpture|statue|garden|castle|dragon|princess|superhero)\b/

  return visualLanguage.test(value)
}

export default function Chat({
  sessionId,
  messages,
  onUpdateMessages,
  onPersistMessage,
  onNewChat,
}: Props) {
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [uploadedImages, setUploadedImages] = useState<string[]>([])
  const [error, setError] = useState('')
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null)
  const [refineEnabled, setRefineEnabled] = useState(false)
  const [refining, setRefining] = useState(false)
  const [storyAgentMode, setStoryAgentMode] = useState(false)
  const [generationMode, setGenerationMode] = useState<'image' | 'video'>('image')
  const [pendingPlan, setPendingPlan] = useState<StoryPlan | null>(null)

  const fileRef = useRef<HTMLInputElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: 'smooth',
    })
  }, [messages, loading, pendingPlan])

  const autoResize = useCallback(() => {
    const el = textareaRef.current
    if (!el) return

    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 120) + 'px'
  }, [])

  useEffect(() => autoResize(), [input, autoResize])

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    const remaining = 6 - uploadedImages.length

    if (remaining <= 0) {
      setError('Maximum 6 files allowed')
      e.target.value = ''
      return
    }

    const toAdd = files.slice(0, remaining)

    toAdd.forEach((file) => {
      const reader = new FileReader()

      reader.onload = () => {
        setUploadedImages((prev) => {
          if (prev.length >= 6) return prev
          return [...prev, reader.result as string]
        })
      }

      reader.readAsDataURL(file)
    })

    e.target.value = ''
  }

  const removeUpload = (idx: number) => {
    setUploadedImages((prev) => prev.filter((_, i) => i !== idx))
  }

  const refinePromptText = async (text: string): Promise<string> => {
    setRefining(true)

    try {
      const resp = await fetch('/api/refine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: text }),
      })

      if (!resp.ok) {
        const err = await resp.json().catch(() => ({
          error: 'Refine failed',
        }))

        console.warn('[refine]', err.error)
        return text
      }

      const data = await resp.json()
      return data.prompt || text
    } catch (err) {
      console.warn('[refine]', err)
      return text
    } finally {
      setRefining(false)
    }
  }

  const executeTool = async (
    tc: any,
    attachedImages: string[],
    currentMsgs: any[]
  ): Promise<any> => {
    const toolName = tc.function.name
    const args = JSON.parse(tc.function.arguments || '{}')

    const progressMsg = {
      role: 'assistant' as const,
      content: '',
      tool_call_id: toolName,
      toolName,
      generating: true,
      progress: { step: 0, total: 100, preview: null },
    }

    onUpdateMessages([...currentMsgs, progressMsg])

    try {
      const resp = await fetch('/api/tools/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toolName,
          args,
          attachedImages,
        }),
      })

      if (!resp.ok) {
        const err = await resp.json().catch(() => ({
          error: 'Generation failed',
        }))

        throw new Error(err.error || `HTTP ${resp.status}`)
      }

      const data = await resp.json()

      return {
        role: 'tool' as const,
        content: data.image
          ? 'Image generated successfully.'
          : `Tool ${toolName} executed successfully.`,
        tool_call_id: toolName,
        toolName,
        image: data.image,
        imagePath: data.imagePath,
        prompt: args.prompt,
      }
    } catch (err: any) {
      return {
        role: 'tool' as const,
        content: `Error: ${err.message}`,
        tool_call_id: toolName,
        toolName,
        error: true,
      }
    }
  }

  const approvePlan = async () => {
    if (!pendingPlan) return

    const plan = pendingPlan

    setPendingPlan(null)
    setStoryAgentMode(false)

    const planMsg: any = {
      role: 'assistant',
      content: `Plan approved for "${plan.title}". Switch off Story Agent and use any scene prompt to generate images.`,
      messageType: 'story-plan-status',
      plan,
    }

    const accumulated = [...messages, planMsg]

    onUpdateMessages(accumulated)
    onPersistMessage(planMsg)
  }

  const rejectPlan = () => {
    setPendingPlan(null)

    const feedbackMsg: any = {
      role: 'assistant',
      content:
        'Plan rejected. Please tell me what you want to change -- characters, scenes, style, mood, or anything else -- and I will revise the plan.',
    }

    const accumulated = [...messages, feedbackMsg]

    onUpdateMessages(accumulated)
    onPersistMessage(feedbackMsg)
  }

  const sendMessage = async () => {
    const text = input.trim()

    if (!text || loading) return

    if (generationMode === 'video' && uploadedImages.length > 0) {
      setError('Video creation currently uses a text prompt only. Remove attached files or switch to Image mode.')
      return
    }

    setError('')

    let finalText = text

    if (refineEnabled) {
      finalText = await refinePromptText(text)
    }

    const userMsg: any = {
      role: 'user',
      content: finalText,
    }

    if (uploadedImages.length > 0) {
      userMsg.images = uploadedImages.map(
        (dataUrl) => dataUrl.split(',')[1] || dataUrl
      )

      console.log(`[chat] Sending ${uploadedImages.length} attached files`)
    }

    const newMessages = [...messages, userMsg]

    onUpdateMessages(newMessages)
    onPersistMessage(userMsg)

    setInput('')
    setUploadedImages([])
    setLoading(true)

    try {
      // STORY AGENT MODE
      if (storyAgentMode) {
        const history = newMessages.map((m) => ({
          role:
            m.role === 'user'
              ? 'human'
              : m.role === 'assistant'
                ? 'ai'
                : m.role,
          content: m.content || '',
        }))

        const resp = await fetch('/api/workflow', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: finalText,
            history,
          }),
        })

        if (!resp.ok) {
          const err = await resp.json().catch(() => ({
            error: 'Workflow failed',
          }))

          throw new Error(err.error || `HTTP ${resp.status}`)
        }

        const data = await resp.json()

        let displayText = data.text || 'Story agent completed.'

        if (data.plan) {
          displayText = displayText
            .replace(/```json[\s\S]*?```/g, '')
            .trim()
        }

        const assistantMsg: any = {
          role: 'assistant',
          content: displayText || 'Story agent completed.',
        }

        if (data.plan) {
          assistantMsg.messageType = 'story-plan'
          assistantMsg.plan = data.plan
          setPendingPlan(data.plan)
        }

        onUpdateMessages([...newMessages, assistantMsg])
        onPersistMessage(assistantMsg)
      } else {
        /*
         * DIRECT CLOUDFLARE IMAGE GENERATION
         *
         * Only use direct text-to-image generation when:
         * - The user has not attached files.
         * - Story Agent is not active.
         * - The message looks like an image prompt.
         *
         * Uploaded files continue through the existing chat/tool workflow.
         */
        const shouldGenerateVideo =
          generationMode === 'video' && uploadedImages.length === 0

        const shouldGenerateImage =
          generationMode === 'image' &&
          uploadedImages.length === 0 &&
          isImageGenerationRequest(finalText)

        if (shouldGenerateVideo) {
          console.log('[chat] Video creation requested:', finalText)

          const progressMsg: any = {
            role: 'assistant',
            content: 'Planning scenes and assembling your video from Pixabay footage...',
            toolName: 'generate_video',
            generating: true,
          }

          onUpdateMessages([...newMessages, progressMsg])

          const resp = await fetch('/api/video/generate', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ prompt: finalText }),
          })

          if (!resp.ok) {
            const err = await resp.json().catch(() => ({
              error: 'Video creation failed',
            }))

            throw new Error(err.error || `HTTP ${resp.status}`)
          }

          const data = await resp.json()

          if (!data.videoUrl) {
            throw new Error('Video creation returned no video URL.')
          }

          const videoMsg: any = {
            role: 'tool',
            content: data.description || 'Video created successfully from stock footage.',
            tool_call_id: 'pixabay-video-creation',
            toolName: 'generate_video',
            videoUrl: data.videoUrl,
            prompt: finalText,
            scenes: data.scenes || [],
            videoSources: data.videoSources || [],
          }

          onUpdateMessages([...newMessages, videoMsg])
          onPersistMessage(videoMsg)
        } else if (shouldGenerateImage) {
          console.log('[chat] Image generation intent detected:', finalText)

          const progressMsg: any = {
            role: 'assistant',
            content: 'Generating your image...',
            generating: true,
          }

          onUpdateMessages([...newMessages, progressMsg])

          const resp = await fetch('/api/generate', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              prompt: finalText,
              mode: 'create',
            }),
          })

          if (!resp.ok) {
            const err = await resp.json().catch(() => ({
              error: 'Image generation failed',
            }))

            throw new Error(err.error || `HTTP ${resp.status}`)
          }

          const data = await resp.json()

          if (!data.image) {
            throw new Error('Image generation returned no image.')
          }

          const imageMsg: any = {
            role: 'tool',
            content: 'Image generated successfully.',
            tool_call_id: 'cloudflare-image-generation',
            toolName: 'generate_image',
            image: data.image,
            imagePath: data.imagePath,
            prompt: finalText,
          }

          onUpdateMessages([...newMessages, imageMsg])
          onPersistMessage(imageMsg)
        } else {
          // NORMAL CHAT AND EXISTING TOOL WORKFLOW
          const apiMessages = newMessages.map((m) => ({
            role: m.role,
            content: m.content || '',
          }))

          const resp = await fetch('/api/chat', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              messages: apiMessages,
            }),
          })

          if (!resp.ok) {
            const err = await resp.json().catch(() => ({
              error: 'Request failed',
            }))

            throw new Error(err.error || `HTTP ${resp.status}`)
          }

          const data = await resp.json()

          if (data.tool_calls && data.tool_calls.length > 0) {
            const assistantMsg = {
              role: 'assistant',
              content: data.content || '',
              tool_calls: data.tool_calls,
            }

            let accumulated = [...newMessages, assistantMsg]

            onUpdateMessages(accumulated)
            onPersistMessage(assistantMsg)

            const lastUserMsg = [...newMessages]
              .reverse()
              .find((m) => m.role === 'user')

            const attachedImages: string[] = lastUserMsg?.images || []

            for (const tc of data.tool_calls) {
              const toolResult = await executeTool(
                tc,
                attachedImages,
                accumulated
              )

              if (toolResult) {
                accumulated = [...accumulated, toolResult]

                onUpdateMessages(accumulated)
                onPersistMessage(toolResult)
              }
            }

            const followUpResp = await fetch('/api/chat', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                messages: accumulated
                  .filter((m: any) => m.role !== 'tool')
                  .map((m: any) => ({
                    role: m.role,
                    content: m.content || '',
                  })),
              }),
            })

            if (followUpResp.ok) {
              const followUpData = await followUpResp.json()

              if (followUpData.content) {
                const followMsg = {
                  role: 'assistant',
                  content: followUpData.content,
                }

                onUpdateMessages([...accumulated, followMsg])
                onPersistMessage(followMsg)
              }
            }
          } else {
            const assistantMsg = {
              role: 'assistant',
              content: data.content || '',
            }

            onUpdateMessages([...newMessages, assistantMsg])
            onPersistMessage(assistantMsg)
          }
        }
      }
    } catch (err: any) {
      console.error('[chat] Request failed:', err)
      setError(err.message || 'Something went wrong.')
    } finally {
      setLoading(false)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      sendMessage()
    }
  }

  const handleChip = (text: string) => {
    setInput(text)
    textareaRef.current?.focus()
  }

  const downloadImage = (b64: string, name: string) => {
    const a = document.createElement('a')

    a.href = `data:image/png;base64,${b64}`
    a.download = name
    a.click()
  }

  return (
    <div className="main">
      <div className="chat-header">
        <div className="chat-header-title">Creative AI</div>

        <div className="chat-header-status">
          <span className="status-dot" />
          Ready
        </div>
      </div>

      {messages.length === 0 ? (
        <div className="welcome">
          <div className="welcome-content">
            <div className="welcome-icon">🎨</div>

            <div className="welcome-title">
              What shall we create?
            </div>

            <div className="welcome-sub">
              Describe an image or video to generate, or upload a photo to edit.
              Add model servers in Settings to enable generation tools.
            </div>

            <div className="welcome-chips">
              {WELCOME_CHIPS.map((c) => (
                <button
                  key={c}
                  className="welcome-chip"
                  onClick={() => handleChip(c)}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="messages" ref={scrollRef}>
          {messages.map((msg, i) => (
            <MessageBubble
              key={i}
              msg={msg}
              onImageClick={setLightboxSrc}
              onDownload={downloadImage}
              onAddToAttachment={(b64: string) => {
                const dataUrl = `data:image/png;base64,${b64}`

                setUploadedImages((prev) => {
                  if (prev.length >= 6) return prev
                  return [...prev, dataUrl]
                })
              }}
            />
          ))}

          {loading && (
            <div className="message">
              <div className="message-avatar assistant">✦</div>

              <div className="message-body">
                <div className="message-role">Assistant</div>

                <div className="typing-indicator">
                  <div className="typing-dot" />
                  <div className="typing-dot" />
                  <div className="typing-dot" />
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {pendingPlan && (
        <div className="plan-action-bar">
          <span className="plan-action-label">
            Review the story plan above
          </span>

          <button className="btn-approve" onClick={approvePlan}>
            Approve
          </button>

          <button className="btn-reject" onClick={rejectPlan}>
            Reject
          </button>
        </div>
      )}

      <div className="input-area">
        <div className="input-wrapper">
          {uploadedImages.length > 0 && (
            <div className="upload-preview">
              {uploadedImages.map((dataUrl, i) => {
                const mime =
                  dataUrl.split(';')[0].split(':')[1] || 'image/png'

                if (mime.startsWith('video/')) {
                  return (
                    <div key={i} className="upload-thumb">
                      <video src={dataUrl} muted />

                      <button
                        className="upload-thumb-remove"
                        onClick={() => removeUpload(i)}
                      >
                        x
                      </button>
                    </div>
                  )
                }

                if (mime.startsWith('audio/')) {
                  return (
                    <div
                      key={i}
                      className="upload-thumb upload-thumb-audio"
                    >
                      <span className="upload-thumb-audio-icon">~</span>

                      <button
                        className="upload-thumb-remove"
                        onClick={() => removeUpload(i)}
                      >
                        x
                      </button>
                    </div>
                  )
                }

                return (
                  <div key={i} className="upload-thumb">
                    <img src={dataUrl} alt="Upload" />

                    <button
                      className="upload-thumb-remove"
                      onClick={() => removeUpload(i)}
                    >
                      x
                    </button>
                  </div>
                )
              })}
            </div>
          )}

          <div className="input-tools">
            <button
              className={`btn-tool ${generationMode === 'image' ? 'active' : ''}`}
              onClick={() => setGenerationMode('image')}
              aria-pressed={generationMode === 'image'}
              title="Create images with the existing image-generation model"
            >
              🖼 Image
            </button>

            <button
              className={`btn-tool ${generationMode === 'video' ? 'active' : ''}`}
              onClick={() => {
                setGenerationMode('video')
                setStoryAgentMode(false)
              }}
              aria-pressed={generationMode === 'video'}
              title="Create a short video by combining relevant Pixabay stock footage"
            >
              🎬 Video
            </button>

            <button
              className="btn-tool"
              onClick={() => fileRef.current?.click()}
              disabled={uploadedImages.length >= 6}
              title={
                uploadedImages.length >= 6
                  ? 'Maximum 6 files'
                  : 'Attach up to 6 files (images, audio, video)'
              }
            >
              +{' '}
              {uploadedImages.length > 0
                ? `${uploadedImages.length}/6 files`
                : 'Attach files'}
            </button>

            <input
              ref={fileRef}
              type="file"
              accept="image/*,audio/*,video/*"
              multiple
              style={{ display: 'none' }}
              onChange={handleFileUpload}
            />

            <button
              className={`btn-tool ${refineEnabled ? 'active' : ''}`}
              onClick={() => setRefineEnabled(!refineEnabled)}
              title="Enhance prompt with AI before sending"
            >
              * {refining ? 'Refining...' : 'Enhance Prompt'}
            </button>

            <button
              className={`btn-tool ${storyAgentMode ? 'active' : ''}`}
              onClick={() => {
                const nextEnabled = !storyAgentMode
                setStoryAgentMode(nextEnabled)
                if (nextEnabled) setGenerationMode('image')
              }}
              title="Story Agent mode: plan a visual story with scenes, then review and approve before generating"
            >
              @ {storyAgentMode ? 'Story Agent ON' : 'Story Agent'}
            </button>
          </div>

          <div className="input-box">
            <textarea
              ref={textareaRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                storyAgentMode
                  ? 'Describe a story you want to create (characters, scenes, style)...'
                  : generationMode === 'video'
                    ? 'Describe the video you want to assemble from stock footage...'
                    : 'Describe an image to create, or upload a photo and describe edits...'
              }
              rows={1}
            />

            <button
              className="btn-send"
              onClick={sendMessage}
              disabled={!input.trim() || loading || refining}
              title="Send"
            >
              {'->'}
            </button>
          </div>

          <div className="input-hint">
            Press Enter to send | Shift+Enter for new line
            {refineEnabled && ' | * Prompt enhancement ON'}
            {storyAgentMode && ' | @ Story Agent ON'}
            {generationMode === 'video' && ' | 🎬 Stock-footage video mode'}
          </div>
        </div>
      </div>

      {error && (
        <div className="error-toast" onClick={() => setError('')}>
          {error}
        </div>
      )}

      {lightboxSrc && (
        <div
          className="lightbox"
          onClick={() => setLightboxSrc(null)}
        >
          <img src={lightboxSrc} alt="Full size" />
        </div>
      )}
    </div>
  )
}