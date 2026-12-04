import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import 'leaflet/dist/leaflet.css'
import './index.css'
import App from './App'
import { AppProvider } from './lib/state'
import { supabase } from './lib/supabase'

// Email links (confirm sign-up, reset password) come back as #access_token=… or #error=…,
// which the hash router would read as a page path. Let Supabase take the token first,
// then send the person to their Account page.
async function start() {
  const h = window.location.hash
  if (/access_token=|error_description=|type=recovery/.test(h)) {
    const failed = /error_description=/.test(h)
    await supabase.auth.getSession()
    window.history.replaceState(null, '', window.location.pathname + (failed ? '#/account?link=expired' : '#/account?confirmed=1'))
  }
  render()
}

function render() {
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <AppProvider>
        <App />
      </AppProvider>
    </HashRouter>
  </StrictMode>,
)
}

start()

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('./sw.js').catch(() => { /* offline support is optional */ })
}
