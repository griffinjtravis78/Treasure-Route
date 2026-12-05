import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import L from 'leaflet'
import { useEffect, type ReactNode } from 'react'

export type Pin = { id: string; lat: number; lng: number; kind: 'market' | 'stop'; picked?: boolean; popup?: ReactNode }

const icon = (kind: string, picked?: boolean) => L.divIcon({
  className: '', iconSize: [22, 22], iconAnchor: [11, 22], popupAnchor: [0, -20],
  html: `<div class="pin ${kind}${picked ? ' picked' : ''}"></div>`,
})

function FitTo({ pins }: { pins: { lat: number; lng: number }[] }) {
  const map = useMap()
  useEffect(() => {
    if (pins.length === 0) return
    if (pins.length === 1) { map.setView([pins[0].lat, pins[0].lng], 12); return }
    map.fitBounds(L.latLngBounds(pins.map((p) => [p.lat, p.lng] as [number, number])), { padding: [30, 30] })
  }, [map, JSON.stringify(pins.map((p) => [p.lat, p.lng]))]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}

export type Bounds = { s: number; w: number; n: number; e: number }
function BoundsWatcher({ onBounds }: { onBounds: (b: Bounds) => void }) {
  const map = useMap()
  const send = () => { const b = map.getBounds(); onBounds({ s: b.getSouth(), w: b.getWest(), n: b.getNorth(), e: b.getEast() }) }
  useMapEvents({ moveend: send, zoomend: send })
  useEffect(() => { send() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}

function ClickPicker({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) })
  return null
}

export default function MapView({ pins, line, onPick, height, onBounds }: {
  pins: Pin[]; line?: { lat: number; lng: number }[]; onPick?: (lat: number, lng: number) => void; height?: number
  onBounds?: (b: Bounds) => void
}) {
  return (
    <div className="map" style={height ? { height } : undefined}>
      <MapContainer center={[36.8, -94.6]} zoom={7} style={{ height: '100%', width: '100%' }} scrollWheelZoom={false}>
        <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        {pins.map((p) => (
          <Marker key={p.id} position={[p.lat, p.lng]} icon={icon(p.kind, p.picked)}>
            {p.popup && <Popup>{p.popup}</Popup>}
          </Marker>
        ))}
        {line && line.length > 1 && (
          <Polyline positions={line.map((p) => [p.lat, p.lng] as [number, number])} pathOptions={{ color: '#0F5E5A', dashArray: '2 10', weight: 5, lineCap: 'round' }} />
        )}
        <FitTo pins={line && line.length ? line : pins} />
        {onPick && <ClickPicker onPick={onPick} />}
        {onBounds && <BoundsWatcher onBounds={onBounds} />}
      </MapContainer>
    </div>
  )
}
