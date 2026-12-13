import { describeHistory, type HistoryDay } from './derive'

const PHRASE = { operational: 'no incidents', degraded: 'degraded', outage: 'outage' } as const

/** One bar per UTC day. Height and color both carry the state, and the whole strip has one text alternative. */
export function HistoryStrip({ cells }: { cells: HistoryDay[] }) {
  return (
    <div aria-label={describeHistory(cells)} className="history-strip" role="img">
      {cells.map((cell) => (
        <span className={`history-day ${cell.state}`} key={cell.date} title={`${cell.date}: ${PHRASE[cell.state]}`} />
      ))}
    </div>
  )
}
