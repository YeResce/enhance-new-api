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
import { create } from 'zustand'

type IdentityVerificationGateState = {
  /** A restricted action was rejected and the prompt should be shown. */
  promptOpen: boolean
  /** The verification drawer is open. */
  sheetOpen: boolean
  /** Server-reported restricted action, when available. */
  action: string
  requestVerification: (action?: string) => void
  openSheet: () => void
  closePrompt: () => void
  setSheetOpen: (open: boolean) => void
}

// A single global switch lets any API failure open the verification drawer
// while the card, the keys-page notice and the prompt share the same state.
export const useIdentityVerificationGate = create<IdentityVerificationGateState>(
  (set) => ({
    promptOpen: false,
    sheetOpen: false,
    action: '',
    requestVerification: (action = '') =>
      set({ promptOpen: true, action }),
    openSheet: () => set({ sheetOpen: true, promptOpen: false }),
    closePrompt: () => set({ promptOpen: false }),
    setSheetOpen: (open) => set({ sheetOpen: open }),
  })
)
