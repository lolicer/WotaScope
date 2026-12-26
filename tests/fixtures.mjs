import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('./.generated/', import.meta.url))
const font = process.env.WINDIR
  ? "fontfile='" + process.env.WINDIR.replaceAll('\\', '/').replace(':', '\\:') + "/Fonts/arial.ttf'"
  : 'font=Arial'
mkdirSync(root, { recursive: true })
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: 'inherit' })
const frameTable = (file) => {
  const data = execFileSync('ffprobe', [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=time_base:frame=best_effort_timestamp,key_frame,pict_type',
    '-of',
    'json',
    file,
  ])
  const { frames, streams } = JSON.parse(data)
  const [num, den] = streams[0].time_base.split('/').map(Number)
  const table = frames.map((f, i) => ({
    i,
    us: Math.round((f.best_effort_timestamp * num * 1e6) / den),
    key: !!f.key_frame,
    type: f.pict_type,
  }))
  writeFileSync(file + '.json', JSON.stringify(table))
  return table
}

function make(name, rate, seconds, bpm, filter = '') {
  const file = join(root, name + '.mp4')
  const flags = bpm
    ? [
        '-f',
        'lavfi',
        '-i',
        `aevalsrc=if(lt(mod(t\\,60/${bpm})\\,0.008)\\,0.06\\,0):s=48000:d=${seconds}`,
        '-c:a',
        'aac',
      ]
    : []
  ffmpeg(
    '-f',
    'lavfi',
    '-i',
    `testsrc2=size=320x180:rate=${rate}:duration=${seconds}`,
    ...flags,
    '-vf',
    filter +
      'drawtext=' +
      font +
      ":text='%{n}':x=10:y=10:fontsize=36:fontcolor=white:box=1:boxcolor=black",
    '-fps_mode',
    'vfr',
    '-pix_fmt',
    'yuv420p',
    '-c:v',
    'libx264',
    '-g',
    '30',
    '-sc_threshold',
    '0',
    '-bf',
    '3',
    file,
  )
  const table = frameTable(file)
  console.log(name, table.length, 'frames')
}
make('cfr24', 24, 10)
make('ntsc', '30000/1001', 10)
make('cfr30', 30, 10)
make('cfr60', 60, 10)
make('vfr', 60, 2, 0, "select='if(lt(t,1),not(mod(n,2)),1)',")
make('single', 1, 1)
make('节拍 80', 30, 24, 80)
make('beat190', 30, 24, 190)
const rotated = join(root, 'rotated.mp4')
ffmpeg('-display_rotation:v:0', '90', '-i', join(root, 'cfr30.mp4'), '-c', 'copy', rotated)
frameTable(rotated)
for (const extension of ['mov', 'mkv']) {
  const path = join(root, 'sample.' + extension)
  ffmpeg('-i', join(root, 'cfr30.mp4'), '-c', 'copy', path)
  frameTable(path)
}
writeFileSync(join(root, 'corrupt.mp4'), 'invalid container')
