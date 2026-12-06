import { PageHeader } from '../../components/PageHeader'

// Help: only the title for now; the content comes later. Sidebar: directly above Settings.
export default function HelpPage() {
  return (
    <div className="page page--help">
      <PageHeader first="Help" />
    </div>
  )
}
