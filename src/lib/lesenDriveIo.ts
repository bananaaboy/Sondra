/** The real talk to Drive for `lesenDrive.ts`: one round of the shared SQLite file (`sharedRound` in `googleDrive.ts`). */

import { connectForLesen, driveProblemCode, driveProblemText, lesenDriveReady, lesenRound } from './googleDrive'
import type { LesenIo } from './lesenDrive'

export const driveIo: LesenIo = {
  ready: lesenDriveReady,
  connect: connectForLesen,
  round: lesenRound,
  // Not used while `round` is there: the shared round reads and writes the file itself.
  read: async () => null,
  write: async () => undefined,
  problem: (error) => ({ code: driveProblemCode(error), text: `Lesen nicht mit Google Drive abgeglichen: ${driveProblemText(error)}` }),
}
