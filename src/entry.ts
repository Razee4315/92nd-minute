const params = new URLSearchParams(location.search)
if (['film', 'real', 't', 'view'].some((k) => params.has(k))) {
  document.title = '92nd Minute · Madrid 2017'
  await import('./main')
} else {
  const loading = document.createElement('div')
  loading.style.cssText =
    'position:fixed;inset:0;display:grid;place-items:center;font:italic 900 36px Arial;background:#081221;color:#ffd64b;z-index:10'
  loading.textContent = '92′'
  document.body.append(loading)
  try {
    if (params.has('break')) await import('./attackGame')
    else if (params.has('kick')) await import('./game')
    else await import('./matchGame')
    loading.remove()
  } catch (error) {
    loading.textContent = 'Could not load the pitch. Reload to retry.'
    throw error
  }
}
export {}
