package ch.lizge.sondra.quellen

import ch.lizge.sondra.Fleeting
import android.webkit.CookieManager
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okio.BufferedSink
import okio.source
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit

/**
 * Chapters straight into „Sondra/Lesen“ in Google Drive, never into Download/Sondra/Lesen (5.12.2026, 1.2.18:
 * „Gibt es keinen Weg, es so zu machen, dass nie eine Datei auf dem Handy kommt“). Under „Nur Google Drive“ a
 * chapter the page asked for with `direct` is packed in the app's own cache, sent from there and the cache copy
 * goes; nothing appears in the phone's Downloads.
 *
 * The access is the page's: the same Drive sign-in (`drive.file`, the website's client), so the page sees what the
 * app put there. The page hands over the hour's token and the id of `Sondra/Lesen/downloads` (it knows Sondra's
 * folder; two lookups of „Sondra“ could make two). When the hour runs out the app renews it itself — the lasting
 * sign-in is the website's cookie in this WebView, and the website's own function turns it into a token — so a
 * queue goes on with the phone in a pocket and the page asleep. Without a lasting sign-in it asks the page
 * (`quellen-drive`) and waits.
 *
 * The token lives in memory only: never on disk, never in a log, never in a job's detail. Requests go to Google's
 * Drive hosts and the website's own token function, nowhere else.
 */
object DriveDirect {
    private const val SITE = "sondra.lizge.ch"
    private const val API = "https://www.googleapis.com/drive/v3"
    private const val UPLOAD = "https://www.googleapis.com/upload/drive/v3"
    private const val FOLDER_TYPE = "application/vnd.google-apps.folder"
    /** A piece of a resumable upload; Drive wants a multiple of 256 KiB. */
    private const val CHUNK = 8L * 1024 * 1024
    /** How long a chapter waits for Drive (no token, no folder) before it fails and can be tried again. */
    private const val WAIT_LIMIT = 30L * 60 * 1000

    /** For [QuellenProbe] only: answers Drive's requests in place of Google. Never set in normal use. */
    @Volatile var stand: Interceptor? = null

    private class Access(val token: String, val until: Long)

    @Volatile private var access: Access? = null
    /** `Sondra/Lesen/downloads` in Drive, as the page found it. */
    @Volatile private var root: String? = null
    /** The page said Drive is not signed in at all: a chapter does not wait for nothing. */
    @Volatile private var signedOut = false
    @Volatile private var lastRefresh = 0L
    @Volatile private var lastAsk = 0L
    /** Tells the page that a token or the folder is wanted (set by [QuellenBridge.start]). */
    var askPage: (() -> Unit)? = null

    private val folders = HashMap<String, String>()
    /** One folder lookup at a time: two chapters of one title would otherwise both make „<Titel>“. */
    private val folderLock = Mutex()

    private val plain by lazy {
        OkHttpClient.Builder()
            .connectTimeout(30, TimeUnit.SECONDS)
            .readTimeout(120, TimeUnit.SECONDS)
            .writeTimeout(120, TimeUnit.SECONDS)
            .build()
    }

    private fun client(): OkHttpClient = stand?.let { plain.newBuilder().addInterceptor(it).build() } ?: plain

    /** From the page (`drive-token`): the hour's token, when it runs out, the folder — or that Drive is signed out. */
    fun offer(token: String?, expiresAt: Long, folder: String?, linked: Boolean) {
        signedOut = !linked
        if (!linked) {
            access = null
            return
        }
        if (!token.isNullOrBlank()) access = Access(token, if (expiresAt > 0) expiresAt else System.currentTimeMillis() + 50 * 60 * 1000)
        if (!folder.isNullOrBlank() && folder != root) {
            root = folder
            synchronized(folders) { folders.clear() }
        }
    }

    /** As at start: no token, no folder (after [QuellenProbe]). */
    fun reset() {
        access = null
        root = null
        signedOut = false
        synchronized(folders) { folders.clear() }
    }

    @Volatile private var swept = false

    /**
     * Left in the cache by an app that was stopped while sending: cleared once per process, at its start, when
     * nothing can be mid-way. Not again when the page is built anew (dark mode, coming back, a rebuilt WebView) —
     * the service may be sending a chapter from there right then.
     */
    @Synchronized
    fun sweep() {
        if (swept) return
        swept = true
        runCatching { File(Quellen.app.cacheDir, "quellen-drive").deleteRecursively() }
        // The pages of a chapter that was never packed, and the readable cache „Quellen“ had until 1.3.15.
        runCatching { File(Quellen.app.cacheDir, "quellen-seiten").deleteRecursively() }
        runCatching { File(Quellen.app.cacheDir, "quellen_netz").deleteRecursively() }
    }

    fun cacheFile(name: String): File = File(Quellen.app.cacheDir, "quellen-drive").apply { mkdirs() }.let { File(it, name) }

    /** A token good for a few more minutes, renewed with the website's cookie when it is not; null when there is none. */
    private suspend fun token(): String? {
        access?.takeIf { it.until - 3 * 60 * 1000 > System.currentTimeMillis() }?.let { return it.token }
        if (System.currentTimeMillis() - lastRefresh > 30_000) {
            lastRefresh = System.currentTimeMillis()
            refresh()?.let { return it }
        }
        return null
    }

    /** The website's lasting sign-in: its cookie, sent to its own function, which answers with an hour's token. */
    private fun refresh(): String? = runCatching {
        if (stand != null) return@runCatching null
        val url = "https://$SITE/api/google-token"
        val cookie = CookieManager.getInstance().getCookie(url)
        if (cookie.isNullOrBlank()) return@runCatching null
        val request = Request.Builder()
            .url(url)
            .header("Cookie", cookie)
            .post("""{"action":"refresh"}""".toRequestBody("application/json".toMediaType()))
            .build()
        plain.newCall(request).execute().use { response ->
            if (!response.isSuccessful) return@runCatching null
            val body = JSONObject(response.body.string())
            val token = body.optString("access_token").ifBlank { return@runCatching null }
            access = Access(token, System.currentTimeMillis() + body.optLong("expires_in", 3600) * 1000)
            token
        }
    }.getOrNull()

    /**
     * Until there is a token and a folder; the page is asked now and then. Signed out on the page: fails at once
     * (`drive-signin`); waited too long: fails (`drive-wait`) and can be tried again.
     */
    suspend fun ready(onWait: (Boolean) -> Unit): Pair<String, String> {
        val start = System.currentTimeMillis()
        var waiting = false
        while (true) {
            if (signedOut) throw StoreProblem("drive-signin")
            val token = token()
            val folder = root
            if (token != null && folder != null) {
                if (waiting) onWait(false)
                return token to folder
            }
            if (System.currentTimeMillis() - lastAsk > 20_000) {
                lastAsk = System.currentTimeMillis()
                runCatching { askPage?.invoke() }
            }
            if (!waiting) {
                waiting = true
                onWait(true)
            }
            if (System.currentTimeMillis() - start > WAIT_LIMIT) throw StoreProblem("drive-wait")
            delay(3000)
        }
    }

    /**
     * [file] into `Sondra/Lesen/downloads/<dir…>/<name>`; says how many bytes Drive holds. One of the same name and
     * size there already is not sent again. A refused token is renewed once; a folder that went is found anew once.
     */
    suspend fun put(dir: List<String>, name: String, file: File, mime: String, onWait: (Boolean) -> Unit): Long {
        var renewed = false
        var refound = false
        while (true) {
            val (token, top) = ready(onWait)
            try {
                val parent = folderFor(token, top, dir)
                existing(token, parent, name)?.let { if (it == file.length()) return it }
                return upload(token, parent, name, file, mime)
            } catch (e: Unauthorized) {
                access = null
                if (renewed) throw StoreProblem("drive-signin")
                renewed = true
            } catch (e: Missing) {
                synchronized(folders) { folders.clear() }
                if (refound) throw DriveProblem("Ordner in Drive fehlt")
                refound = true
            }
        }
    }

    private suspend fun folderFor(token: String, top: String, dir: List<String>): String = folderLock.withLock {
        var parent = top
        val path = StringBuilder()
        for (part in dir) {
            path.append('/').append(part)
            val known = synchronized(folders) { folders[path.toString()] }
            parent = known ?: run {
                val found = find(token, "name = ${quote(part)} and mimeType = '$FOLDER_TYPE' and ${quote(parent)} in parents and trashed = false")
                val id = found?.optString("id")?.ifBlank { null } ?: create(token, part, parent)
                synchronized(folders) { folders[path.toString()] = id }
                id
            }
        }
        parent
    }

    private fun find(token: String, q: String): JSONObject? {
        val url = "$API/files".toHttpUrl().newBuilder()
            .addQueryParameter("q", q)
            .addQueryParameter("fields", "files(id,name,size)")
            .addQueryParameter("spaces", "drive")
            .addQueryParameter("pageSize", "10")
            .build()
        val body = call(Request.Builder().url(url).header("Authorization", "Bearer $token").get().build())
        return JSONObject(body).optJSONArray("files")?.optJSONObject(0)
    }

    private fun create(token: String, name: String, parent: String): String {
        val meta = JSONObject().put("name", name).put("mimeType", FOLDER_TYPE).put("parents", org.json.JSONArray().put(parent))
        val body = call(
            Request.Builder().url("$API/files?fields=id").header("Authorization", "Bearer $token")
                .post(meta.toString().toRequestBody("application/json; charset=UTF-8".toMediaType())).build(),
        )
        return JSONObject(body).getString("id")
    }

    private fun existing(token: String, parent: String, name: String): Long? =
        find(token, "name = ${quote(name)} and ${quote(parent)} in parents and trashed = false")
            ?.optString("size")?.toLongOrNull()

    /** A resumable upload in pieces; a dropped piece asks Drive how far it got and goes on from there. */
    private suspend fun upload(token: String, parent: String, name: String, file: File, mime: String): Long {
        val size = file.length()
        val meta = JSONObject().put("name", name).put("mimeType", mime).put("parents", org.json.JSONArray().put(parent))
        val session = client().newCall(
            Request.Builder().url("$UPLOAD/files?uploadType=resumable&fields=id,size")
                .header("Authorization", "Bearer $token")
                .header("X-Upload-Content-Type", mime)
                .header("X-Upload-Content-Length", size.toString())
                .post(meta.toString().toRequestBody("application/json; charset=UTF-8".toMediaType())).build(),
        ).execute().use { response ->
            ensure(response)
            response.header("Location") ?: throw DriveProblem("Drive nannte keine Upload-Adresse")
        }
        var offset = 0L
        var tries = 0
        while (true) {
            val end = minOf(offset + CHUNK, size)
            val answer: Pair<Int, String?>? = try {
                client().newCall(
                    Request.Builder().url(session)
                        .header("Content-Range", if (size == 0L) "bytes */0" else "bytes $offset-${end - 1}/$size")
                        .put(FilePart(file, offset, end - offset, mime)).build(),
                ).execute().use { response ->
                    when (response.code) {
                        200, 201 -> return JSONObject(response.body.string()).optString("size").toLongOrNull() ?: size
                        308 -> 308 to response.header("Range")
                        401 -> throw Unauthorized()
                        404, 410 -> throw DriveProblem("Die Upload-Sitzung ist abgelaufen")
                        else -> if (response.code >= 500 || response.code == 429) null else throw DriveProblem(reason(response))
                    }
                }
            } catch (e: IOException) {
                // Drive's own refusals go on; only a dropped connection is asked about below.
                if (e is DriveProblem || e is Unauthorized || e is Missing) throw e
                null
            }
            if (answer != null) {
                offset = nextByte(answer.second) ?: end
                tries = 0
                continue
            }
            // Dropped or a server hiccup: ask where it stands, then go on from there.
            tries++
            if (tries > 4) throw DriveProblem("Upload abgebrochen")
            delay(1500L * tries * tries)
            val status = runCatching {
                client().newCall(
                    Request.Builder().url(session).header("Content-Range", "bytes */$size")
                        .put(ByteArray(0).toRequestBody(null)).build(),
                ).execute().use { response ->
                    when (response.code) {
                        200, 201 -> return JSONObject(response.body.string()).optString("size").toLongOrNull() ?: size
                        308 -> nextByte(response.header("Range")) ?: 0L
                        else -> null
                    }
                }
            }.getOrNull()
            if (status != null) offset = status
        }
    }

    /** `bytes=0-8388607` → the next byte to send. */
    private fun nextByte(range: String?): Long? = range?.substringAfterLast('-')?.trim()?.toLongOrNull()?.plus(1)

    private fun call(request: Request): String = client().newCall(request).execute().use { response ->
        ensure(response)
        response.body.string()
    }

    private fun ensure(response: Response) {
        if (response.isSuccessful) return
        when (response.code) {
            401 -> throw Unauthorized()
            404 -> throw Missing()
            else -> throw DriveProblem(reason(response))
        }
    }

    /** Drive's own reason, without anything of the request (the token never shows). */
    private fun reason(response: Response): String {
        val text = runCatching { response.body.string() }.getOrDefault("")
        val message = runCatching { JSONObject(text).optJSONObject("error")?.optString("message") }.getOrNull()
        return "Drive HTTP ${response.code}" + if (message.isNullOrBlank()) "" else ": ${message.take(160)}"
    }

    private fun quote(value: String) = "'" + value.replace("\\", "\\\\").replace("'", "\\'") + "'"

    /** A slice of a file as a request body, read when sent (a chapter is never held whole in memory). */
    private class FilePart(private val file: File, private val from: Long, private val length: Long, mime: String) : RequestBody() {
        private val type = mime.toMediaType()
        override fun contentType() = type
        override fun contentLength() = length
        override fun writeTo(sink: BufferedSink) {
            Fleeting.`in`(file, from).use { stream -> sink.write(stream.source(), length) }
        }
    }

    private class Unauthorized : IOException("unauthorized")
    private class Missing : IOException("missing")
}

/** Drive refused or did not finish; the job says `drive` with this reason. */
class DriveProblem(message: String) : IOException(message)
