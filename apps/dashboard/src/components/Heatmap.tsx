import { intensity } from '../lib/heatmap';
import { formatHour } from '../lib/format';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Weekday × hour counts (Monday first), shaded relative to the busiest cell. */
export function Heatmap({ label, rows }: { label: string; rows: readonly (readonly number[])[] }) {
  const max = Math.max(0, ...rows.flat());
  return (
    <figure className="chart">
      <figcaption>{label}</figcaption>
      <div className="heatmap" aria-label={label} role="img">
        {rows.map((row, day) => (
          <div className="heatmap-row" key={day}>
            <span className="heatmap-day">{DAYS[day]}</span>
            {row.map((value, hour) => (
              <span
                key={hour}
                data-cell
                className="heatmap-cell"
                style={{ opacity: 0.08 + 0.92 * intensity(value, max) }}
                title={`${DAYS[day]} ${formatHour(hour)}: ${value}`}
              />
            ))}
          </div>
        ))}
      </div>
    </figure>
  );
}
