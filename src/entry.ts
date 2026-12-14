const params = new URLSearchParams(location.search)
if (['film', 'real', 't', 'view'].some((k) => params.has(k))) {
  document.getElementById('boot')!.remove()
  document.title = '92nd Minute · Madrid 2017'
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
          label.textContent = resources.size >= 22 ? 'Lighting the stadium' : 'Preparing squads'
          loading.style.setProperty('--loaded', Math.min(94, 12 + resources.size * 3.5) + '%')
        })
  progress?.observe({ entryTypes: ['resource'] })
  try {
    if (params.has('break')) await import('./attackGame')
    else if (params.has('kick')) await import('./game')
    else await import('./matchGame')
    loading.style.setProperty('--loaded', '100%')
    loading.classList.add('ready')
    setTimeout(() => loading.remove(), 320)
  } catch (error) {
    loading.innerHTML =
      '<p>Could not load the pitch. Check your connection and WebGL support.</p><button>Try again</button>'
    loading.querySelector('button')!.onclick = () => location.reload()
    throw error
  } finally {
    progress?.disconnect()
  }
}
export {}
