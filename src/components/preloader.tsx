/**
 * ==========================================================================================
 *  PRELOADER: the short full-screen loader (animated grid of tiles) shown each time the page changes
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link Preloader}: notices the address changed and shows the loader
 *   2. After {@link SHOW_MS} it fades out; {@link TILES} sets the order the tiles light up in
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'

// #region Settings

/** How long the loader stays on screen, in milliseconds. */
const SHOW_MS = 600

/** A 3 x 3 grid; each tile's delay follows its diagonal (row + column), so the light sweeps corner to corner. */
const TILES = Array.from({ length: 9 }, (_, i) => Math.floor(i / 3) + (i % 3))

// #endregion

// #region Loader

/** The page-change loader: the tile grid only (no text; screen readers still hear "Loading"). */
export function Preloader() {
  const { pathname } = useLocation()
  const [visible, setVisible] = useState(true)
  const [lastPath, setLastPath] = useState(pathname)

  if (pathname !== lastPath) {
    setLastPath(pathname)
    setVisible(true)
  }

  useEffect(() => {
    if (!visible) return
    const timer = setTimeout(() => setVisible(false), SHOW_MS)
    return () => clearTimeout(timer)
  }, [visible, pathname])

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading"
      aria-hidden={!visible}
      className={`route-loader fixed inset-0 z-[1000] flex items-center justify-center ${
        visible
          ? 'opacity-100 transition-none'
          : 'pointer-events-none opacity-0 transition-opacity duration-500 ease-out'
      }`}
    >
      <div key={pathname} className="route-loader__content">
        <div className="route-loader__grid" aria-hidden="true">
          {TILES.map((diagonal, i) => (
            <span key={i} style={{ animationDelay: `${diagonal * 110}ms` }} />
          ))}
        </div>
      </div>
    </div>
  )
}

// #endregion
