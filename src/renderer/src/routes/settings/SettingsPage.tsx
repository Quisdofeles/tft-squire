import { PageHeader } from '../../components/PageHeader'

// Settings: only the title for now. Settings > Appearance was removed in Layout round 2; the
// backgrounds and glass it controlled are fixed theme values now (tokens.css and THEME_SPLASH in
// lib/backgrounds.ts). New settings will go here.
export default function SettingsPage() {
  return (
    <div className="page page--settings">
      <PageHeader first="Settings" />
    </div>
  )
}
