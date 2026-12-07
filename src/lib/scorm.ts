// SCORM packages: read a course zip in the browser, find its launch page and version, and upload its files.
// Courses are served from SCORM_ORIGIN (a small Cloudflare Worker in front of the public "scorm" storage bucket).
import { unzipSync } from 'fflate'
import { supabase } from './supabase'

export const SCORM_ORIGIN = ((import.meta.env.VITE_SCORM_ORIGIN as string | undefined) ?? 'https://learn.mytreasureroute.com').replace(/\/$/, '')
export const AUDIENCES = [
  { key: 'market_owner', label: 'Market owners' },
  { key: 'market_staff', label: 'Market team & clerks' },
  { key: 'storefront_owner', label: 'Storefront owners' },
] as const
export type Audience = typeof AUDIENCES[number]['key']
export const audienceLabel = (a: string) => AUDIENCES.find((x) => x.key === a)?.label ?? a

export type Package = { version: '1.2' | '2004'; launch: string; title: string | null; files: { path: string; data: Uint8Array }[]; size: number }

const els = (doc: Document | Element, tag: string) => Array.from(doc.getElementsByTagNameNS('*', tag))
const attr = (el: Element, name: string) => el.getAttribute(name) ?? Array.from(el.attributes).find((a) => a.localName === name)?.value ?? null
const joinPath = (...parts: (string | null | undefined)[]) =>
  parts.filter(Boolean).join('/').replace(/\/{2,}/g, '/').replace(/^\.\//, '').replace(/\/\.\//g, '/')

/** Reads a SCORM zip. Throws with a plain message when it is not a SCORM 1.2 or 2004 package. */
export function readPackage(zip: Uint8Array): Package {
  let entries: Record<string, Uint8Array>
  try { entries = unzipSync(zip) } catch { throw new Error('That file is not a zip file. Export the course as a SCORM package (.zip).') }
  const names = Object.keys(entries).filter((n) => !n.endsWith('/') && !n.startsWith('__MACOSX/') && !n.split('/').pop()!.startsWith('._'))
  const manifestName = names.filter((n) => n.split('/').pop()!.toLowerCase() === 'imsmanifest.xml').sort((a, b) => a.length - b.length)[0]
  if (!manifestName) throw new Error('No imsmanifest.xml in the zip. Export the course as SCORM 1.2 or SCORM 2004.')
  const root = manifestName.includes('/') ? manifestName.slice(0, manifestName.lastIndexOf('/') + 1) : ''
  const xml = new DOMParser().parseFromString(new TextDecoder().decode(entries[manifestName]), 'application/xml')
  if (xml.getElementsByTagName('parsererror').length) throw new Error('The course manifest (imsmanifest.xml) could not be read.')

  const schema = els(xml, 'schemaversion')[0]?.textContent?.trim() ?? ''
  const text = new TextDecoder().decode(entries[manifestName])
  const version: '1.2' | '2004' = /2004|CAM\s*1\.3/i.test(schema) || /adlcp_v1p3|imscp_v1p1.*adlcp_v1p3/i.test(text) ? '2004' : '1.2'

  const orgs = els(xml, 'organizations')[0]
  const orgId = orgs ? attr(orgs, 'default') : null
  const org = els(xml, 'organization').find((o) => attr(o, 'identifier') === orgId) ?? els(xml, 'organization')[0]
  const title = org ? (Array.from(org.children).find((c) => c.localName === 'title')?.textContent?.trim() ?? null) : null
  const firstRef = org ? els(org, 'item').map((i) => attr(i, 'identifierref')).find(Boolean) : null
  const resourcesEl = els(xml, 'resources')[0]
  const resources = els(xml, 'resource')
  const res = resources.find((r) => attr(r, 'identifier') === firstRef)
    ?? resources.find((r) => /sco/i.test(attr(r, 'scormType') ?? attr(r, 'scormtype') ?? '') && attr(r, 'href'))
    ?? resources.find((r) => attr(r, 'href'))
  const href = res ? attr(res, 'href') : null
  if (!href) throw new Error('The manifest does not name a launch page.')
  const launch = joinPath(root.replace(/\/$/, ''), resourcesEl ? attr(resourcesEl, 'base') : null, attr(res!, 'base'), href)

  const files: { path: string; data: Uint8Array }[] = []
  let size = 0
  for (const n of names) {
    if (n.split('/').some((p) => p === '..') || n.startsWith('/')) throw new Error('The zip holds a file outside its own folders. Re-export the course.')
    files.push({ path: n, data: entries[n] }); size += entries[n].length
  }
  const launchFile = launch.split('?')[0].split('#')[0]
  if (!files.some((f) => f.path === decodeURI(launchFile) || f.path === launchFile)) throw new Error(`The launch page ${launchFile} is not in the zip.`)
  return { version, launch, title, files, size }
}

const TYPES: Record<string, string> = { html: 'text/html', htm: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', xml: 'application/xml',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp', mp4: 'video/mp4', mp3: 'audio/mpeg',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', pdf: 'application/pdf', vtt: 'text/vtt' }
const typeOf = (p: string) => TYPES[p.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream'

/** Uploads every file under <training id>/. Calls onProgress(done, total). */
export async function uploadPackage(trainingId: string, pkg: Package, onProgress: (done: number, total: number) => void) {
  let done = 0; let failed: string | null = null
  const queue = [...pkg.files]
  async function worker() {
    while (queue.length && !failed) {
      const f = queue.shift()!
      for (let attempt = 0; attempt < 3; attempt++) {
        const { error } = await supabase.storage.from('scorm').upload(`${trainingId}/${f.path}`, new Blob([f.data as BlobPart], { type: typeOf(f.path) }), { upsert: true, contentType: typeOf(f.path) })
        if (!error) break
        if (attempt === 2) failed = `${f.path}: ${error.message}`
      }
      onProgress(++done, pkg.files.length)
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker))
  if (failed) throw new Error(`Upload stopped at ${failed}. Try again; files already sent are kept.`)
}

/** Deletes every stored file of a training. */
export async function deletePackageFiles(trainingId: string) {
  const all: string[] = []
  async function walk(prefix: string) {
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase.storage.from('scorm').list(prefix, { limit: 1000, offset })
      if (error || !data?.length) return
      for (const x of data) {
        if (x.id === null) await walk(`${prefix}/${x.name}`)
        else all.push(`${prefix}/${x.name}`)
      }
      if (data.length < 1000) return
    }
  }
  await walk(trainingId)
  for (let i = 0; i < all.length; i += 100) await supabase.storage.from('scorm').remove(all.slice(i, i + 100))
  return all.length
}

export function launchUrl(trainingId: string, launch: string) {
  // Manifests write hrefs either plain ("my page.html") or already encoded ("my%20page.html").
  const path = /%[0-9A-Fa-f]{2}/.test(launch) ? launch : encodeURI(launch)
  return `${SCORM_ORIGIN}/c/${trainingId}/${path}${path.includes('?') ? '&' : '?'}tr_o=${encodeURIComponent(window.location.origin)}`
}

export const STATUS_LABEL: Record<string, string> = { 'not attempted': 'Not started', browsed: 'Started', incomplete: 'In progress', completed: 'Complete', passed: 'Passed', failed: 'Not passed yet' }
export const isDone = (s: string) => s === 'completed' || s === 'passed'
