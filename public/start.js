/*
 * A file and not a line in the page: the page may only run scripts from its own files (Content-Security-Policy, 1.3.13).
 */
/*
 * Theme, applied before the first paint. Reading the stored choice here
 * rather than in React avoids a flash of the wrong theme on every load.
 * "system" writes nothing and lets the media query in theme.css decide.
 */
(function () {
  try {
    var choice = localStorage.getItem('sondra:theme')
    if (choice === 'light' || choice === 'dark') {
      document.documentElement.setAttribute('data-theme', choice)
    }
    var dark =
      choice === 'dark' ||
      (choice !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches)
    var bar = document.querySelector('meta[name="theme-color"]')
    if (bar) bar.setAttribute('content', dark ? '#0a110d' : '#f2eee4')
  } catch (error) {
    /* private window, blocked storage — the media query still applies */
  }
})()
