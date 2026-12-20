import React from 'react';

const chartHeight = 180;
const top = 26;
const bottom = chartHeight - 10;

type Grade = { name: string; score: number };
export type KnowledgePoint = {
  name: string;
  accuracy: number;
  correct: number;
  total: number;
  recommendation?: string;
};

export function ScoreTrend({ grades }: { grades: Grade[] }) {
  // Category positions match the centers of the equally wide task labels below the plot.
  const x = (index: number) => `${((index + 0.5) / grades.length) * 100}%`;
  const y = (value: number) => bottom - (value / 100) * (bottom - top);
  const ticks = [100, 75, 50, 25, 0];
  return (
    <div className="analytics-trend">
      <svg width="32" height={chartHeight} aria-hidden="true" className="analytics-trend-axis">
        {ticks.map((tick) => (
          <text key={tick} x="28" y={y(tick) + 4} textAnchor="end">
            {tick}
          </text>
        ))}
      </svg>
      <div
        className="analytics-trend-scroll"
        role="region"
        aria-label="已发布成绩，按时间排列"
        tabIndex={grades.length > 2 ? 0 : undefined}
      >
        <div style={{ minWidth: grades.length * 88 }}>
          <svg
            width="100%"
            height={chartHeight}
            role="img"
            aria-label={`百分制成绩趋势，共 ${grades.length} 条记录`}
          >
            {ticks.map((tick) => (
              <line key={tick} x1="0" x2="100%" y1={y(tick)} y2={y(tick)} className="analytics-gridline" />
            ))}
            {grades.length === 1 && (
              <line
                x1="0"
                x2="100%"
                y1={y(grades[0].score)}
                y2={y(grades[0].score)}
                className="analytics-score-guide"
              />
            )}
            {grades.slice(1).map((grade, i) => (
              <line
                key={i}
                x1={x(i)}
                x2={x(i + 1)}
                y1={y(grades[i].score)}
                y2={y(grade.score)}
                className="analytics-score-segment"
              />
            ))}
            {grades.map((grade, i) => (
              <g key={i}>
                <title>{`${grade.name}，${grade.score} 分`}</title>
                <circle cx={x(i)} cy={y(grade.score)} r="7" className="analytics-score-halo" />
                <circle cx={x(i)} cy={y(grade.score)} r="4" className="analytics-score-point" />
                <text x={x(i)} y={y(grade.score) - 12} textAnchor="middle" className="analytics-score-value">
                  {grade.score} 分
                </text>
              </g>
            ))}
          </svg>
          <ol className="analytics-grade-labels" aria-label="成绩明细">
            {grades.map((grade, i) => (
              <li key={i}>
                {grade.name}
                <span className="analytics-visually-hidden">，{grade.score} 分</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}

export function KnowledgeBars({ points }: { points: KnowledgePoint[] }) {
  return (
    <ul className="analytics-knowledge-bars" aria-label="知识点正确率与样本量">
      {points.map((point) => (
        <li key={point.name}>
          <div className="analytics-knowledge-label">
            <span>{point.name}</span>
            <strong>{`${point.accuracy}% (${point.correct}/${point.total})`}</strong>
          </div>
          <div className="analytics-meter" aria-hidden="true">
            {point.accuracy === 0 ? (
              <i className="analytics-zero-marker" />
            ) : (
              <i className="analytics-meter-fill" style={{ width: `${point.accuracy}%` }} />
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
