const params = new URLSearchParams(location.search)
if (['film', 'real', 't', 'view'].some((k) => params.has(k))) {
  document.getElementById('boot')!.remove()
  document.title = 'Madrid, April 2017 - 92nd Minute'
  await import('./main')
} else {
  const loading = document.getElementById('boot')!
  const label = loading.querySelector('small')!
  // Only advance the loading screen on completed downloads, including cached assets.
  const resources = new Set<string>()
  const progress =
    typeof PerformanceObserver === 'undefined'
      ? null
      : new PerformanceObserver((list) => {
          for (const item of list.getEntries()) {
            if (item.name.includes('/players/')) resources.add(item.name)
          }
          if (!resources.size) return
          label.textContent = resources.size >= 22 ? 'Opening the gates' : 'Getting the players ready'
          loading.style.setProperty('--loaded', Math.min(94, 12 + resources.size * 3.5) + '%')
        })
  progress?.observe({ entryTypes: ['resource'] })
  try {
    loading.style.setProperty('--loaded', '24%')
    if (params.has('break')) await import('./attackGame')
    else if (params.has('kick')) await import('./game')
    else await import('./matchGame')
    label.textContent = 'Ready'
    loading.style.setProperty('--loaded', '100%')
    loading.classList.add('ready')
    setTimeout(() => loading.remove(), 320)
  } catch (error) {
    loading.innerHTML =
      '<p>The game could not load. Check your connection, and that this browser has WebGL switched on.</p><button>Try again</button>'
    loading.querySelector('button')!.onclick = () => location.reload()
    throw error
  } finally {
    progress?.disconnect()
  }
}
// The offline Android app has one WebView. Keep attribution readable
// without navigating away from a paused game or losing the current fixture.
if (location.hostname === 'tauri.localhost') {
  const host = window as Window & { minuteBack?: () => boolean }
  const gameBack = host.minuteBack
  const credits = document.createElement('dialog')
  credits.id = 'offlineCredits'
  credits.innerHTML = '<strong>Credits</strong><pre></pre><button>Close</button>'
  const body = credits.querySelector('pre')!
  credits.querySelector('button')!.onclick = () => credits.close()
  document.body.append(credits)
  host.minuteBack = () => {
    if (credits.open) {
      credits.close()
      return true
    }
    if (document.getElementById('graphicsRecovery')) return true
    return gameBack?.() ?? false
  }
  document.addEventListener('click', async event => {
    const link = event.target instanceof Element && event.target.closest('a[target="_blank"]')
    if (!(link instanceof HTMLAnchorElement)) return
    event.preventDefault()
    credits.showModal()
    body.textContent = 'Match data provided by StatsBomb\n' + link.href
    if (link.origin === location.origin) {
      body.textContent = 'Loading credits…'
      try {
        const response = await fetch(link.href)
        if (!response.ok) throw new Error()
        body.textContent = await response.text()
      } catch {
        body.textContent = link.innerText
      }
    }
    body.scrollTop = 0
  })
}
export {}
