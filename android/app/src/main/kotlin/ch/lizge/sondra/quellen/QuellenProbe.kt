package ch.lizge.sondra.quellen

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Log
import eu.kanade.tachiyomi.source.CatalogueSource
import eu.kanade.tachiyomi.source.model.SChapter
import eu.kanade.tachiyomi.source.model.SManga
import eu.kanade.tachiyomi.source.online.HttpSource
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * A check on a real Android, for android/launch-check.sh: adds a store, installs
 * one extension from it, lists its popular titles, reads one title's chapters
 * and downloads a chapter into Download/Sondra/Lesen — the whole way a person
 * goes, under the release build's R8.
 *
 * Only the shell or the system can send it (the receiver asks for
 * android.permission.DUMP, which no app gets):
 *   adb shell am broadcast -n ch.lizge.sondra/.quellen.QuellenProbe --es store <address> --es pkg <package>
 *
 * Lines start with „SondraApp: Quellen-Probe:“. A class or method the
 * extension misses (LinkageError) is „FEHLER“; a site that does not answer is
 * „Netz“ — the second says nothing about Sondra.
 */
class QuellenProbe : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val store = intent.getStringExtra("store") ?: return
        val pkg = intent.getStringExtra("pkg") ?: return
        Quellen.init(context)
        val pending = goAsync()
        Quellen.scope.launch {
            try {
                probe(store, pkg)
            } finally {
                pending.finish()
            }
        }
    }

    private fun say(text: String) {
        Log.i("SondraApp", "Quellen-Probe: $text")
    }

    private suspend fun probe(address: String, pkg: String) {
        listCheck()
        try {
            Quellen.awaitReady()
            val (store, list) = Quellen.inspect(address)
            say("Store ${store.name}, ${list.size} Erweiterungen, Schlüssel ${store.signingKey.take(12)}…")
            Quellen.addStore(address, store.signingKey)
            val ext = Quellen.install(store.indexUrl, pkg)
            say("geladen ${ext.pkg} ${ext.versionName}, ${ext.sources.size} Quellen")
        } catch (e: Throwable) {
            say("FEHLER beim Installieren: ${e.rootMessage}")
            return
        }
        val source = Quellen.installed().first { it.pkg == pkg }.sources
            .filterIsInstance<CatalogueSource>()
            .firstOrNull { it.lang == "en" } ?: Quellen.installed().first { it.pkg == pkg }.sources.filterIsInstance<CatalogueSource>().first()
        try {
            val popular = withTimeout(60_000) { source.getPopularManga(1) }
            say("Beliebt: ${popular.mangas.size} Titel bei ${source.name}")
            val manga = popular.mangas.firstOrNull() ?: return
            val update = withTimeout(90_000) { source.getMangaUpdate(manga, emptyList(), fetchDetails = true, fetchChapters = true) }
            say("„${manga.title}“: ${update.chapters.size} Kapitel")
            // 1.2.20: the title's web address, as a person would paste it — found over the path or the search?
            // Only said, never a failure: a site that changes its addresses says nothing about Sondra.
            (source as? HttpSource)?.let { http ->
                val address = runCatching { http.getMangaUrl(manga) }.getOrNull()
                if (address != null) {
                    val line = try {
                        val found = QuellenBridge.openUrl(address, listOf(source.lang))
                        "Adresse $address → „${found.optJSONObject("manga")?.optString("title")}“ über ${found.optString("how")}, ${found.optJSONArray("chapters")?.length() ?: 0} Kapitel"
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Throwable) {
                        "Adresse $address nicht geöffnet (${e.rootMessage})"
                    }
                    say(line)
                }
            }
            val chapter = update.chapters.lastOrNull() ?: return
            val http = source as? HttpSource ?: return
            QuellenDownloads.enqueue(http, manga.url, manga.title, manga.thumbnail_url, listOf(chapter))
            var saved = false
            withTimeout(180_000) {
                while (true) {
                    val job = QuellenDownloads.jobs().last()
                    if (job.state == "done") {
                        removedCheck()
                        say("Kapitel gespeichert: ${job.where} (${job.pages} Seiten)")
                        saved = true
                        break
                    }
                    if (job.state == "failed") {
                        val error = job.error.orEmpty()
                        say(if (LINKAGE.containsMatchIn(error)) "FEHLER im Kapitel: $error" else "Netz: Kapitel nicht geladen ($error)")
                        break
                    }
                    delay(1000)
                }
            }
            // Its own time, not what the first chapter left of its 180 s: a check that ran out there logged „Netz“
            // and the run stayed green without the direct path having been tried.
            if (saved) directCheck(http, manga, update.chapters)
        } catch (e: Throwable) {
            val linkage = generateSequence(e) { it.cause }.any { it is LinkageError }
            say(if (linkage) "FEHLER in der Quelle: ${e.rootMessage}" else "Netz: ${e.rootMessage}")
        }
    }

    /**
     * Under „Nur Drive“ (the default on a fresh phone), as if the page had sent the chapter to Drive: the phone copy
     * has to be gone afterwards — `delete` answering 0 rows used to count as gone (5.12.2026).
     */
    private fun removedCheck() {
        if (QuellenSettings.get().place != "drive") {
            say("Nur Drive: nicht geprüft (Ablage ${QuellenSettings.get().place})")
            return
        }
        val entry = MihonFolder.kept().lastOrNull { it.phone && it.path.endsWith(".cbz") }
        if (entry == null) {
            say("Entfernen gescheitert: kein Kapitel auf der Liste")
            return
        }
        val removed = runCatching { MihonFolder.inDrive(entry.path, entry.size) }.getOrDefault(false)
        val stillThere = runCatching { Quellen.app.contentResolver.openFileDescriptor(android.net.Uri.parse(entry.uri), "r")?.use { true } ?: false }.getOrDefault(false)
        say(if (removed && !stillThere) "Nur Drive: vom Handy entfernt" else "Entfernen gescheitert (entfernt=$removed, noch da=$stillThere)")
    }

    /**
     * 1.2.18: a chapter asked for with `direct` under „Nur Drive“ goes straight to Drive — here a stand-in that
     * answers in Google's place — and nothing of it may appear in Download/Sondra/Lesen (asked of MediaStore, not
     * only of the list) or stay in the app's cache.
     */
    private suspend fun directCheck(source: HttpSource, manga: SManga, chapters: List<SChapter>) {
        if (QuellenSettings.get().place != "drive") {
            say("Direkt nach Drive: nicht geprüft (Ablage ${QuellenSettings.get().place})")
            return
        }
        val chapter = chapters.getOrNull(chapters.size - 2)
        if (chapter == null) {
            say("Direkt nach Drive: nicht geprüft (nur ein Kapitel)")
            return
        }
        val fake = FakeDrive()
        DriveDirect.stand = fake
        DriveDirect.offer("probe", System.currentTimeMillis() + 3_600_000, FakeDrive.ROOT, true)
        try {
            QuellenDownloads.enqueue(source, manga.url, manga.title, manga.thumbnail_url, listOf(chapter), direct = true)
            val job = QuellenDownloads.jobs().last()
            withTimeout(180_000) {
                while (job.state == "queued" || job.state == "running") delay(1000)
            }
            if (job.state != "done") {
                say(if (job.error == "network") "Netz: Kapitel nicht geladen (${job.detail})" else "Direkt nach Drive gescheitert (${job.error}: ${job.detail})")
                return
            }
            val dir = "${QuellenDownloads.sourceDirName(source)}/${QuellenDownloads.buildValidFilename(manga.title)}"
            val name = QuellenDownloads.chapterFileName(chapter) + ".cbz"
            val entry = MihonFolder.kept().find { it.path == "downloads/$dir/$name" }
            val sent = fake.sizeOf(name, listOf(QuellenDownloads.sourceDirName(source), QuellenDownloads.buildValidFilename(manga.title)))
            val onPhone = onPhone(dir, name)
            val cacheLeft = File(Quellen.app.cacheDir, "quellen-drive").listFiles()?.size ?: 0
            val fine = entry != null && !entry.phone && entry.drive && sent != null && sent == entry.size && !onPhone && cacheLeft == 0
            say(
                if (fine) "Direkt nach Drive: $sent Bytes in Drive, nichts auf dem Handy"
                else "Direkt nach Drive gescheitert (Liste=${entry?.let { "phone=${it.phone} drive=${it.drive} ${it.size}" }}, Drive=$sent, auf dem Handy=$onPhone, Cache=$cacheLeft)",
            )
        } finally {
            DriveDirect.stand = null
            DriveDirect.reset()
        }
    }

    /**
     * 1.2.19, without the network: the list against what really lies in Download/Sondra/Lesen. A file there the list
     * does not know is taken in (`verify`); deleted, it is gone from MediaStore too; a file removed by hand leaves
     * the list; what the page reports of Drive is taken in, and taken out again.
     */
    private fun listCheck() {
        if (Build.VERSION.SDK_INT < 29) {
            say("Liste: nicht geprüft (vor Android 10)")
            return
        }
        val dir = "Sondra-Probe/Titel"
        val name = "Kapitel 9.cbz"
        val path = "downloads/$dir/$name"
        val prefix = "downloads/Sondra-Probe/"
        val resolver = Quellen.app.contentResolver
        fun write(): android.net.Uri? {
            val values = android.content.ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                put(MediaStore.MediaColumns.MIME_TYPE, "application/vnd.comicbook+zip")
                put(MediaStore.MediaColumns.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/Sondra/Lesen/downloads/$dir/")
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: return null
            resolver.openOutputStream(uri)?.use { it.write(ByteArray(1024) { 7 }) }
            resolver.update(uri, android.content.ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
            return uri
        }
        try {
            write() ?: return say("Liste gescheitert (nicht geschrieben)")
            val (_, added) = MihonFolder.verify(prefix)
            val taken = MihonFolder.kept().find { it.path == path }
            if (added != 1 || taken == null || !taken.phone) return say("Liste gescheitert (nicht aufgenommen: added=$added)")
            val (deleted, failed) = MihonFolder.delete(listOf(path), phone = true, drive = false)
            if (deleted != 1 || failed.isNotEmpty() || onPhone(dir, name) || MihonFolder.kept().any { it.path == path }) {
                return say("Liste gescheitert (Löschen: $deleted, $failed, auf dem Handy=${onPhone(dir, name)})")
            }
            val again = write() ?: return say("Liste gescheitert (nicht geschrieben)")
            MihonFolder.verify(prefix)
            resolver.delete(again, null, null)
            val (fixed, _) = MihonFolder.verify(prefix)
            if (fixed != 1 || MihonFolder.kept().any { it.path == path }) return say("Liste gescheitert (von Hand gelöscht, aber noch auf der Liste: fixed=$fixed)")
            val inDrive = MihonFolder.driveState(prefix, mapOf(path to 1024L), System.currentTimeMillis())
            val driveOnly = MihonFolder.kept().find { it.path == path }
            val outOfDrive = MihonFolder.driveState(prefix, emptyMap(), System.currentTimeMillis() + 1)
            if (inDrive != 1 || driveOnly == null || driveOnly.phone || !driveOnly.drive || outOfDrive != 1 || MihonFolder.kept().any { it.path == path }) {
                return say("Liste gescheitert (Drive: $inDrive/$outOfDrive)")
            }
            say("Liste: aufgenommen, gelöscht, von Hand Gelöschtes berichtigt, Drive übernommen")
        } catch (e: Throwable) {
            say("Liste gescheitert (${e.rootMessage})")
        } finally {
            runCatching { MihonFolder.delete(listOf(path), phone = true, drive = true) }
        }
    }

    /** Whether Download/Sondra/Lesen holds the file — asked of MediaStore (Android 10+) or the file system. */
    private fun onPhone(dir: String, name: String): Boolean {
        if (Build.VERSION.SDK_INT >= 29) {
            return Quellen.app.contentResolver.query(
                MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                arrayOf(MediaStore.MediaColumns._ID),
                "${MediaStore.MediaColumns.RELATIVE_PATH} = ? AND ${MediaStore.MediaColumns.DISPLAY_NAME} = ?",
                arrayOf("${Environment.DIRECTORY_DOWNLOADS}/Sondra/Lesen/downloads/$dir/", name),
                null,
            )?.use { it.count > 0 } ?: false
        }
        @Suppress("DEPRECATION")
        return File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "Sondra/Lesen/downloads/$dir/$name").exists()
    }

    /** Google Drive as far as [DriveDirect] uses it: folders by name and parent, a resumable upload in pieces. */
    private class FakeDrive : Interceptor {
        private class Item(val id: String, val name: String, val parent: String, val folder: Boolean, var size: Long = 0)
        private class Session(val name: String, val parent: String, val total: Long, val bytes: java.io.ByteArrayOutputStream = java.io.ByteArrayOutputStream())

        private val items = mutableListOf<Item>()
        private val sessions = HashMap<String, Session>()
        private var next = 0

        @Synchronized
        fun sizeOf(name: String, path: List<String>): Long? {
            var parent = ROOT
            for (part in path) parent = items.find { it.folder && it.name == part && it.parent == parent }?.id ?: return null
            return items.find { !it.folder && it.name == name && it.parent == parent }?.size
        }

        @Synchronized
        override fun intercept(chain: Interceptor.Chain): Response {
            val request = chain.request()
            val url = request.url
            val path = url.encodedPath
            val session = url.queryParameter("upload_id")
            if (session == null && request.header("Authorization") != "Bearer probe") return answer(request, 401, "{}")
            return when {
                request.method == "GET" && path == "/drive/v3/files" -> {
                    val q = url.queryParameter("q").orEmpty()
                    val name = Regex("""name = '((?:[^'\\]|\\.)*)'""").find(q)?.groupValues?.get(1)?.replace("""\'""", "'")?.replace("""\\""", """\""")
                    val parent = Regex("'([^']+)' in parents").find(q)?.groupValues?.get(1)
                    val folderOnly = q.contains("mimeType = '$FOLDER'")
                    val found = items.filter { it.name == name && it.parent == parent && (!folderOnly || it.folder) }
                    answer(request, 200, JSONObject().put("files", JSONArray(found.map { JSONObject().put("id", it.id).put("name", it.name).put("size", it.size.toString()) })).toString())
                }
                request.method == "POST" && path == "/drive/v3/files" -> {
                    val meta = JSONObject(text(request))
                    val item = Item("f${++next}", meta.getString("name"), meta.getJSONArray("parents").getString(0), meta.optString("mimeType") == FOLDER)
                    items += item
                    answer(request, 200, JSONObject().put("id", item.id).toString())
                }
                request.method == "POST" && path == "/upload/drive/v3/files" -> {
                    val meta = JSONObject(text(request))
                    val id = "s${++next}"
                    sessions[id] = Session(meta.getString("name"), meta.getJSONArray("parents").getString(0), request.header("X-Upload-Content-Length")!!.toLong())
                    answer(request, 200, "{}", "Location" to "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=$id")
                }
                request.method == "PUT" && session != null -> {
                    val open = sessions[session] ?: return answer(request, 404, "{}")
                    val body = okio.Buffer().also { request.body?.writeTo(it) }.readByteArray()
                    open.bytes.write(body)
                    val have = open.bytes.size().toLong()
                    if (have < open.total) return answer(request, 308, "", "Range" to "bytes=0-${have - 1}")
                    val item = Item("f${++next}", open.name, open.parent, false, have)
                    items += item
                    sessions.remove(session)
                    answer(request, 200, JSONObject().put("id", item.id).put("name", item.name).put("size", have.toString()).toString())
                }
                else -> answer(request, 400, "{}")
            }
        }

        private fun text(request: okhttp3.Request) = okio.Buffer().also { request.body?.writeTo(it) }.readUtf8()

        private fun answer(request: okhttp3.Request, code: Int, body: String, vararg headers: Pair<String, String>): Response =
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(code).message("probe")
                .body(body.toResponseBody("application/json".toMediaType()))
                .apply { headers.forEach { (k, v) -> header(k, v) } }
                .build()

        companion object {
            const val ROOT = "probe-root"
            const val FOLDER = "application/vnd.google-apps.folder"
        }
    }

    private companion object {
        /** What the runtime throws when a class or member the extension was built against is missing. */
        val LINKAGE = Regex("NoSuchMethodError|NoClassDefFoundError|NoSuchFieldError|AbstractMethodError|IncompatibleClassChangeError|ClassNotFoundException")
    }
}
