import { domain, linePath, type Point } from '../lib/chart';

interface Props {
  label: string;
  points: readonly Point[];
  unit: string;
  height?: number;
}

const WIDTH = 600;

/** A minimal SVG line chart: the line, its range, and the time span. */
export function LineChart({ label, points, unit, height = 160 }: Props) {
  const values = points.map((p) => p.v);
  const [min, max] = domain(values);
  const first = points[0];
  const last = points[points.length - 1];
  return (
    <figure className="chart">
      <figcaption>{label}</figcaption>
      <svg
        aria-label={label}
        viewBox={`0 0 ${WIDTH} ${height}`}
        preserveAspectRatio="none"
        role="img"
      >
        {points.length === 0 ? (
          <text x={WIDTH / 2} y={height / 2} textAnchor="middle" className="muted">
            No data yet
          </text>
        ) : (
          <path
            className="line"
            d={linePath(points, { width: WIDTH, height, valueDomain: [min, max] })}
          />
        )}
      </svg>
      {first && last && (
        <div className="chart-axis">
          <span>{new Date(first.t).toLocaleTimeString()}</span>
          <span>
            {Math.min(...values).toFixed(1)} – {Math.max(...values).toFixed(1)} {unit}
          </span>
          <span>{new Date(last.t).toLocaleTimeString()}</span>
        </div>
      )}
    </figure>
  );
}
