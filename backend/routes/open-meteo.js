import express from 'express'

const router = express.Router()

const COORDS = {
  'chula-vista': { lat: 32.6312, lon: -117.0591 },
  'alpine': { lat: 32.8423, lon: -116.7683 },
  'camp-pendleton': { lat: 33.217, lon: -117.3962 },
  'donovan': { lat: 32.5782, lon: -116.9214 },
  'san-diego-kearny-villa-rd': { lat: 32.8457, lon: -117.124 },
  'el-cajon-lexington-elementary-school': { lat: 32.7896, lon: -116.9443 },
}

const DAILY = [
  'temperature_2m_max',
  'temperature_2m_min',
  'relative_humidity_2m_mean',
  'relative_humidity_2m_min',
  'wind_speed_10m_mean',
  'wind_speed_10m_max',
  'wind_gusts_10m_max',
  'wind_direction_10m_dominant',
  'precipitation_sum',
  'surface_pressure_mean',
  'shortwave_radiation_sum',
].join(',')

const cache = new Map()
const TTL = 30 * 60 * 1000

router.get('/weather', async (req, res) => {
  const { location, end, days = '7' } = req.query

  const coords = COORDS[location]
  if (!coords) return res.status(400).json({ error: 'Unknown location' })
  if (!/^\d{4}-\d{2}-\d{2}$/.test(end || '')) {
    return res.status(400).json({ error: 'end must be YYYY-MM-DD' })
  }

  const n = Math.min(Math.max(parseInt(days, 10) || 7, 1), 31)
  const endDate = new Date(`${end}T00:00:00Z`)
  if (Number.isNaN(endDate.getTime())) return res.status(400).json({ error: 'Invalid date' })
  const startDate = new Date(endDate)
  startDate.setUTCDate(startDate.getUTCDate() - (n - 1))
  const start = startDate.toISOString().slice(0, 10)

  const cacheKey = `${location}|${start}|${end}`
  const hit = cache.get(cacheKey)
  if (hit && Date.now() - hit.at < TTL) return res.json(hit.rows)

  const params = new URLSearchParams({
    latitude: coords.lat,
    longitude: coords.lon,
    daily: DAILY,
    start_date: start,
    end_date: end,
    timezone: 'auto',
    wind_speed_unit: 'ms',
  })

  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`)
    if (!r.ok) throw new Error(`Open-Meteo ${r.status}`)
    const { daily } = await r.json()

    const rows = daily.time.map((date, i) => {
      const row = { date }
      for (const key of Object.keys(daily)) {
        if (key !== 'time') row[key] = daily[key][i]
      }
      return row
    })

    cache.set(cacheKey, { at: Date.now(), rows })
    res.json(rows)
  } catch (err) {
    console.error(err)
    res.status(502).json({ error: 'Weather service unavailable' })
  }
})

export default router