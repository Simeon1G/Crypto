import type { Candle } from '../types'

/** Simple moving average; first period-1 entries are NaN */
export function sma(values: number[], period: number): number[] {
  const out: number[] = []
  let sum = 0
  for (let i = 0; i < values.length; i++) {
    sum += values[i]
    if (i >= period) sum -= values[i - period]
    out.push(i >= period - 1 ? sum / period : NaN)
  }
  return out
}

/** Exponential moving average */
export function ema(values: number[], period: number): number[] {
  const out: number[] = new Array(values.length).fill(NaN)
  if (values.length < period) return out
  const k = 2 / (period + 1)
  let sum = 0
  for (let i = 0; i < period; i++) sum += values[i]
  out[period - 1] = sum / period
  for (let i = period; i < values.length; i++) {
    out[i] = values[i] * k + out[i - 1]! * (1 - k)
  }
  return out
}

/** Wilder RSI */
export function rsi(closes: number[], period = 14): number[] {
  const out: number[] = new Array(closes.length).fill(NaN)
  if (closes.length < period + 1) return out

  let avgGain = 0
  let avgLoss = 0
  for (let i = 1; i <= period; i++) {
    const ch = closes[i] - closes[i - 1]
    if (ch >= 0) avgGain += ch
    else avgLoss -= ch
  }
  avgGain /= period
  avgLoss /= period

  const rs = avgLoss === 0 ? 100 : avgGain / avgLoss
  out[period] = 100 - 100 / (1 + rs)

  for (let i = period + 1; i < closes.length; i++) {
    const ch = closes[i] - closes[i - 1]
    const g = ch > 0 ? ch : 0
    const l = ch < 0 ? -ch : 0
    avgGain = (avgGain * (period - 1) + g) / period
    avgLoss = (avgLoss * (period - 1) + l) / period
    const RS = avgLoss === 0 ? 100 : avgGain / avgLoss
    out[i] = 100 - 100 / (1 + RS)
  }
  return out
}

/** Session VWAP: resets each UTC calendar day */
export function vwap(candles: Candle[]): number[] {
  const out: number[] = new Array(candles.length).fill(NaN)
  let dayKey = ''
  let cumPV = 0
  let cumV = 0
  for (let i = 0; i < candles.length; i++) {
    const d = new Date(candles[i].time * 1000)
    const key = `${d.getUTCFullYear()}-${d.getUTCMonth()}-${d.getUTCDate()}`
    if (key !== dayKey) {
      dayKey = key
      cumPV = 0
      cumV = 0
    }
    const tp = (candles[i].high + candles[i].low + candles[i].close) / 3
    const v = candles[i].volume
    cumPV += tp * v
    cumV += v
    if (cumV > 0) out[i] = cumPV / cumV
  }
  return out
}

export interface BollingerResult {
  middle: number[]
  upper: number[]
  lower: number[]
}

/** Bollinger Bands on closes; middle = SMA(period) */
export function bollingerBands(
  closes: number[],
  period: number,
  mult: number
): BollingerResult {
  const middle = sma(closes, period)
  const upper: number[] = new Array(closes.length).fill(NaN)
  const lower: number[] = new Array(closes.length).fill(NaN)
  for (let i = period - 1; i < closes.length; i++) {
    let sum = 0
    let sumSq = 0
    for (let j = i - period + 1; j <= i; j++) {
      const c = closes[j]
      sum += c
      sumSq += c * c
    }
    const mean = sum / period
    const variance = Math.max(0, sumSq / period - mean * mean)
    const std = Math.sqrt(variance)
    upper[i] = mean + mult * std
    lower[i] = mean - mult * std
  }
  return { middle, upper, lower }
}

export interface StochRsiResult {
  k: number[]
  d: number[]
}

/**
 * Stochastic RSI: RSI → stochastic over stochLen, then %K / %D smoothing.
 */
export function stochasticRsi(
  closes: number[],
  rsiLen = 14,
  stochLen = 14,
  kSmooth = 3,
  dSmooth = 3
): StochRsiResult {
  const n = closes.length
  const rsiVal = rsi(closes, rsiLen)
  const raw: number[] = new Array(n).fill(NaN)

  const firstRsi = rsiLen
  const firstRaw = firstRsi + stochLen - 1

  for (let i = firstRaw; i < n; i++) {
    let minR = Infinity
    let maxR = -Infinity
    for (let j = i - stochLen + 1; j <= i; j++) {
      const rv = rsiVal[j]
      if (!Number.isNaN(rv)) {
        minR = Math.min(minR, rv)
        maxR = Math.max(maxR, rv)
      }
    }
    const rv = rsiVal[i]
    if (Number.isNaN(rv) || minR === Infinity) continue
    const denom = maxR - minR
    raw[i] = denom === 0 ? 50 : (100 * (rv - minR)) / denom
  }

  const k = smaWindowFinite(raw, kSmooth)
  const d = smaWindowFinite(k, dSmooth)
  return { k, d }
}

/** Band width (upper − lower) */
export function bandWidth(upper: number[], lower: number[]): number[] {
  return upper.map((u, i) =>
    Number.isNaN(u) || Number.isNaN(lower[i]) ? NaN : u - lower[i]
  )
}

/** Wilder ATR (average true range) */
export function atr(candles: Candle[], period = 14): number[] {
  const n = candles.length
  const tr: number[] = new Array(n).fill(0)
  for (let i = 0; i < n; i++) {
    const h = candles[i].high
    const l = candles[i].low
    if (i === 0) {
      tr[i] = h - l
    } else {
      const pc = candles[i - 1].close
      tr[i] = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc))
    }
  }
  const out: number[] = new Array(n).fill(NaN)
  if (n < period) return out
  let sum = 0
  for (let i = 0; i < period; i++) sum += tr[i]
  out[period - 1] = sum / period
  for (let i = period; i < n; i++) {
    out[i] = (out[i - 1]! * (period - 1) + tr[i]) / period
  }
  return out
}

/** SMA over a window only when all values in the window are finite */
function smaWindowFinite(values: number[], period: number): number[] {
  const out: number[] = new Array(values.length).fill(NaN)
  for (let i = period - 1; i < values.length; i++) {
    let sum = 0
    for (let j = i - period + 1; j <= i; j++) {
      const v = values[j]
      if (Number.isNaN(v)) {
        sum = NaN
        break
      }
      sum += v
    }
    if (!Number.isNaN(sum)) out[i] = sum / period
  }
  return out
}
