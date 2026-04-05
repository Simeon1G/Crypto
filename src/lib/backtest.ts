import type { Candle, StrategyFlags } from '../types'
import { atr } from './indicators'
import {
  DEFAULT_STRATEGY_FLAGS,
  computeScores,
  firstScoredBarIndex,
} from './scoring'

/** Risk : reward (reward = RR_MULTIPLIER × risk); 1 = 1:1 R:R */
export const RR_MULTIPLIER = 1

const ATR_PERIOD = 14

export type ExitKind = 'takeProfit' | 'stopLoss' | 'endOfData'

export interface SimulatedTrade {
  entryIdx: number
  exitIdx: number
  side: 'long' | 'short'
  entryPrice: number
  exitPrice: number
  riskAmount: number
  pnlR: number
  exitKind: ExitKind
}

export interface BacktestResult {
  threshold: number
  riskReward: string
  /** Signals that met ±threshold (may overlap / skip) */
  signalBars: number
  /** Trades actually simulated (flat account, sequential) */
  tradesExecuted: number
  takeProfits: number
  stopLosses: number
  endOfDataExits: number
  /** Among TP+SL only */
  winRateTpSl: number | null
  /** Sum of pnlR across all executed trades */
  netR: number
  /** netR / tradesExecuted */
  avgRPerTrade: number | null
  trades: SimulatedTrade[]
}

/**
 * Forward simulation: entry at signal close, risk = ATR(14) at entry,
 * SL = 1R, TP = RR_MULTIPLIER×R. Intrabar: if both SL and TP touched, SL first (conservative).
 */
function simulateFromEntry(
  candles: Candle[],
  entryIdx: number,
  side: 'long' | 'short',
  risk: number
): { exitIdx: number; exitPrice: number; pnlR: number; exitKind: ExitKind } {
  const n = candles.length
  const entry = candles[entryIdx].close
  if (risk <= 0 || Number.isNaN(risk)) {
    return {
      exitIdx: entryIdx,
      exitPrice: entry,
      pnlR: 0,
      exitKind: 'endOfData',
    }
  }

  const reward = RR_MULTIPLIER * risk
  let sl: number
  let tp: number
  if (side === 'long') {
    sl = entry - risk
    tp = entry + reward
  } else {
    sl = entry + risk
    tp = entry - reward
  }

  for (let j = entryIdx + 1; j < n; j++) {
    const { high, low } = candles[j]
    if (side === 'long') {
      const hitSl = low <= sl
      const hitTp = high >= tp
      if (hitSl && hitTp) {
        return { exitIdx: j, exitPrice: sl, pnlR: -1, exitKind: 'stopLoss' }
      }
      if (hitSl) {
        return { exitIdx: j, exitPrice: sl, pnlR: -1, exitKind: 'stopLoss' }
      }
      if (hitTp) {
        return { exitIdx: j, exitPrice: tp, pnlR: RR_MULTIPLIER, exitKind: 'takeProfit' }
      }
    } else {
      const hitSl = high >= sl
      const hitTp = low <= tp
      if (hitSl && hitTp) {
        return { exitIdx: j, exitPrice: sl, pnlR: -1, exitKind: 'stopLoss' }
      }
      if (hitSl) {
        return { exitIdx: j, exitPrice: sl, pnlR: -1, exitKind: 'stopLoss' }
      }
      if (hitTp) {
        return { exitIdx: j, exitPrice: tp, pnlR: RR_MULTIPLIER, exitKind: 'takeProfit' }
      }
    }
  }

  const lastClose = candles[n - 1].close
  let pnlR: number
  if (side === 'long') {
    pnlR = (lastClose - entry) / risk
  } else {
    pnlR = (entry - lastClose) / risk
  }
  return {
    exitIdx: n - 1,
    exitPrice: lastClose,
    pnlR,
    exitKind: 'endOfData',
  }
}

/**
 * @param signalThreshold Same as chart signals: buy when total ≥ threshold, sell when ≤ −threshold
 * @param strategyFlags Disabled modules contribute 0 to the score (same as chart).
 */
export function runBacktest(
  candles: Candle[],
  signalThreshold: number,
  strategyFlags: StrategyFlags = DEFAULT_STRATEGY_FLAGS
): BacktestResult {
  const n = candles.length
  const start = firstScoredBarIndex()
  const scores = computeScores(candles, signalThreshold, strategyFlags)
  const atrArr = atr(candles, ATR_PERIOD)

  let signalBars = 0
  for (let i = start; i < n; i++) {
    if (scores[i]?.signal) signalBars++
  }

  const trades: SimulatedTrade[] = []
  let nextBar = start

  for (let i = start; i < n; i++) {
    if (i < nextBar) continue
    const s = scores[i]
    if (!s?.signal) continue

    const riskAmt = atrArr[i]
    if (riskAmt <= 0 || Number.isNaN(riskAmt)) continue

    const side: 'long' | 'short' = s.signal === 'buy' ? 'long' : 'short'
    const entryPrice = candles[i].close

    const sim = simulateFromEntry(candles, i, side, riskAmt)

    trades.push({
      entryIdx: i,
      exitIdx: sim.exitIdx,
      side,
      entryPrice,
      exitPrice: sim.exitPrice,
      riskAmount: riskAmt,
      pnlR: sim.pnlR,
      exitKind: sim.exitKind,
    })

    nextBar = sim.exitIdx + 1
  }

  let takeProfits = 0
  let stopLosses = 0
  let endOfDataExits = 0
  let netR = 0

  for (const t of trades) {
    netR += t.pnlR
    if (t.exitKind === 'takeProfit') takeProfits++
    else if (t.exitKind === 'stopLoss') stopLosses++
    else endOfDataExits++
  }

  const resolved = takeProfits + stopLosses
  const winRateTpSl =
    resolved > 0 ? takeProfits / resolved : null

  return {
    threshold: signalThreshold,
    riskReward: `1 : ${RR_MULTIPLIER}`,
    signalBars,
    tradesExecuted: trades.length,
    takeProfits,
    stopLosses,
    endOfDataExits,
    winRateTpSl,
    netR,
    avgRPerTrade: trades.length > 0 ? netR / trades.length : null,
    trades,
  }
}
