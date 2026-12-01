/** The real talk to Drive for `lesenDrive.ts`. */

import { connectForLesen, driveProblemCode, driveProblemText, lesenDriveReady, readLesenFile, writeLesenFile } from './googleDrive'
import type { LesenIo } from './lesenDrive'

export const driveIo: LesenIo = {
  ready: lesenDriveReady,
  connect: connectForLesen,
  read: readLesenFile,
  write: writeLesenFile,
  problem: (error) => ({ code: driveProblemCode(error), text: `Lesen nicht mit Google Drive abgeglichen: ${driveProblemText(error)}` }),
}
