import type { Candle } from '../types'

export type PatternKind =
  | 'bull_engulf'
  | 'bear_engulf'
  | 'hammer'
  | 'shooting_star'
  | 'none'

export interface PatternResult {
  kind: PatternKind
  /** +1 bullish, -1 bearish, 0 none */
  scoreDir: -1 | 0 | 1
}

function body(o: number, c: number): number {
  return Math.abs(c - o)
}

/**
 * Single-candle and two-candle patterns (no lookahead).
 */
export function detectPattern(candles: Candle[], i: number): PatternResult {
  if (i < 1) return { kind: 'none', scoreDir: 0 }

  const c = candles[i]
  const p = candles[i - 1]
  const o = c.open,
    cl = c.close,
    h = c.high,
    l = c.low
  const range = h - l
  if (range <= 0) return { kind: 'none', scoreDir: 0 }

  const bod = body(o, cl)
  const upper = h - Math.max(o, cl)
  const lower = Math.min(o, cl) - l

  // Engulfing (two-candle)
  const pBear = p.close < p.open
  const pBull = p.close > p.open
  const cBull = cl > o
  const cBear = cl < o

  if (pBear && cBull && o <= p.close && cl >= p.open && bod > 0) {
    return { kind: 'bull_engulf', scoreDir: 1 }
  }
  if (pBull && cBear && o >= p.close && cl <= p.open && bod > 0) {
    return { kind: 'bear_engulf', scoreDir: -1 }
  }

  // Hammer: long lower wick, small upper wick (bullish reversal cue)
  if (bod > 0 && lower >= 2 * bod && upper <= bod * 0.5) {
    return { kind: 'hammer', scoreDir: 1 }
  }

  // Shooting star: long upper wick, small lower wick
  if (bod > 0 && upper >= 2 * bod && lower <= bod * 0.5) {
    return { kind: 'shooting_star', scoreDir: -1 }
  }

  return { kind: 'none', scoreDir: 0 }
}
