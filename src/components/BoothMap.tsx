import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { FIXTURE_LOOK, SPACE_LOOK, fit } from './FloorPlanner'

type Plan = {
  floors: { id: string; name: string; width_ft: number; depth_ft: number }[]
  features: { floor_id: string; kind: string; label: string | null; x: number; y: number; w: number; h: number }[]
  spaces: { floor_id: string; label: string; x: number; y: number; w: number; h: number; storefront_id: string | null; storefront: string | null }[]
}

/** Shopper "Find a booth" map. Shows only floors the Market has published; booths with a Storefront link to it. */
export default function BoothMap({ marketId }: { marketId: string }) {
  const nav = useNavigate()
  const [plan, setPlan] = useState<Plan | null>(null)
  const [floorId, setFloorId] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => {
    supabase.rpc('public_floor_plan', { p_market_id: marketId }).then(({ data }) => {
      const p = data as Plan | null
      setPlan(p); setFloorId(p?.floors?.[0]?.id ?? '')
    })
  }, [marketId])
  if (!plan?.floors?.length) return null
  const ql = q.trim().toLowerCase()
  const hit = (s: Plan['spaces'][number]) => !!ql && (`${s.label} ${s.storefront ?? ''}`.toLowerCase().includes(ql))
  const found = ql ? plan.spaces.filter(hit) : []
  const floor = plan.floors.find((f) => f.id === (found[0]?.floor_id ?? floorId)) ?? plan.floors[0]
  return (
    <div className="card stack">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ margin: 0 }}>Find a booth</h2>
        <input aria-label="Find a vendor or booth" placeholder="Vendor or booth number" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: '0 1 240px' }} />
      </div>
      {plan.floors.length > 1 && <div className="tabs" style={{ margin: 0 }}>{plan.floors.map((f) => <button key={f.id} className={f.id === floor.id ? 'on' : ''} onClick={() => { setFloorId(f.id); setQ('') }}>{f.name}</button>)}</div>}
      {ql && <p className="small muted" style={{ margin: 0 }}>{found.length ? `Found ${found.map((s) => `${s.storefront ?? 'Booth'} (${s.label})`).join(', ')}` : 'No booth matches that yet.'}</p>}
      <svg className="floor-svg" viewBox={`0 0 ${floor.width_ft} ${floor.depth_ft}`} role="img" aria-label={`${floor.name} booth map`} style={{ aspectRatio: `${floor.width_ft} / ${floor.depth_ft}` }}>
        <rect width={floor.width_ft} height={floor.depth_ft} fill="#fff" stroke="#56636C" strokeWidth=".4" />
        {plan.features.filter((f) => f.floor_id === floor.id).map((f, i) => <g key={i}>
          <rect x={f.x} y={f.y} width={f.w} height={f.h} fill={(FIXTURE_LOOK[f.kind] ?? FIXTURE_LOOK.other).fill} stroke="#8A969C" strokeWidth=".15" />
          {f.w * f.h > 12 && f.kind !== 'wall' && <text x={f.x + f.w / 2} y={f.y + f.h / 2} fontSize={Math.min(2.2, f.w / 5, f.h / 1.5)} textAnchor="middle" dominantBaseline="middle" fill="#1F2A30">{fit(f.label ?? '', f.w, Math.min(2.2, f.w / 5, f.h / 1.5))}</text>}
        </g>)}
        {plan.spaces.filter((s) => s.floor_id === floor.id).map((s, i) => { const on = hit(s), fs = Math.min(2.4, s.w / 4, s.h / 2.2)
          return <g key={i} onClick={() => s.storefront_id && nav(`/storefront/${s.storefront_id}`)} style={{ cursor: s.storefront_id ? 'pointer' : 'default' }}>
            {s.storefront_id && <title>{s.storefront} · booth {s.label}</title>}
            <rect x={s.x} y={s.y} width={s.w} height={s.h} rx=".4" fill={on ? '#E8573F' : s.storefront_id ? SPACE_LOOK.rented : '#F4F6F6'} fillOpacity={on || s.storefront_id ? .9 : 1} stroke="#0F5E5A" strokeWidth=".2" />
            <text x={s.x + s.w / 2} y={s.y + s.h / 2} fontSize={fs} fontWeight="700" textAnchor="middle" dominantBaseline="middle" fill={on || s.storefront_id ? '#fff' : '#56636C'} pointerEvents="none">{s.label}</text>
          </g> })}
      </svg>
      <p className="small muted" style={{ margin: 0 }}>Tap a teal booth to see that vendor's Storefront.</p>
    </div>
  )
}
