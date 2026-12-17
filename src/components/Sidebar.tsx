
import { useState, useEffect } from 'react'
import type { ChatSession } from '../App'

interface McpServerStatus {
  name: string
  displayName: string
  status: 'connected' | 'connecting' | 'error' | 'disconnected'
  toolCount: number
}

interface Props {
  sessions: ChatSession[]
  activeId: string
  onSelect: (id: string) => void
  onNew: () => void
  onDelete: (id: string) => void
  modelName: string
  onOpenSettings: () => void
}

const STATUS_COLORS: Record<string, string> = {
  connected: '#22c55e',
  connecting: '#f59e0b',
  error: '#ef4444',
  disconnected: '#6b7280',
}

export default function Sidebar({
  sessions,
  activeId,
  onSelect,
  onNew,
  onDelete,
  modelName,
  onOpenSettings,
}: Props) {
  const [serverStatuses, setServerStatuses] = useState<McpServerStatus[]>([])
  const [backendOnline, setBackendOnline] = useState(false)

  useEffect(() => {
    let isMounted = true

    const fetchBackendStatus = async () => {
      try {
        const response = await fetch('/api/sessions', {
          method: 'GET',
          cache: 'no-store',
        })

        if (isMounted) {
          setBackendOnline(response.ok)
        }
      } catch {
        if (isMounted) {
          setBackendOnline(false)
        }
      }
    }

    const fetchMcpStatus = async () => {
      try {
        const response = await fetch('/api/mcp-servers', {
          cache: 'no-store',
        })

        if (!response.ok) return

        const data = await response.json()

        if (isMounted) {
          setServerStatuses(data.status || [])
        }
      } catch {
        // Preserve the last known MCP status.
      }
    }

    const fetchAllStatuses = () => {
      fetchBackendStatus()
      fetchMcpStatus()
    }

    fetchAllStatuses()

    const interval = setInterval(fetchAllStatuses, 5000)

    return () => {
      isMounted = false
      clearInterval(interval)
    }
  }, [])

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <div className="brand">
          <div className="brand-icon">
            <span>✧</span>
          </div>

          <div className="brand-copy">
            <div className="brand-text">
              Creative <span>AI</span>
            </div>

            <div className="brand-sub">
              Shiva's Image Studio
            </div>
          </div>

          <div className="online-badge">
            <span
              className={`status-dot ${
                backendOnline ? 'online' : 'offline'
              }`}
            />

            {backendOnline ? 'Online' : 'Offline'}
          </div>
        </div>
      </div>

      <div className="sidebar-actions">
        <button className="btn-new-chat" onClick={onNew}>
          <span className="new-chat-plus">+</span>
          New conversation
        </button>
      </div>

      <div className="chat-list">
        {sessions.map((session) => (
          <div
            key={session.id}
            className={`chat-item ${
              session.id === activeId ? 'active' : ''
            }`}
            onClick={() => onSelect(session.id)}
            title={session.title}
          >
            <span className="chat-item-icon">▤</span>
            <span className="chat-item-title">
              {session.title}
            </span>

            <button
              className="chat-item-delete"
              onClick={(event) => {
                event.stopPropagation()
                onDelete(session.id)
              }}
              title="Delete conversation"
            >
              ×
            </button>
          </div>
        ))}

        {sessions.length === 0 && (
          <div className="chat-list-empty">
            No conversations yet
          </div>
        )}
      </div>

      <div className="sidebar-footer">
        <div className="engine-panel">
          <div className="settings-row">
            <span className="settings-label">
              <span className="settings-symbol">⚙</span>
              LLM
            </span>

            <span className="settings-value" title={modelName}>
              {modelName || 'Not configured'}
            </span>
          </div>

          <div className="settings-row engine-row">
            <span className="settings-label">
              <span className="settings-symbol">ϟ</span>
              Engine
            </span>

            <div className="settings-engine-list">
              {serverStatuses.length > 0 ? (
                serverStatuses.map((server) => (
                  <span
                    key={server.name}
                    className="settings-engine-tag"
                  >
                    <span
                      className="settings-status-dot"
                      style={{
                        background:
                          STATUS_COLORS[server.status] || '#6b7280',
                      }}
                    />

                    {server.displayName}
                  </span>
                ))
              ) : (
                <span className="settings-engine-tag">
                  No engine connected
                </span>
              )}
            </div>
          </div>
        </div>

        <button
          className="settings-gear-btn"
          onClick={onOpenSettings}
        >
          <span>⚙</span>
          Settings
        </button>
      </div>
    </aside>
  )
}
