import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, ChevronDown, ChevronUp } from 'lucide-react';
import {
  CATEGORY_COLOR_HEX,
  formatCompactCurrency,
  formatCurrency,
  formatMonthLabel,
} from '../lib/categories';
import { getCategoryIcon } from '../lib/categoryIcons';

export interface MonthlyTrendPoint {
  month: string;
  income: number;
  reimbursementIncome?: number;
  expenses: number;
  cashExpenses: number;
}

export interface CategoryBreakdownItem {
  category: string;
  spent: number;
  limit: number;
  alertThresholdPct: number;
  colorToken: string;
  txCount: number;
}

interface MonthlyCashFlowChartProps {
  data: MonthlyTrendPoint[];
  selectedMonth: string;
  onSelectMonth: (month: string) => void;
  currency: string;
  includeReimbursements?: boolean;
  onToggleIncludeReimbursements?: () => void;
}

type ChartMode = 'bars' | 'net';

interface Point2D {
  x: number;
  y: number;
}

function buildSmoothCurvePath(points: Point2D[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const tension = 0.2;
    const cp1x = p1.x + (p2.x - p0.x) * tension;
    const cp1y = p1.y + (p2.y - p0.y) * tension;
    const cp2x = p2.x - (p3.x - p1.x) * tension;
    const cp2y = p2.y - (p3.y - p1.y) * tension;
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

export const MonthlyCashFlowChart: React.FC<MonthlyCashFlowChartProps> = ({
  data,
  selectedMonth,
  onSelectMonth,
  currency,
  includeReimbursements = false,
  onToggleIncludeReimbursements,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [mode, setMode] = useState<ChartMode>('bars');

  const hasAnyData = data.some((d) => d.income > 0 || d.expenses > 0);
  const dataSignature = useMemo(
    () =>
      data
        .map((d) => `${d.month}:${Math.round(d.income)}:${Math.round(d.expenses)}`)
        .join('|'),
    [data]
  );

  // Compute Y-axis scale for Bars mode
  const maxBarVal = Math.max(1000, ...data.flatMap((d) => [d.income, d.expenses]));
  const barStep = maxBarVal > 16000 ? 5000 : maxBarVal > 6000 ? 2500 : 1000;
  const barChartMax = Math.ceil(maxBarVal / barStep) * barStep;
  const barTicks = [1, 0.75, 0.5, 0.25, 0].map((r) => Math.round(barChartMax * r));

  // Compute Y-axis scale for Net Trend mode
  const netValues = data.map((d) => d.income - d.expenses);
  const netMaxRaw = Math.max(1000, ...netValues);
  const netMinRaw = Math.min(0, ...netValues);
  const netSpanStep = Math.max(netMaxRaw - netMinRaw, 1000) > 12000 ? 5000 : 2000;
  const netTop = Math.ceil(netMaxRaw / netSpanStep) * netSpanStep;
  const netBottom = netMinRaw < 0 ? Math.floor(netMinRaw / netSpanStep) * netSpanStep : 0;
  const netRange = Math.max(1, netTop - netBottom);
  const netTicks = [1, 0.75, 0.5, 0.25, 0].map((r) => Math.round(netBottom + netRange * r));

  const activeIdx = useMemo(() => {
    if (hoveredIdx !== null) return hoveredIdx;
    const sel = data.findIndex((d) => d.month === selectedMonth);
    return sel >= 0 ? sel : Math.max(0, data.length - 1);
  }, [hoveredIdx, data, selectedMonth]);

  const activePoint = data[activeIdx] || null;
  const activeNet = activePoint ? activePoint.income - activePoint.expenses : 0;
  const activeSavedPct =
    activePoint && activePoint.income > 0
      ? Math.round((activeNet / activePoint.income) * 100)
      : 0;

  const svgW = 1000;
  const svgH = 220;
  const colCount = Math.max(1, data.length);

  const netNodes = useMemo(() => {
    return data.map((d, idx) => {
      const net = d.income - d.expenses;
      const xPct = ((idx + 0.5) / colCount) * 100;
      const normY = 1 - (net - netBottom) / netRange;
      const clampedY = Math.max(0.06, Math.min(0.94, normY));
      return {
        month: d.month,
        net,
        xPct,
        yPct: clampedY * 100,
        x: (xPct / 100) * svgW,
        y: clampedY * svgH,
      };
    });
  }, [data, colCount, netBottom, netRange]);

  const netStrokePath = useMemo(() => buildSmoothCurvePath(netNodes), [netNodes]);
  const zeroYPct = Math.max(6, Math.min(96, (1 - (0 - netBottom) / netRange) * 100));
  const zeroY = (zeroYPct / 100) * svgH;

  const netAreaPath = useMemo(() => {
    if (netNodes.length < 2 || !netStrokePath) return '';
    const first = netNodes[0];
    const last = netNodes[netNodes.length - 1];
    return `${netStrokePath} L ${last.x.toFixed(2)} ${zeroY.toFixed(2)} L ${first.x.toFixed(2)} ${zeroY.toFixed(2)} Z`;
  }, [netNodes, netStrokePath, zeroY]);

  const activeMonths = data.filter((d) => d.income > 0 || d.expenses > 0);
  const divisor = Math.max(1, activeMonths.length);
  const avgIn = activeMonths.reduce((s, d) => s + d.income, 0) / divisor;
  const avgOut = activeMonths.reduce((s, d) => s + d.expenses, 0) / divisor;
  const avgNet = avgIn - avgOut;

  return (
    <div className="jg-card p-5 sm:p-6 flex flex-col justify-between gap-4">
      {/* Header + Mode Switch */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
            Cash Flow Trajectory
          </h2>
          <div
            className="flex flex-wrap items-center gap-4 text-xs mt-1.5"
            style={{ color: 'var(--text-secondary)' }}
          >
            {mode === 'bars' ? (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-xs inline-block"
                    style={{ backgroundColor: 'var(--chart-in-top)' }}
                  />
                  {includeReimbursements ? 'Total In (Incl. Reimb.)' : 'Paychecks In'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-xs inline-block"
                    style={{ backgroundColor: 'var(--chart-out-top)' }}
                  />
                  Money Out
                </span>
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-3.5 h-0.5 rounded-full inline-block"
                  style={{ backgroundColor: 'var(--positive)' }}
                />
                {includeReimbursements ? 'Monthly Net (Incl. Reimb.)' : 'Monthly Net (Paychecks)'}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onToggleIncludeReimbursements && (
            <button
              type="button"
              onClick={onToggleIncludeReimbursements}
              style={
                includeReimbursements
                  ? {
                      backgroundColor: 'var(--accent-soft)',
                      borderColor: 'var(--accent)',
                      color: 'var(--accent-text)',
                    }
                  : {
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }
              }
              className="min-h-[34px] px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap"
              title="Toggle whether work/insurance reimbursements count toward Money In"
            >
              {includeReimbursements ? 'Reimb. Included' : 'Reimb. Excluded'}
            </button>
          )}
          <div
            className="flex items-center gap-1 p-1 rounded-xl border shrink-0"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <button
              type="button"
              onClick={() => setMode('bars')}
              style={
                mode === 'bars'
                  ? {
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      boxShadow: '0 1px 2px rgba(0,0,0,0.06)',
                    }
                  : { color: 'var(--text-secondary)' }
              }
              className="px-2.5 py-1 text-xs font-semibold rounded-lg transition-all whitespace-nowrap"
            >
              In &amp; Out
            </button>
            <button
              type="button"
              onClick={() => setMode('net')}
              style={
                mode === 'net'
                  ? {
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--accent-text)',
                      boxShadow: '0 1px 2px rgba(0,0,0,0.06)',
                    }
                  : { color: 'var(--text-secondary)' }
              }
              className="px-2.5 py-1 text-xs font-semibold rounded-lg transition-all whitespace-nowrap"
            >
              Net Trend
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Selected/Hovered Month Summary Strip */}
      {hasAnyData && activePoint && (
        <div
          className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl border text-xs"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center gap-2 font-semibold" style={{ color: 'var(--text-primary)' }}>
            <span>{formatMonthLabel(activePoint.month)}</span>
            {activePoint.month === selectedMonth && (
              <span className="text-[11px] font-medium" style={{ color: 'var(--accent-text)' }}>
                · Active
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3.5 tabular-nums font-mono">
            <span className="font-semibold" style={{ color: 'var(--positive)' }}>
              In {formatCurrency(activePoint.income, currency)}
            </span>
            {!includeReimbursements && (activePoint.reimbursementIncome || 0) > 0 && (
              <span style={{ color: 'var(--text-muted)' }}>
                Reimb. +{formatCurrency(activePoint.reimbursementIncome || 0, currency)}
              </span>
            )}
            <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
              Out {formatCurrency(activePoint.expenses, currency)}
            </span>
            <span
              className="font-bold"
              style={{ color: activeNet >= 0 ? 'var(--positive)' : 'var(--negative)' }}
            >
              Net {activeNet >= 0 ? '+' : ''}
              {formatCurrency(activeNet, currency)}
            </span>
            {activePoint.income > 0 && (
              <span className="hidden sm:inline" style={{ color: 'var(--text-muted)' }}>
                {activeSavedPct}% saved
              </span>
            )}
          </div>
        </div>
      )}

      {!hasAnyData ? (
        <div
          className="h-[250px] flex flex-col items-center justify-center text-center border border-dashed rounded-xl px-4"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            borderColor: 'var(--border-strong)',
          }}
        >
          <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            No monthly statement or cash data yet
          </p>
          <p className="text-xs mt-1 max-w-sm" style={{ color: 'var(--text-secondary)' }}>
            Upload your bank statements or log a cash expense to visualize your monthly In, Out, and Net.
          </p>
        </div>
      ) : (
        <div className="w-full select-none pt-1">
          <div className="flex gap-2.5 sm:gap-3">
            {/* Y-Axis Labels */}
            <div
              className="w-10 sm:w-11 shrink-0 h-[210px] flex flex-col justify-between text-right text-[11px] font-mono tabular-nums py-0.5"
              style={{ color: 'var(--text-muted)' }}
            >
              {(mode === 'bars' ? barTicks : netTicks).map((tick) => (
                <span key={tick} className="leading-none">
                  {formatCompactCurrency(tick, currency)}
                </span>
              ))}
            </div>

            {/* Plot Area */}
            <div className="flex-1 min-w-0">
              <AnimatePresence mode="wait">
                {mode === 'bars' ? (
                  <motion.div
                    key={`bars-${dataSignature}`}
                    initial={{ opacity: 0.6 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.18 }}
                    className="relative h-[210px]"
                  >
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 flex flex-col justify-between pointer-events-none"
                    >
                      {barTicks.map((tick) => (
                        <div
                          key={tick}
                          className={`w-full border-b ${tick === 0 ? '' : 'border-dashed'}`}
                          style={{
                            borderColor:
                              tick === 0 ? 'var(--border-strong)' : 'var(--border-subtle)',
                          }}
                        />
                      ))}
                    </div>

                    <div className="relative z-10 h-full flex items-end">
                      {data.map((d, idx) => {
                        const incPct =
                          d.income > 0 ? Math.max(3, (d.income / barChartMax) * 100) : 0;
                        const expPct =
                          d.expenses > 0 ? Math.max(3, (d.expenses / barChartMax) * 100) : 0;
                        const isSelected = d.month === selectedMonth;
                        const isHovered = hoveredIdx === idx;

                        return (
                          <button
                            key={d.month}
                            type="button"
                            onClick={() => onSelectMonth(d.month)}
                            onMouseEnter={() => setHoveredIdx(idx)}
                            onMouseLeave={() => setHoveredIdx(null)}
                            style={{
                              backgroundColor: isSelected
                                ? 'var(--accent-soft)'
                                : isHovered
                                  ? 'var(--bg-hover)'
                                  : undefined,
                            }}
                            className="relative flex-1 h-full flex items-end justify-center gap-1 sm:gap-2 px-0.5 sm:px-2 rounded-t-xl transition-colors focus:outline-none"
                          >
                            <div className="h-full flex items-end">
                              <motion.div
                                initial={{ scaleY: 0, opacity: 0.3 }}
                                animate={{
                                  scaleY: 1,
                                  opacity: isSelected || isHovered ? 1 : 0.9,
                                }}
                                transition={{
                                  duration: 0.55,
                                  delay: idx * 0.05,
                                  ease: [0.16, 1, 0.3, 1],
                                }}
                                style={{
                                  height: `${incPct}%`,
                                  background:
                                    d.income > 0
                                      ? 'linear-gradient(180deg, var(--chart-in-top) 0%, var(--chart-in-bottom) 100%)'
                                      : 'transparent',
                                }}
                                className="w-3.5 sm:w-6 md:w-7 rounded-t-md origin-bottom"
                              />
                            </div>

                            <div className="h-full flex items-end">
                              <motion.div
                                initial={{ scaleY: 0, opacity: 0.3 }}
                                animate={{
                                  scaleY: 1,
                                  opacity: isSelected || isHovered ? 1 : 0.85,
                                }}
                                transition={{
                                  duration: 0.55,
                                  delay: idx * 0.05 + 0.04,
                                  ease: [0.16, 1, 0.3, 1],
                                }}
                                style={{
                                  height: `${expPct}%`,
                                  background:
                                    d.expenses > 0
                                      ? 'linear-gradient(180deg, var(--chart-out-top) 0%, var(--chart-out-bottom) 100%)'
                                      : 'transparent',
                                }}
                                className="w-3.5 sm:w-6 md:w-7 rounded-t-md origin-bottom"
                              />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </motion.div>
                ) : (
                  <motion.div
                    key={`net-${dataSignature}`}
                    initial={{ opacity: 0.6 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.18 }}
                    className="relative h-[210px]"
                  >
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 flex flex-col justify-between pointer-events-none"
                    >
                      {netTicks.map((tick) => (
                        <div
                          key={tick}
                          className={`w-full border-b ${tick === 0 ? '' : 'border-dashed'}`}
                          style={{
                            borderColor:
                              tick === 0 ? 'var(--border-strong)' : 'var(--border-subtle)',
                          }}
                        />
                      ))}
                    </div>

                    <svg
                      viewBox={`0 0 ${svgW} ${svgH}`}
                      preserveAspectRatio="none"
                      className="absolute inset-0 w-full h-full pointer-events-none"
                    >
                      <defs>
                        <linearGradient id="netTrendAreaGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--positive)" stopOpacity="0.24" />
                          <stop offset="100%" stopColor="var(--positive)" stopOpacity="0.01" />
                        </linearGradient>
                      </defs>
                      {netAreaPath && (
                        <motion.path
                          d={netAreaPath}
                          fill="url(#netTrendAreaGrad)"
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          transition={{ duration: 0.5, delay: 0.12 }}
                        />
                      )}
                      {netStrokePath && (
                        <motion.path
                          d={netStrokePath}
                          fill="none"
                          stroke="var(--positive)"
                          strokeWidth="3"
                          vectorEffect="non-scaling-stroke"
                          strokeLinecap="round"
                          initial={{ pathLength: 0, opacity: 0.3 }}
                          animate={{ pathLength: 1, opacity: 1 }}
                          transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
                        />
                      )}
                    </svg>

                    <div className="relative z-10 h-full flex">
                      {netNodes.map((node, idx) => {
                        const isSelected = node.month === selectedMonth;
                        const isHovered = hoveredIdx === idx;
                        const isActive = isSelected || isHovered;
                        const isPos = node.net >= 0;

                        return (
                          <button
                            key={node.month}
                            type="button"
                            onClick={() => onSelectMonth(node.month)}
                            onMouseEnter={() => setHoveredIdx(idx)}
                            onMouseLeave={() => setHoveredIdx(null)}
                            style={{
                              backgroundColor: isSelected
                                ? 'var(--accent-soft)'
                                : isHovered
                                  ? 'var(--bg-hover)'
                                  : undefined,
                            }}
                            className="relative flex-1 h-full focus:outline-none transition-colors rounded-t-xl"
                          >
                            {isActive && (
                              <span
                                aria-hidden="true"
                                className="absolute left-1/2 top-0 bottom-0 w-px -translate-x-1/2 border-l border-dashed pointer-events-none"
                                style={{ borderColor: 'var(--accent)' }}
                              />
                            )}

                            <motion.span
                              initial={{ opacity: 0, y: 4 }}
                              animate={{ opacity: isActive || data.length <= 6 ? 1 : 0.75, y: 0 }}
                              transition={{ duration: 0.3, delay: 0.3 + idx * 0.05 }}
                              style={{
                                top:
                                  node.yPct < 18
                                    ? `calc(${node.yPct}% + 10px)`
                                    : `calc(${node.yPct}% - 10px)`,
                                color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                              }}
                              className={`absolute left-1/2 -translate-x-1/2 ${
                                node.yPct < 18 ? '' : '-translate-y-full'
                              } text-[10px] sm:text-[11px] font-mono tabular-nums whitespace-nowrap pointer-events-none font-semibold`}
                            >
                              {isPos ? '+' : ''}
                              {formatCompactCurrency(node.net, currency)}
                            </motion.span>

                            <motion.span
                              initial={{ scale: 0, opacity: 0 }}
                              animate={{ scale: 1, opacity: 1 }}
                              transition={{
                                type: 'spring',
                                stiffness: 360,
                                damping: 24,
                                delay: 0.22 + idx * 0.05,
                              }}
                              style={{ top: `${node.yPct}%` }}
                              className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center pointer-events-none"
                            >
                              <span
                                className={`relative rounded-full border-2 transition-all ${
                                  isActive ? 'w-3.5 h-3.5' : 'w-2.5 h-2.5'
                                }`}
                                style={{
                                  borderColor: 'var(--bg-surface)',
                                  backgroundColor: isPos ? 'var(--positive)' : 'var(--negative)',
                                }}
                              />
                            </motion.span>
                          </button>
                        );
                      })}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* X-Axis Labels */}
              <div className="flex pt-2.5">
                {data.map((d, idx) => {
                  const isSelected = d.month === selectedMonth;
                  const isHovered = hoveredIdx === idx;
                  const net = d.income - d.expenses;
                  const hasActivity = d.income > 0 || d.expenses > 0;
                  return (
                    <button
                      key={d.month}
                      type="button"
                      onClick={() => onSelectMonth(d.month)}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      className="flex-1 text-center focus:outline-none py-1"
                    >
                      <div
                        className="text-[11px] sm:text-xs font-semibold transition-colors"
                        style={{
                          color: isSelected
                            ? 'var(--accent-text)'
                            : isHovered
                              ? 'var(--text-primary)'
                              : 'var(--text-secondary)',
                        }}
                      >
                        {formatMonthLabel(d.month).replace(' 20', " '")}
                      </div>
                      {mode === 'bars' && (
                        <div
                          className="text-[10px] font-mono tabular-nums mt-0.5 hidden sm:block"
                          style={{
                            color: !hasActivity
                              ? 'var(--text-muted)'
                              : net >= 0
                                ? 'var(--positive)'
                                : 'var(--negative)',
                          }}
                        >
                          {hasActivity
                            ? `${net >= 0 ? '+' : ''}${formatCompactCurrency(net, currency)}`
                            : '—'}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Window Averages Footer */}
      {hasAnyData && (
        <div
          className="pt-3.5 border-t grid grid-cols-3 gap-4 text-xs"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <div style={{ color: 'var(--text-muted)' }}>Avg In / mo</div>
            <div
              className="font-mono tabular-nums text-sm font-semibold mt-0.5"
              style={{ color: 'var(--positive)' }}
            >
              {formatCompactCurrency(avgIn, currency)}
            </div>
          </div>
          <div>
            <div style={{ color: 'var(--text-muted)' }}>Avg Out / mo</div>
            <div
              className="font-mono tabular-nums text-sm font-semibold mt-0.5"
              style={{ color: 'var(--text-primary)' }}
            >
              {formatCompactCurrency(avgOut, currency)}
            </div>
          </div>
          <div>
            <div style={{ color: 'var(--text-muted)' }}>Avg Net / mo</div>
            <div
              className="font-mono tabular-nums text-sm font-semibold mt-0.5"
              style={{ color: avgNet >= 0 ? 'var(--positive)' : 'var(--negative)' }}
            >
              {avgNet >= 0 ? '+' : ''}
              {formatCompactCurrency(avgNet, currency)}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface CategorySpendingBreakdownProps {
  items: CategoryBreakdownItem[];
  monthLabel: string;
  currency: string;
  onViewMonthlySummary: () => void;
  onSelectCategory?: (category: string) => void;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number): Point2D {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeDonutArc(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngle: number,
  endAngle: number
): string {
  const sweep = Math.min(359.8, Math.max(0.5, endAngle - startAngle));
  const adjEnd = startAngle + sweep;
  const p1 = polarToCartesian(cx, cy, outerR, startAngle);
  const p2 = polarToCartesian(cx, cy, outerR, adjEnd);
  const p3 = polarToCartesian(cx, cy, innerR, adjEnd);
  const p4 = polarToCartesian(cx, cy, innerR, startAngle);
  const largeArc = sweep > 180 ? 1 : 0;

  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export const CategorySpendingBreakdown: React.FC<CategorySpendingBreakdownProps> = ({
  items,
  monthLabel,
  currency,
  onViewMonthlySummary,
  onSelectCategory,
}) => {
  const [hoveredCat, setHoveredCat] = useState<string | null>(null);
  const [showZeroCats, setShowZeroCats] = useState(false);

  const totalSpent = items.reduce((acc, item) => acc + item.spent, 0);
  const activeItems = items.filter((i) => i.spent > 0);
  const zeroItems = items.filter((i) => i.spent === 0);
  const visibleItems = showZeroCats ? items : activeItems;
  const maxCategorySpent = activeItems.length > 0 ? activeItems[0].spent : 1;

  const hoveredItem = hoveredCat
    ? items.find((i) => i.category === hoveredCat) || null
    : null;

  const donutArcs = useMemo(() => {
    if (totalSpent <= 0 || activeItems.length === 0) return [];
    const gapDeg = activeItems.length > 1 ? 2.4 : 0;
    let cursor = 0;
    return activeItems.map((item) => {
      const ratio = item.spent / totalSpent;
      const span = ratio * 360;
      const startAngle = cursor + gapDeg / 2;
      const endAngle = Math.max(startAngle + 0.8, cursor + span - gapDeg / 2);
      cursor += span;
      return {
        ...item,
        startAngle,
        endAngle,
        hex: CATEGORY_COLOR_HEX[item.colorToken] || '#0f766e',
        pct: Math.round(ratio * 100),
      };
    });
  }, [activeItems, totalSpent]);

  const sweepMaskRadius = 74;
  const sweepCircumference = 2 * Math.PI * sweepMaskRadius;
  const donutKey = `${monthLabel}-${Math.round(totalSpent)}-${activeItems.length}`;

  return (
    <div className="jg-card p-5 sm:p-6 flex flex-col justify-between gap-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
            Where It Went
          </h2>
          <p className="text-xs mt-0.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
            {monthLabel} · {activeItems.length} active{' '}
            {activeItems.length === 1 ? 'category' : 'categories'}
          </p>
        </div>
        <button
          type="button"
          onClick={onViewMonthlySummary}
          className="inline-flex items-center gap-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          style={{ color: 'var(--accent-text)' }}
        >
          All Months
          <ArrowUpRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {activeItems.length === 0 ? (
        <div
          className="h-[250px] flex flex-col items-center justify-center text-center border border-dashed rounded-xl px-4"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            borderColor: 'var(--border-strong)',
          }}
        >
          <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            No operating expenses in {monthLabel}
          </p>
          <p className="text-xs mt-1 max-w-xs" style={{ color: 'var(--text-secondary)' }}>
            Log a cash expense or upload a statement to see your category breakdown.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 sm:gap-6 items-center">
          {/* Donut Chart */}
          <div className="sm:col-span-5 flex flex-col items-center justify-center">
            <div className="relative w-48 h-48 sm:w-52 sm:h-52">
              <svg key={donutKey} viewBox="0 0 200 200" className="w-full h-full">
                <defs>
                  <mask id={`donutReveal-${donutKey.replace(/[^a-zA-Z0-9_-]/g, '')}`}>
                    <rect width="200" height="200" fill="black" />
                    <motion.circle
                      cx="100"
                      cy="100"
                      r={sweepMaskRadius}
                      fill="none"
                      stroke="white"
                      strokeWidth="44"
                      strokeDasharray={sweepCircumference}
                      initial={{ strokeDashoffset: sweepCircumference }}
                      animate={{ strokeDashoffset: 0 }}
                      transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
                      transform="rotate(-90 100 100)"
                    />
                  </mask>
                </defs>

                <circle
                  cx="100"
                  cy="100"
                  r="88"
                  fill="none"
                  stroke="var(--border-subtle)"
                  strokeWidth="1"
                />
                <circle
                  cx="100"
                  cy="100"
                  r="58"
                  fill="none"
                  stroke="var(--border-subtle)"
                  strokeWidth="1"
                />

                <g mask={`url(#donutReveal-${donutKey.replace(/[^a-zA-Z0-9_-]/g, '')})`}>
                  {donutArcs.map((arc) => {
                    const isFocused = hoveredCat === arc.category;
                    const isDimmed = hoveredCat !== null && !isFocused;
                    const outerR = isFocused ? 87 : 83;
                    const innerR = isFocused ? 62 : 63;

                    return (
                      <path
                        key={arc.category}
                        d={describeDonutArc(
                          100,
                          100,
                          outerR,
                          innerR,
                          arc.startAngle,
                          arc.endAngle
                        )}
                        fill={arc.hex}
                        onMouseEnter={() => setHoveredCat(arc.category)}
                        onMouseLeave={() => setHoveredCat(null)}
                        onClick={() => onSelectCategory?.(arc.category)}
                        className="cursor-pointer transition-all duration-150"
                        style={{ opacity: isDimmed ? 0.25 : 0.96 }}
                      />
                    );
                  })}
                </g>
              </svg>

              <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6 pointer-events-none">
                <span
                  className="text-[11px] font-medium truncate max-w-[110px]"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {hoveredItem ? hoveredItem.category.split(' & ')[0] : 'Total Out'}
                </span>
                <span
                  className="font-display text-xl font-bold tabular-nums mt-0.5"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {formatCompactCurrency(hoveredItem ? hoveredItem.spent : totalSpent, currency)}
                </span>
                <span
                  className="text-[11px] font-semibold tabular-nums mt-0.5"
                  style={{ color: 'var(--accent-text)' }}
                >
                  {hoveredItem && totalSpent > 0
                    ? `${Math.round((hoveredItem.spent / totalSpent) * 100)}% · ${hoveredItem.txCount} tx`
                    : `${activeItems.reduce((s, i) => s + i.txCount, 0)} entries`}
                </span>
              </div>
            </div>
          </div>

          {/* Ranked Category List */}
          <div className="sm:col-span-7 space-y-2.5">
            {visibleItems.map((item, idx) => {
              const sharePct = totalSpent > 0 ? Math.round((item.spent / totalSpent) * 100) : 0;
              const barPct =
                item.spent > 0 ? Math.max(4, Math.round((item.spent / maxCategorySpent) * 100)) : 0;
              const accentHex = CATEGORY_COLOR_HEX[item.colorToken] || '#0f766e';
              const isFocused = hoveredCat === item.category;
              const isDimmed = hoveredCat !== null && !isFocused;

              return (
                <button
                  key={item.category}
                  type="button"
                  onMouseEnter={() => setHoveredCat(item.category)}
                  onMouseLeave={() => setHoveredCat(null)}
                  onClick={() => onSelectCategory?.(item.category)}
                  className={`w-full text-left py-1 transition-opacity ${
                    isDimmed ? 'opacity-40' : 'opacity-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: accentHex }}
                      />
                      <span className="shrink-0" style={{ color: 'var(--text-secondary)' }}>
                        {getCategoryIcon(item.category, 'w-3.5 h-3.5')}
                      </span>
                      <span
                        className="text-xs font-semibold truncate"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {item.category}
                      </span>
                      <span className="text-[11px] whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
                        · {item.txCount}
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0 font-mono tabular-nums text-xs">
                      <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {formatCurrency(item.spent, currency)}
                      </span>
                      <span className="w-8 text-right" style={{ color: 'var(--text-muted)' }}>
                        {sharePct}%
                      </span>
                    </div>
                  </div>
                  <div
                    className="mt-1.5 h-1.5 w-full rounded-full overflow-hidden"
                    style={{ backgroundColor: 'var(--bg-subtle)' }}
                  >
                    <motion.div
                      key={`${donutKey}-${item.category}`}
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{
                        duration: 0.48,
                        delay: 0.08 + idx * 0.04,
                        ease: [0.16, 1, 0.3, 1],
                      }}
                      className="h-full rounded-full origin-left"
                      style={{
                        width: `${barPct}%`,
                        backgroundColor: accentHex,
                        opacity: isFocused ? 1 : 0.9,
                      }}
                    />
                  </div>
                </button>
              );
            })}

            {zeroItems.length > 0 && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowZeroCats((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-xs font-medium transition-colors py-1"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {showZeroCats ? (
                    <>
                      <ChevronUp className="w-3.5 h-3.5" />
                      Hide {zeroItems.length} $0 categories
                    </>
                  ) : (
                    <>
                      <ChevronDown className="w-3.5 h-3.5" />
                      Show {zeroItems.length} $0 categories
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
