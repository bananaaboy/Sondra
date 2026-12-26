/*
 * A file and not a line in the page: the page may only run scripts from its own files (Content-Security-Policy, 1.3.13).
 */
/*
 * The service worker does two jobs: it adds the cross-origin isolation
 * headers on hosts that cannot set them (unlocking SharedArrayBuffer and
 * the multi-threaded FFmpeg core), and it caches the app for offline use.
 *
 * It is registered either way. Hosts that already send the headers still
 * want the offline cache; only the one-time reload that hands control to
 * a fresh worker is skipped when isolation is already in place.
 */
(function () {
  if (!window.isSecureContext || !('serviceWorker' in navigator)) return
  var alreadyIsolated = window.crossOriginIsolated === true

  /* Hand the worker the hashed bundles this page actually used, so a
     single visit is enough to make the app work offline afterwards. The
     worker cannot know these names on its own. */
  function reportResources(worker) {
    if (!worker) return
    function send() {
      var urls = performance
        .getEntriesByType('resource')
        .map(function (entry) { return entry.name })
        .filter(function (url) { return url.indexOf(location.origin) === 0 })
      urls.push(location.href.split('#')[0])
      worker.postMessage({ type: 'precache', urls: urls })
    }
    /* Registration usually resolves after `load` has already fired, so
       waiting for that event alone would never run. The delay lets fonts
       and other late requests show up in the resource timeline first. */
    var run = function () { setTimeout(send, 1200) }
    if (document.readyState === 'complete') run()
    else window.addEventListener('load', run)
  }

  function whenActive(registration, handler) {
    var worker = registration.installing || registration.waiting || registration.active
    if (!worker) return
    if (worker.state === 'activated') handler(worker)
    else {
      worker.addEventListener('statechange', function () {
        if (worker.state === 'activated') handler(worker)
      })
    }
  }

  /* Any other worker on this address is not Sondra's: before 1.3.13 a foreign script could be served from here
     (`/api/stream`), and a worker outlives the visit that brought it. */
  navigator.serviceWorker.getRegistrations().then(
    function (all) {
      all.forEach(function (registration) {
        var worker = registration.active || registration.waiting || registration.installing
        if (worker && !/\/coi-serviceworker\.js$/.test(worker.scriptURL.split('?')[0])) registration.unregister()
      })
    },
    function () {},
  )

  navigator.serviceWorker.register('./coi-serviceworker.js', { scope: './' }).then(
    function (registration) {
      if (!registration) return
      registration.update().catch(function () {})
      /* Without isolation the worker only takes effect from the next load
         onwards, so reload once to get it. */
      if (!alreadyIsolated && registration.active && !navigator.serviceWorker.controller) {
        window.location.reload()
        return
      }
      whenActive(registration, reportResources)
    },
    function (error) {
      console.warn('[sondra] Service Worker nicht verfügbar:', error)
    },
  )
})()
