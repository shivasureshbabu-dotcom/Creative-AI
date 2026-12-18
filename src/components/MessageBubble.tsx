
interface Props {
  msg: any
  onImageClick: (src: string) => void
  onDownload: (b64: string, name: string) => void
  onAddToAttachment?: (b64: string) => void
}

function getToolIcon(toolName: string): string {
  if (toolName.includes('video')) return '🎬'
  if (toolName.includes('image')) return '🎨'
  if (toolName.includes('search')) return '🔍'
  if (toolName.includes('edit')) return '✏️'
  if (toolName.includes('file')) return '📄'
  return '⚙️'
}

function getToolLabel(toolName: string): string {
  if (toolName.includes('video')) return 'Video Generation'
  if (toolName.includes('image')) return 'Image Generation'
  if (toolName.includes('search')) return 'Search'
  if (toolName.includes('edit')) return 'Image Editing'
  return toolName.replace(/_/g, ' ')
}

function getDownloadName(prompt: string, extension: string): string {
  const safeName = (prompt || 'creative-ai')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 45)

  return `${safeName || 'creative-ai'}.${extension}`
}

export default function MessageBubble({
  msg,
  onImageClick,
  onDownload,
  onAddToAttachment,
}: Props) {
  const isUser = msg.role === 'user'

  const getVideoUrl = (url: string) => {
    if (!url) return ''

    // In local development, video files are served by Express.
    if (
      import.meta.env.DEV &&
      url.startsWith('/results/')
    ) {
      return `http://localhost:3001${url}`
    }

    return url
  }

  return (
    <div className={`message ${isUser ? 'user-message' : ''}`}>
      <div className={`message-avatar ${isUser ? 'user' : 'assistant'}`}>
        {isUser ? 'U' : '✦'}
      </div>

      <div className="message-body">
        <div className="message-role">
          {isUser ? 'You' : 'Creative AI'}
        </div>

        {/* Attached images */}
        {isUser && msg.images?.length > 0 && (
          <div className="attached-images">
            {msg.images.map((img: string, i: number) => {
              const src = img.startsWith('data:')
                ? img
                : `data:image/png;base64,${img}`

              return (
                <img
                  key={i}
                  src={src}
                  alt={`Attachment ${i + 1}`}
                  className="attached-image"
                  onClick={() => onImageClick(src)}
                />
              )
            })}
          </div>
        )}

        {/* Story plan */}
        {msg.messageType === 'story-plan' && msg.plan && (
          <div className="story-plan-card">
            <div className="story-plan-heading">
              📖 {msg.plan.title}
            </div>

            <p>{msg.plan.synopsis}</p>

            <div className="story-plan-style">
              Style: {msg.plan.style}
            </div>

            {msg.plan.characters?.length > 0 && (
              <div className="story-plan-section">
                <strong>Characters</strong>

                {msg.plan.characters.map((character: any, i: number) => (
                  <div key={i} className="story-character">
                    <strong>{character.name}</strong>
                    <p>{character.description}</p>
                    {character.visualNotes && (
                      <small>{character.visualNotes}</small>
                    )}
                  </div>
                ))}
              </div>
            )}

            {msg.plan.scenes?.length > 0 && (
              <div className="story-plan-section">
                <strong>Scenes</strong>

                {msg.plan.scenes.map((scene: any, i: number) => (
                  <div key={i} className="story-scene">
                    <strong>
                      Scene {scene.sceneNumber || i + 1}: {scene.title}
                    </strong>

                    <p>{scene.description}</p>

                    <small>
                      Setting: {scene.setting} · Mood: {scene.mood}
                    </small>

                    {scene.imagePrompt && (
                      <details>
                        <summary>Image prompt</summary>
                        <p>{scene.imagePrompt}</p>
                      </details>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Message text */}
        {msg.content && (
          <div className="message-content">
            {msg.content}
          </div>
        )}

        {/* Tool calls */}
        {msg.tool_calls?.map((tc: any, i: number) => {
          const toolName = tc.function?.name || 'tool'

          return (
            <div key={i} className="tool-call-card">
              <span className="tool-icon">
                {getToolIcon(toolName)}
              </span>

              <span className="tool-label">
                {getToolLabel(toolName)}
              </span>

              <span className="tool-status">
                Requested
              </span>
            </div>
          )
        })}

        {/* Generation progress */}
        {msg.generating && (
          <div className="generation-progress">
            <div className="generation-progress-icon">
              {getToolIcon(msg.toolName || 'image')}
            </div>

            <div className="generation-progress-text">
              {msg.content || 'Working on your creation...'}
            </div>

            <div className="typing-indicator">
              <div className="typing-dot" />
              <div className="typing-dot" />
              <div className="typing-dot" />
            </div>
          </div>
        )}

        {/* Generated image */}
        {msg.image && (
          <div className="generated-image-container">
            <img
              src={
                msg.image.startsWith('data:')
                  ? msg.image
                  : `data:image/png;base64,${msg.image}`
              }
              alt={msg.prompt || 'Generated image'}
              className="generated-image"
              onClick={() =>
                onImageClick(
                  msg.image.startsWith('data:')
                    ? msg.image
                    : `data:image/png;base64,${msg.image}`
                )
              }
            />

            <div className="generated-image-actions">
              <button
                className="btn-tool"
                onClick={() =>
                  onDownload(
                    msg.image.replace(/^data:image\/[^;]+;base64,/, ''),
                    getDownloadName(msg.prompt, 'png')
                  )
                }
              >
                ⬇ Download Image
              </button>

              {onAddToAttachment && (
                <button
                  className="btn-tool"
                  onClick={() =>
                    onAddToAttachment(
                      msg.image.replace(/^data:image\/[^;]+;base64,/, '')
                    )
                  }
                >
                  + Use as Attachment
                </button>
              )}
            </div>
          </div>
        )}

        {/* Generated video */}
        {msg.videoUrl && (
          <div className="generated-video-container">
            <video
              className="generated-video"
              src={getVideoUrl(msg.videoUrl)}
              controls
              playsInline
              preload="metadata"
            >
              Your browser does not support video playback.
            </video>

            <div className="generated-video-actions">
              <a
                className="btn-tool"
                href={getVideoUrl(msg.videoUrl)}
                download={getDownloadName(msg.prompt, 'mp4')}
                target="_blank"
                rel="noreferrer"
              >
                ⬇ Download Video
              </a>
            </div>

            <div className="video-disclosure">
              <strong>About this video</strong>
              <p>
                This video was assembled using AI-planned scenes and
                relevant Pixabay stock footage. It is a stock-footage
                compilation, not AI-generated motion.
              </p>
            </div>

            {msg.scenes?.length > 0 && (
              <details className="video-scenes">
                <summary>View video scenes</summary>

                {msg.scenes.map((scene: any, i: number) => (
                  <div key={i} className="video-scene-item">
                    <strong>
                      Scene {scene.sceneNumber || i + 1}
                      {scene.title ? `: ${scene.title}` : ''}
                    </strong>

                    {scene.description && (
                      <p>{scene.description}</p>
                    )}
                  </div>
                ))}
              </details>
            )}

            {msg.videoSources?.length > 0 && (
              <details className="video-sources">
                <summary>Video sources and credits</summary>

                {msg.videoSources.map((source: any, i: number) => (
                  <div key={i} className="video-source-item">
                    <span>
                      {source.user
                        ? `Contributor: ${source.user}`
                        : `Video source ${i + 1}`}
                    </span>

                    {source.pageURL && (
                      <a
                        href={source.pageURL}
                        target="_blank"
                        rel="noreferrer"
                      >
                        View Pixabay source
                      </a>
                    )}
                  </div>
                ))}
              </details>
            )}
          </div>
        )}

        {/* Error */}
        {msg.error && (
          <div className="message-error">
            ⚠️ {msg.content || 'Something went wrong.'}
          </div>
        )}

        {/* Image path */}
        {msg.imagePath && !msg.image && (
          <div className="message-image-path">
            Image saved: {msg.imagePath}
          </div>
        )}
      </div>
    </div>
  )
}
