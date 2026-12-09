/* Sondra: a stand-in for the logging library Mihon's files use; it writes to Android's log. */
package logcat

enum class LogPriority(val level: Int) {
    VERBOSE(2), DEBUG(3), INFO(4), WARN(5), ERROR(6), ASSERT(7),
}
