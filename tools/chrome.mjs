// The graphics backend Chrome should use for the browser checks on this machine.
// Windows has Direct3D and a GitHub Mac runner has Metal. Linux runners draw in software.
export const gpu = process.env.CHROME_GL
  ? process.env.CHROME_GL.split(' ')
  : process.platform === 'win32'
    ? ['--enable-gpu', '--use-angle=d3d11']
    : process.platform === 'darwin'
      ? ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist']
      : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
