import { labels, Link } from "./common";
import { limit } from "../engine/plan";
import { units, type Review } from "../engine/review";
import { useState } from "react";

export function Chart({
  run,
  base,
  recovery,
}: {
  run: Review;
  base?: Review;
  recovery: boolean;
}) {
  const count = recovery ? run.steps.length : limit;
  const [index, setIndex] = useState(count);
  const y = (n: number) => 136 - n * 1.18,
    x = (i: number) => 38 + (i * 354) / count;
  const series = (r: Review) => [
    0,
    ...r.curve.slice(0, count).map((v) => Number(units(v))),
  ];
  const color = run.verdict === "hold" ? "#bc4023" : "#344fb2";
  const points = series(run);
  const path = (r: Review) =>
    series(r)
      .map((v, i) => (i === 0 ? "M" : "L") + x(i) + " " + y(v))
      .join(" ");
  const stepName = (i: number) =>
    i === 0
      ? "Start"
      : i <= limit
        ? "Call " + i
        : i === count
          ? "Retry"
          : "Repair";
  return (
    <section className="card chart">
      <div className="cardhead">
        <h2>Cumulative payouts</h2>
        <span className="caps">DEMO</span>
      </div>
      <div className="legend">
        {base && (
          <span>
            <i />
            {labels[base.id]}
          </span>
        )}
        <span>
          <i style={{ background: color }} />
          {labels[run.id]}
        </span>
      </div>
      <svg
        className="graph"
        viewBox="0 0 421 169"
        role="img"
        aria-label={
          (base ? "Baseline " + series(base).join(", ") + " DEMO. " : "") +
          labels[run.id] +
          " cumulative payouts in DEMO " +
          points.join(", ")
        }
      >
        <defs>
          <linearGradient id="area" x2="0" y2="1">
            <stop stopColor={base ? "#14a08d" : color} stopOpacity=".12" />
            <stop offset="1" stopColor="#ffffff" stopOpacity=".1" />
          </linearGradient>
        </defs>
        {[0, 25, 50, 75, 100].map((v) => (
          <g key={v}>
            <text x="25" y={y(v) + 4} textAnchor="end">
              {v}
            </text>
            <path
              d={"M38 " + y(v) + "H392"}
              stroke="#dde5ed"
              strokeDasharray={v ? "4 4" : "0"}
            />
          </g>
        ))}
        <path d={path(base ?? run) + " V136 H38Z"} fill="url(#area)" />
        {index !== 0 && (
          <path
            d={"M" + x(index) + " 10V137"}
            stroke="#9caec4"
            strokeDasharray="3 4"
          />
        )}
        {[...(base ? [base] : []), run].map((r) => (
          <g
            key={r.id}
            stroke={r === base ? "#099982" : color}
            strokeWidth="2.7"
            strokeLinejoin="round"
            fill="none"
          >
            <path d={path(r)} />
            {series(r).map((v, i) => (
              <circle
                key={i}
                cx={x(i)}
                cy={y(v)}
                r={i === index ? 5 : 3.7}
                fill="white"
              />
            ))}
          </g>
        ))}
        {points.map((_, i) => (
          <g
            key={i}
            className="chartpoint"
            onMouseEnter={() => setIndex(i)}
            onClick={() => setIndex(i)}
          >
            <text
              x={x(i)}
              y="161"
              textAnchor="middle"
              className={index === i ? "bold" : ""}
            >
              {stepName(i)}
            </text>
            <rect
              fill="transparent"
              x={x(i) - 170 / count}
              y={0}
              width={340 / count}
              height={169}
            />
          </g>
        ))}
      </svg>
      <div className="readout">
        <select
          aria-label="Inspect call"
          value={index}
          onChange={(e) => setIndex(+e.target.value)}
        >
          {points.map((_, i) => (
            <option key={i} value={i}>
              {stepName(i)}
            </option>
          ))}
        </select>
        <span>
          {base && <b>{series(base)[index]} vs </b>}
          <strong style={{ color }}>{points[index]} DEMO</strong>
        </span>
        {index > 0 ? (
          <Link
            id={run.steps[index - 1].hash}
            label={"Open transaction for " + stepName(index)}
          >
            Tx
          </Link>
        ) : (
          <Link id={run.setup.fund.hash}>Fund</Link>
        )}
      </div>
    </section>
  );
}
