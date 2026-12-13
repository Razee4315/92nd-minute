import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { statSync } from 'node:fs'
import assert from 'node:assert/strict'

const out = process.argv[2] || '.capture'
const options = { windowsHide: true, encoding: 'utf8' }
const names = ['goal', 'cinematic', 'cinematic-vertical']
function check(path, name) {
  const result = execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_name,width,height,r_frame_rate,nb_frames,duration,channels',
      '-of',
      'json',
      path,
    ],
    options,
  )
  const {
    streams: [video, audio],
  } = JSON.parse(result)
  const portrait = name.endsWith('vertical')
  const length = name === 'goal' ? 15 : 26.25
  assert.equal(video.codec_name, 'h264')
  assert.equal(video.width, portrait ? 1080 : 1920)
  assert.equal(video.height, portrait ? 1920 : 1080)
  assert.equal(video.r_frame_rate, '60/1')
  assert.equal(Number(video.nb_frames), 60 * length)
  assert.equal(Number(video.duration), length)
  if (name === 'goal') assert.equal(audio, undefined)
  else {
    assert.equal(audio.codec_name, 'aac')
    assert.equal(audio.channels, 2)
    assert.equal(Number(audio.duration), length)
  }
  const bytes = statSync(path).size
  console.log(path, video.width, video.height, video.nb_frames, 'frames', bytes, 'bytes')
  return bytes
}

for (const name of names) {
  if (process.argv[3] && process.argv[3] !== name) continue
  const source = join(out, name + '.mp4')
  const phone = join(out, name + '-phone.mp4')
  check(source, name)
  // Limit peaks as well as average size. Keep the original dimensions,
  // 60 fps clock and AAC stream for direct comparison with the master.
  const limit = name === 'goal' ? 11500 : 6750
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-xerror',
      '-y',
      '-i',
      source,
      '-c:a',
      'copy',
      '-c:v',
      'libx264',
      '-threads',
      '4',
      '-preset',
      'veryfast',
      '-crf',
      '19',
      '-maxrate',
      limit + 'k',
      '-bufsize',
      String(Math.floor(limit / 2)) + 'k',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      phone,
    ],
    options,
  )
  assert.ok(check(phone, name) < 25000000)
}
