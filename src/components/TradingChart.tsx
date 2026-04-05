import { useEffect, useRef } from 'react'
import {
  CandlestickSeries,
  ColorType,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
  type ITimeScaleApi,
  type UTCTimestamp,
} from 'lightweight-charts'
import type { BarScore, Candle } from '../types'
import { bollingerBands, ema, stochasticRsi, vwap } from '../lib/indicators'

/** How many recent bars to show on first open (right edge = latest candle). */
const INITIAL_VISIBLE_BARS = 140

/**
 * Pins the viewport to the latest bars synchronously.
 * Async scroll races effect re-runs (e.g. scores) that snapshot/restore the range.
 */
function applyRightAnchoredRange(ts: ITimeScaleApi<Time>, barCount: number) {
  if (barCount <= 0) return
  const lastIdx = barCount - 1
  const span = Math.min(INITIAL_VISIBLE_BARS, barCount)
  const from = Math.max(0, lastIdx - span + 1)
  ts.setVisibleLogicalRange({ from, to: lastIdx })
}

type ChartHandles = {
  chart: IChartApi
  candle: ISeriesApi<'Candlestick'>
  ema9: ISeriesApi<'Line'>
  ema20: ISeriesApi<'Line'>
  ema50: ISeriesApi<'Line'>
  vwap: ISeriesApi<'Line'>
  bbUpper: ISeriesApi<'Line'>
  bbLower: ISeriesApi<'Line'>
  volume: ISeriesApi<'Histogram'>
  stochK: ISeriesApi<'Line'>
  stochD: ISeriesApi<'Line'>
  markers: ISeriesMarkersPluginApi<Time>
}

interface Props {
  candles: Candle[]
  scores: (BarScore | null)[]
  excludeFormingCandle?: boolean
}

export function TradingChart({
  candles,
  scores,
  excludeFormingCandle = true,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const handlesRef = useRef<ChartHandles | null>(null)
  const hasAppliedInitialFitRef = useRef(false)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    const w = el.clientWidth
    const h = Math.max(el.clientHeight, 320)

    const chart = createChart(el, {
      width: w,
      height: h,
      layout: {
        background: { type: ColorType.Solid, color: '#131722' },
        textColor: '#b2b5be',
        fontSize: 12,
      },
      grid: {
        vertLines: { color: '#2a2e39' },
        horzLines: { color: '#2a2e39' },
      },
      crosshair: { mode: 1 },
      rightPriceScale: { borderColor: '#2a2e39' },
      timeScale: {
        borderColor: '#2a2e39',
        timeVisible: true,
        secondsVisible: false,
      },
    })

    const candle = chart.addSeries(CandlestickSeries, {
      upColor: '#26a69a',
      downColor: '#ef5350',
      borderVisible: false,
      wickUpColor: '#26a69a',
      wickDownColor: '#ef5350',
    })

    const ema9 = chart.addSeries(LineSeries, {
      color: '#fbc02d',
      lineWidth: 1,
      title: 'EMA 9',
      priceLineVisible: false,
      lastValueVisible: true,
    })

    const ema20 = chart.addSeries(LineSeries, {
      color: '#ff9800',
      lineWidth: 2,
      title: 'EMA 20',
      priceLineVisible: false,
      lastValueVisible: true,
    })

    const ema50 = chart.addSeries(LineSeries, {
      color: '#2196f3',
      lineWidth: 1,
      title: 'EMA 50',
      priceLineVisible: false,
      lastValueVisible: true,
    })

    const vwapSeries = chart.addSeries(LineSeries, {
      color: '#e040fb',
      lineWidth: 2,
      title: 'VWAP',
      priceLineVisible: false,
      lastValueVisible: true,
    })

    const bbUpper = chart.addSeries(LineSeries, {
      color: '#787b86',
      lineWidth: 1,
      lineStyle: LineStyle.Dotted,
      title: 'BB upper',
      priceLineVisible: false,
      lastValueVisible: false,
    })

    const bbLower = chart.addSeries(LineSeries, {
      color: '#787b86',
      lineWidth: 1,
      lineStyle: LineStyle.Dotted,
      title: 'BB lower',
      priceLineVisible: false,
      lastValueVisible: false,
    })

    const volume = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: 'vol',
      base: 0,
    })

    chart.priceScale('vol').applyOptions({
      scaleMargins: { top: 0.75, bottom: 0 },
    })

    candle.priceScale().applyOptions({
      scaleMargins: { top: 0.05, bottom: 0.2 },
    })

    const stochK = chart.addSeries(
      LineSeries,
      {
        color: '#26a69a',
        lineWidth: 2,
        title: 'Stoch RSI %K',
        priceLineVisible: false,
        lastValueVisible: true,
      },
      1
    )

    const stochD = chart.addSeries(
      LineSeries,
      {
        color: '#ff9800',
        lineWidth: 1,
        title: 'Stoch RSI %D',
        priceLineVisible: false,
        lastValueVisible: true,
      },
      1
    )

    stochK.createPriceLine({
      price: 20,
      color: '#555',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: '20',
    })
    stochK.createPriceLine({
      price: 80,
      color: '#555',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: '80',
    })

    chart.panes()[0].setStretchFactor(3)
    chart.panes()[1].setStretchFactor(1)

    const markers = createSeriesMarkers(candle, [])

    handlesRef.current = {
      chart,
      candle,
      ema9,
      ema20,
      ema50,
      vwap: vwapSeries,
      bbUpper,
      bbLower,
      volume,
      stochK,
      stochD,
      markers,
    }
    hasAppliedInitialFitRef.current = false

    const ro = new ResizeObserver(() => {
      if (!containerRef.current || !handlesRef.current) return
      const chart = handlesRef.current.chart
      const ts = chart.timeScale()
      const pl = ts.getVisibleLogicalRange()
      const snap = pl ? { from: pl.from, to: pl.to } : null
      const cw = containerRef.current.clientWidth
      const ch = Math.max(containerRef.current.clientHeight, 120)
      chart.applyOptions({ width: cw, height: ch })
      if (snap && hasAppliedInitialFitRef.current) {
        const restore = () => {
          handlesRef.current?.chart.timeScale().setVisibleLogicalRange(snap)
        }
        queueMicrotask(restore)
        requestAnimationFrame(restore)
      }
    })
    ro.observe(el)

    return () => {
      ro.disconnect()
      chart.remove()
      handlesRef.current = null
    }
  }, [])

  useEffect(() => {
    const h = handlesRef.current
    if (!h || candles.length === 0) return

    const ts = h.chart.timeScale()
    let savedLogical: { from: number; to: number } | null = null
    let savedTime: { from: Time; to: Time } | null = null
    if (hasAppliedInitialFitRef.current) {
      const pl = ts.getVisibleLogicalRange()
      if (pl) savedLogical = { from: pl.from, to: pl.to }
      const pt = ts.getVisibleRange()
      if (pt) savedTime = { from: pt.from, to: pt.to }
    }

    const closes = candles.map((c) => c.close)
    const e9 = ema(closes, 9)
    const e20 = ema(closes, 20)
    const e50 = ema(closes, 50)
    const vw = vwap(candles)
    const { upper, lower } = bollingerBands(closes, 20, 2)
    const { k: sk, d: sd } = stochasticRsi(closes, 14, 14, 3, 3)

    const t = (sec: number) => sec as UTCTimestamp

    const lineData = (
      arr: number[],
      getTime: (i: number) => number
    ): { time: UTCTimestamp; value: number }[] =>
      candles
        .map((_, i) =>
          !Number.isNaN(arr[i])
            ? { time: t(getTime(i)), value: arr[i] }
            : null
        )
        .filter((x): x is { time: UTCTimestamp; value: number } => x !== null)

    h.candle.setData(
      candles.map((c) => ({
        time: t(c.time),
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    )

    h.ema9.setData(lineData(e9, (i) => candles[i].time))
    h.ema20.setData(lineData(e20, (i) => candles[i].time))
    h.ema50.setData(lineData(e50, (i) => candles[i].time))
    h.vwap.setData(lineData(vw, (i) => candles[i].time))
    h.bbUpper.setData(lineData(upper, (i) => candles[i].time))
    h.bbLower.setData(lineData(lower, (i) => candles[i].time))

    h.volume.setData(
      candles.map((c) => ({
        time: t(c.time),
        value: c.volume,
        color:
          c.close >= c.open
            ? 'rgba(38, 166, 154, 0.45)'
            : 'rgba(239, 83, 80, 0.45)',
      }))
    )

    h.stochK.setData(lineData(sk, (i) => candles[i].time))
    h.stochD.setData(lineData(sd, (i) => candles[i].time))

    const markerData: SeriesMarker<Time>[] = []
    const maxIdx =
      excludeFormingCandle && candles.length > 0
        ? candles.length - 2
        : candles.length - 1
    for (let i = 0; i < scores.length; i++) {
      if (i > maxIdx) break
      const s = scores[i]
      if (!s?.signal) continue
      const time = t(s.time)
      if (s.signal === 'buy') {
        markerData.push({
          time,
          position: 'belowBar',
          color: '#26a69a',
          shape: 'arrowUp',
          text: `BUY ${s.total}`,
        })
      } else {
        markerData.push({
          time,
          position: 'aboveBar',
          color: '#ef5350',
          shape: 'arrowDown',
          text: `SELL ${s.total}`,
        })
      }
    }
    h.markers.setMarkers(markerData)

    if (!hasAppliedInitialFitRef.current) {
      applyRightAnchoredRange(ts, candles.length)
      hasAppliedInitialFitRef.current = true
      return
    }

    if (!savedLogical && !savedTime) return

    const restore = () => {
      const chart = handlesRef.current?.chart
      if (!chart) return
      const scale = chart.timeScale()
      if (savedLogical) {
        scale.setVisibleLogicalRange(savedLogical)
      } else if (savedTime) {
        scale.setVisibleRange(savedTime)
      }
    }

    queueMicrotask(restore)
    requestAnimationFrame(restore)
  }, [candles, scores, excludeFormingCandle])

  return (
    <div
      ref={containerRef}
      className="trading-chart-wrap"
      style={{ width: '100%', height: '100%', minHeight: 0 }}
    />
  )
}
