export function Placeholder({ title, phase }: { title: string; phase: number }) {
  return (
    <div className="placeholder">
      <h1>{title}</h1>
      <p>หน้านี้จะทำใน Phase {phase}</p>
    </div>
  )
}
