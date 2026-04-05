export interface Candle {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export type Interval = '15m' | '30m' | '1h'

/** Which scoring modules participate in the total (and signals / backtest). */
export interface StrategyFlags {
  emaVwapTrend: boolean
  stochRsi: boolean
  bollinger: boolean
  volume: boolean
  pattern: boolean
}

export interface ScoreBreakdown {
  /** 20 EMA + VWAP trend alignment */
  emaVwapTrend: number
  /** Stochastic RSI %K / %D cross */
  stochRsi: number
  /** Bollinger band expansion + breakout direction */
  bollinger: number
  volume: number
  pattern: number
}

export interface BarScore {
  time: number
  total: number
  breakdown: ScoreBreakdown
  signal: 'buy' | 'sell' | null
}
