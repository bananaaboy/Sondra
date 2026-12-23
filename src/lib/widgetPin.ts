/** The buttons that put a widget on the home screen (Einstellungen → Darstellung), apart from `widgets.ts` so the settings stay light. */
import { create } from 'zustand'

import { ANDROID_BRIDGE } from './android'

/** Whether Android takes a widget from a button here; null until the app has said (and for good outside it). */
const useCanPin = create<{ can: boolean | null }>(() => ({ can: null }))
export const setCanPin = (can: boolean) => useCanPin.setState({ can })
export const useWidgetPin = (): boolean | null => useCanPin((state) => state.can)
export const pinWidget = (kind: 'next' | 'new'): Promise<boolean> => ANDROID_BRIDGE?.pinWidget(kind).catch(() => false) ?? Promise.resolve(false)
