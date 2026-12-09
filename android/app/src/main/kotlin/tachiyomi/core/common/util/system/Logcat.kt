/* From Mihon (https://github.com/mihonapp/mihon), Apache License 2.0. */
/* Sondra: the `logcat` helper Mihon's files call, over android.util.Log (tag „SondraQuellen“). */
package tachiyomi.core.common.util.system

import android.util.Log
import logcat.LogPriority

inline fun Any.logcat(priority: LogPriority = LogPriority.DEBUG, throwable: Throwable? = null, message: () -> String = { "" }) {
    val text = message().ifEmpty { throwable?.toString() ?: "" }
    Log.println(priority.level, "SondraQuellen", if (throwable != null) "$text\n${Log.getStackTraceString(throwable)}" else text)
}

inline fun Any.logcat(priority: LogPriority, throwable: Throwable?) = logcat(priority, throwable) { "" }
