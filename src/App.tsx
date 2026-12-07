import { useEffect } from 'react'
import { NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { track } from './lib/track'
import { LogoMark, SocialLinks } from './components/ui'
import { useApp } from './lib/state'
import { isConfigured, supabase } from './lib/supabase'
import Home from './pages/Home'
import MarketPage from './pages/MarketPage'
import StorefrontPage from './pages/StorefrontPage'
import RoutePlanner from './pages/RoutePlanner'
import QrLanding from './pages/QrLanding'
import Wallet from './pages/Wallet'
import Inbox from './pages/Inbox'
import Account from './pages/Account'
import Follow from './pages/Follow'
import GiftBalance from './pages/GiftBalance'
import Legal from './pages/Legal'
import Checkout from './pages/Checkout'
import AgreementPrint from './pages/AgreementPrint'
import PrintTags from './pages/PrintTags'
import JoinLanding from './pages/JoinLanding'
import Games from './pages/Games'
import Redeem from './pages/Redeem'
import MarketDashboard from './pages/MarketDashboard'
import StorefrontDashboard from './pages/StorefrontDashboard'
import PrintQr from './pages/PrintQr'
import InvoicePage from './pages/InvoicePage'
import Admin from './pages/Admin'
import Help from './pages/Help'
import Bingo from './pages/Bingo'
import StopsAgreement from './pages/StopsAgreement'
import { RegisterSetup, RegisterShell } from './pages/RegisterApp'
import { useMyRoles } from './lib/guides'
import Training, { GuideView, TrainingPlayer, useMyTrainings } from './pages/Training'

export default function App() {
  const { session, profile, unread, route } = useApp()
  const { list: trainings } = useMyTrainings()
  const roles = useMyRoles()
  const navigate = useNavigate()
  const location = useLocation()
  useEffect(() => { track('page_view', location.pathname) }, [location.pathname])
  async function signOut() {
    await supabase.auth.signOut()
    navigate('/account')
  }
  // A paired register signs in as its own anonymous account: it only ever shows the clerk lock screen and clerk screens.
  if (session?.user.is_anonymous) return <RegisterShell />
  return (
    <>
      <header className="topbar no-print">
        <div className="topbar-inner">
          <NavLink to="/" className="brand" aria-label="Treasure Route home">
            <LogoMark size={38} />
            <span>
              <span className="brand-name">Treasure Route</span><br />
              <span className="brand-tag">Flea Market &amp; Thrift Adventures</span>
            </span>
          </NavLink>
          <nav className="nav" aria-label="Main">
            <NavLink to="/" end>Explore</NavLink>
            <NavLink to="/route">My Route{route.length > 0 && <span className="badge">{route.length}</span>}</NavLink>
            <NavLink to="/games">Games</NavLink>
            {session && <NavLink to="/wallet">Wallet</NavLink>}
            {session && <NavLink to="/inbox">Inbox{unread > 0 && <span className="badge">{unread}</span>}</NavLink>}
            {session && <NavLink to="/owner/market">My Market</NavLink>}
            {session && <NavLink to="/owner/storefront">My Storefront</NavLink>}
            {session && (profile?.is_admin || (trainings?.length ?? 0) > 0 || (roles?.length ?? 0) > 0) && <NavLink to="/learn">Learn{(trainings ?? []).some((t) => t.required && t.status !== 'completed' && t.status !== 'passed') && <span className="badge">!</span>}</NavLink>}
            {profile?.is_admin && <NavLink to="/admin">Admin</NavLink>}
            <NavLink to="/account">{session ? 'Account' : 'Sign in'}</NavLink>
            {session && <button type="button" className="nav-signout" onClick={signOut}>Sign out</button>}
          </nav>
        </div>
      </header>
      <main>
        {!isConfigured && (
          <div className="notice warn" style={{ marginBottom: '1rem' }}>
            This copy of Treasure Route is not connected to a database yet, so lists will be empty.
          </div>
        )}
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/market/:id" element={<MarketPage />} />
          <Route path="/storefront/:id" element={<StorefrontPage />} />
          <Route path="/route" element={<RoutePlanner />} />
          <Route path="/q/:code" element={<QrLanding />} />
          <Route path="/wallet" element={<Wallet />} />
          <Route path="/inbox" element={<Inbox />} />
          <Route path="/account" element={<Account />} />
          <Route path="/games" element={<Games />} />
          <Route path="/bingo/:id" element={<Bingo />} />
          <Route path="/legal/stops-agreement" element={<StopsAgreement />} />
          <Route path="/legal/:doc" element={<Legal />} />
          <Route path="/register" element={<RegisterSetup />} />
          <Route path="/training" element={<Training />} />
          <Route path="/training/:id" element={<TrainingPlayer />} />
          <Route path="/learn" element={<Training />} />
          <Route path="/learn/guide/:slug" element={<GuideView />} />
          <Route path="/redeem" element={<Redeem />} />
          <Route path="/redeem/:serial" element={<Redeem />} />
          <Route path="/owner/market" element={<MarketDashboard />} />
          <Route path="/owner/storefront" element={<StorefrontDashboard />} />
          <Route path="/print/:kind/:id" element={<PrintQr />} />
          <Route path="/invoice/:id" element={<InvoicePage />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/help" element={<Help />} />
          <Route path="/follow" element={<Follow />} />
          <Route path="/gift" element={<GiftBalance />} />
          <Route path="/checkout" element={<Checkout />} />
          <Route path="/agreement/:id" element={<AgreementPrint />} />
          <Route path="/print/tags" element={<PrintTags />} />
          <Route path="/join/:kind" element={<JoinLanding />} />
          <Route path="*" element={<p>Page not found. <NavLink to="/">Back to the map</NavLink></p>} />
        </Routes>
      </main>
      <footer className="footer no-print">
        <SocialLinks />
        Treasure Route prototype · a Simmons &amp; Griffin Ventures division ·{' '}
        <NavLink to="/help">Help &amp; FAQ</NavLink> · <NavLink to="/redeem">Clerk redemption</NavLink> · <NavLink to="/register">Register sign-in</NavLink> · <NavLink to="/legal/stops-agreement">Stops gift agreement</NavLink>
        <br /><NavLink to="/legal/terms">Terms</NavLink> · <NavLink to="/legal/privacy">Privacy</NavLink> · <NavLink to="/legal/rules">Game rules</NavLink>
      </footer>
    </>
  )
}
