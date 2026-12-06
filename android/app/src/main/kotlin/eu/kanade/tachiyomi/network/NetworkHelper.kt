/*
 * From Mihon (https://github.com/mihonapp/mihon, core/common), Apache License 2.0.
 * Changed for Sondra: no dependency injection framework, no settings screen
 * behind it, and no DNS-over-HTTPS providers — Sondra wires no provider in.
 * The members extensions use (client, cloudflareClient, defaultUserAgentProvider)
 * keep their names and types.
 */
package eu.kanade.tachiyomi.network

import android.content.Context
import eu.kanade.tachiyomi.network.interceptor.CloudflareInterceptor
import eu.kanade.tachiyomi.network.interceptor.UncaughtExceptionInterceptor
import eu.kanade.tachiyomi.network.interceptor.UserAgentInterceptor
import eu.kanade.tachiyomi.util.system.WebViewUtil
import kotlinx.coroutines.CoroutineScope
import ch.lizge.sondra.quellen.QuellenSettings
import okhttp3.Cache
import okhttp3.ConnectionPool
import okhttp3.Dispatcher
import okhttp3.OkHttpClient
import java.io.File
import java.util.concurrent.TimeUnit
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds

class NetworkHelper(
    private val scope: CoroutineScope,
    private val context: Context,
) {

    val cookieJar = AndroidCookieJar()

    private fun clientBuilder(): OkHttpClient.Builder = OkHttpClient.Builder()
        .cookieJar(cookieJar)
        .connectTimeout(30.seconds)
        .readTimeout(30.seconds)
        .callTimeout(2.minutes)
        .cache(
            Cache(
                directory = File(context.cacheDir, "quellen_netz"),
                maxSize = 5L * 1024 * 1024, // 5 MiB
            ),
        )
        // Pages come through OkHttp's own queue (`Call.await` enqueues), which lets only five requests per host run
        // at once: with two chapters of four pages that already held pages back, and with more they came nearly one
        // by one, whatever „Seiten je Kapitel“ said (5.12.2026). Room for every chapter × every page the settings
        // allow; a source's own rate limit (an interceptor of the extension) still holds. Extensions build on
        // `client.newBuilder()`, which keeps this dispatcher and pool.
        .dispatcher(
            Dispatcher().apply {
                maxRequestsPerHost = QuellenSettings.MAX_CHAPTERS * QuellenSettings.MAX_PAGES
                maxRequests = maxRequestsPerHost + 24
            },
        )
        // Idle connections kept for reuse, not a cap on open ones: half of the most that may run is plenty.
        .connectionPool(ConnectionPool(QuellenSettings.MAX_CHAPTERS * QuellenSettings.MAX_PAGES / 2, 5, TimeUnit.MINUTES))
        .addInterceptor(UncaughtExceptionInterceptor())
        .addInterceptor(UserAgentInterceptor(::defaultUserAgentProvider))

    val client: OkHttpClient by lazy {
        clientBuilder()
            .addInterceptor(
                CloudflareInterceptor(context, cookieJar, scope, ::defaultUserAgentProvider),
            )
            .build()
    }

    /**
     * @deprecated Since extension-lib 1.5
     */
    @Deprecated("The regular client handles Cloudflare by default")
    @Suppress("UNUSED")
    val cloudflareClient: OkHttpClient get() = client

    /** As in Mihon: a current desktop Chrome, which most sources expect. */
    private val userAgent: String by lazy { WebViewUtil.getDefaultUserAgent() }

    fun defaultUserAgentProvider() = userAgent
}
