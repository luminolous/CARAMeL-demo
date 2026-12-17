import { Link, NavLink } from 'react-router-dom'
import { Logo } from './Logo.tsx'

export function Header({ showLive }: { showLive: boolean }) {
  return (
    <header className="site-header container">
      <Link to="/" className="site-logo">
        <Logo />
        CARAMeL
      </Link>
      <nav className="site-nav" aria-label="Main">
        <NavLink to="/" end>
          Summary
        </NavLink>
        <NavLink to="/how-it-works">How it works</NavLink>
        <NavLink to="/replay">Run Replay</NavLink>
        <NavLink to="/explorer">Trade-off Explorer</NavLink>
        {showLive && (
          <NavLink to="/live">
            Live <span className="nav-host">localhost</span>
          </NavLink>
        )}
      </nav>
    </header>
  )
}
