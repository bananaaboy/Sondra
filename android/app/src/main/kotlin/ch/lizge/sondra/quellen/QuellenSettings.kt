package ch.lizge.sondra.quellen

import ch.lizge.sondra.DeviceKey
import kotlinx.serialization.Serializable
import java.io.File

/**
 * How chapters from „Quellen“ come down (5.12.2026: „mehrere Speichermöglichkeiten … Standard nur Drive …
 * mehrere Chapters und Bilder auf einmal … Speichergrenze“). Kept by the app, not the page: the queue runs in
 * the foreground service whether the page is there or not.
 *
 * - [place]: `drive` — the chapter is written on the phone, the page sends it to „Sondra/Lesen“ in Drive and,
 *   once Drive holds it whole, the phone copy goes; `phone` — it stays on the phone only; `both`.
 *   Only chapters written under `drive` ever leave the phone by themselves ([QuellenDownloads.Kept.keepOnPhone]).
 * - [chapters] at once, [pages] of each at once: chapters × pages is how many requests one site gets at a time,
 *   so both stay small.
 * - [limitMb]: what Sondra's chapters may take on the phone; 0 = no limit. Reached, the queue stops (`limit`)
 *   — nothing is deleted to make room unless asked („Vom Handy entfernen, was in Drive liegt“).
 */
@Serializable
data class QuellenSettings(
    val place: String = "drive",
    val chapters: Int = 2,
    val pages: Int = 4,
    val limitMb: Long = 0,
) {
    fun clamped() = QuellenSettings(
        place = if (place in PLACES) place else "drive",
        // 1.2.20: up to eight chapters at once (was four); pages wait in the cache as files, so memory stays small.
        chapters = chapters.coerceIn(1, MAX_CHAPTERS),
        // 1.2.19: up to ten pages of a chapter at once (was eight).
        pages = pages.coerceIn(1, MAX_PAGES),
        limitMb = limitMb.coerceIn(0, 1_000_000),
    )

    companion object {
        val PLACES = setOf("drive", "phone", "both")
        const val MAX_CHAPTERS = 8
        const val MAX_PAGES = 10
        private val file by lazy { File(Quellen.app.filesDir, "quellen/einstellungen.json").apply { parentFile?.mkdirs() } }
        @Volatile private var cached: QuellenSettings? = null

        /** Whether nothing was ever set here (the page then carries over an older choice of its own). */
        fun fresh(): Boolean = !file.exists()

        fun get(): QuellenSettings = cached ?: runCatching {
            StoreIndex.json.decodeFromString<QuellenSettings>(DeviceKey.read(Quellen.app, file)).clamped()
        }.getOrDefault(QuellenSettings()).also { cached = it }

        @Synchronized
        fun set(next: QuellenSettings): QuellenSettings {
            val clean = next.clamped()
            DeviceKey.write(Quellen.app, file, StoreIndex.json.encodeToString(clean))
            cached = clean
            return clean
        }
    }
}
