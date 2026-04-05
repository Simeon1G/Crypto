import type { Candle, Interval } from '../types'

const BASE = 'https://api.binance.com/api/v3/klines'

/** Binance max klines per request */
export const MAX_KLINES_PER_REQUEST = 1000

/** Default depth for deep history (multiple API calls, max 1000 per request) */
export const DEEP_HISTORY_BARS = 10000

type RawKlineRow = [number, string, string, string, string, string]

function mapRows(raw: RawKlineRow[]): Candle[] {
  return raw.map((row) => ({
    time: Math.floor(row[0] / 1000) as number,
    open: parseFloat(row[1]),
    high: parseFloat(row[2]),
    low: parseFloat(row[3]),
    close: parseFloat(row[4]),
    volume: parseFloat(row[5]),
  }))
}

/** Single request; max 1000 bars */
export async function fetchKlines(
  symbol: string,
  interval: Interval,
  limit = MAX_KLINES_PER_REQUEST
): Promise<Candle[]> {
  const u = new URL(BASE)
  u.searchParams.set('symbol', symbol.toUpperCase())
  u.searchParams.set('interval', interval)
  u.searchParams.set('limit', String(Math.min(limit, MAX_KLINES_PER_REQUEST)))

  const res = await fetch(u.toString())
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`Binance ${res.status}: ${text}`)
  }

  const raw = (await res.json()) as RawKlineRow[]
  return mapRows(raw)
}

async function fetchKlinesBefore(
  symbol: string,
  interval: Interval,
  endTimeMs: number,
  limit = MAX_KLINES_PER_REQUEST
): Promise<Candle[]> {
  const u = new URL(BASE)
  u.searchParams.set('symbol', symbol.toUpperCase())
  u.searchParams.set('interval', interval)
  u.searchParams.set('limit', String(limit))
  u.searchParams.set('endTime', String(endTimeMs))

  const res = await fetch(u.toString())
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`Binance ${res.status}: ${text}`)
  }

  const raw = (await res.json()) as RawKlineRow[]
  return mapRows(raw)
}

const BETWEEN_PAGE_MS = 80

/**
 * Loads up to `targetBars` most recent candles by paging backwards (1000 per call).
 */
export async function fetchKlinesDeep(
  symbol: string,
  interval: Interval,
  targetBars = DEEP_HISTORY_BARS
): Promise<Candle[]> {
  const first = await fetchKlines(symbol, interval, MAX_KLINES_PER_REQUEST)
  if (first.length === 0) return []

  let combined = [...first]

  while (combined.length < targetBars) {
    const oldest = combined[0]
    const endTimeMs = oldest.time * 1000 - 1
    await new Promise((r) => setTimeout(r, BETWEEN_PAGE_MS))

    const older = await fetchKlinesBefore(symbol, interval, endTimeMs, MAX_KLINES_PER_REQUEST)
    if (older.length === 0) break

    combined = [...older, ...combined]

    if (older.length < MAX_KLINES_PER_REQUEST) break
  }

  if (combined.length > targetBars) {
    combined = combined.slice(-targetBars)
  }

  return combined
}

/**
 * Merge deep history with a fresh tail chunk (e.g. last 1000 from poll).
 * Drops any `prev` bars at or after the oldest time in `latest` so the tail updates.
 */
export function mergeCandleHistory(prev: Candle[], latest: Candle[]): Candle[] {
  if (latest.length === 0) return prev
  const tCut = latest[0].time
  const head = prev.filter((c) => c.time < tCut)
  return [...head, ...latest]
}
