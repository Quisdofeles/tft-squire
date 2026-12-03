import { useEffect, useState } from 'react'

// Small notice shown once an update has downloaded in the background. Renders nothing otherwise.
export default function UpdateNotice() {
  const [version, setVersion] = useState<string | null>(null)

  useEffect(() => {
    // Covers a download that finished before this component mounted...
    window.squire.updates.getDownloadedVersion().then((v) => v && setVersion(v))
    // ...and one that finishes later.
    return window.squire.updates.onDownloaded(setVersion)
  }, [])

  if (!version) return null

  return (
    <div className="update-notice" role="status">
      <span>Update v{version} will install on restart.</span>
      <button
        type="button"
        className="update-notice__button"
        onClick={() => window.squire.updates.restartAndInstall()}
      >
        Restart now
      </button>
    </div>
  )
}
