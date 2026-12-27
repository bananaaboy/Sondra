package ch.lizge.sondra.quellen

import ch.lizge.sondra.DeviceKey
import ch.lizge.sondra.Fleeting
import android.content.ContentValues
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Log
import android.webkit.MimeTypeMap
import eu.kanade.tachiyomi.network.GET
import eu.kanade.tachiyomi.network.awaitSuccess
import eu.kanade.tachiyomi.source.model.Page
import eu.kanade.tachiyomi.source.model.SChapter
import eu.kanade.tachiyomi.source.online.HttpSource
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.serialization.Serializable
import java.io.File
import java.io.IOException
import java.io.OutputStream
import java.nio.ByteBuffer
import java.nio.CharBuffer
import java.nio.charset.CodingErrorAction
import java.util.concurrent.ConcurrentLinkedDeque
import java.util.zip.CRC32
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/**
 * Chapters from a source, kept as Mihon keeps them:
 * `Download/Sondra/Lesen/downloads/<Quelle (SPRACHE)>/<Titel>/<Scanlator_Kapitel>.cbz`
 * (until 4.12.2026 `Download/Sondra/Mihon`; [MihonFolder] moves what lay there),
 * each with a ComicInfo.xml, and a `cover.jpg` beside the chapters.
 *
 * Names follow Mihon's DownloadProvider and DiskUtil.buildValidFilename
 * (https://github.com/mihonapp/mihon, Apache License 2.0) with its defaults
 * (no chapter-name hash, non-ASCII allowed), so Mihon pointed at
 * `Download/Sondra/Lesen` finds them as its own, and „Lesen“ reads them as it
 * reads any Mihon folder.
 *
 * As many chapters and pages of each at once as [QuellenSettings] says (two and four unless changed).
 * A chapter is written only whole: pages go to the cache first, the archive is made once all are there.
 */
object QuellenDownloads {
    private const val TAG = "SondraQuellen"
    const val ROOT = "Sondra/Lesen/downloads"
    private const val MAX_FILE_NAME_BYTES = 240

    /** What the page sees of a job. */
    class Job(
        val id: String,
        val sourceId: Long,
        val sourceName: String,
        val mangaUrl: String,
        val mangaTitle: String,
        val thumbnail: String?,
        val chapter: SChapter,
        /**
         * Asked for by a page that hands the app its Drive access (1.2.18): under „Nur Google Drive“ the chapter goes
         * straight to Drive and never into Download/Sondra/Lesen ([DriveDirect]). Without it (an older page, the
         * probe's first step) the chapter is written on the phone and the page sends it, as before.
         */
        val direct: Boolean = false,
    ) {
        @Volatile var state = "queued"
        @Volatile var page = 0
        @Volatile var pages = 0
        /** A code the page knows (`network`, `storage`, `source`, `no-pages` …); what happened is in [detail]. */
        @Volatile var error: String? = null
        @Volatile var detail: String? = null
        @Volatile var where: String? = null
        /** Counted in the notification after the queue. */
        @Volatile var reported = false
    }

    /** One chapter Sondra downloaded, for „Lesen“ (served under /__app/mihon/ while it is on the phone). */
    @Serializable
    data class Kept(
        /** Under Download/Sondra/Lesen, with forward slashes: `downloads/Quelle (EN)/Titel/Kapitel.cbz`. */
        val path: String,
        /** content:// (Android 10+) or file:// before; empty once the phone copy is gone ([phone] false). */
        val uri: String,
        val size: Long,
        val at: Long,
        /** The file is on the phone. False once it went to Drive under „Nur Drive“ and was removed here. */
        val phone: Boolean = true,
        /** The page sent it to „Sondra/Lesen“ in Drive and Drive holds it with this size. */
        val drive: Boolean = false,
        /**
         * Stays on the phone when it reached Drive. Written under „Nur Drive“ it does not; every chapter from
         * before 5.12.2026 does (true when the field is missing) — a new setting never deletes what was there.
         */
        val keepOnPhone: Boolean = true,
    )

    private val jobs = ConcurrentLinkedDeque<Job>()
    /** The chapters being loaded now, each with the coroutine to cancel it. */
    private val working = java.util.concurrent.ConcurrentHashMap<String, kotlinx.coroutines.Job>()
    private var workers = 0
    /** One chapter at a time checks the limit and writes; two at once would both find room for one. */
    private val room = Any()
    var onChange: ((Job) -> Unit)? = null

    fun jobs(): List<Job> = jobs.toList()

    /** The page and the notification hear of every change. */
    private fun changed(job: Job) {
        onChange?.invoke(job)
        runCatching { QuellenService.changed(Quellen.app) }
    }

    @Synchronized
    fun enqueue(source: HttpSource, mangaUrl: String, title: String, thumbnail: String?, chapters: List<SChapter>, direct: Boolean = false): Int {
        var added = 0
        for (chapter in chapters) {
            if (jobs.any { it.sourceId == source.id && it.chapter.url == chapter.url && it.state in setOf("queued", "running") }) continue
            val job = Job(
                id = "${System.currentTimeMillis()}-${chapter.url.hashCode()}",
                sourceId = source.id,
                sourceName = sourceDirName(source),
                mangaUrl = mangaUrl,
                mangaTitle = title,
                thumbnail = thumbnail,
                chapter = chapter,
                direct = direct,
            )
            jobs.add(job)
            changed(job)
            added++
        }
        // Done and failed jobs older than the last fifty go.
        while (jobs.size > 200) jobs.firstOrNull { it.state != "queued" && it.state != "running" }?.let { jobs.remove(it) } ?: break
        startWorkers()
        return added
    }

    /** As many workers as chapters may load at once (called again when the setting grows). */
    @Synchronized
    fun startWorkers() {
        val want = QuellenSettings.get().chapters
        val queued = jobs.count { it.state == "queued" }
        while (workers < want && workers < working.size + queued) {
            workers++
            Quellen.scope.launch {
                try {
                    work()
                } finally {
                    synchronized(this@QuellenDownloads) { workers-- }
                }
            }
        }
    }

    @Synchronized
    fun cancel(id: String?) {
        jobs.filter { id == null || it.id == id }.forEach { job ->
            if (job.state == "queued") {
                job.state = "cancelled"
                changed(job)
            }
            if (job.state == "running") working[job.id]?.cancel()
        }
    }

    /** Failed chapters (or one of them) back into the queue, with the details they were asked with. */
    @Synchronized
    fun retry(id: String?): Int {
        var again = 0
        jobs.filter { (id == null || it.id == id) && (it.state == "failed" || it.state == "cancelled") }.forEach { job ->
            job.state = "queued"
            job.error = null
            job.detail = null
            job.page = 0
            job.pages = 0
            job.reported = false
            changed(job)
            again++
        }
        if (again > 0) startWorkers()
        return again
    }

    /** Finished, failed and cancelled jobs leave the list (the bar on the page closes). */
    @Synchronized
    fun clear() {
        jobs.removeAll { it.state != "queued" && it.state != "running" }
    }

    private suspend fun work() {
        while (true) {
            // Taken and marked under the lock: two workers never get the same chapter. A worker above the
            // current setting (it was lowered) stops once its chapter is done.
            val job = synchronized(this) {
                if (workers > QuellenSettings.get().chapters) return
                jobs.firstOrNull { it.state == "queued" }?.also { it.state = "running" }
            } ?: return
            coroutineScope {
                val work = launch(start = kotlinx.coroutines.CoroutineStart.LAZY) { run(job) }
                working[job.id] = work
                work.start()
            }
            working.remove(job.id)
        }
    }

    private suspend fun run(job: Job) {
        changed(job)
        val cache = File(Quellen.app.cacheDir, "quellen-seiten/${job.id}")
        try {
            val source = Quellen.source(job.sourceId) as? HttpSource ?: throw StoreProblem("no-source")
            val dir = listOf(job.sourceName, buildValidFilename(job.mangaTitle)).joinToString("/")
            val name = chapterFileName(job.chapter) + ".cbz"
            job.detail = null
            if (MihonFolder.exists("$dir/$name")) {
                job.state = "done"
                job.where = "$ROOT/$dir/$name"
                changed(job)
                return
            }
            val settings = QuellenSettings.get()
            // Straight to Drive: nothing of it is written on the phone, so the limit does not apply — but no page is
            // fetched before Drive can take it. Otherwise, full already: no page for a chapter that could not be kept.
            if (toDrive(job)) DriveDirect.ready(waitingFor(job)) else waitForRoom(job, settings, 0)
            val pages = source.getPageList(job.chapter)
            if (pages.isEmpty()) throw StoreProblem("no-pages")
            job.pages = pages.size
            changed(job)
            cache.mkdirs()
            val gate = Semaphore(settings.pages)
            val files = coroutineScope {
                pages.mapIndexed { index, page ->
                    async {
                        gate.withPermit {
                            val file = fetchPage(source, page, index, cache)
                            synchronized(job) { job.page++ }
                            changed(job)
                            file
                        }
                    }
                }.awaitAll()
            }
            val info = comicInfo(job, source)
            // Asked again now: a switch away from „Nur Google Drive“ while the pages came down writes on the phone.
            if (toDrive(job)) {
                sendToDrive(job, source, dir, name, files, info)
                job.state = "done"
                job.where = "Drive: $ROOT/$dir/$name"
                Log.i(TAG, "Kapitel in Drive: ${job.where}")
                return
            }
            val size = files.sumOf { it.length() } + info.length + 200L * (files.size + 1)
            // Asked at writing time: a chapter queued under „Handy“ and written after a switch to „Nur Drive“ is a Drive chapter.
            val keepOnPhone = QuellenSettings.get().place != "drive"
            // The check and the write under one lock: two workers that both saw room would otherwise both write.
            // Waiting happens outside it; inside, a room that went meanwhile sends the worker back to wait.
            while (true) {
                waitForRoom(job, QuellenSettings.get(), size)
                val written = synchronized(room) {
                    if (!roomFor(size)) return@synchronized false
                    try {
                        MihonFolder.write(dir, name, "application/vnd.comicbook+zip", keepOnPhone) { out -> zip(files, info, out) }
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Throwable) {
                        throw SavingProblem(e)
                    }
                    true
                }
                if (written) break
            }
            if (!job.thumbnail.isNullOrBlank() && !MihonFolder.exists("$dir/cover.jpg")) {
                // Only a picture: a cover that does not come leaves the chapter as it is.
                try {
                    val bytes = source.client.newCall(GET(job.thumbnail, source.headers)).awaitSuccess().use { it.body.bytes() }
                    MihonFolder.write(dir, "cover.jpg", "image/jpeg", keepOnPhone) { it.write(bytes) }
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Exception) {
                }
            }
            job.state = "done"
            job.where = "$ROOT/$dir/$name"
            Log.i(TAG, "Kapitel geladen: ${job.where}")
        } catch (e: CancellationException) {
            job.state = "cancelled"
        } catch (e: Throwable) {
            Log.e(TAG, "Kapitel nicht geladen: ${job.chapter.name}", e)
            job.state = "failed"
            // Code and detail apart: an app of 1.2.13 sent the exception as the code, and the page could only say „ein Fehler“.
            job.error = when (e) {
                is StoreProblem -> e.message
                is RoomProblem -> "limit"
                is SavingProblem -> "storage"
                is DriveProblem -> "drive"
                is java.io.IOException, is eu.kanade.tachiyomi.network.HttpException -> "network"
                else -> "source"
            }
            job.detail = when (e) {
                is StoreProblem -> null
                is RoomProblem -> "${e.used}/${e.limit}"
                else -> e.rootMessage
            }
        } finally {
            Fleeting.deleteAll(cache)
            changed(job)
        }
    }

    /** A direct chapter, and „Nur Google Drive“ chosen now. */
    private fun toDrive(job: Job) = job.direct && QuellenSettings.get().place == "drive"

    /** While Drive cannot take anything (no token, no folder), the job says „drive-wait“; the page and notice show it. */
    private fun waitingFor(job: Job): (Boolean) -> Unit = { waiting ->
        job.detail = if (waiting) "drive-wait" else null
        changed(job)
    }

    /**
     * The chapter packed in the app's cache (never Download/Sondra/Lesen), sent to `Sondra/Lesen/downloads/<dir>`
     * and the cache copy gone; the list then names it as in Drive only, like a chapter that left the phone. The
     * cover beside it goes the same way, once.
     */
    private suspend fun sendToDrive(job: Job, source: HttpSource, dir: String, name: String, files: List<File>, info: String) {
        val parts = dir.split('/')
        val packed = DriveDirect.cacheFile("${job.id}.cbz")
        try {
            try {
                Fleeting.out(packed).use { zip(files, info, it) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                throw SavingProblem(e)
            }
            job.detail = "drive-up"
            changed(job)
            val held = DriveDirect.put(parts, name, packed, "application/vnd.comicbook+zip", waitingFor(job))
            if (held != packed.length()) throw DriveProblem("In Drive kam ${held} von ${packed.length()} Bytes an")
            MihonFolder.rememberInDrive("downloads/$dir/$name", held)
        } finally {
            Fleeting.delete(packed)
        }
        job.detail = null
        if (job.thumbnail.isNullOrBlank() || MihonFolder.exists("$dir/cover.jpg")) return
        // Only a picture: a cover that does not come leaves the chapter as it is.
        val cover = DriveDirect.cacheFile("${job.id}-cover.jpg")
        try {
            val bytes = source.client.newCall(GET(job.thumbnail, source.headers)).awaitSuccess().use { it.body.bytes() }
            Fleeting.write(cover, bytes)
            val held = DriveDirect.put(parts, "cover.jpg", cover, "image/jpeg") {}
            if (held == cover.length()) MihonFolder.rememberInDrive("downloads/$dir/cover.jpg", held)
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
        } finally {
            Fleeting.delete(cover)
        }
    }

    /**
     * Whether [size] more bytes fit under the limit. Chapters waiting to go to Drive under „Nur Drive“ leave the
     * phone once the page has sent them, so while there are such, it waits (up to ten minutes) instead of failing.
     */
    private fun roomFor(size: Long): Boolean {
        val limitMb = QuellenSettings.get().limitMb
        return limitMb <= 0 || MihonFolder.used() + size <= limitMb * 1024 * 1024
    }

    /**
     * Until the chapter fits under the limit. Chapters still waiting for Drive make room once the page sends them,
     * so it waits — but only while Drive takes something now and then: with Drive not linked or the page closed,
     * nothing would ever leave, and after two minutes without a chapter going to Drive it fails with `limit`.
     */
    private suspend fun waitForRoom(job: Job, settings: QuellenSettings, size: Long) {
        if (settings.limitMb <= 0) return
        val limit = settings.limitMb * 1024 * 1024
        val start = System.currentTimeMillis()
        while (true) {
            val used = MihonFolder.used()
            if (used + size <= limit) {
                if (job.detail == "drive") {
                    job.detail = null
                    changed(job)
                }
                return
            }
            val quiet = System.currentTimeMillis() - maxOf(start, MihonFolder.lastInDrive)
            if (MihonFolder.leaving() == 0 || quiet > 2 * 60 * 1000) throw RoomProblem(used, limit)
            if (job.detail != "drive") {
                job.detail = "drive"
                changed(job)
            }
            kotlinx.coroutines.delay(3000)
        }
    }

    private suspend fun fetchPage(source: HttpSource, page: Page, index: Int, dir: File): File {
        var lastError: Throwable? = null
        repeat(4) { attempt ->
            try {
                // An address that came with the page list may have run out (signed links do); asked again on a retry.
                if (attempt > 0 && page.url.isNotBlank()) page.imageUrl = null
                if (page.imageUrl.isNullOrBlank()) page.imageUrl = source.getImageUrl(page)
                source.getImage(page).use { response ->
                    val type = response.body.contentType()?.let { "${it.type}/${it.subtype}" }
                    val bytes = response.body.bytes()
                    val ext = imageExtension(bytes, type)
                    return File(dir, "%03d.%s".format(index + 1, ext)).also { Fleeting.write(it, bytes) }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                lastError = e
                kotlinx.coroutines.delay(1500L * (attempt + 1))
            }
        }
        throw lastError ?: IOException("page")
    }

    private fun imageExtension(bytes: ByteArray, type: String?): String {
        fun at(vararg b: Int) = b.withIndex().all { (i, v) -> i < bytes.size && bytes[i] == v.toByte() }
        return when {
            at(0xFF, 0xD8, 0xFF) -> "jpg"
            at(0x89, 0x50, 0x4E, 0x47) -> "png"
            at(0x47, 0x49, 0x46) -> "gif"
            bytes.size > 12 && at(0x52, 0x49, 0x46, 0x46) && String(bytes, 8, 4) == "WEBP" -> "webp"
            bytes.size > 12 && String(bytes, 4, 4) == "ftyp" -> "avif"
            else -> type?.let { MimeTypeMap.getSingleton().getExtensionFromMimeType(it) } ?: "jpg"
        }
    }

    /** Pages stored, not deflated (images are packed already) — the same as Mihon's archives. */
    private fun zip(files: List<File>, comicInfo: String, out: OutputStream) {
        ZipOutputStream(out).use { zip ->
            fun stored(name: String, bytes: ByteArray) {
                val crc = CRC32().apply { update(bytes) }
                zip.putNextEntry(
                    ZipEntry(name).apply {
                        method = ZipEntry.STORED
                        size = bytes.size.toLong()
                        compressedSize = bytes.size.toLong()
                        this.crc = crc.value
                    },
                )
                zip.write(bytes)
                zip.closeEntry()
            }
            files.forEach { stored(it.name, Fleeting.bytes(it)) }
            stored("ComicInfo.xml", comicInfo.toByteArray())
        }
    }

    private fun comicInfo(job: Job, source: HttpSource): String {
        fun esc(s: String) = s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;")
        fun tag(name: String, value: String?) = if (value.isNullOrBlank()) "" else "  <$name>${esc(value)}</$name>\n"
        val number = job.chapter.chapter_number.takeIf { it >= 0 }?.let {
            if (it % 1 == 0f) it.toInt().toString() else it.toString()
        }
        val web = runCatching { source.getChapterUrl(job.chapter) }.getOrNull()
        return buildString {
            append("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n")
            append("<ComicInfo xmlns:xsd=\"http://www.w3.org/2001/XMLSchema\" xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\">\n")
            append(tag("Title", job.chapter.name))
            append(tag("Series", job.mangaTitle))
            append(tag("Number", number))
            append(tag("Web", web))
            append(tag("Translator", job.chapter.scanlator))
            append("</ComicInfo>\n")
        }
    }

    /* -- Names, as Mihon makes them -------------------------------------------------------------------- */

    fun sourceDirName(source: eu.kanade.tachiyomi.source.Source): String =
        buildValidFilename(if (source is HttpSource) source.toString() else "${source.name} (${source.lang.uppercase()})")

    fun chapterFileName(chapter: SChapter): String {
        val name = chapter.name.ifBlank { "Chapter" }
        val scanlator = chapter.scanlator
        return buildValidFilename(
            if (scanlator.isNullOrBlank()) name else "${scanlator}_$name",
            MAX_FILE_NAME_BYTES - 11,
        )
    }

    fun buildValidFilename(original: String, maxBytes: Int = MAX_FILE_NAME_BYTES): String {
        val name = original.trim('.', ' ')
        if (name.isEmpty()) return "(invalid)"
        val sb = StringBuilder(name.length)
        name.forEach { c ->
            val valid = !(c in '\u0000'..'\u001f') && c !in "\"*/:<>?\\|\u007f"
            sb.append(if (valid) c else '_')
        }
        return truncateToLength(sb.toString(), maxBytes)
    }

    private fun truncateToLength(s: String, maxBytes: Int): String {
        val bytes = s.toByteArray(Charsets.UTF_8)
        if (bytes.size <= maxBytes) return s
        val decoder = Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.IGNORE)
        val out = CharBuffer.allocate(maxBytes)
        decoder.decode(ByteBuffer.wrap(bytes, 0, maxBytes), out, true)
        decoder.flush(out)
        return String(out.array(), 0, out.position())
    }
}

/**
 * The folder `Download/Sondra/Lesen` on the phone: MediaStore from Android 10
 * on (no permission needed), the file system before (the app asks for the
 * storage permission first). What Sondra wrote there is listed in
 * `quellen/geladen.json`, so „Lesen“ can be served it without asking for access
 * to all files.
 */
object MihonFolder {
    /** 4.12.2026: „Lesen“, not „Mihon“ — the chapters belong to the tab („Ordner soll nicht Mihon sondern Lesen heissen“). */
    private const val MIHON = "Sondra/Lesen"
    private const val OLD = "Sondra/Mihon"
    private val listFile by lazy { File(Quellen.app.filesDir, "quellen/geladen.json").apply { parentFile?.mkdirs() } }
    private val movedMarker by lazy { File(Quellen.app.filesDir, "quellen/umgezogen") }
    @Volatile private var checked = false

    @Synchronized
    fun kept(): List<QuellenDownloads.Kept> {
        if (!checked) {
            checked = true
            runCatching { moveFromOld() }.onFailure { Log.w("SondraQuellen", "Umzug nach $MIHON: ${it.message}") }
        }
        return read()
    }

    private fun read(): List<QuellenDownloads.Kept> = runCatching {
        StoreIndex.json.decodeFromString<List<QuellenDownloads.Kept>>(DeviceKey.read(Quellen.app, listFile))
    }.getOrDefault(emptyList())

    /**
     * What the list names in Download/Sondra/Mihon moves to Download/Sondra/Lesen, once per install. The list keeps
     * its paths (`downloads/…`), only where a file lies changes; a file that cannot move stays and is still served
     * from where it is (by its address), and the next start tries again.
     */
    private fun moveFromOld() {
        if (movedMarker.exists()) return
        val before = read()
        if (before.isEmpty()) {
            movedMarker.writeText("1")
            return
        }
        var left = 0
        val after = before.map { entry ->
            val moved = runCatching { moveOne(entry) }.getOrNull()
            if (moved == null) left++
            moved ?: entry
        }
        if (after != before) DeviceKey.write(Quellen.app, listFile, StoreIndex.json.encodeToString(after))
        if (left == 0) movedMarker.writeText("1")
        Log.i("SondraQuellen", "Umzug nach $MIHON: ${before.size - left} von ${before.size}")
    }

    /** The entry where it lies now, or null when moving it failed (tried again next start). */
    private fun moveOne(entry: QuellenDownloads.Kept): QuellenDownloads.Kept? {
        // Only in Drive: nothing on the phone to move.
        if (!entry.phone) return entry
        val uri = Uri.parse(entry.uri)
        if (uri.scheme == "file") {
            val file = File(uri.path ?: return null)
            val oldPart = "/$OLD/"
            if (!file.path.contains(oldPart)) return entry
            val target = File(file.path.replace(oldPart, "/$MIHON/"))
            // Gone already (deleted by hand): nothing to move; `exists` drops the entry when it is asked for.
            if (!file.exists()) return if (target.exists()) entry.copy(uri = Uri.fromFile(target).toString()) else entry
            target.parentFile?.mkdirs()
            if (target.exists() || !file.renameTo(target)) return null
            // Folders left empty behind it go (only empty ones: `delete` refuses anything else).
            var dir = file.parentFile
            while (dir != null && dir.path.contains("/$OLD") && dir.delete()) dir = dir.parentFile
            return entry.copy(uri = Uri.fromFile(target).toString())
        }
        val resolver = Quellen.app.contentResolver
        val path = resolver.query(uri, arrayOf(MediaStore.MediaColumns.RELATIVE_PATH), null, null, null)?.use { rows ->
            if (rows.moveToFirst()) rows.getString(0) else null
        } ?: return entry // no such row any more: nothing to move (see above)
        val oldRoot = "${Environment.DIRECTORY_DOWNLOADS}/$OLD/"
        if (!path.startsWith(oldRoot)) return entry
        val moved = resolver.update(
            uri,
            ContentValues().apply { put(MediaStore.MediaColumns.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/$MIHON/" + path.removePrefix(oldRoot)) },
            null,
            null,
        )
        return if (moved > 0) entry else null
    }

    @Synchronized
    private fun remember(entry: QuellenDownloads.Kept) {
        val list = read().filterNot { it.path == entry.path } + entry
        DeviceKey.write(Quellen.app, listFile, StoreIndex.json.encodeToString(list))
    }

    /** Sent straight to Drive (1.2.18): on the list as in Drive only — never on the phone, not loaded again. */
    fun rememberInDrive(path: String, size: Long) {
        lastInDrive = System.currentTimeMillis()
        remember(QuellenDownloads.Kept(path, "", size, System.currentTimeMillis(), phone = false, drive = true, keepOnPhone = false))
    }

    @Synchronized
    fun forget(path: String) {
        DeviceKey.write(Quellen.app, listFile, StoreIndex.json.encodeToString(read().filterNot { it.path == path }))
    }

    /** `dir` and `name` relative to Download/Sondra/Lesen/downloads. A chapter only in Drive counts: it is not loaded again. */
    fun exists(relative: String): Boolean {
        val entry = kept().find { it.path == "downloads/$relative" } ?: return adopt(relative)
        if (!entry.phone) return entry.drive
        return runCatching {
            Quellen.app.contentResolver.openFileDescriptor(Uri.parse(entry.uri), "r")?.use { true } ?: false
        }.getOrDefault(false).also { if (!it) forget(entry.path) }
    }

    /** Bytes Sondra's chapters take on the phone. */
    fun used(): Long = kept().filter { it.phone }.sumOf { it.size }

    /** Chapters on the phone that leave it once they reached Drive (written under „Nur Drive“, not sent yet). */
    fun leaving(): Int = if (QuellenSettings.get().place != "drive") 0 else kept().count { it.phone && !it.drive && !it.keepOnPhone }

    /** When the page last reported a chapter in Drive (a wait for room only lasts while that keeps happening). */
    @Volatile var lastInDrive = 0L

    /**
     * The page sent [path] to Drive, and Drive holds it with [size] bytes: marked, and — written under „Nur Drive“ —
     * the phone copy goes. Says whether it went. A size that does not match is not marked (the page sends it again).
     */
    @Synchronized
    fun inDrive(path: String, size: Long): Boolean {
        val list = read()
        val entry = list.find { it.path == path } ?: return false
        if (entry.size != size) throw StoreProblem("size")
        lastInDrive = System.currentTimeMillis()
        var next = entry.copy(drive = true)
        // Written under „Nur Drive“ and still „Nur Drive“ now: a switch to „Handy und Drive“ before the upload keeps it.
        val leaves = !entry.keepOnPhone && QuellenSettings.get().place == "drive"
        if (entry.phone && leaves && removeLocal(entry)) next = next.copy(phone = false, uri = "")
        DeviceKey.write(Quellen.app, listFile, StoreIndex.json.encodeToString(list.map { if (it.path == path) next else it }))
        return !next.phone
    }

    /** „Vom Handy entfernen, was in Drive liegt“: every phone copy of a chapter Drive holds. Says how many and how much. */
    @Synchronized
    fun freePhone(): Pair<Int, Long> {
        var count = 0
        var bytes = 0L
        val list = read().map { entry ->
            if (entry.phone && entry.drive && removeLocal(entry)) {
                count++
                bytes += entry.size
                entry.copy(phone = false, uri = "")
            } else entry
        }
        if (count > 0) DeviceKey.write(Quellen.app, listFile, StoreIndex.json.encodeToString(list))
        return count to bytes
    }

    /**
     * Under „Nur Drive“, chosen on purpose (5.12.2026, „egal was ich auswähle, es speichert auf Handy und Drive“):
     * every chapter on the phone leaves it once Drive holds it — also those from before, which until then kept their
     * copy. What Drive already holds goes now. Says how many went.
     */
    @Synchronized
    fun releaseToDrive(): Int {
        var removed = 0
        val list = read().map { entry ->
            val next = entry.copy(keepOnPhone = false)
            if (next.phone && next.drive && removeLocal(next)) {
                // Counted are chapters; a cover goes along without a word.
                if (next.path.endsWith(".cbz")) removed++
                next.copy(phone = false, uri = "")
            } else next
        }
        DeviceKey.write(Quellen.app, listFile, StoreIndex.json.encodeToString(list))
        return removed
    }

    /**
     * The phone copy of a file this app wrote; true only when it is gone afterwards. `delete` answers 0 rows
     * for a row it may not touch (another app's after a reinstall, say) — that counted as gone until 5.12.2026,
     * and the chapter stayed on the phone while the list said Drive.
     */
    private fun removeLocal(entry: QuellenDownloads.Kept): Boolean = runCatching {
        val uri = Uri.parse(entry.uri)
        if (uri.scheme == "file") {
            val file = File(uri.path ?: return@runCatching false)
            !file.exists() || file.delete()
        } else {
            val resolver = Quellen.app.contentResolver
            if (resolver.delete(uri, null, null) > 0) return@runCatching true
            // Nothing deleted: fine only if the row is not there any more.
            val stillThere = runCatching { resolver.openFileDescriptor(uri, "r")?.use { true } ?: false }.getOrDefault(false)
            !stillThere
        }
    }.getOrDefault(false)

    /**
     * „Bibliothek aktualisieren“ (1.2.19, „checken ob die Status noch stimmen … steht auf Handy obwohl du nichts hast“):
     * the list against the phone, for paths starting with [prefix] ("" = all). A file the list names that is gone
     * (deleted by hand, a cleaner app) is no longer „on the phone“ — and leaves the list when Drive does not hold it
     * either, so the chapter can be loaded again. A finished file of this app under Download/Sondra/Lesen that the
     * list does not name is taken in. Says how many entries changed and how many came in.
     */
    @Synchronized
    fun verify(prefix: String): Pair<Int, Int> {
        val list = read()
        val found = onPhone(prefix)
        var fixed = 0
        val next = list.mapNotNull { entry ->
            if (!entry.path.startsWith(prefix)) return@mapNotNull entry
            val there = found[entry.path]
            val here = if (entry.phone) readable(entry.uri) || there != null else there != null
            when {
                entry.phone && !here -> {
                    fixed++
                    if (entry.drive) entry.copy(phone = false, uri = "") else null
                }
                entry.phone && !readable(entry.uri) && there != null -> {
                    // Same file, another address (moved by MediaStore): served from where it lies now.
                    fixed++
                    entry.copy(uri = there.first)
                }
                !entry.phone && there != null -> {
                    fixed++
                    entry.copy(phone = true, uri = there.first)
                }
                else -> entry
            }
        }
        val listed = next.map { it.path }.toHashSet()
        val keep = QuellenSettings.get().place != "drive"
        val added = found.filterKeys { it !in listed }.map { (path, file) ->
            QuellenDownloads.Kept(path, file.first, file.second, System.currentTimeMillis(), keepOnPhone = keep)
        }
        if (fixed > 0 || added.isNotEmpty()) DeviceKey.write(Quellen.app, listFile, StoreIndex.json.encodeToString(next + added))
        return fixed to added.size
    }

    private fun readable(uri: String): Boolean = uri.isNotBlank() && runCatching {
        Quellen.app.contentResolver.openFileDescriptor(Uri.parse(uri), "r")?.use { true } ?: false
    }.getOrDefault(false)

    /**
     * This app's finished files under Download/Sondra/Lesen whose list path starts with [prefix], by that path:
     * address and size. MediaStore from Android 10 (only files this install wrote are visible), the folder before.
     */
    private fun onPhone(prefix: String): Map<String, Pair<String, Long>> {
        val found = HashMap<String, Pair<String, Long>>()
        val root = "${Environment.DIRECTORY_DOWNLOADS}/$MIHON/"
        fun wanted(path: String) = path.startsWith(prefix) && (path.endsWith(".cbz") || path.endsWith("/cover.jpg"))
        if (Build.VERSION.SDK_INT >= 29) {
            runCatching {
                Quellen.app.contentResolver.query(
                    MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    arrayOf(MediaStore.MediaColumns._ID, MediaStore.MediaColumns.RELATIVE_PATH, MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.SIZE),
                    "${MediaStore.MediaColumns.RELATIVE_PATH} LIKE ? AND ${MediaStore.MediaColumns.IS_PENDING} = 0",
                    arrayOf("${root}downloads/%"),
                    null,
                )?.use { rows ->
                    while (rows.moveToNext()) {
                        val path = rows.getString(1).removePrefix(root) + rows.getString(2)
                        val size = rows.getLong(3)
                        if (size <= 0 || !wanted(path)) continue
                        found[path] = android.content.ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, rows.getLong(0)).toString() to size
                    }
                }
            }
        } else {
            @Suppress("DEPRECATION")
            val base = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), MIHON)
            runCatching {
                File(base, "downloads").walkTopDown().filter { it.isFile && it.length() > 0 }.forEach { file ->
                    val path = file.relativeTo(base).invariantSeparatorsPath
                    if (wanted(path)) found[path] = Uri.fromFile(file).toString() to file.length()
                }
            }
        }
        return found
    }

    /**
     * What the page found in „Sondra/Lesen“ in Drive, for paths starting with [prefix] ("" = all, a chapter's own
     * path = just that one): [files] by path and size. An entry Drive does not hold is no longer „in Drive“ (and
     * leaves the list when it is not on the phone either); a file in Drive the list does not know is taken in as
     * „only in Drive“. Says how many entries changed.
     *
     * [asOf] is when the page began to read Drive: a chapter that reached Drive (or the list) after that may be
     * missing from a listing already stale — so if anything went to Drive since, no mark „in Drive“ is taken away
     * in this round, and an entry written since is left as it is.
     */
    @Synchronized
    fun driveState(prefix: String, files: Map<String, Long>, asOf: Long): Int {
        val list = read()
        var changed = 0
        val late = lastInDrive >= asOf
        val next = list.mapNotNull { entry ->
            if (!entry.path.startsWith(prefix)) return@mapNotNull entry
            val inDrive = entry.path in files
            when {
                entry.drive == inDrive -> entry
                !inDrive && (late || entry.at >= asOf) -> entry
                inDrive -> {
                    changed++
                    // As `inDrive`: written under „Nur Drive“ and Drive holds it whole — the phone copy goes.
                    val leaves = entry.phone && !entry.keepOnPhone && files[entry.path] == entry.size && QuellenSettings.get().place == "drive"
                    if (leaves && removeLocal(entry)) entry.copy(drive = true, phone = false, uri = "") else entry.copy(drive = true)
                }
                entry.phone -> {
                    changed++
                    entry.copy(drive = false)
                }
                else -> {
                    changed++
                    null
                }
            }
        }
        val listed = next.map { it.path }.toHashSet()
        val added = files.filter { (path, _) -> path.startsWith(prefix) && path.startsWith("downloads/") && path !in listed && (path.endsWith(".cbz") || path.endsWith("/cover.jpg")) }
            .map { (path, size) -> QuellenDownloads.Kept(path, "", size, System.currentTimeMillis(), phone = false, drive = true, keepOnPhone = false) }
        if (changed > 0 || added.isNotEmpty()) DeviceKey.write(Quellen.app, listFile, StoreIndex.json.encodeToString(next + added))
        return changed + added.size
    }

    /**
     * „Löschen“ (1.2.19): the phone copy of each of [paths] when [phone], and — the page trashed them in Drive
     * first — the mark „in Drive“ when [drive]. An entry neither on the phone nor in Drive leaves the list (the
     * chapter shows „Laden“ again). A cover goes along when no chapter of its title is left on the phone.
     * Says how many were deleted and which could not be (Android refused).
     */
    @Synchronized
    fun delete(paths: List<String>, phone: Boolean, drive: Boolean): Pair<Int, List<String>> {
        val wanted = paths.toHashSet()
        val failed = ArrayList<String>()
        var deleted = 0
        var list = read().mapNotNull { entry ->
            if (entry.path !in wanted) return@mapNotNull entry
            var next = entry
            if (phone && next.phone) {
                if (removeLocal(next)) next = next.copy(phone = false, uri = "") else failed += entry.path
            }
            if (drive && next.drive) next = next.copy(drive = false)
            if (next != entry) deleted++
            if (!next.phone && !next.drive) null else next
        }
        if (phone) {
            // A cover whose title has no chapter left on the phone: nothing to show it beside.
            val dirs = paths.map { it.substringBeforeLast('/') }.toSet()
            list = list.mapNotNull { entry ->
                val dir = entry.path.substringBeforeLast('/')
                if (!entry.path.endsWith("/cover.jpg") || dir !in dirs || !entry.phone) return@mapNotNull entry
                if (list.any { it.phone && it.path.startsWith("$dir/") && it.path.endsWith(".cbz") }) return@mapNotNull entry
                if (!removeLocal(entry)) return@mapNotNull entry
                if (entry.drive) entry.copy(phone = false, uri = "") else null
            }
        }
        DeviceKey.write(Quellen.app, listFile, StoreIndex.json.encodeToString(list))
        return deleted to failed
    }

    /** Chapters Drive holds that should have left the phone under „Nur Drive“ and could not (Android refused). */
    fun stuck(): Int = if (QuellenSettings.get().place != "drive") 0 else kept().count { it.phone && it.drive && !it.keepOnPhone && it.path.endsWith(".cbz") }

    private fun mediaPath(dir: String) = "${Environment.DIRECTORY_DOWNLOADS}/$MIHON/downloads/$dir/"

    /**
     * A finished file this app wrote before, that the list no longer names (the list was cleared, or the
     * page asked before it was written down): taken as kept instead of loaded again as „name (1).cbz“.
     */
    private fun adopt(relative: String): Boolean {
        if (Build.VERSION.SDK_INT < 29) return false
        val dir = relative.substringBeforeLast('/', "")
        val name = relative.substringAfterLast('/')
        return runCatching {
            Quellen.app.contentResolver.query(
                MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                arrayOf(MediaStore.MediaColumns._ID, MediaStore.MediaColumns.SIZE),
                "${MediaStore.MediaColumns.RELATIVE_PATH} = ? AND ${MediaStore.MediaColumns.DISPLAY_NAME} = ? AND ${MediaStore.MediaColumns.IS_PENDING} = 0",
                arrayOf(mediaPath(dir), name),
                null,
            )?.use { rows ->
                if (!rows.moveToFirst()) return@use false
                val size = rows.getLong(1)
                if (size <= 0) return@use false
                val uri = android.content.ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, rows.getLong(0))
                // Taken in under the place chosen now, like a chapter written now.
                remember(QuellenDownloads.Kept("downloads/$relative", uri.toString(), size, System.currentTimeMillis(), keepOnPhone = QuellenSettings.get().place != "drive"))
                true
            } ?: false
        }.getOrDefault(false)
    }

    /** Half-written rows of an earlier try (the app was stopped while writing): gone before the new one, which keeps its name. */
    private fun dropPending(dir: String, name: String) {
        if (Build.VERSION.SDK_INT < 30) return
        runCatching {
            val args = android.os.Bundle().apply {
                putString(android.content.ContentResolver.QUERY_ARG_SQL_SELECTION, "${MediaStore.MediaColumns.RELATIVE_PATH} = ? AND ${MediaStore.MediaColumns.DISPLAY_NAME} = ? AND ${MediaStore.MediaColumns.IS_PENDING} = 1")
                putStringArray(android.content.ContentResolver.QUERY_ARG_SQL_SELECTION_ARGS, arrayOf(mediaPath(dir), name))
                putInt(MediaStore.QUERY_ARG_MATCH_PENDING, MediaStore.MATCH_INCLUDE)
            }
            Quellen.app.contentResolver.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI, arrayOf(MediaStore.MediaColumns._ID), args, null)?.use { rows ->
                while (rows.moveToNext()) {
                    Quellen.app.contentResolver.delete(android.content.ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, rows.getLong(0)), null, null)
                }
            }
        }
    }

    fun write(dir: String, name: String, mime: String, keepOnPhone: Boolean, body: (OutputStream) -> Unit) {
        val relative = "downloads/$dir/$name"
        val resolver = Quellen.app.contentResolver
        if (Build.VERSION.SDK_INT >= 29) {
            dropPending(dir, name)
            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                put(MediaStore.MediaColumns.MIME_TYPE, mime)
                put(MediaStore.MediaColumns.RELATIVE_PATH, mediaPath(dir))
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                ?: throw IOException("Downloads nicht beschreibbar")
            try {
                var size = 0L
                resolver.openOutputStream(uri)?.use { out ->
                    val counting = CountingStream(out)
                    body(counting)
                    size = counting.count
                } ?: throw IOException("Downloads nicht beschreibbar")
                resolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
                remember(QuellenDownloads.Kept(relative, uri.toString(), size, System.currentTimeMillis(), keepOnPhone = keepOnPhone))
            } catch (e: Throwable) {
                resolver.delete(uri, null, null)
                throw e
            }
        } else {
            @Suppress("DEPRECATION")
            val folder = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "$MIHON/downloads/$dir")
            if (!folder.isDirectory && !folder.mkdirs()) throw IOException("Ordner nicht anlegbar")
            val file = File(folder, name)
            val part = File(folder, "$name.part")
            try {
                part.outputStream().use(body)
                if (!part.renameTo(file)) throw IOException("rename")
            } finally {
                part.delete()
            }
            remember(QuellenDownloads.Kept(relative, Uri.fromFile(file).toString(), file.length(), System.currentTimeMillis(), keepOnPhone = keepOnPhone))
        }
    }

    private class CountingStream(private val inner: OutputStream) : OutputStream() {
        var count = 0L
        override fun write(b: Int) {
            inner.write(b)
            count++
        }
        override fun write(b: ByteArray, off: Int, len: Int) {
            inner.write(b, off, len)
            count += len
        }
        override fun flush() = inner.flush()
        override fun close() = inner.close()
    }
}

/** The chapter would take Sondra's chapters on the phone over the limit ([QuellenSettings.limitMb]). */
class RoomProblem(val used: Long, val limit: Long) : Exception("limit")

/** Writing the chapter into Download/Sondra/Lesen failed — not the source, not the network. */
class SavingProblem(cause: Throwable) : Exception(cause.message, cause)
