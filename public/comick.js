// A file and not a line in the page: the page may only run scripts from its own files (Content-Security-Policy, 1.3.13).
// Comick's sign-in comes back here with a code in the query. Two ways on:
//  · a Sondra tab (a popup it opened) gets it over a BroadcastChannel — the popup has no opener any more —
//    and this window closes, so the code is not kept in its history;
//  · Sondra as an app, or in the phone's app, signed in at another browser (the state starts with
//    „comick.copy.“): nothing here is listening, so the code is shown to be copied over by hand.
;(function () {
  var query = new URLSearchParams(location.search)
  var answer = { state: query.get('state'), code: query.get('code'), error: query.get('error') }
  history.replaceState(null, '', location.pathname)
  var text = document.getElementById('text')
  if (!answer.state) {
    text.textContent = 'Hier ist nichts zu tun. Sie können dieses Fenster schliessen.'
    return
  }
  if (answer.error) {
    text.textContent = 'Die Anmeldung bei Comick hat nicht geklappt. Sie können dieses Fenster schliessen.'
  }
  if (answer.state.indexOf('comick.copy.') === 0 && answer.code && !answer.error) {
    text.textContent = 'Comick hat die Anmeldung bestätigt.'
    document.getElementById('copy').hidden = false
    var field = document.getElementById('code')
    field.value = answer.code
    document.getElementById('copybutton').addEventListener('click', function () {
      field.select()
      var done = function () {
        document.getElementById('copybutton').textContent = 'Kopiert'
      }
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(answer.code).then(done, function () { document.execCommand('copy'); done() })
      else {
        document.execCommand('copy')
        done()
      }
    })
    return
  }
  if (!('BroadcastChannel' in window)) {
    text.textContent = 'Hier ist nichts zu tun. Sie können dieses Fenster schliessen.'
    return
  }
  var channel = new BroadcastChannel('sondra-comick')
  channel.postMessage(answer)
  channel.close()
  if (!answer.error) text.textContent = 'Verbunden. Dieses Fenster schliesst sich — sonst können Sie es selbst schliessen.'
  setTimeout(function () {
    window.close()
  }, 300)
})()
