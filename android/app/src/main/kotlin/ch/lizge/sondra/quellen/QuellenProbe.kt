package ch.lizge.sondra.quellen

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import eu.kanade.tachiyomi.source.CatalogueSource
import eu.kanade.tachiyomi.source.online.HttpSource
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout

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

    private fun say(text: String) = Log.i("SondraApp", "Quellen-Probe: $text")

    private suspend fun probe(address: String, pkg: String) {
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
            val chapter = update.chapters.lastOrNull() ?: return
            val http = source as? HttpSource ?: return
            QuellenDownloads.enqueue(http, manga.url, manga.title, manga.thumbnail_url, listOf(chapter))
            withTimeout(180_000) {
                while (true) {
                    val job = QuellenDownloads.jobs().last()
                    if (job.state == "done") {
                        removedCheck()
                        say("Kapitel gespeichert: ${job.where} (${job.pages} Seiten)")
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

    private companion object {
        /** What the runtime throws when a class or member the extension was built against is missing. */
        val LINKAGE = Regex("NoSuchMethodError|NoClassDefFoundError|NoSuchFieldError|AbstractMethodError|IncompatibleClassChangeError|ClassNotFoundException")
    }
}
