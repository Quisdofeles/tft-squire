import PageHeader from '../../components/PageHeader'

// Later: a second-screen tracker fed by the Python engine (engine/) over a local connection.
export default function LiveFeedPage() {
  return (
    <section>
      <PageHeader title="Live Feed" subtitle="Second-screen game tracker." />
      <div className="placeholder-card">Coming later.</div>
    </section>
  )
}
