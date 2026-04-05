import type { BarScore, Candle, ScoreBreakdown, StrategyFlags } from '../types'
import {
  bandWidth,
  bollingerBands,
  ema,
  sma,
  stochasticRsi,
  vwap,
} from './indicators'
import { detectPattern } from './patterns'

/**
 * Practical combo weights (direction: bull +, bear −):
 * Trend (20 EMA + VWAP), Entry (Stoch RSI + BB), Confirmation (volume, patterns)
 */
export const WEIGHTS = {
  emaVwapTrend: 3,
  stochRsi: 3,
  bollinger: 2,
  volume: 2,
  pattern: 1,
} as const

export const DEFAULT_THRESHOLD = 7

export const DEFAULT_STRATEGY_FLAGS: StrategyFlags = {
  emaVwapTrend: true,
  stochRsi: true,
  bollinger: true,
  volume: true,
  pattern: true,
}

const VOL_SPIKE_MULT = 1.75
const VOL_LOOKBACK = 20
const EMA_TREND = 20
const BB_PERIOD = 20
const BB_MULT = 2
const RSI_LEN = 14
const STOCH_LEN = 14
const K_SMOOTH = 3
const D_SMOOTH = 3

function emptyBreakdown(): ScoreBreakdown {
  return {
    emaVwapTrend: 0,
    stochRsi: 0,
    bollinger: 0,
    volume: 0,
    pattern: 0,
  }
}

export function computeScores(
  candles: Candle[],
  threshold = DEFAULT_THRESHOLD,
  flags: StrategyFlags = DEFAULT_STRATEGY_FLAGS
): (BarScore | null)[] {
  const n = candles.length
  const closes = candles.map((c) => c.close)
  const vols = candles.map((c) => c.volume)

  const ema20 = ema(closes, EMA_TREND)
  const vw = vwap(candles)
  const { upper, lower } = bollingerBands(closes, BB_PERIOD, BB_MULT)
  const width = bandWidth(upper, lower)
  const { k: stochK, d: stochD } = stochasticRsi(
    closes,
    RSI_LEN,
    STOCH_LEN,
    K_SMOOTH,
    D_SMOOTH
  )
  const volSma = sma(vols, VOL_LOOKBACK)

  const start = Math.max(
    50,
    BB_PERIOD + 3,
    RSI_LEN + STOCH_LEN + K_SMOOTH + D_SMOOTH + 2
  )
  const out: (BarScore | null)[] = new Array(n).fill(null)

  for (let i = start; i < n; i++) {
    const bd = emptyBreakdown()
    const c = candles[i]
    const prev = candles[i - 1]

    // —— Trend: 20 EMA + VWAP ——
    if (flags.emaVwapTrend) {
      const e20 = ema20[i]
      const v = vw[i]
      if (!Number.isNaN(e20) && !Number.isNaN(v)) {
        const bullTrend = c.close > e20 && c.close > v
        const bearTrend = c.close < e20 && c.close < v
        if (bullTrend) bd.emaVwapTrend = WEIGHTS.emaVwapTrend
        else if (bearTrend) bd.emaVwapTrend = -WEIGHTS.emaVwapTrend
      }
    }

    // —— Stochastic RSI cross ——
    if (flags.stochRsi) {
      const k0 = stochK[i]
      const k1 = stochK[i - 1]
      const d0 = stochD[i]
      const d1 = stochD[i - 1]
      if (
        !Number.isNaN(k0) &&
        !Number.isNaN(k1) &&
        !Number.isNaN(d0) &&
        !Number.isNaN(d1)
      ) {
        const crossUp = k1 <= d1 && k0 > d0
        const crossDn = k1 >= d1 && k0 < d0
        const oversoldZone = d0 < 30
        const overboughtZone = d0 > 70
        if (crossUp && oversoldZone) bd.stochRsi = WEIGHTS.stochRsi
        else if (crossDn && overboughtZone) bd.stochRsi = -WEIGHTS.stochRsi
      }
    }

    // —— Bollinger: expansion + breakout direction ——
    if (flags.bollinger) {
      const w0 = width[i]
      const w1 = width[i - 1]
      const upPrev = upper[i - 1]
      const loPrev = lower[i - 1]
      if (
        !Number.isNaN(w0) &&
        !Number.isNaN(w1) &&
        w1 > 0 &&
        !Number.isNaN(upPrev) &&
        !Number.isNaN(loPrev)
      ) {
        const widening = w0 > w1 * 1.02
        if (widening) {
          if (c.close > upPrev) bd.bollinger = WEIGHTS.bollinger
          else if (c.close < loPrev) bd.bollinger = -WEIGHTS.bollinger
        }
      }
    }

    // —— Volume spike + direction ——
    if (flags.volume) {
      const vs = volSma[i]
      const spike =
        !Number.isNaN(vs) && vs > 0 && c.volume > vs * VOL_SPIKE_MULT
      if (spike) {
        const bullBar = c.close > c.open && c.close > prev.close
        const bearBar = c.close < c.open && c.close < prev.close
        if (bullBar) bd.volume = WEIGHTS.volume
        else if (bearBar) bd.volume = -WEIGHTS.volume
      }
    }

    if (flags.pattern) {
      const pat = detectPattern(candles, i)
      if (pat.scoreDir === 1) bd.pattern = WEIGHTS.pattern
      else if (pat.scoreDir === -1) bd.pattern = -WEIGHTS.pattern
    }

    const total =
      bd.emaVwapTrend +
      bd.stochRsi +
      bd.bollinger +
      bd.volume +
      bd.pattern

    let signal: 'buy' | 'sell' | null = null
    if (total >= threshold) signal = 'buy'
    else if (total <= -threshold) signal = 'sell'

    out[i] = {
      time: c.time,
      total,
      breakdown: bd,
      signal,
    }
  }

  return out
}

export function firstScoredBarIndex(): number {
  return Math.max(
    50,
    BB_PERIOD + 3,
    RSI_LEN + STOCH_LEN + K_SMOOTH + D_SMOOTH + 2
  )
}
