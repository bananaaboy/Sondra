/** How the last round with Drive went — small on purpose: the Drive window shows it without loading the reader. */

import { create } from 'zustand'

export interface LesenSyncState {
  running: boolean
  /** When the last round went through, 0 for none yet. */
  at: number
  /** Places and series taken from Drive in that round. */
  received: number
  problem: string | null
}

export const useLesenSync = create<LesenSyncState>(() => ({ running: false, at: 0, received: 0, problem: null }))
