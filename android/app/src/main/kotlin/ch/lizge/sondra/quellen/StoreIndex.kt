package ch.lizge.sondra.quellen

import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.decodeFromByteArray
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNames
import kotlinx.serialization.protobuf.ProtoBuf
import kotlinx.serialization.protobuf.ProtoNumber
import java.io.ByteArrayInputStream
import java.util.zip.GZIPInputStream

/*
 * The index of an extension store, read the way Mihon reads it: protobuf
 * (`index.pb`, usually gzipped), JSON of the same shape, or the older
 * `repo.json` that points to it (`index_v2`) or comes with `index.min.json`.
 *
 * The three Network* classes are from Mihon (https://github.com/mihonapp/mihon),
 * Apache License 2.0 (mihon.data.extension.model). Pure functions over bytes:
 * fetching is the caller's, so this runs on the JVM in a test as well.
 */

@Serializable
data class NetworkExtensionStore(
    @ProtoNumber(1) val name: String,
    @ProtoNumber(2) val badgeLabel: String,
    @ProtoNumber(3) val signingKey: String,
    @ProtoNumber(4) val contact: Contact,
    @ProtoNumber(5) val iconUrl: String? = null,
    @ProtoNumber(101) val extensionList: ExtensionList? = null,
    @ProtoNumber(102) val extensionListUrl: String? = null,
) {
    @Serializable
    data class Contact(
        @ProtoNumber(1) val website: String,
        @ProtoNumber(2) val discord: String? = null,
    )

    @Serializable
    data class ExtensionList(@ProtoNumber(1) val extensions: List<Extension> = emptyList())

    @Serializable
    data class Extension(
        @ProtoNumber(1) val name: String,
        @ProtoNumber(2) val packageName: String,
        @ProtoNumber(3) val resources: Resources,
        @ProtoNumber(4) val extensionLib: String,
        @ProtoNumber(5) val versionCode: Long,
        @ProtoNumber(6) val versionName: String,
        @ProtoNumber(7) val contentWarning: ContentWarning = ContentWarning.UNSPECIFIED,
        @ProtoNumber(8) val sources: List<Source> = emptyList(),
    )

    @Serializable
    data class Resources(
        @ProtoNumber(1) val apkUrl: String,
        @ProtoNumber(2) val iconUrl: String = "",
    )

    @Serializable
    data class Source(
        @ProtoNumber(1) val id: Long,
        @ProtoNumber(2) val name: String,
        @ProtoNumber(3) val language: String,
        @ProtoNumber(4) val homeUrl: String = "",
        @ProtoNumber(5) val mirrorUrls: List<String> = emptyList(),
        @ProtoNumber(7) val message: String? = null,
    )

    @OptIn(ExperimentalSerializationApi::class)
    @Suppress("unused")
    enum class ContentWarning {
        @ProtoNumber(0) @JsonNames("CONTENT_WARNING_UNSPECIFIED") UNSPECIFIED,
        @ProtoNumber(1) @JsonNames("CONTENT_WARNING_SAFE") SAFE,
        @ProtoNumber(2) @JsonNames("CONTENT_WARNING_MIXED") MIXED,
        @ProtoNumber(3) @JsonNames("CONTENT_WARNING_NSFW") NSFW,
    }
}

@Serializable
data class NetworkLegacyExtensionRepo(
    @SerialName("index_v2") val indexV2: String? = null,
    val meta: Meta,
) {
    @Serializable
    data class Meta(
        val name: String,
        val shortName: String? = null,
        val website: String = "",
        val signingKeyFingerprint: String,
    )
}

@Serializable
data class NetworkLegacyExtension(
    val name: String,
    val pkg: String,
    val apk: String,
    val lang: String,
    val code: Long,
    val version: String,
    val nsfw: Int = 0,
    val sources: List<Source>? = null,
) {
    @Serializable
    data class Source(val id: Long, val lang: String, val name: String, val baseUrl: String = "")
}

/** A store as Sondra keeps it: its address and the key every extension from it must be signed with. */
@Serializable
data class Store(
    val indexUrl: String,
    val name: String,
    val badge: String,
    /** SHA-256 of the signing certificate, lowercase hex — fixed when the store was added. */
    val signingKey: String,
    val website: String = "",
    /** `repo.json` with `index.min.json` next to it (no `index_v2`). */
    val legacy: Boolean = false,
    val extensionListUrl: String? = null,
)

@Serializable
data class AvailableSource(val id: Long, val name: String, val lang: String, val baseUrl: String = "")

/** An extension a store offers. */
@Serializable
data class Available(
    val name: String,
    val pkg: String,
    val apkUrl: String,
    val iconUrl: String,
    val lib: Double,
    val versionCode: Long,
    val versionName: String,
    val lang: String,
    /** Mixed or adult content, as the store says. */
    val nsfw: Boolean,
    val sources: List<AvailableSource>,
)

/** What reading an address gave. */
sealed interface StoreRead {
    /** A `repo.json` pointing on (`index_v2`): read that address next. */
    data class Points(val to: String) : StoreRead

    /** The store; `list` when its index carries the extensions itself. */
    data class Found(val store: Store, val list: List<Available>?) : StoreRead
}

class StoreProblem(message: String) : Exception(message)

@OptIn(ExperimentalSerializationApi::class)
object StoreIndex {
    val json = Json {
        ignoreUnknownKeys = true
        explicitNulls = false
    }

    fun gunzipIfNeeded(bytes: ByteArray): ByteArray {
        if (bytes.size < 2 || bytes[0] != 0x1f.toByte() || bytes[1] != 0x8b.toByte()) return bytes
        return GZIPInputStream(ByteArrayInputStream(bytes)).use { it.readBytes() }
    }

    /** Only https: an index or an APK over plain http could be swapped on the way. */
    fun requireHttps(url: String): String {
        val trimmed = url.trim()
        if (!trimmed.startsWith("https://", ignoreCase = true)) throw StoreProblem("not-https")
        return trimmed
    }

    /**
     * What the bytes at `url` are. `fetchRepoJson` is asked only for an old
     * `index.min.json` address, which needs the `repo.json` beside it.
     */
    fun readStore(raw: ByteArray, url: String, fetchRepoJson: (String) -> ByteArray): StoreRead {
        val bytes = gunzipIfNeeded(raw)
        if (bytes.isEmpty()) throw StoreProblem("empty")
        return when (bytes.firstNonSpace()) {
            '['.code.toByte() -> {
                if (!url.endsWith("/index.min.json")) throw StoreProblem("legacy-address")
                val repoUrl = url.removeSuffix("/index.min.json") + "/repo.json"
                val repo = json.decodeFromString<NetworkLegacyExtensionRepo>(fetchRepoJson(repoUrl).decodeToString())
                repo.indexV2?.let { StoreRead.Points(requireHttps(it)) }
                    ?: StoreRead.Found(legacyStore(repo, repoUrl), readLegacyList(bytes, url.removeSuffix("/index.min.json")))
            }
            '{'.code.toByte() -> {
                val text = bytes.decodeToString()
                val repo = runCatching { json.decodeFromString<NetworkLegacyExtensionRepo>(text) }.getOrNull()
                if (repo != null) {
                    repo.indexV2?.let { StoreRead.Points(requireHttps(it)) }
                        ?: StoreRead.Found(legacyStore(repo, url), null)
                } else {
                    found(json.decodeFromString<NetworkExtensionStore>(text), url)
                }
            }
            else -> found(ProtoBuf.decodeFromByteArray<NetworkExtensionStore>(bytes), url)
        }
    }

    /** The list behind `extensionListUrl` (protobuf or JSON). */
    fun readList(raw: ByteArray): List<Available> {
        val bytes = gunzipIfNeeded(raw)
        val list = if (bytes.firstNonSpace() == '{'.code.toByte()) {
            json.decodeFromString<NetworkExtensionStore.ExtensionList>(bytes.decodeToString())
        } else {
            ProtoBuf.decodeFromByteArray<NetworkExtensionStore.ExtensionList>(bytes)
        }
        return list.extensions.map { it.toAvailable() }
    }

    /** `index.min.json` of an old store: addresses are relative to it. */
    fun readLegacyList(raw: ByteArray, base: String): List<Available> =
        json.decodeFromString<List<NetworkLegacyExtension>>(gunzipIfNeeded(raw).decodeToString()).map { ext ->
            Available(
                name = ext.name.substringAfter("Tachiyomi: "),
                pkg = ext.pkg,
                apkUrl = "$base/apk/${ext.apk}",
                iconUrl = "$base/icon/${ext.pkg}.png",
                lib = ext.version.substringBeforeLast('.').toDoubleOrNull() ?: 0.0,
                versionCode = ext.code,
                versionName = ext.version,
                lang = ext.lang,
                nsfw = ext.nsfw == 1,
                sources = ext.sources.orEmpty().map { AvailableSource(it.id, it.name, it.lang, it.baseUrl) }
                    .ifEmpty { listOf(AvailableSource(0, ext.name, ext.lang)) },
            )
        }

    private fun found(network: NetworkExtensionStore, url: String): StoreRead.Found {
        if (network.signingKey.isBlank()) throw StoreProblem("no-key")
        val store = Store(
            indexUrl = url,
            name = network.name,
            badge = network.badgeLabel.ifBlank { network.name },
            signingKey = network.signingKey.lowercase(),
            website = network.contact.website,
            legacy = false,
            extensionListUrl = network.extensionListUrl?.let(::requireHttps),
        )
        return StoreRead.Found(store, network.extensionList?.extensions?.map { it.toAvailable() })
    }

    private fun legacyStore(repo: NetworkLegacyExtensionRepo, url: String): Store {
        if (repo.meta.signingKeyFingerprint.isBlank()) throw StoreProblem("no-key")
        return Store(
            indexUrl = url,
            name = repo.meta.name,
            badge = repo.meta.shortName ?: repo.meta.name,
            signingKey = repo.meta.signingKeyFingerprint.lowercase(),
            website = repo.meta.website,
            legacy = true,
        )
    }

    private fun NetworkExtensionStore.Extension.toAvailable(): Available {
        val langs = sources.map { it.language }.toSet()
        return Available(
            name = name,
            pkg = packageName,
            apkUrl = resources.apkUrl,
            iconUrl = resources.iconUrl,
            lib = extensionLib.toDoubleOrNull() ?: 0.0,
            versionCode = versionCode,
            versionName = versionName,
            lang = if (langs.size == 1) langs.first() else "all",
            nsfw = contentWarning == NetworkExtensionStore.ContentWarning.MIXED ||
                contentWarning == NetworkExtensionStore.ContentWarning.NSFW,
            sources = sources.map { AvailableSource(it.id, it.name, it.language, it.homeUrl) },
        )
    }

    private fun ByteArray.firstNonSpace(): Byte = firstOrNull { it != ' '.code.toByte() && it != '\n'.code.toByte() && it != '\r'.code.toByte() && it != '\t'.code.toByte() } ?: 0
}
