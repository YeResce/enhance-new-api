/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { useCallback, useRef, useState } from 'react'

const SETUP_GUIDE_VISIBILITY_STORAGE_KEY =
  'dashboard_overview_setup_guide_expanded'

function getSavedSetupGuideExpanded(): boolean | null {
  if (typeof window === 'undefined') return null
  const saved = window.localStorage.getItem(SETUP_GUIDE_VISIBILITY_STORAGE_KEY)
  if (saved === 'expanded') return true
  if (saved === 'collapsed') return false
  return null
}

function saveSetupGuideExpanded(expanded: boolean): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(
    SETUP_GUIDE_VISIBILITY_STORAGE_KEY,
    expanded ? 'expanded' : 'collapsed'
  )
}

/**
 * Expanded/collapsed state of the onboarding guide. An explicit choice is
 * remembered; otherwise the guide opens while setup is still incomplete, and
 * hiding a completed guide returns focus to the toggle button.
 */
export function useSetupGuideExpanded(props: {
  setupComplete: boolean
  statusReady: boolean
}) {
  const [manual, setManual] = useState<boolean | null>(() =>
    getSavedSetupGuideExpanded()
  )
  const toggleRef = useRef<HTMLButtonElement>(null)
  const expanded =
    manual ?? (props.statusReady && !props.setupComplete)

  const toggle = useCallback(() => {
    const next = !expanded
    setManual(next)
    saveSetupGuideExpanded(next)
    if (!next && props.setupComplete) {
      toggleRef.current?.focus()
    }
  }, [props.setupComplete, expanded])

  return { expanded, toggle, toggleRef }
}
