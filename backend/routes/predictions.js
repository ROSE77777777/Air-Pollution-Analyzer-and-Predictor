import express from 'express'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const router = express.Router()

const here = path.dirname(fileURLToPath(import.meta.url))
const FILE = path.join(here, '..', 'machine-learning', 'data', 'predictions', 'aqi_predictions_latest.json')
const FILE_2 = path.join(here, '..', 'machine-learning', 'data', 'predictions', 'aqi_predictions_historical_latest.json')

const MODELS = ['linear_regression', 'random_forest', 'gradient_boosting']
const DEFAULT_MODEL = 'gradient_boosting'

const OZONE_PPM_TO_UGM3 = 1962

const OZONE_BP = [[0.0, 0.054, 0, 50], [0.055, 0.07, 51, 100], [0.071, 0.085, 101, 150], [0.086, 0.105, 151, 200], [0.106, 0.2, 201, 300]]
const PM25_BP = [[0.0, 9.0, 0, 50], [9.1, 35.4, 51, 100], [35.5, 55.4, 101, 150], [55.5, 125.4, 151, 200], [125.5, 225.4, 201, 300], [225.5, 325.4, 301, 500]]

function calcAqi(table, conc, digits) {
  const f = 10 ** digits
  const c = Math.floor(Math.max(conc, 0) * f) / f
  for (const [cLo, cHi, aLo, aHi] of table) {
    if (c <= cHi) return Math.round(((aHi - aLo) / (cHi - cLo)) * (c - cLo) + aLo)
  }
  return table.at(-1)[3]
}

function dayBefore(iso) {
  const d = new Date(`${iso}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return null
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const avg = (list) => list.reduce((a, b) => a + b, 0) / list.length
const round1 = (n) => Math.round(n * 10) / 10
const isNum = (v) => typeof v === 'number' && Number.isFinite(v)

function spread(values) {
  return { mean: round1(avg(values)), lo: round1(Math.min(...values)), hi: round1(Math.max(...values)) }
}

function mostCommon(list) {
  const counts = {}
  for (const item of list) counts[item] = (counts[item] ?? 0) + 1
  return Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0]
}

const usable = (models, wanted) =>
  Object.entries(models ?? {})
    .filter(([name, m]) => wanted.includes(name) && isNum(m?.predicted_concentration))
    .map(([, m]) => m)

function observedFor(site) {
  const day0 = site.forecast[0]
  const pick = (pollutant) => {
    const models = Object.values(day0?.pollutants?.[pollutant]?.models ?? {})
    const m = models.find((x) => x?.yesterday_source === 'observed' && isNum(x.yesterday_value))
    return m ? m.yesterday_value : null
  }
  const pm = pick('pm25')
  const ppm = pick('ozone')
  if (pm == null && ppm == null) return null

  const aqiPm = pm == null ? null : calcAqi(PM25_BP, pm, 1)
  const aqiOz = ppm == null ? null : calcAqi(OZONE_BP, ppm, 3)
  const both = aqiPm != null && aqiOz != null
  return {
    date: dayBefore(day0.date),
    pm25: pm == null ? null : round1(pm),
    o3: ppm == null ? null : round1(ppm * OZONE_PPM_TO_UGM3),
    aqi: both ? Math.max(aqiPm, aqiOz) : null,
    main: both ? (aqiOz >= aqiPm ? 'Ozone' : 'PM2.5') : null, 
  }
}

router.get('/predictions', async (req, res) => {
  const requested = req.query.model ?? DEFAULT_MODEL
  if (requested !== 'average' && !MODELS.includes(requested)) {
    return res.status(400).json({ error: `Unknown model. Use one of: ${[...MODELS, 'average'].join(', ')}` })
  }
  const wanted = requested === 'average' ? MODELS : [requested]

  let raw
  try {
    raw = JSON.parse(await fs.readFile(FILE, 'utf8'))
  } catch (err) {
    console.error('Could not read predictions file:', err.message)
    return res.status(503).json({ error: 'No predictions available yet' })
  }

  const site = raw.sites?.find((s) => slug(s.site_name) === req.query.site)
  if (!site) return res.status(404).json({ error: 'Unknown site' })
  if (!Array.isArray(site.forecast)) {
    return res.status(503).json({ error: site.status ?? 'No forecast for this site' })
  }

  const aqi = []
  const pm25 = []
  const o3 = []

  for (const day of site.forecast) {
    const pm = usable(day.pollutants?.pm25?.models, wanted)
    const oz = usable(day.pollutants?.ozone?.models, wanted)

    const names = Object.keys(day.overall_aqi ?? {}).filter(
      (n) => wanted.includes(n) && isNum(day.pollutants?.pm25?.models?.[n]?.aqi) && isNum(day.pollutants?.ozone?.models?.[n]?.aqi),
    )
    if (!pm.length || !oz.length || !names.length) continue 

    pm25.push({ date: day.date, ...spread(pm.map((m) => m.predicted_concentration)) })
    o3.push({ date: day.date, ...spread(oz.map((m) => m.predicted_concentration * OZONE_PPM_TO_UGM3)) })

    const aqis = names.map((n) => day.overall_aqi[n].aqi)
    const driver = mostCommon(names.map((n) => day.overall_aqi[n].driving_pollutant))
    aqi.push({
      date: day.date,
      mean: Math.round(avg(aqis)),
      lo: Math.min(...aqis),
      hi: Math.max(...aqis),
      main: driver === 'ozone' ? 'Ozone' : 'PM2.5',
    })
  }

  if (!aqi.length) {
    return res.status(503).json({ error: `No usable ${requested.replace('_', ' ')} predictions for this site` })
  }

  res.json({
    generatedAt: raw.generated_at_utc,
    model: requested, 
    site: { id: slug(site.site_name), name: site.site_name, lat: site.lat, lon: site.lon },
    observed: observedFor(site), 
    series: { aqi, pm25, o3 },
  })
})

router.get('/historical-predictions', async (req, res) => {
  let raw
  try {
    raw = JSON.parse(await fs.readFile(FILE_2, 'utf8'))
  } catch (err) {
    console.error('Could not read historical file:', err.message)
    return res.status(503).json({ error: 'No historical data available yet' })
  }

  const site = raw.sites?.find((s) => slug(s.site_name) === req.query.site)
  if (!site) return res.status(404).json({ error: 'Unknown site' })
  if (!Array.isArray(site.forecast)) {
    return res.status(503).json({ error: site.status ?? 'No data for this site' })
  }

  const aqi = []
  const pm25 = []
  const o3 = []
  for (const day of site.forecast) {
    const pm = day.pm25?.predicted_concentration
    const oz = day.ozone?.predicted_concentration
    if (!isNum(pm) || !isNum(oz) || !isNum(day.overall_aqi?.aqi)) continue

    pm25.push({ date: day.date, value: round1(pm) })
    o3.push({ date: day.date, value: round1(oz * OZONE_PPM_TO_UGM3) })
    aqi.push({
      date: day.date,
      value: day.overall_aqi.aqi,
      main: day.overall_aqi.driving_pollutant === 'ozone' ? 'Ozone' : 'PM2.5',
    })
  }

  if (!aqi.length) return res.status(503).json({ error: 'No usable historical data for this site' })

  res.json({
    generatedAt: raw.generated_at_utc,
    site: { id: slug(site.site_name), name: site.site_name, lat: site.lat, lon: site.lon },
    series: { aqi, pm25, o3 },
  })
})

export default router