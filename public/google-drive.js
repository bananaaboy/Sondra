// A file and not a line in the page: the page may only run scripts from its own files (Content-Security-Policy, 1.3.13).
// Google's sign-in comes back here with the answer in the fragment.
// It goes to the Sondra tab over a BroadcastChannel — the popup has no
// opener any more, the trip through Google cut it off (COOP) — and
// leaves this window's history, so the token is not kept in it.
;(function () {
  var fragment = new URLSearchParams(location.hash.replace(/^#/, ''))
  var query = new URLSearchParams(location.search)
  var answer = {
    state: fragment.get('state') || query.get('state'),
    access_token: fragment.get('access_token'),
    code: query.get('code') || fragment.get('code'),
    expires_in: fragment.get('expires_in'),
    scope: fragment.get('scope'),
    error: fragment.get('error') || query.get('error'),
  }
  history.replaceState(null, '', location.pathname)
  var text = document.getElementById('text')
  // A sign-in the Android app opened in the browser: the answer goes
  // to that app, and only to it (the intent names its package).
  if (answer.state && answer.state.indexOf('app.') === 0) {
    var params = new URLSearchParams()
    Object.keys(answer).forEach(function (key) {
      if (answer[key]) params.set(key, answer[key])
    })
    var back =
      'intent://angemeldet?' + params.toString() + '#Intent;scheme=ch.lizge.sondra;package=ch.lizge.sondra;end'
    text.textContent = answer.error
      ? 'Die Anmeldung bei Google hat nicht geklappt.'
      : 'Angemeldet. Es geht zurück zu Sondra …'
    var link = document.createElement('a')
    link.href = back
    link.textContent = 'Zurück zu Sondra'
    link.className = 'back'
    document.body.querySelector('main').appendChild(link)
    location.replace(back)
    return
  }
  if (!answer.state || !('BroadcastChannel' in window)) {
    text.textContent = 'Hier ist nichts zu tun. Sie können dieses Fenster schliessen.'
    return
  }
  var channel = new BroadcastChannel('sondra-google-drive')
  channel.postMessage(answer)
  channel.close()
  text.textContent = answer.error
    ? 'Die Anmeldung bei Google hat nicht geklappt. Sie können dieses Fenster schliessen.'
    : 'Verbunden. Dieses Fenster schliesst sich — sonst können Sie es selbst schliessen.'
  setTimeout(function () {
    window.close()
  }, 300)
})()
