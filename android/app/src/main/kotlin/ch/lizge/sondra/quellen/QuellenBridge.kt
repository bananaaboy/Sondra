package ch.lizge.sondra.quellen

import android.net.Uri
import android.os.Build
import android.webkit.WebResourceResponse
import eu.kanade.tachiyomi.network.GET
import eu.kanade.tachiyomi.network.awaitSuccess
import eu.kanade.tachiyomi.source.CatalogueSource
import eu.kanade.tachiyomi.source.model.MangasPage
import eu.kanade.tachiyomi.source.model.Page
import eu.kanade.tachiyomi.source.model.SChapter
import eu.kanade.tachiyomi.source.model.SManga
import eu.kanade.tachiyomi.source.online.HttpSource
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import mihon.core.common.extensions.EMPTY
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.IOException
import java.net.URLConnection

/**
 * The page's side of „Quellen“: one bridge message, `quellen`, with an
 * `action`; the answer is `{ ok: true, … }` or `{ ok: false, error }`, where
 * `error` is a short code the page turns into a sentence.
 *
 * Source ids are 64-bit and go as strings: JavaScript numbers lose them.
 * Pictures of a source (covers) are fetched by the app with the source's own
 * client and headers, at `/__app/quellen/bild?q=<id>&u=<address>` — many sites
 * refuse a picture without their Referer.
 */
object QuellenBridge {
    const val PICTURE_PATH = "/__app/quellen/bild"

    fun interface Answer {
        fun answer(result: JSONObject)
    }

    fun interface Events {
        fun tell(event: JSONObject)
    }

    @JvmStatic
    fun start(context: android.content.Context, events: Events) {
        Quellen.init(context)
        QuellenDownloads.onChange = { job -> events.tell(JSONObject().put("event", "quellen-job").put("job", job.toJson())) }
        // 1.2.18: a chapter on its way to Drive wants a token or the folder; the page answers with `drive-token`.
        DriveDirect.askPage = { events.tell(JSONObject().put("event", "quellen-drive")) }
        DriveDirect.sweep()
    }

    @JvmStatic
    fun handle(message: JSONObject, done: Answer) {
        val action = message.optString("action")
        if (!Quellen.supported) {
            done.answer(JSONObject().put("ok", false).put("error", "android-too-old").put("sdk", Build.VERSION.SDK_INT))
            return
        }
        Quellen.scope.launch {
            val result = try {
                Quellen.awaitReady()
                run(action, message).put("ok", true)
            } catch (e: CancellationException) {
                throw e
            } catch (e: StoreProblem) {
                JSONObject().put("ok", false).put("error", e.message ?: "problem")
            } catch (e: IOException) {
                JSONObject().put("ok", false).put("error", "network").put("detail", e.rootMessage)
            } catch (e: Throwable) {
                JSONObject().put("ok", false).put("error", "source").put("detail", e.rootMessage)
            }
            done.answer(result)
        }
    }

    private suspend fun run(action: String, m: JSONObject): JSONObject = when (action) {
        "status" -> JSONObject()
            .put("stores", JSONArray(Quellen.stores().map { it.toJson() }))
            .put("installed", JSONArray(Quellen.installed().map { it.toJson() }))
            .put("broken", JSONObject(Quellen.brokenOnes() as Map<*, *>))
            .put("jobs", JSONArray(QuellenDownloads.jobs().map { it.toJson() }))
        "inspect" -> {
            val (store, list) = Quellen.inspect(m.getString("url"))
            JSONObject().put("store", store.toJson()).put("count", list.size).put("nsfw", list.count { it.nsfw })
        }
        "add-store" -> JSONObject().put("store", Quellen.addStore(m.getString("url"), m.getString("key")).toJson())
        "remove-store" -> {
            Quellen.removeStore(m.getString("indexUrl"))
            JSONObject()
        }
        "catalogue" -> {
            val installed = Quellen.installed().associateBy { it.pkg }
            JSONObject().put(
                "extensions",
                JSONArray(
                    Quellen.catalogue(m.getString("indexUrl")).map { ext ->
                        JSONObject()
                            .put("name", ext.name)
                            .put("pkg", ext.pkg)
                            .put("icon", ext.iconUrl)
                            .put("lang", ext.lang)
                            .put("version", ext.versionName)
                            .put("versionCode", ext.versionCode)
                            .put("nsfw", ext.nsfw)
                            .put("supported", ext.lib == 1.4 || ext.lib == 1.6)
                            .put("installed", installed[ext.pkg]?.versionCode ?: JSONObject.NULL)
                            .put("sources", JSONArray(ext.sources.map { JSONObject().put("name", it.name).put("lang", it.lang) }))
                    },
                ),
            )
        }
        "install" -> JSONObject().put("extension", Quellen.install(m.getString("indexUrl"), m.getString("pkg")).toJson())
        "uninstall" -> {
            Quellen.uninstall(m.getString("pkg"))
            JSONObject()
        }
        "browse" -> {
            val source = Quellen.catalogueSource(m.getString("source").toLong())
            val page = m.optInt("page", 1).coerceAtLeast(1)
            val query = m.optString("query").trim()
            val found: MangasPage = withTimeout(60_000) {
                when {
                    query.isNotEmpty() -> source.getSearchManga(page, query, source.getFilterList())
                    m.optString("kind") == "latest" && source.supportsLatest -> source.getLatestUpdates(page)
                    else -> source.getPopularManga(page)
                }
            }
            JSONObject()
                .put("mangas", JSONArray(found.mangas.map { it.toJson(source) }))
                .put("hasNext", found.hasNextPage)
        }
        "manga" -> {
            val source = Quellen.catalogueSource(m.getString("source").toLong())
            val manga = SManga.create().apply {
                url = m.getString("url")
                title = m.optString("title")
                thumbnail_url = m.optString("thumbnail").ifBlank { null }
                memo = memoOf(m.optString("memo"))
            }
            val update = withTimeout(90_000) { source.getMangaUpdate(manga, emptyList(), fetchDetails = true, fetchChapters = true) }
            mangaAnswer(source, manga, update.manga, update.chapters)
        }
        // 1.2.20: a title from its web address („Adresse einfügen“, a link shared with Sondra), to read without downloading.
        "open-url" -> openUrl(m.getString("url"), m.optJSONArray("langs")?.let { a -> (0 until a.length()).map { a.getString(it) } } ?: emptyList())
        "download" -> {
            val source = Quellen.source(m.getString("source").toLong()) as? HttpSource ?: throw StoreProblem("no-source")
            val chapters = m.getJSONArray("chapters").let { array ->
                (0 until array.length()).map { i ->
                    val c = array.getJSONObject(i)
                    SChapter.create().apply {
                        url = c.getString("url")
                        name = c.optString("name")
                        scanlator = c.optString("scanlator").ifBlank { null }
                        chapter_number = c.optDouble("number", -1.0).toFloat()
                        date_upload = c.optLong("date", 0)
                        memo = memoOf(c.optString("memo"))
                    }
                }
            }
            val added = QuellenDownloads.enqueue(
                source,
                m.getString("url"),
                m.getString("title"),
                m.optString("thumbnail").ifBlank { null },
                chapters,
                direct = m.optBoolean("direct"),
            )
            JSONObject().put("added", added)
        }
        "download-retry" -> JSONObject().put("again", QuellenDownloads.retry(m.optString("job").ifBlank { null }))
        "download-clear" -> {
            QuellenDownloads.clear()
            JSONObject()
        }
        "download-cancel" -> {
            QuellenDownloads.cancel(m.optString("job").ifBlank { null })
            JSONObject()
        }
        "pages" -> {
            val source = Quellen.source(m.getString("source").toLong()) as? HttpSource ?: throw StoreProblem("no-source")
            val pages = pageList(source, m.getString("chapter"), memoOf(m.optString("memo")))
            JSONObject().put("count", pages.size)
        }
        "kept" -> JSONObject().put(
            "files",
            JSONArray(
                MihonFolder.kept().filter { it.phone || it.drive }.map {
                    JSONObject().put("path", it.path).put("size", it.size).put("at", it.at)
                        .put("phone", it.phone).put("drive", it.drive).put("keepOnPhone", it.keepOnPhone)
                },
            ),
        )
        // 5.12.2026: where chapters go, how many at once, how much the phone may hold.
        "settings" -> settingsJson()
        "set-settings" -> {
            val now = QuellenSettings.get()
            // „Nur Drive“ picked on purpose holds for every chapter, not only the next ones.
            val toDrive = m.optString("place") == "drive"
            QuellenSettings.set(
                now.copy(
                    place = m.optString("place").ifBlank { now.place },
                    chapters = if (m.has("chapters")) m.getInt("chapters") else now.chapters,
                    pages = if (m.has("pages")) m.getInt("pages") else now.pages,
                    limitMb = if (m.has("limitMb")) m.getLong("limitMb") else now.limitMb,
                ),
            )
            // More chapters at once start right away; a lowered number lets the extra workers finish their chapter.
            QuellenDownloads.startWorkers()
            val removed = if (toDrive) MihonFolder.releaseToDrive() else 0
            settingsJson().put("removed", removed)
        }
        // 1.2.18: the page's Drive access for chapters sent straight to Drive (memory only, see DriveDirect).
        "drive-token" -> {
            DriveDirect.offer(
                m.optString("token").ifBlank { null },
                m.optLong("expiresAt"),
                m.optString("folder").ifBlank { null },
                m.optBoolean("linked", true),
            )
            JSONObject()
        }
        "in-drive" -> JSONObject().put("removed", MihonFolder.inDrive(m.getString("path"), m.getLong("size")))
        // 5.12.2026: the page found new chapters of kept titles and says so on the phone.
        "notify-new" -> JSONObject().put("posted", QuellenService.newChapters(Quellen.app, m.getString("title"), m.optString("text")))
        "free-phone" -> MihonFolder.freePhone().let { (count, bytes) -> JSONObject().put("count", count).put("bytes", bytes) }
        // 1.2.19: the list against the phone („Bibliothek aktualisieren“, a title on opening).
        "verify" -> MihonFolder.verify(m.optString("prefix")).let { (fixed, added) -> JSONObject().put("fixed", fixed).put("added", added) }
        // 1.2.19: what „Sondra/Lesen“ in Drive holds below a prefix, as the page read it.
        "drive-state" -> {
            val files = m.getJSONArray("files").let { array -> (0 until array.length()).associate { i -> array.getJSONObject(i).let { it.getString("path") to it.optLong("size") } } }
            // `asOf`: when the page began to read Drive (the same device's clock); without it, nothing is held back.
            JSONObject().put("changed", MihonFolder.driveState(m.optString("prefix"), files, m.optLong("asOf", Long.MAX_VALUE)))
        }
        // 1.2.19: chapters deleted from the phone and/or (already trashed by the page) from Drive.
        "delete" -> {
            val paths = m.getJSONArray("paths").let { array -> (0 until array.length()).map { array.getString(it) } }
            MihonFolder.delete(paths, m.optBoolean("phone"), m.optBoolean("drive")).let { (deleted, failed) ->
                JSONObject().put("deleted", deleted).put("failed", JSONArray(failed))
            }
        }
        else -> throw StoreProblem("rejected")
    }

    private fun settingsJson(): JSONObject {
        val settings = QuellenSettings.get()
        val kept = MihonFolder.kept()
        return JSONObject()
            .put("place", settings.place)
            .put("chapters", settings.chapters)
            .put("pages", settings.pages)
            .put("limitMb", settings.limitMb)
            .put("fresh", QuellenSettings.fresh())
            .put("used", kept.filter { it.phone }.sumOf { it.size })
            // Phone copies of chapters Drive holds: what „Vom Handy entfernen“ would free.
            .put("freeable", kept.filter { it.phone && it.drive }.sumOf { it.size })
            .put("freeableCount", kept.count { it.phone && it.drive })
            .put("stuck", MihonFolder.stuck())
            // 1.2.18: chapters asked for with `direct` go straight to Drive under „Nur Google Drive“.
            .put("direct", true)
            // 1.2.19: the list can be checked against the phone and Drive (`verify`, `drive-state`) and chapters deleted.
            .put("check", true)
            // 1.2.20: the most chapters at once this app takes (an older one keeps four), and titles open from an address.
            .put("maxChapters", QuellenSettings.MAX_CHAPTERS)
            .put("openUrl", true)
    }

    /** What every answer of the app under `/__app/` carries: it is data, whatever it says it is, and nothing in it runs. */
    @JvmStatic
    fun guarded(): MutableMap<String, String> = mutableMapOf(
        "X-Content-Type-Options" to "nosniff",
        "Content-Security-Policy" to "default-src 'none'; frame-ancestors 'none'; sandbox",
    )

    /** A picture stays one, whatever a site sent: anything else is passed on as a picture that cannot be drawn. */
    private fun pictureType(bytes: ByteArray): String =
        URLConnection.guessContentTypeFromStream(ByteArrayInputStream(bytes))?.takeIf { it.startsWith("image/") && !it.contains("svg") } ?: "image/jpeg"

    /**
     * A source's picture for the page, fetched with the source's client and
     * headers. Runs on the WebView's request thread; null for any other address.
     */
    @JvmStatic
    fun picture(url: Uri): WebResourceResponse? {
        if (url.path != PICTURE_PATH || !Quellen.supported) return null
        val source = url.getQueryParameter("q")?.toLongOrNull()?.let { Quellen.source(it) } as? HttpSource ?: return missing()
        val address = url.getQueryParameter("u") ?: return missing()
        if (!address.startsWith("https://") && !address.startsWith("http://")) return missing()
        return try {
            val bytes = runBlocking {
                withTimeout(30_000) {
                    source.client.newCall(GET(address, source.headers)).awaitSuccess().use { it.body.bytes() }
                }
            }
            val type = pictureType(bytes)
            WebResourceResponse(type, null, 200, "OK", guarded() + ("Cache-Control" to "max-age=86400"), ByteArrayInputStream(bytes))
        } catch (e: Throwable) {
            missing()
        }
    }

    const val PAGE_PATH = "/__app/quellen/seite"

    /** The last chapters read without downloading: their page lists, asked once (a source answers slowly). */
    private val pageLists = object : LinkedHashMap<String, List<Page>>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, List<Page>>?) = size > 8
    }

    /** The memo the page named for a chapter read online, for a page asked after its list fell out of [pageLists]. */
    private val pageMemos = object : LinkedHashMap<String, JsonObject>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, JsonObject>?) = size > 64
    }

    private suspend fun pageList(source: HttpSource, chapterUrl: String, memo: JsonObject? = null): List<Page> {
        val key = "${source.id}\u0000$chapterUrl"
        synchronized(pageLists) { pageLists[key] }?.let { return it }
        if (memo != null && memo.isNotEmpty()) synchronized(pageMemos) { pageMemos[key] = memo }
        val known = memo?.takeIf { it.isNotEmpty() } ?: synchronized(pageMemos) { pageMemos[key] } ?: JsonObject.EMPTY
        val pages = withTimeout(90_000) {
            source.getPageList(
                SChapter.create().apply {
                    url = chapterUrl
                    this.memo = known
                },
            )
        }
        if (pages.isEmpty()) throw StoreProblem("no-pages")
        synchronized(pageLists) { pageLists[key] = pages }
        return pages
    }

    /**
     * One page of a chapter read without downloading it: `/__app/quellen/seite?q=<source>&c=<chapter>&i=<index>`,
     * fetched with the source's client and headers, never kept on the phone.
     */
    @JvmStatic
    fun page(url: Uri): WebResourceResponse? {
        if (url.path != PAGE_PATH || !Quellen.supported) return null
        val source = url.getQueryParameter("q")?.toLongOrNull()?.let { Quellen.source(it) } as? HttpSource ?: return missing()
        val chapter = url.getQueryParameter("c") ?: return missing()
        val index = url.getQueryParameter("i")?.toIntOrNull() ?: return missing()
        return try {
            val bytes = runBlocking {
                val pages = pageList(source, chapter)
                val page = pages.getOrNull(index) ?: throw StoreProblem("no-pages")
                var last: Throwable? = null
                var result: ByteArray? = null
                for (attempt in 0 until 3) {
                    try {
                        if (attempt > 0 && page.url.isNotBlank()) page.imageUrl = null
                        if (page.imageUrl.isNullOrBlank()) page.imageUrl = withTimeout(60_000) { source.getImageUrl(page) }
                        result = withTimeout(90_000) { source.getImage(page).use { it.body.bytes() } }
                        break
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Throwable) {
                        last = e
                        kotlinx.coroutines.delay(1000L * (attempt + 1))
                    }
                }
                result ?: throw (last ?: IOException("page"))
            }
            val type = pictureType(bytes)
            WebResourceResponse(type, null, 200, "OK", guarded() + ("Cache-Control" to "no-store"), ByteArrayInputStream(bytes))
        } catch (e: Throwable) {
            WebResourceResponse("text/plain", "utf-8", 502, "Bad Gateway", guarded(), ByteArrayInputStream((e.rootMessage).toByteArray()))
        }
    }

    const val KEPT_PATH = "/__app/mihon/"

    /**
     * A chapter Sondra downloaded, for „Lesen“: `/__app/mihon/<path from kept>`,
     * with Range (a CBZ is read from its end first). Only files on the kept list:
     * the page cannot name any other file on the phone.
     */
    @JvmStatic
    fun kept(url: Uri, range: String?): WebResourceResponse? {
        val path = url.path ?: return null
        if (!path.startsWith(KEPT_PATH) || !Quellen.supported) return null
        val wanted = path.removePrefix(KEPT_PATH)
        // Only a copy on the phone; a chapter that went to Drive is read from there.
        val entry = MihonFolder.kept().find { it.path == wanted && it.phone } ?: return missing()
        return try {
            val resolver = Quellen.app.contentResolver
            val descriptor = resolver.openAssetFileDescriptor(Uri.parse(entry.uri), "r") ?: return missing()
            val size = descriptor.length.takeIf { it >= 0 } ?: entry.size
            val input = descriptor.createInputStream()
            val type = if (wanted.endsWith(".jpg")) "image/jpeg" else "application/zip"
            val match = range?.let { Regex("""bytes=(\d*)-(\d*)""").find(it) }
            val headers = guarded().apply { putAll(mapOf("Accept-Ranges" to "bytes", "Cache-Control" to "no-store")) }
            if (match == null) {
                headers["Content-Length"] = size.toString()
                return WebResourceResponse(type, null, 200, "OK", headers, input)
            }
            val (a, b) = match.destructured
            val start: Long
            val end: Long
            if (a.isEmpty()) {
                start = (size - (b.toLongOrNull() ?: 0)).coerceAtLeast(0)
                end = size - 1
            } else {
                start = a.toLong()
                end = (b.toLongOrNull() ?: (size - 1)).coerceAtMost(size - 1)
            }
            if (start > end || start >= size) {
                input.close()
                return WebResourceResponse(type, null, 416, "Range Not Satisfiable", mapOf("Content-Range" to "bytes */$size"), ByteArrayInputStream(ByteArray(0)))
            }
            var skipped = 0L
            while (skipped < start) {
                val n = input.skip(start - skipped)
                if (n <= 0) break
                skipped += n
            }
            val length = end - start + 1
            headers["Content-Range"] = "bytes $start-$end/$size"
            headers["Content-Length"] = length.toString()
            WebResourceResponse(type, null, 206, "Partial Content", headers, Limited(input, length))
        } catch (e: Exception) {
            missing()
        }
    }

    private class Limited(private val inner: java.io.InputStream, private var left: Long) : java.io.InputStream() {
        override fun read(): Int = if (left <= 0) -1 else inner.read().also { if (it >= 0) left-- }
        override fun read(b: ByteArray, off: Int, len: Int): Int {
            if (left <= 0) return -1
            val n = inner.read(b, off, minOf(len.toLong(), left).toInt())
            if (n > 0) left -= n
            return n
        }
        override fun close() = inner.close()
    }

    private fun missing() = WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))

    /** What „manga“ and „open-url“ answer: the details, the title's folder as the list names it, and its chapters. */
    private fun mangaAnswer(source: CatalogueSource, asked: SManga, found: SManga, chapters: List<SChapter>): JSONObject {
        val details = found.apply {
            // A source may return details without the address or title it was asked for.
            if (title.isBlank()) title = asked.title
            url = asked.url
            if (thumbnail_url.isNullOrBlank()) thumbnail_url = asked.thumbnail_url
            if (memo.isEmpty()) memo = asked.memo
        }
        val dir = QuellenDownloads.sourceDirName(source) + "/" + QuellenDownloads.buildValidFilename(details.title)
        val kept = MihonFolder.kept().filter { it.phone || it.drive }.associateBy { it.path }
        return JSONObject()
            .put("manga", details.toJson(source))
            // 1.2.19: the title's folder as the list names it (`downloads/<Quelle>/<Titel>`), for checks and deleting.
            .put("dir", "downloads/$dir")
            .put("chapters", JSONArray(chapters.map { it.toJson(dir, kept) }))
    }

    /** „www.example.org“ and „m.example.org“ are the site „example.org“. */
    private fun bareHost(host: String): String = host.lowercase().removePrefix("www.").removePrefix("m.")

    private fun hostOf(address: String): String? = runCatching { java.net.URI(address.trim()).host }.getOrNull()?.let(::bareHost)

    /** The address without scheme and host, as sources keep a title's `url` (`setUrlWithoutDomain`). */
    private fun pathOf(uri: java.net.URI): String = buildString {
        append(uri.rawPath?.ifEmpty { "/" } ?: "/")
        uri.rawQuery?.let { append('?').append(it) }
    }

    /** Two addresses for the same page: without scheme, `www.`, a trailing slash and the fragment. */
    private fun sameAddress(a: String, b: String): Boolean {
        fun clean(text: String) = runCatching { java.net.URI(text.trim()) }.getOrNull()?.let { uri ->
            (uri.host?.let(::bareHost) ?: "") + pathOf(uri).trimEnd('/')
        }
        return clean(a)?.let { it == clean(b) } ?: false
    }

    /**
     * A title's own id in its path — a UUID or a number of six digits and more — standing as a part of the address:
     * the site shows `/title/<id>/<name>`, the source keeps `/manga/<id>` (MangaDex and others). Short numbers do not
     * count, they could be a chapter's.
     */
    private fun sharesId(url: String, segments: List<String>): Boolean {
        val ids = url.substringBefore('?').trim('/').split('/').filter { part -> part.length >= 6 && part.any { it.isDigit() } && part.all { it.isLetterOrDigit() || it == '-' } }
        return ids.any { id -> segments.any { it.equals(id, ignoreCase = true) } }
    }

    /**
     * A title from a web address (1.2.20). The source is the installed one whose site the address is on (the
     * user's languages first, several sources often share a site); the title is found as Mihon's deep links do:
     * first the address as the title's own path (most sites keep it so), then — for a chapter's address — the
     * path a level or two up, last a search with the address and then with the words of its last part. A title
     * counts only with a name and chapters. Nothing is downloaded.
     */
    internal suspend fun openUrl(address: String, langs: List<String>): JSONObject {
        val uri = runCatching { java.net.URI(address.trim()) }.getOrNull()
        if (uri == null || uri.scheme?.lowercase() !in setOf("http", "https") || uri.host.isNullOrBlank()) throw StoreProblem("not-an-address")
        val host = bareHost(uri.host)
        val rank = { lang: String ->
            val at = langs.indexOfFirst { it.equals(lang, true) || it.substringBefore('-').equals(lang.substringBefore('-'), true) }
            when {
                at >= 0 -> at
                lang == "all" || lang == "multi" -> langs.size
                else -> langs.size + 1
            }
        }
        val sources = Quellen.installed().flatMap { it.sources }
            .filterIsInstance<HttpSource>()
            .filter { runCatching { hostOf(it.baseUrl) }.getOrNull() == host }
            .sortedBy { rank(it.lang) }
        if (sources.isEmpty()) throw StoreProblem("url-no-source")
        val path = pathOf(uri)
        val segments = path.substringBefore('?').trim('/').split('/').filter { it.isNotEmpty() }
        // The path itself, then one and two levels up (a chapter's address under its title's), never the bare site.
        val paths = listOf(path) + (1..2).mapNotNull { up -> if (segments.size - up >= 1) "/" + segments.dropLast(up).joinToString("/") + "/" else null }
        val words = (segments.lastOrNull { seg -> seg.any { it.isLetter() } && !seg.matches(Regex("(?i)(ch|chapter|kapitel|ep|episode)[-_]?\\d.*")) } ?: "")
            .replace(Regex("[-_+]+"), " ").replace(Regex("\\.[a-z]{2,5}$"), "").trim()
        var lastProblem: Throwable? = null
        val deadline = System.currentTimeMillis() + 120_000
        suspend fun tryTitle(source: HttpSource, url: String, title: String = ""): JSONObject? {
            if (System.currentTimeMillis() > deadline) return null
            val asked = SManga.create().apply { this.url = url; this.title = title }
            return try {
                val update = withTimeout(30_000) { source.getMangaUpdate(asked, emptyList(), fetchDetails = true, fetchChapters = true) }
                if (update.manga.title.isBlank() && title.isBlank()) return null
                if (update.chapters.isEmpty()) return null
                val chapter = update.chapters.firstOrNull { c ->
                    c.url == path || c.url.trimEnd('/') == path.trimEnd('/') || runCatching { sameAddress(source.getChapterUrl(c), address) }.getOrDefault(false)
                }
                mangaAnswer(source, asked, update.manga, update.chapters)
                    .put("source", source.id.toString())
                    .put("chapter", chapter?.url ?: JSONObject.NULL)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                lastProblem = e
                null
            }
        }
        for (source in sources.take(4)) {
            for (candidate in paths) tryTitle(source, candidate)?.let { return it.put("how", "path") }
            // A search: some sources take the address itself (as their deep links do), the others the title's words.
            for (query in listOf(address.trim(), words).filter { it.isNotBlank() }.distinct()) {
                if (System.currentTimeMillis() > deadline) break
                val hits = try {
                    withTimeout(30_000) { source.getSearchManga(1, query, source.getFilterList()) }.mangas
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Throwable) {
                    lastProblem = e
                    continue
                }
                val hit = hits.firstOrNull { h -> runCatching { sameAddress(source.getMangaUrl(h), address) }.getOrDefault(false) }
                    ?: hits.firstOrNull { h -> h.url.isNotBlank() && path.trimEnd('/').startsWith(h.url.trimEnd('/')) && h.url.trim('/').isNotEmpty() }
                    ?: hits.firstOrNull { h -> sharesId(h.url, segments) }
                    ?: hits.singleOrNull().takeIf { query == address.trim() }
                    ?: hits.firstOrNull { h -> words.isNotBlank() && h.title.equals(words, ignoreCase = true) }
                if (hit != null) tryTitle(source, hit.url, hit.title)?.let { return it.put("how", "search") }
            }
        }
        if (lastProblem is IOException) throw lastProblem as IOException
        throw StoreProblem("url-not-found")
    }

    /* -- To JSON ---------------------------------------------------------------------------------------- */

    private fun Store.toJson() = JSONObject()
        .put("indexUrl", indexUrl)
        .put("name", name)
        .put("badge", badge)
        .put("signingKey", signingKey)
        .put("website", website)

    private fun Quellen.Loaded.toJson() = JSONObject()
        .put("pkg", pkg)
        .put("name", name)
        .put("version", versionName)
        .put("versionCode", versionCode)
        .put("lang", lang)
        .put("nsfw", nsfw)
        .put(
            "sources",
            JSONArray(
                sources.map { source ->
                    JSONObject()
                        .put("id", source.id.toString())
                        .put("name", source.name)
                        .put("lang", source.lang)
                        .put("latest", (source as? CatalogueSource)?.supportsLatest ?: false)
                        .put("browsable", source is CatalogueSource)
                },
            ),
        )

    /**
     * What a source keeps on a title or chapter for itself (`memo`, since source-api 1.6): newer extensions store the
     * chapter's id there and refuse a chapter without it („Refresh the chapter list“). The page holds it as text and
     * hands it back untouched.
     */
    private fun memoOf(text: String?): JsonObject =
        if (text.isNullOrBlank()) JsonObject.EMPTY else runCatching { Json.parseToJsonElement(text).jsonObject }.getOrDefault(JsonObject.EMPTY)

    private fun JsonObject.asText(): Any = if (isEmpty()) JSONObject.NULL else toString()

    private fun SManga.toJson(source: CatalogueSource) = JSONObject()
        .put("url", url)
        .put("memo", memo.asText())
        .put("title", title)
        .put("thumbnail", thumbnail_url ?: JSONObject.NULL)
        .put("author", author ?: JSONObject.NULL)
        .put("artist", artist ?: JSONObject.NULL)
        .put("description", description ?: JSONObject.NULL)
        .put("genre", genre ?: JSONObject.NULL)
        .put("status", status)
        .put("web", (source as? HttpSource)?.let { runCatching { it.getMangaUrl(this) }.getOrNull() } ?: JSONObject.NULL)

    private fun SChapter.toJson(dir: String, kept: Map<String, QuellenDownloads.Kept>): JSONObject {
        val file = "$dir/${QuellenDownloads.chapterFileName(this)}.cbz"
        val entry = kept["downloads/$file"]
        return JSONObject()
            .put("url", url)
            .put("memo", memo.asText())
            .put("name", name)
            .put("scanlator", scanlator ?: JSONObject.NULL)
            .put("number", chapter_number.toDouble())
            .put("date", date_upload)
            .put("kept", entry != null)
            // Where „Lesen“ finds it (on the phone under /__app/mihon/, or in „Sondra/Lesen“ in Drive), so a kept chapter is read from there.
            .put("path", if (entry != null) "downloads/$file" else JSONObject.NULL)
            // 1.2.19: where it would lie, kept or not (a chapter found only in Drive is matched by it).
            .put("file", "downloads/$file")
            // 1.2.19: Drive holds it too (under „Handy und Drive“ a chapter lies in both places).
            .put("drive", entry?.drive == true)
            .put("where", when {
                entry == null -> JSONObject.NULL
                entry.phone -> "phone"
                else -> "drive"
            })
    }

    private fun QuellenDownloads.Job.toJson() = JSONObject()
        .put("id", id)
        .put("source", sourceId.toString())
        .put("title", mangaTitle)
        .put("chapter", chapter.name)
        .put("url", chapter.url)
        .put("state", state)
        .put("page", page)
        .put("pages", pages)
        .put("error", error ?: JSONObject.NULL)
        .put("detail", detail ?: JSONObject.NULL)
        .put("where", where ?: JSONObject.NULL)
}
