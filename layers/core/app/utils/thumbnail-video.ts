import { budget } from './media-budget'
import { encode } from './thumbnail-image'

const videoSlot = budget(1)
function withVideo<T>(file: File, parent: AbortSignal, seek: boolean, read: (video: HTMLVideoElement) => Promise<T>) {
  const signal = AbortSignal.any([parent, AbortSignal.timeout(12000)])
  return videoSlot(1, signal, async () => {
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.preload = seek ? 'auto' : 'metadata'
    const url = URL.createObjectURL(file)
    let abort: () => void
    try {
      await new Promise<void>((resolve, reject) => {
        abort = () => reject(signal.reason)
        signal.addEventListener('abort', abort, { once: true })
        video.onerror = () => reject(new Error('Unsupported video'))
        video.onloadedmetadata = () => {
          if (!video.videoWidth || !video.videoHeight) return reject(new Error('No video track'))
          if (!seek) resolve()
        }
        if (seek) {
          video.onloadeddata = () => {
            if (!Number.isFinite(video.duration) || video.duration <= 0) return resolve()
            video.onseeked = () => resolve()
            video.currentTime = Math.min(1, video.duration / 3)
          }
        }
        video.src = url
      })
      signal.throwIfAborted()
      return await read(video)
    } finally {
      signal.removeEventListener('abort', abort!)
      video.onloadedmetadata = video.onloadeddata = video.onseeked = video.onerror = null
      video.pause()
      video.removeAttribute('src')
      video.load()
      URL.revokeObjectURL(url)
    }
  })
}

function duration(video: HTMLVideoElement) {
  return Number.isFinite(video.duration) ? video.duration : undefined
}

export function videoHeader(file: File, signal: AbortSignal) {
  return withVideo(file, signal, false, async video => ({
    width: video.videoWidth, height: video.videoHeight, duration: duration(video)
  }))
}

export function frame(file: File, signal: AbortSignal) {
  return withVideo(file, signal, true, async video => ({
    ...(await encode(video, video.videoWidth, video.videoHeight)),
    duration: duration(video)
  }))
}
