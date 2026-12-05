// Image downloads: small concurrency pool, retries, PNG passthrough or WebP conversion via sharp.
import sharp from 'sharp'
import { exists, fetchBuffer, writeFileSafe } from './util.ts'

export interface ImageJob {
  url: string
  /** Tried when `url` fails (a second source for the same image). */
  fallbackUrl?: string
  /** Absolute destination path. */
  dest: string
  format: 'png' | 'webp'
  /** For the report, e.g. "champion DA_Leona19 splash". */
  label: string
}

export interface DownloadResult {
  downloaded: number
  skipped: number
  failed: { job: ImageJob; error: string }[]
}

const CONCURRENCY = 6
const WEBP_QUALITY = 85

async function runJob(job: ImageJob, force: boolean): Promise<'downloaded' | 'skipped'> {
  if (!force && (await exists(job.dest))) return 'skipped'
  let buf: Buffer
  try {
    buf = await fetchBuffer(job.url, 3)
    await sharp(buf).metadata()
  } catch (e) {
    if (!job.fallbackUrl) throw e
    buf = await fetchBuffer(job.fallbackUrl, 3)
  }
  if (job.format === 'webp') {
    await writeFileSafe(job.dest, await sharp(buf).webp({ quality: WEBP_QUALITY }).toBuffer())
  } else {
    // Validate it really is an image before saving (some hosts return HTML error pages with 200).
    await sharp(buf).metadata()
    await writeFileSafe(job.dest, buf)
  }
  return 'downloaded'
}

export async function downloadAll(jobs: ImageJob[], force: boolean): Promise<DownloadResult> {
  const result: DownloadResult = { downloaded: 0, skipped: 0, failed: [] }
  let next = 0
  let done = 0
  const worker = async (): Promise<void> => {
    while (next < jobs.length) {
      const job = jobs[next++]
      try {
        result[await runJob(job, force)]++
      } catch (e) {
        result.failed.push({ job, error: e instanceof Error ? e.message : String(e) })
      }
      done++
      if (done % 50 === 0 || done === jobs.length) process.stdout.write(`\r  images: ${done}/${jobs.length}`)
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker))
  process.stdout.write('\n')
  return result
}
