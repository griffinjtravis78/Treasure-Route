export type Space = { key: string; label: string; icon: string; tabs: [string, string][] }

/** Workspace bar for owner dashboards: a few big buttons, then the pages inside the chosen workspace. */
export default function Workspaces({ spaces, tab, setTab }: { spaces: Space[]; tab: string; setTab: (t: string) => void }) {
  const cur = spaces.find((s) => s.tabs.some(([k]) => k === tab)) ?? spaces[0]
  return (
    <>
      <nav className="spaces" aria-label="Workspaces">
        {spaces.map((s) => (
          <button key={s.key} type="button" className={s.key === cur.key ? 'on' : ''} aria-current={s.key === cur.key ? 'page' : undefined}
            onClick={() => setTab(s.tabs[0][0])}>
            <span aria-hidden="true" className="space-icon">{s.icon}</span>{s.label}
          </button>
        ))}
      </nav>
      {cur.tabs.length > 1 && (
        <div className="tabs" role="tablist" aria-label={cur.label}>
          {cur.tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
        </div>
      )}
    </>
  )
}

export type Todo = { text: string; action?: { label: string; tab?: string; to?: string }; tone?: 'warn' | 'info' }
