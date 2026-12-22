/** The words of the lock by how it is opened (1.3.9): a PIN, a password or a pattern. */
import type { VaultMethod } from './vault'

export interface LockWords {
  name: string
  /** „der PIN“, „das Passwort“ — in the middle of a sentence. */
  the: string
  /** The same as the object of a sentence. */
  it: string
  enter: string
  wrong: string
  fresh: string
  again: string
  old: string
  forgot: string
}

export const LOCK_WORDS: Record<VaultMethod, LockWords> = {
  pin: { name: 'PIN', the: 'der PIN', it: 'den PIN', enter: 'PIN eingeben', wrong: 'Falscher PIN.', fresh: 'Neuer PIN', again: 'PIN wiederholen', old: 'Bisheriger PIN', forgot: 'PIN vergessen?' },
  password: { name: 'Passwort', the: 'das Passwort', it: 'das Passwort', enter: 'Passwort eingeben', wrong: 'Falsches Passwort.', fresh: 'Neues Passwort', again: 'Passwort wiederholen', old: 'Bisheriges Passwort', forgot: 'Passwort vergessen?' },
  pattern: { name: 'Muster', the: 'das Muster', it: 'das Muster', enter: 'Muster zeichnen', wrong: 'Falsches Muster.', fresh: 'Neues Muster', again: 'Muster wiederholen', old: 'Bisheriges Muster', forgot: 'Muster vergessen?' },
}
