import { useEffect, useState } from 'react'
import { canLeave } from '../lib/leave-guard'

// Glass toast shown once an update has downloaded in the background. Renders nothing otherwise.
// Lives in the toast stack (bottom-right), see App.tsx.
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
    <div className="toast toast--update" role="status">
      <span>
        Update <span className="mono">v{version}</span> will install on restart.
      </span>
      <button type="button" className="btn btn--primary btn--sm" onClick={async () => {
          // Unsaved Team builder work gets its "Save this comp?" first.
          if (await canLeave()) await window.squire.updates.restartAndInstall()
        }}>
        Restart now
      </button>
    </div>
  )
}
