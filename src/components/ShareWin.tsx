import { useState } from 'react'

/** "I just won!" share buttons. Uses the phone's share sheet when it has one (Instagram, TikTok, texts, etc.),
 *  plus direct Facebook / X / copy buttons. Never includes the prize serial number. */
export default function ShareWin({ prize, where, game }: { prize: string; where?: string | null; game: string }) {
  const [copied, setCopied] = useState(false)
  const appUrl = `${window.location.origin}${window.location.pathname}?utm_source=win_share&utm_medium=social#/`
  const text = `🎉 I JUST WON ${prize}${where ? ` at ${where}` : ''} playing ${game} on Treasure Route! Plan your flea market and thrift route and play free every Saturday. Join me:`
  const full = `${text} ${appUrl} #TreasureRoute #FleaMarketFinds`
  const enc = encodeURIComponent

  async function shareNative() {
    try { await navigator.share({ title: 'I just won on Treasure Route!', text, url: appUrl }) } catch { /* closed the share sheet */ }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(full); setCopied(true); setTimeout(() => setCopied(false), 2500) } catch { /* clipboard blocked */ }
  }

  return (
    <div className="card stack share-win" style={{ textAlign: 'center' }}>
      <strong>Tell your friends you won!</strong>
      <p className="small muted" style={{ margin: 0 }}>Share it and invite them to play. Your prize's serial number is never included.</p>
      <div className="row" style={{ justifyContent: 'center', gap: '.4rem', flexWrap: 'wrap' }}>
        {'share' in navigator && <button onClick={shareNative}>📣 Share my win</button>}
        <a className="btn secondary" href={`https://www.facebook.com/sharer/sharer.php?u=${enc(appUrl)}&quote=${enc(text)}`} target="_blank" rel="noreferrer">Facebook</a>
        <a className="btn secondary" href={`https://twitter.com/intent/tweet?text=${enc(text)}&url=${enc(appUrl)}&hashtags=TreasureRoute,FleaMarketFinds`} target="_blank" rel="noreferrer">X</a>
        <button className="secondary" onClick={copy}>{copied ? 'Copied!' : 'Copy message'}</button>
      </div>
      <p className="small muted" style={{ margin: 0 }}>For Instagram or TikTok, tap Share my win on your phone, or copy the message into your post.</p>
    </div>
  )
}
