
import { useState, useCallback, useEffect } from 'react'
import Sidebar from './components/Sidebar'
import Chat from './components/Chat'
import McpSettings from './components/McpSettings'

export interface ChatSession {
  id: string
  title: string
  messages: any[]
  createdAt: number
}

async function apiFetch(url: string, opts?: RequestInit) {
  const resp = await fetch(url, opts)
  if (!resp.ok) throw new Error(`API error: ${resp.status}`)
  return resp.json()
}

export default function App() {
  const [sessions, setSessions] = useState<ChatSession[]>([])
  const [activeId, setActiveId] = useState<string>('')
  const [modelName, setModelName] = useState('')
  const [view, setView] = useState<'chat' | 'mcp-settings'>('chat')

  // Load saved conversations from the database.
  useEffect(() => {
    let isMounted = true

    const loadSessions = async () => {
      try {
        const rows = await apiFetch('/api/sessions')

        if (!isMounted) return

        if (rows.length > 0) {
          const loaded = rows.map((r: any) => ({
            id: r.id,
            title: r.title,
            messages: [],
            createdAt: r.created_at,
          }))

          setSessions(loaded)
          setActiveId(loaded[0].id)

          try {
            const msgs = await apiFetch(
              `/api/sessions/${loaded[0].id}/messages`,
            )

            if (isMounted) {
              setSessions((prev) =>
                prev.map((s) =>
                  s.id === loaded[0].id
                    ? { ...s, messages: msgs }
                    : s,
                ),
              )
            }
          } catch (error) {
            console.error('Failed to load conversation messages:', error)
          }
        } else {
          const id = Date.now().toString()

          await apiFetch('/api/sessions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id,
              title: 'New conversation',
            }),
          })

          if (isMounted) {
            setSessions([
              {
                id,
                title: 'New conversation',
                messages: [],
                createdAt: Date.now(),
              },
            ])
            setActiveId(id)
          }
        }
      } catch (error) {
        console.error('Failed to load sessions:', error)
      }
    }

    loadSessions()

    apiFetch('/api/model')
      .then((data) => {
        if (isMounted) setModelName(data.model)
      })
      .catch((error) => {
        console.error('Failed to load model information:', error)
      })

    return () => {
      isMounted = false
    }
  }, [])

  // Load messages when switching conversations.
  const handleSelect = useCallback(
    (id: string) => {
      setActiveId(id)

      const session = sessions.find((s) => s.id === id)

      if (session && session.messages.length === 0) {
        apiFetch(`/api/sessions/${id}/messages`)
          .then((msgs) => {
            setSessions((prev) =>
              prev.map((s) =>
                s.id === id ? { ...s, messages: msgs } : s,
              ),
            )
          })
          .catch((error) => {
            console.error('Failed to load conversation:', error)
          })
      }
    },
    [sessions],
  )

  const active =
    sessions.find((s) => s.id === activeId) || sessions[0]

  // Update messages and automatically name new conversations.
  const updateMessages = useCallback(
    (msgs: any[]) => {
      setSessions((prev) =>
        prev.map((s) => {
          if (s.id !== activeId) return s

          const title =
            s.title === 'New conversation' && msgs.length > 0
              ? (
                  msgs.find((m: any) => m.role === 'user')?.content || ''
                ).slice(0, 40) || s.title
              : s.title

          if (title !== s.title) {
            apiFetch(`/api/sessions/${activeId}`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ title }),
            }).catch(() => {})
          }

          return { ...s, messages: msgs, title }
        }),
      )
    },
    [activeId],
  )

  // Save individual messages to the database.
  const persistMessage = useCallback(
    (msg: any) => {
      apiFetch(`/api/sessions/${activeId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(msg),
      }).catch((error) => {
        console.error('Failed to save message:', error)
      })
    },
    [activeId],
  )

  // Create a new conversation.
  const newChat = useCallback(() => {
    const id = Date.now().toString()

    apiFetch('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id,
        title: 'New conversation',
      }),
    }).catch((error) => {
      console.error('Failed to create conversation:', error)
    })

    setSessions((prev) => [
      {
        id,
        title: 'New conversation',
        messages: [],
        createdAt: Date.now(),
      },
      ...prev,
    ])

    setActiveId(id)
  }, [])

  // Delete a conversation.
  const deleteChat = useCallback(
    (id: string) => {
      apiFetch(`/api/sessions/${id}`, {
        method: 'DELETE',
      }).catch((error) => {
        console.error('Failed to delete conversation:', error)
      })

      const next = sessions.filter((s) => s.id !== id)

      if (next.length === 0) {
        const freshId = Date.now().toString()

        apiFetch('/api/sessions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: freshId,
            title: 'New conversation',
          }),
        }).catch((error) => {
          console.error('Failed to create conversation:', error)
        })

        setSessions([
          {
            id: freshId,
            title: 'New conversation',
            messages: [],
            createdAt: Date.now(),
          },
        ])

        setActiveId(freshId)
        return
      }

      setSessions(next)

      if (activeId === id) {
        setActiveId(next[0].id)
      }
    },
    [activeId, sessions],
  )

  return (
    <div className="app">
      <Sidebar
        sessions={sessions}
        activeId={activeId}
        onSelect={handleSelect}
        onNew={newChat}
        onDelete={deleteChat}
        modelName={modelName}
        onOpenSettings={() => setView('mcp-settings')}
      />

      {view === 'mcp-settings' ? (
        <McpSettings onBack={() => setView('chat')} />
      ) : (
        active && (
          <Chat
            key={activeId}
            sessionId={activeId}
            messages={active.messages}
            onUpdateMessages={updateMessages}
            onPersistMessage={persistMessage}
            onNewChat={newChat}
          />
        )
      )}
    </div>
  )
}
