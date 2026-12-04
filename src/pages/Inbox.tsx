import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '../lib/state'
import { supabase } from '../lib/supabase'

type Note = { id: string; title: string; body: string | null; created_at: string; read_at: string | null }

/** In the prototype, push notifications and emails land here. */
export default function Inbox() {
  const { session, refreshUnread } = useApp()
  const [notes, setNotes] = useState<Note[]>([])

  useEffect(() => {
    if (!session) return
    supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(100).then(async ({ data }) => {
      setNotes((data ?? []) as Note[])
      await supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null)
      void refreshUnread()
    })
  }, [session]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!session) return <p><Link to="/account">Sign in</Link> to see your messages.</p>
  return (
    <div className="stack" style={{ maxWidth: 720 }}>
      <h1>Inbox</h1>
      <p className="small muted">In this prototype, push notifications and emails show up here.</p>
      {notes.length === 0 && <p className="card">No messages yet.</p>}
      {notes.map((n) => (
        <div key={n.id} className="card" style={!n.read_at ? { borderColor: 'var(--teal)' } : undefined}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <strong>{n.title}</strong>
            <span className="small muted">{new Date(n.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
          </div>
          {n.body && <p style={{ margin: '.35rem 0 0' }}>{n.body}</p>}
        </div>
      ))}
    </div>
  )
}
