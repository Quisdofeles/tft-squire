import { PageHeader } from '../../components/PageHeader'

// Dev mode: only the title for now. The page (and its sidebar link) exists only in dev mode,
// running from the repo with `npm run dev`; the installed app doesn't contain it (lib/mode.ts).
export default function DevModePage() {
  return (
    <div className="page page--dev">
      <PageHeader first="Dev" second="Mode" />
    </div>
  )
}
