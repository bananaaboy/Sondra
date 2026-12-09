package ch.lizge.sondra.quellen

import android.app.Application
import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import eu.kanade.tachiyomi.network.GET
import eu.kanade.tachiyomi.network.JavaScriptEngine
import eu.kanade.tachiyomi.network.NetworkHelper
import eu.kanade.tachiyomi.network.awaitSuccess
import eu.kanade.tachiyomi.source.CatalogueSource
import eu.kanade.tachiyomi.source.Source
import eu.kanade.tachiyomi.source.SourceFactory
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.protobuf.ProtoBuf
import uy.kohesive.injekt.Injekt
import uy.kohesive.injekt.api.InjektScope
import uy.kohesive.injekt.api.addSingleton
import uy.kohesive.injekt.api.addSingletonFactory
import uy.kohesive.injekt.registry.default.DefaultRegistrar
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap

/**
 * „Quellen“: extensions written for Mihon, run inside Sondra on Android.
 *
 * Nothing is built in. A store (an extension repository) is added by its
 * address, and its signing key is shown and fixed then; every extension
 * installed from it must be signed with exactly that key, now and at every
 * update. A store whose index later names another key is refused, never
 * trusted again silently.
 *
 * An extension is an APK that is never installed in Android: it is kept in the
 * app's own files (`exts/<package>.ext`, read-only, as Mihon does) and its
 * classes are loaded into this process. That is the trust it asks for — the
 * same as in Mihon: an extension runs as Sondra, with Sondra's network and
 * cookies. The page says so before a store is added.
 *
 * The loading follows Mihon's ExtensionLoader (https://github.com/mihonapp/mihon,
 * Apache License 2.0): same feature flag, metadata, library versions, signature
 * digests and class loader; only private extensions, no shared ones.
 */
object Quellen {
    /** Mihon's own floor: extensions were never run below it. */
    const val MIN_SDK = 26

    private const val TAG = "SondraQuellen"
    private const val EXTENSION_FEATURE = "tachiyomi.extension"
    private const val METADATA_SOURCE_CLASS = "tachiyomi.extension.class"
    private const val METADATA_NSFW = "tachiyomi.extension.nsfw"
    private const val METADATA_NAME = "tachiyomix.name"
    private const val METADATA_EXTENSION_LIB = "tachiyomix.extensionLib"
    private const val METADATA_CONTENT_WARNING = "tachiyomix.contentWarning"
    private val SUPPORTED_LIB_VERSIONS = listOf(1.4, 1.6)
    private const val MAX_APK = 64L * 1024 * 1024
    private const val MAX_INDEX = 32L * 1024 * 1024

    @Suppress("DEPRECATION")
    private val PACKAGE_FLAGS = PackageManager.GET_CONFIGURATIONS or
        PackageManager.GET_META_DATA or
        PackageManager.GET_SIGNATURES or
        (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) PackageManager.GET_SIGNING_CERTIFICATES else 0)

    val supported: Boolean get() = Build.VERSION.SDK_INT >= MIN_SDK

    lateinit var app: Application
        private set

    val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    val network: NetworkHelper by lazy { NetworkHelper(scope, app) }

    /** An extension whose sources are loaded. */
    class Loaded(
        val pkg: String,
        val name: String,
        val versionName: String,
        val versionCode: Long,
        val lib: Double,
        val lang: String,
        val nsfw: Boolean,
        val signingKey: String,
        val sources: List<Source>,
    )

    private val loaded = ConcurrentHashMap<String, Loaded>()
    /** Package → why it is not loaded (`untrusted`, `lib`, or the error). */
    private val broken = ConcurrentHashMap<String, String>()
    private val sourcesById = ConcurrentHashMap<Long, Source>()
    private val installing = Mutex()
    private var ready: Deferred<Unit>? = null
    /** What each store offered when last read, for installing without reading it again. */
    private val catalogues = ConcurrentHashMap<String, List<Available>>()

    private val prefs by lazy { app.getSharedPreferences("quellen", Context.MODE_PRIVATE) }
    private val extDir by lazy { File(app.filesDir, "exts").apply { mkdirs() } }

    /** Once per process: the services extensions ask Injekt for, and the extensions on disk. */
    @Synchronized
    @OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)
    fun init(context: Context) {
        if (::app.isInitialized) return
        app = context.applicationContext as Application
        val json = Json {
            ignoreUnknownKeys = true
            explicitNulls = false
        }
        Injekt = InjektScope(DefaultRegistrar())
        Injekt.addSingleton<Application>(app)
        Injekt.addSingleton<Context>(app)
        Injekt.addSingleton<Json>(json)
        Injekt.addSingleton<ProtoBuf>(ProtoBuf)
        Injekt.addSingletonFactory<NetworkHelper> { network }
        Injekt.addSingletonFactory<JavaScriptEngine> { JavaScriptEngine(app) }
        if (supported) ready = scope.async { loadAll() }
    }

    suspend fun awaitReady() {
        ready?.await()
    }

    /* -- Stores ---------------------------------------------------------------------------------------- */

    fun stores(): List<Store> = prefs.getString("stores", null)
        ?.let { runCatching { StoreIndex.json.decodeFromString<List<Store>>(it) }.getOrNull() }
        .orEmpty()

    private fun saveStores(stores: List<Store>) {
        prefs.edit().putString("stores", StoreIndex.json.encodeToString(stores)).apply()
    }

    private suspend fun fetch(url: String, max: Long): ByteArray = withContext(Dispatchers.IO) {
        network.client.newCall(GET(StoreIndex.requireHttps(url))).awaitSuccess().use { response ->
            val length = response.body.contentLength()
            if (length > max) throw StoreProblem("too-large")
            val bytes = response.body.bytes()
            if (bytes.size > max) throw StoreProblem("too-large")
            bytes
        }
    }

    /**
     * Reads a store from an address without keeping it: its name, key and how
     * many extensions it offers, for the page to show before anything is trusted.
     * Accepts the index itself or the folder it lies in.
     */
    suspend fun inspect(address: String): Pair<Store, List<Available>> {
        val start = StoreIndex.requireHttps(address).trimEnd('/')
        val candidates = buildList {
            add(start)
            if (!start.endsWith(".json") && !start.endsWith(".pb")) {
                add("$start/repo.json")
                add("$start/index.min.json")
            }
        }
        var last: Exception = StoreProblem("not-a-store")
        for (candidate in candidates) {
            try {
                return read(candidate, 0)
            } catch (e: StoreProblem) {
                if (e.message == "not-https") throw e
                last = e
            } catch (e: IOException) {
                last = e
            } catch (e: IllegalArgumentException) {
                // Not an index (a web page, another format): try the next candidate.
                last = StoreProblem("not-a-store")
            }
        }
        throw last
    }

    private suspend fun read(url: String, depth: Int): Pair<Store, List<Available>> {
        if (depth > 2) throw StoreProblem("not-a-store")
        val bytes = fetch(url, MAX_INDEX)
        // An old index.min.json needs the repo.json beside it (only that address asks for it).
        val repoJson = if (url.endsWith("/index.min.json")) {
            runCatching { fetch(url.removeSuffix("/index.min.json") + "/repo.json", MAX_INDEX) }.getOrNull()
        } else {
            null
        }
        val result = StoreIndex.readStore(bytes, url) { repoJson ?: throw StoreProblem("not-a-store") }
        return when (result) {
            is StoreRead.Points -> read(result.to, depth + 1)
            is StoreRead.Found -> {
                val list = result.list ?: when {
                    result.store.extensionListUrl != null -> StoreIndex.readList(fetch(result.store.extensionListUrl, MAX_INDEX))
                    result.store.legacy -> StoreIndex.readLegacyList(
                        fetch(result.store.indexUrl.removeSuffix("/repo.json") + "/index.min.json", MAX_INDEX),
                        result.store.indexUrl.removeSuffix("/repo.json"),
                    )
                    else -> emptyList()
                }
                result.store to list
            }
        }
    }

    /** Keeps a store after the person saw its key: read again, and only if the key is still that one. */
    suspend fun addStore(address: String, confirmedKey: String): Store {
        val (store, list) = inspect(address)
        if (!store.signingKey.equals(confirmedKey.trim(), ignoreCase = true)) throw StoreProblem("key-changed")
        val others = stores().filterNot { it.indexUrl == store.indexUrl }
        saveStores(others + store)
        catalogues[store.indexUrl] = list
        return store
    }

    /** Forgets a store; its extensions go with it, unless another store has the same key. */
    fun removeStore(indexUrl: String) {
        val all = stores()
        val gone = all.find { it.indexUrl == indexUrl } ?: return
        val rest = all.filterNot { it.indexUrl == indexUrl }
        saveStores(rest)
        catalogues.remove(indexUrl)
        if (rest.none { it.signingKey == gone.signingKey }) {
            loaded.values.filter { it.signingKey == gone.signingKey }.forEach { uninstall(it.pkg) }
        }
    }

    /** What a store offers now. Refuses when its index names another key than the one fixed when it was added. */
    suspend fun catalogue(indexUrl: String): List<Available> {
        val kept = stores().find { it.indexUrl == indexUrl } ?: throw StoreProblem("no-store")
        val (now, list) = read(kept.indexUrl, 0)
        if (!now.signingKey.equals(kept.signingKey, ignoreCase = true)) throw StoreProblem("key-changed")
        catalogues[indexUrl] = list
        return list
    }

    /* -- Extensions ------------------------------------------------------------------------------------- */

    fun installed(): List<Loaded> = loaded.values.sortedBy { it.name.lowercase() }

    fun brokenOnes(): Map<String, String> = HashMap(broken)

    fun source(id: Long): Source? = sourcesById[id]

    fun catalogueSource(id: Long): CatalogueSource =
        sourcesById[id] as? CatalogueSource ?: throw StoreProblem("no-source")

    /** Downloads an extension from a kept store, checks it like Mihon does, keeps it and loads it. */
    suspend fun install(indexUrl: String, pkg: String): Loaded = installing.withLock {
        val store = stores().find { it.indexUrl == indexUrl } ?: throw StoreProblem("no-store")
        val offer = (catalogues[indexUrl] ?: catalogue(indexUrl)).find { it.pkg == pkg }
            ?: throw StoreProblem("not-offered")
        if (offer.lib !in SUPPORTED_LIB_VERSIONS) throw StoreProblem("lib")
        val staging = File(app.cacheDir, "quellen").apply { mkdirs() }
        val apk = File(staging, "$pkg.apk")
        try {
            apk.writeBytes(fetch(offer.apkUrl, MAX_APK))
            val info = archiveInfo(apk) ?: throw StoreProblem("not-apk")
            if (info.packageName != pkg) throw StoreProblem("wrong-package")
            if (!isExtension(info)) throw StoreProblem("not-extension")
            val signatures = signatures(info)
            if (signatures.isEmpty()) throw StoreProblem("unsigned")
            if (store.signingKey !in signatures) throw StoreProblem("wrong-key")

            val target = File(extDir, "$pkg.ext")
            if (target.isFile) {
                val current = archiveInfo(target)
                if (current != null) {
                    if (versionCode(info) < versionCode(current)) throw StoreProblem("downgrade")
                    if (!signatures.containsAll(signatures(current))) throw StoreProblem("wrong-key")
                }
            }
            val part = File(extDir, "$pkg.ext.part")
            part.delete()
            apk.copyTo(part, overwrite = true)
            part.setReadOnly()
            if (target.exists()) {
                target.setWritable(true)
                target.delete()
            }
            if (!part.renameTo(target)) throw IOException("rename")
            // A new version brings new classes: drop the old ones before loading.
            loaded.remove(pkg)?.sources?.forEach { sourcesById.remove(it.id) }
            broken.remove(pkg)
            loadOne(target, setOf(store.signingKey)) ?: throw StoreProblem(broken[pkg] ?: "load")
        } finally {
            apk.delete()
        }
    }

    fun uninstall(pkg: String) {
        loaded.remove(pkg)?.sources?.forEach { sourcesById.remove(it.id) }
        broken.remove(pkg)
        File(extDir, "$pkg.ext").let {
            it.setWritable(true)
            it.delete()
        }
        app.getSharedPreferences("source_$pkg", Context.MODE_PRIVATE).edit().clear().apply()
    }

    private fun loadAll() {
        val keys = stores().map { it.signingKey }.toSet()
        extDir.listFiles()?.filter { it.isFile && it.name.endsWith(".ext") }?.forEach { file ->
            try {
                loadOne(file, keys)
            } catch (e: Throwable) {
                Log.e(TAG, "Erweiterung nicht geladen: ${file.name}", e)
                broken[file.name.removeSuffix(".ext")] = e.rootMessage
            }
        }
    }

    /** Loads one kept extension if it passes every check; else records why and returns null. */
    private fun loadOne(file: File, trustedKeys: Set<String>): Loaded? {
        if (file.canWrite()) file.setReadOnly()
        val info = archiveInfo(file) ?: return null.also { broken[file.name.removeSuffix(".ext")] = "not-apk" }
        val pkg = info.packageName
        val appInfo = info.applicationInfo
        val meta = appInfo?.metaData
        if (appInfo == null || meta == null || info.versionName.isNullOrEmpty() || !isExtension(info)) {
            broken[pkg] = "malformed"
            return null
        }
        val lib = meta.getFloat(METADATA_EXTENSION_LIB).takeUnless { it == 0.0f }?.toString()?.toDouble()
            ?: info.versionName!!.substringBeforeLast('.').toDoubleOrNull()
        if (lib == null || lib !in SUPPORTED_LIB_VERSIONS) {
            broken[pkg] = "lib"
            return null
        }
        val signatures = signatures(info)
        val key = signatures.firstOrNull { it in trustedKeys }
        if (key == null) {
            broken[pkg] = "untrusted"
            return null
        }
        val classNames = meta.getString(METADATA_SOURCE_CLASS)
        if (classNames.isNullOrBlank()) {
            broken[pkg] = "malformed"
            return null
        }
        val loader = DelegateLastPathClassLoader(file.absolutePath, null, app.classLoader)
        val sources = try {
            classNames.split(";").map { it.trim() }.filter { it.isNotEmpty() }
                .map { if (it.startsWith(".")) pkg + it else it }
                .flatMap { name ->
                    when (val made = Class.forName(name, false, loader).getDeclaredConstructor().newInstance()) {
                        is Source -> listOf(made)
                        is SourceFactory -> made.createSources()
                        else -> throw IllegalStateException("Unbekannte Klasse: ${made.javaClass}")
                    }
                }
        } catch (e: Throwable) {
            Log.e(TAG, "Erweiterung nicht geladen: $pkg", e)
            broken[pkg] = e.rootMessage
            return null
        }
        val contentWarning = when {
            meta.containsKey(METADATA_CONTENT_WARNING) -> meta.getInt(METADATA_CONTENT_WARNING)
            meta.getInt(METADATA_NSFW) == 1 -> 2
            else -> 0
        }
        val langs = sources.map { it.lang }.toSet()
        val extension = Loaded(
            pkg = pkg,
            name = meta.getString(METADATA_NAME)
                ?: app.packageManager.getApplicationLabel(appInfo).toString().substringAfter("Tachiyomi: "),
            versionName = info.versionName!!,
            versionCode = versionCode(info),
            lib = lib,
            lang = when (langs.size) {
                0 -> ""
                1 -> langs.first()
                else -> "all"
            },
            nsfw = contentWarning != 0,
            signingKey = key,
            sources = sources,
        )
        loaded[pkg] = extension
        broken.remove(pkg)
        sources.forEach { sourcesById[it.id] = it }
        Log.i(TAG, "Geladen: $pkg ${info.versionName} (${sources.size} Quellen)")
        return extension
    }

    private fun archiveInfo(file: File): PackageInfo? =
        app.packageManager.getPackageArchiveInfo(file.absolutePath, PACKAGE_FLAGS)?.also {
            it.applicationInfo?.fixBasePaths(file.absolutePath)
        }

    private fun isExtension(info: PackageInfo) = info.reqFeatures.orEmpty().any { it.name == EXTENSION_FEATURE }

    @Suppress("DEPRECATION")
    private fun versionCode(info: PackageInfo): Long =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode else info.versionCode.toLong()

    /** SHA-256 of each signing certificate, lowercase hex (Mihon's ExtensionLoader.getSignatures). */
    private fun signatures(info: PackageInfo): List<String> {
        val certificates = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            val signing = info.signingInfo ?: return emptyList()
            if (signing.hasMultipleSigners()) signing.apkContentsSigners else signing.signingCertificateHistory
        } else {
            @Suppress("DEPRECATION")
            info.signatures
        }
        return certificates.orEmpty().map { sha256(it.toByteArray()) }
    }

    private fun sha256(bytes: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

    /** Android 13+ leaves sourceDir empty for an archive; resources (and the icon) need it. */
    private fun ApplicationInfo.fixBasePaths(path: String) {
        if (sourceDir == null) sourceDir = path
        if (publicSourceDir == null) publicSourceDir = path
    }
}

/** The message of the deepest cause, which says what actually went wrong. */
val Throwable.rootMessage: String
    get() {
        val root = generateSequence(this) { it.cause }.last()
        return listOfNotNull(root::class.simpleName, root.message).joinToString(": ")
    }
