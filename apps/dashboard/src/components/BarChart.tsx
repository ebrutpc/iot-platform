import { formatHour } from '../lib/format';

interface Props {
  label: string;
  /** One value per hour of the day. */
  values: readonly number[];
  highlight?: readonly number[];
  format?: (value: number) => string;
}

const WIDTH = 600;
const HEIGHT = 140;

export function BarChart({ label, values, highlight = [], format = String }: Props) {
  const max = Math.max(1, ...values);
  const slot = WIDTH / values.length;
  return (
    <figure className="chart">
      <figcaption>{label}</figcaption>
      <svg aria-label={label} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img">
        {values.map((value, hour) => {
          const height = (value / max) * (HEIGHT - 4);
          return (
            <rect
              key={hour}
              x={hour * slot + 2}
              y={HEIGHT - height}
              width={slot - 4}
              height={height}
              className={highlight.includes(hour) ? 'bar bar-highlight' : 'bar'}
            >
              <title>{`${formatHour(hour)}: ${format(value)}`}</title>
            </rect>
          );
        })}
      </svg>
      <div className="chart-axis">
        <span>00:00</span>
        <span>12:00</span>
        <span>23:00</span>
      </div>
    </figure>
  );
}
