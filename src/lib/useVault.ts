import { useSyncExternalStore } from 'react'
import { onVaultState, vaultState } from './vault'

/** Whether the lock is open, and whether „Merkliste“ and „Lesen“ stand behind it now (1.3.9). */
export const useVault = () => useSyncExternalStore(onVaultState, vaultState, vaultState)
