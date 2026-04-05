import { useCallback, useEffect, useMemo, useState } from 'react'
import { TradingChart } from './components/TradingChart'
import {
  DEEP_HISTORY_BARS,
  MAX_KLINES_PER_REQUEST,
  fetchKlines,
  fetchKlinesDeep,
  mergeCandleHistory,
} from './lib/binance'
import { RR_MULTIPLIER, runBacktest } from './lib/backtest'
import {
  DEFAULT_STRATEGY_FLAGS,
  DEFAULT_THRESHOLD,
  WEIGHTS,
  computeScores,
  firstScoredBarIndex,
} from './lib/scoring'
import type { BarScore, Candle, Interval, StrategyFlags } from './types'
import './App.css'

const POLL_MS = 2000

const STRATEGY_LABELS: Record<keyof StrategyFlags, string> = {
  emaVwapTrend: 'EMA + VWAP',
  stochRsi: 'Stoch RSI',
  bollinger: 'Bollinger',
  volume: 'Volume',
  pattern: 'Patterns',
}

const STRATEGY_KEYS = Object.keys(STRATEGY_LABELS) as (keyof StrategyFlags)[]

function formatScoreBreakdown(b: BarScore['breakdown']): string {
  const parts: string[] = []
  if (b.emaVwapTrend !== 0) {
    parts.push(
      `EMA+VWAP ${b.emaVwapTrend > 0 ? '+' : ''}${b.emaVwapTrend}`
    )
  }
  if (b.stochRsi !== 0) {
    parts.push(`StochRSI ${b.stochRsi > 0 ? '+' : ''}${b.stochRsi}`)
  }
  if (b.bollinger !== 0) {
    parts.push(`BB ${b.bollinger > 0 ? '+' : ''}${b.bollinger}`)
  }
  if (b.volume !== 0) parts.push(`Vol ${b.volume > 0 ? '+' : ''}${b.volume}`)
  if (b.pattern !== 0) parts.push(`Pat ${b.pattern > 0 ? '+' : ''}${b.pattern}`)
  return parts.join(' · ') || '—'
}

export default function App() {
  const [symbol, setSymbol] = useState('BTCUSDT')
  const [interval, setInterval] = useState<Interval>('15m')
  const [threshold, setThreshold] = useState(DEFAULT_THRESHOLD)
  const [strategyFlags, setStrategyFlags] = useState<StrategyFlags>(() => ({
    ...DEFAULT_STRATEGY_FLAGS,
  }))
  const [candles, setCandles] = useState<Candle[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState<number | null>(null)

  /** Full history: paginated API (up to DEEP_HISTORY_BARS). Used on load / symbol / interval / Refresh. */
  const loadFull = useCallback(async () => {
    try {
      setError(null)
      setLoading(true)
      const data = await fetchKlinesDeep(symbol, interval, DEEP_HISTORY_BARS)
      setCandles(data)
      setLastUpdated(Date.now())
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [symbol, interval])

  /** Live tail: last N bars merged into existing history (keeps deep backtest window). */
  const loadPoll = useCallback(async () => {
    try {
      setError(null)
      const latest = await fetchKlines(symbol, interval, MAX_KLINES_PER_REQUEST)
      setCandles((prev) => {
        if (!prev?.length) return latest
        return mergeCandleHistory(prev, latest)
      })
      setLastUpdated(Date.now())
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [symbol, interval])

  useEffect(() => {
    void loadFull()
  }, [loadFull])

  useEffect(() => {
    const id = window.setInterval(() => void loadPoll(), POLL_MS)
    return () => window.clearInterval(id)
  }, [loadPoll])

  const scores = useMemo(() => {
    if (!candles?.length) return [] as (BarScore | null)[]
    return computeScores(candles, threshold, strategyFlags)
  }, [candles, threshold, strategyFlags])

  const backtest = useMemo(() => {
    if (!candles?.length) return null
    return runBacktest(candles, threshold, strategyFlags)
  }, [candles, threshold, strategyFlags])

  const anyStrategyOn = STRATEGY_KEYS.some((k) => strategyFlags[k])

  const closedIdx = useMemo(() => {
    if (!candles?.length) return -1
    return candles.length >= 2 ? candles.length - 2 : 0
  }, [candles])

  const latest =
    closedIdx >= 0 && scores[closedIdx] != null ? scores[closedIdx] : null

  return (
    <div className="app">
      <header className="toolbar">
        <div className="toolbar-brand">
          <span className="logo">Crypto Advisory</span>
          <span className="sub">
            Binance · advisory only
            {candles && candles.length > 0 && (
              <> · {candles.length.toLocaleString()} bars loaded</>
            )}
          </span>
        </div>
        <div className="toolbar-controls">
          <label className="field">
            <span>Symbol</span>
            <input
              value={symbol}
              onChange={(e) => setSymbol(e.target.value.toUpperCase())}
              spellCheck={false}
            />
          </label>
          <label className="field">
            <span>Interval</span>
            <select
              value={interval}
              onChange={(e) => setInterval(e.target.value as Interval)}
            >
              <option value="15m">15m</option>
              <option value="30m">30m</option>
              <option value="1h">1h</option>
            </select>
          </label>
          <label className="field">
            <span>Score threshold</span>
            <input
              type="number"
              min={1}
              max={20}
              value={threshold}
              onChange={(e) =>
                setThreshold(Math.max(1, parseInt(e.target.value, 10) || 1))
              }
            />
          </label>
          <button type="button" className="btn" onClick={() => void loadFull()}>
            Refresh
          </button>
        </div>
      </header>

      {error && <div className="banner error">{error}</div>}

      <main className="main">
        <section className="chart-section">
          {loading && !candles?.length ? (
            <div className="placeholder">Loading market data…</div>
          ) : candles?.length ? (
            <TradingChart
              key={`${symbol}-${interval}`}
              candles={candles}
              scores={scores}
            />
          ) : (
            <div className="placeholder">No data</div>
          )}
        </section>

        <aside className="sidebar">
          <div className="panel">
            <h2>Live score (previous closed bar)</h2>
            {latest ? (
              <>
                <div className={`score-total ${latest.total >= 0 ? 'bull' : 'bear'}`}>
                  {latest.total > 0 ? '+' : ''}
                  {latest.total}
                </div>
                <p className="score-meta">
                  Signal:{' '}
                  <strong>
                    {latest.signal === 'buy'
                      ? 'BUY'
                      : latest.signal === 'sell'
                        ? 'SELL'
                        : 'None'}
                  </strong>
                </p>
                <p className="breakdown">{formatScoreBreakdown(latest.breakdown)}</p>
              </>
            ) : (
              <p className="muted">Need more history (indicators warm-up).</p>
            )}
          </div>

          <div className="panel strategy-panel">
            <div className="strategy-panel-head">
              <h2>Active strategies</h2>
              <button
                type="button"
                className="link-btn"
                onClick={() =>
                  setStrategyFlags({ ...DEFAULT_STRATEGY_FLAGS })
                }
              >
                All on
              </button>
            </div>
            <p className="muted small">
              Turn modules off to remove them from the score, chart markers, and
              backtest. Any combination works.
            </p>
            <div className="strategy-toggle-grid" role="group" aria-label="Strategies">
              {STRATEGY_KEYS.map((key) => (
                <button
                  key={key}
                  type="button"
                  className={`strategy-toggle ${strategyFlags[key] ? 'is-on' : 'is-off'}`}
                  aria-pressed={strategyFlags[key]}
                  onClick={() =>
                    setStrategyFlags((f) => ({ ...f, [key]: !f[key] }))
                  }
                >
                  {STRATEGY_LABELS[key]}
                </button>
              ))}
            </div>
            {!anyStrategyOn && (
              <p className="strategy-warning">
                All modules are off — total score stays 0; no buy/sell markers
                or backtest entries.
              </p>
            )}
          </div>

          <div className="panel backtest-panel">
            <h2>
              Backtest (±{threshold} · 1:{RR_MULTIPLIER} R:R)
            </h2>
            {backtest ? (
              <>
                <p className="muted small">
                  History: up to {DEEP_HISTORY_BARS.toLocaleString()} bars (paginated
                  Binance API). Same threshold (±{threshold}) and{' '}
                  <strong>active strategies</strong> as the chart. Enter at signal
                  close when |score| ≥ {threshold}.
                  Stop = 1× ATR(14) at entry; target
                  = {RR_MULTIPLIER}× ATR (1:{RR_MULTIPLIER}). One position at a time;
                  if SL and TP both touch the same bar, SL is assumed first. Trades
                  that do not hit SL/TP exit at the last bar close (marked “EOD”).
                </p>
                <dl className="backtest-stats">
                  <div>
                    <dt>Signal bars (±threshold)</dt>
                    <dd>{backtest.signalBars}</dd>
                  </div>
                  <div>
                    <dt>Trades executed</dt>
                    <dd>{backtest.tradesExecuted}</dd>
                  </div>
                  <div>
                    <dt>Take profits / stop losses</dt>
                    <dd>
                      {backtest.takeProfits} / {backtest.stopLosses}
                    </dd>
                  </div>
                  <div>
                    <dt>Win rate (TP vs SL only)</dt>
                    <dd>
                      {backtest.winRateTpSl != null
                        ? `${(backtest.winRateTpSl * 100).toFixed(1)}%`
                        : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt>EOD exits (no SL/TP)</dt>
                    <dd>{backtest.endOfDataExits}</dd>
                  </div>
                  <div>
                    <dt>Net result (R units)</dt>
                    <dd
                      className={
                        backtest.netR >= 0 ? 'backtest-pos' : 'backtest-neg'
                      }
                    >
                      {backtest.netR >= 0 ? '+' : ''}
                      {backtest.netR.toFixed(2)} R
                    </dd>
                  </div>
                  <div>
                    <dt>Avg R / trade</dt>
                    <dd>
                      {backtest.avgRPerTrade != null
                        ? `${backtest.avgRPerTrade >= 0 ? '+' : ''}${backtest.avgRPerTrade.toFixed(3)}`
                        : '—'}
                    </dd>
                  </div>
                </dl>
              </>
            ) : (
              <p className="muted">Load data to run backtest.</p>
            )}
          </div>

          <div className="panel legend">
            <h2>Scoring legend</h2>
            <p className="muted small">
              Each enabled module adds positive (bullish) or negative (bearish)
              points. A chart marker appears only when the <strong>sum</strong>{' '}
              reaches ±threshold ({threshold}). Use toggles above to include or
              exclude modules.
            </p>
            <ul className="legend-list">
              <li>
                <span className="w">±{WEIGHTS.emaVwapTrend}</span>
                <span>
                  <strong>Trend (20 EMA + VWAP)</strong> — Bullish when close is
                  above <em>both</em> EMA20 and session VWAP; bearish when below
                  both. VWAP resets each UTC day.
                </span>
              </li>
              <li>
                <span className="w">±{WEIGHTS.stochRsi}</span>
                <span>
                  <strong>Stochastic RSI</strong> — %K crosses above %D while
                  %D &lt; 30 (oversold) for buys; %K crosses below %D while %D
                  &gt; 70 (overbought) for sells.
                </span>
              </li>
              <li>
                <span className="w">±{WEIGHTS.bollinger}</span>
                <span>
                  <strong>Bollinger expansion</strong> — Band width increases vs
                  the prior bar; breakout: close above prior upper band (bull) or
                  below prior lower band (bear). Bands: SMA20 ± 2σ.
                </span>
              </li>
              <li>
                <span className="w">±{WEIGHTS.volume}</span>
                <span>
                  <strong>Volume confirmation</strong> — Volume &gt; 1.75× 20-bar
                  average with a bullish candle and higher close (buy pressure),
                  or bearish candle and lower close (sell pressure).
                </span>
              </li>
              <li>
                <span className="w">±{WEIGHTS.pattern}</span>
                <span>
                  <strong>Patterns</strong> — Engulfing, hammer, shooting star
                  as extra confirmation (same rules as before).
                </span>
              </li>
            </ul>
            <p className="muted small">
              Bars before index {firstScoredBarIndex()} are not fully scored
              (warm-up for moving averages).
            </p>
          </div>

          <div className="panel disclaimer">
            <p>
              For education only. Not financial advice. Past signals do not
              predict future prices. Binance public API; check rate limits.
            </p>
            {lastUpdated && (
              <p className="muted small">
                Last fetch: {new Date(lastUpdated).toLocaleString()} · poll{' '}
                {POLL_MS / 1000}s
              </p>
            )}
          </div>
        </aside>
      </main>
    </div>
  )
}
