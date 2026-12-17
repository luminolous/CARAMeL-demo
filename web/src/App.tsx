import { useEffect } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { CaramelPour, TapEffects } from './components/Effects.tsx'
import { Footer } from './components/Footer.tsx'
import { Header } from './components/Header.tsx'
import { usePageMeta } from './lib/pageMeta.ts'
import { useLiveBackend } from './lib/useLiveBackend.ts'
import { Explorer } from './pages/Explorer.tsx'
import { Home } from './pages/Home.tsx'
import { HowItWorks } from './pages/HowItWorks.tsx'
import { Live } from './pages/Live.tsx'
import { Replay } from './pages/Replay.tsx'

function App() {
  const { available, checking } = useLiveBackend()
  const { pathname, key } = useLocation()
  // The first page shows at once. The key changes with the first navigation.
  const navigated = key !== 'default'
  usePageMeta(pathname)

  // The braces matter: recent browsers return a promise from scrollTo, and an effect must not return one.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  return (
    <div className="shell">
      <TapEffects />
      {navigated && <CaramelPour key={pathname} />}
      <Header showLive={available} />
      <main className="shell-main">
        <div key={pathname} className={navigated ? 'page-enter' : undefined}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/how-it-works" element={<HowItWorks />} />
            <Route path="/replay" element={<Replay />} />
            <Route path="/explorer" element={<Explorer />} />
            {available && <Route path="/live" element={<Live />} />}
            {/* Keep the address while the health check runs, so a reload of /live does not go to the home page. */}
            {checking && <Route path="/live" element={null} />}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </main>
      <Footer />
    </div>
  )
}

export default App
