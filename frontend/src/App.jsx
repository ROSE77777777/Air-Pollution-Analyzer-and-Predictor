import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import React from 'react'

/* ------------------------------------------------------------------ */
/* Sample data — replace with real API calls once the backend exists  */
/* ------------------------------------------------------------------ */

// MONITORED LOCATIONS (add more later on)
const LOCATIONS = [
  { id: 'chula-vista', name: 'Chula Vista', region: 'California' },
  { id: 'alpine', name: 'Alpine', region: 'California' },
  { id: 'camp-pendleton', name: 'Camp Pendleton', region: 'California' },
  { id: 'donovan', name: 'Donovan', region: 'California' },
  { id: 'san-diego-kearny-villa-rd', name: 'San Diego - Kearny Villa Rd.', region: 'California' },
  { id: 'el-cajon-lexington-elementary-school', name: 'El Cajon - Lexington Elementary School', region: 'California' },
]

// `who` = WHO 2021 24-hour guideline (µg/m³)
const POLLUTANTS = [
  { id: 'aqi', code: 'AQI', name: 'Air Quality Index', unit: 'AQI', who: 100, isAqi: true, noun: 'Air quality index values' },
  { id: 'pm25', code: 'PM2.5', name: 'Fine particles', unit: 'µg/m³', who: 15, base: 15, noun: 'Fine particle levels' },
  { id: 'o3', code: 'Ozone', name: 'Inorganic gas', unit: 'µg/m³', who: 100, base: 60, noun: 'Ozone' },
]

/* ------- AIR QUALITY INDEX (US EPA) ------- */
// The day's AQI is the HIGHER of the PM2.5 AQI and the ozone AQI.
// Each pollutant is first converted to its own 0–500 AQI using the EPA breakpoint tables.
// Rows: [concentration low, concentration high, AQI low, AQI high]
// 24-hour PM2.5, µg/m³ (EPA table updated in 2024)
const PM25_BREAKPOINTS = [
  [0.0, 9.0, 0, 50],
  [9.1, 35.4, 51, 100],
  [35.5, 55.4, 101, 150],
  [55.5, 125.4, 151, 200],
  [125.5, 225.4, 201, 300],
  [225.5, 325.4, 301, 500],
]
// 8-hour ozone, ppm
const O3_BREAKPOINTS = [ 
  [0.0, 0.054, 0, 50],
  [0.055, 0.07, 51, 100],
  [0.071, 0.085, 101, 150],
  [0.086, 0.105, 151, 200],
  [0.106, 0.2, 201, 300],
]
const AQI_CATEGORIES = [ 
  { max: 50, name: 'Good', color: '#00e400' },
  { max: 100, name: 'Moderate', color: '#ffff00' },
  { max: 150, name: 'Unhealthy for sensitive groups', color: '#ff7e00' },
  { max: 200, name: 'Unhealthy', color: '#ff0000' },
  { max: 300, name: 'Very unhealthy', color: '#8f3f97' },
  { max: Infinity, name: 'Hazardous', color: '#7e0023' },
]
const aqiCategory = (aqi) => AQI_CATEGORIES.find((c) => aqi <= c.max)

// Straight-line interpolation inside the matching breakpoint row (EPA formula)
function toAqi(c, table, digits) {
  const f = 10 ** digits
  const cc = Math.floor(c * f) / f 
  const row = table.find(([, hi]) => cc <= hi) ?? table.at(-1)
  const [cLo, cHi, iLo, iHi] = row
  return Math.round(((iHi - iLo) / (cHi - cLo)) * (Math.min(cc, cHi) - cLo) + iLo)
}
const aqiPm25 = (ugm3) => toAqi(ugm3, PM25_BREAKPOINTS, 1)
const aqiO3 = (ugm3) => toAqi(ugm3 / 1962, O3_BREAKPOINTS, 3) 

// Combine the two pollutants into one AQI value and note which one was higher
function combineAqi(pm, o3) {
  const a = aqiPm25(pm)
  const b = aqiO3(o3)
  return { value: Math.max(a, b), main: a >= b ? 'PM2.5' : 'Ozone' }
}

// Which ML model the backend used (the backend defaults to gradient boosting)
const MODEL_LABELS = {
  gradient_boosting: 'Gradient boosting',
  random_forest: 'Random forest',
  linear_regression: 'Linear regression',
  average: 'Average of 3 models',
}

const UNIT = 'µg/m³'
const TODAY = new Date()
TODAY.setHours(0, 0, 0, 0)
const LAST_OBSERVED = TODAY
// Air quality is observed through yesterday; the ML forecast starts with today's date (day 0)
const LAST_AQ_OBSERVED = addDays(TODAY, -1)
const HISTORY_DAYS = 7
const FORECAST_DAYS = 7 // how many days ahead you can pick (for right now max 1 week)

function addDays(date, n) {
  const d = new Date(date)
  d.setDate(d.getDate() + n)
  return d
}
const FORECAST_DATES = Array.from({ length: FORECAST_DAYS }, (_, i) => addDays(LAST_AQ_OBSERVED, i + 1))
const toISO = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const daysBetween = (a, b) => Math.round((b - a) / 86400000)
const round1 = (n) => Math.round(n * 10) / 10
const avg = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const fmtShort = (d) => `${d.getDate()} ${MONTHS[d.getMonth()]}`
const fmtLong = (d) =>
  `${d.toLocaleDateString('en-GB', { weekday: 'long' })}, ${d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })}`

// retrieves the aqi, ozone, and pm2.5 history for the past 7 days before the current day 
async function retrieveHistory(locId, pol) {
  try {
    const res = await fetch(`/api/historical-predictions?site=${locId}`)
    if (!res.ok) throw new Error(`History request failed (${res.status})`)

    const data = await res.json()

    // maps the dates with the each series in the list: aqi, pm25, o3 
    const parsed = Object.fromEntries(
      Object.entries(data.series).map(([id, rows]) => [
        id,
        rows.map((r) => ({ ...r, date: parseISO(r.date) }))
      ]),
    )

    // returns the chosen pollutant values array 
    let values = []
    switch (pol.id) {
      case 'o3': {
        values = parsed.o3
        break
      }
      case 'pm25': {
        values = parsed.pm25
        break
      }
      case 'aqi': {
        values = parsed.aqi
        break
      }
    }

    return values

  } catch (error) {
    throw error
  }
}

/* ------- APP FUNCTIONALITY ------- */

// The tab lives in the URL hash (#daily, #methodology, ...) so a refresh keeps you on the same page
const TABS = ['overview', 'daily', 'methodology', 'sources']
const tabFromHash = () => {
  const h = window.location.hash.replace('#', '')
  return TABS.includes(h) ? h : 'overview'
}

export default function App() {
  const [locId, setLocId] = useState(LOCATIONS[0].id)
  const loc = LOCATIONS.find((l) => l.id === locId)
  const [polId, setPolId] = useState('aqi')
  const [pickedDate, setPickedDate] = useState(FORECAST_DATES[0]) // date chosen in the picker
  const [tab, setTab] = useState(tabFromHash)
  const [running, setRunning] = useState(false)
  const [prediction, setPrediction] = useState(null) 
  const [tempUnit, setTempUnit] = useState('F')
  const [predError, setPredError] = useState(false)
  const [history, setHistory] = useState([])

  // Follow the hash when it changes (tab links, browser back/forward)
  useEffect(() => {
    const onHash = () => setTab(tabFromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const pol = POLLUTANTS.find((p) => p.id === polId)
  const decimals = pol.isAqi ? 0 : 1

  useEffect(() => {
  let alive = true
  retrieveHistory(locId, pol)
    .then((values) => alive && setHistory(values ?? []))
    .catch(() => alive && setHistory([]))
  return () => { alive = false }
  }, [locId, pol])
  
  const weekAvg = history.length ? round1(avg(history.slice(-7).map((d) => d.value))) : null  // One request returns all three series (aqi, pm25, o3), so switching pollutant needs no new request
  const live = prediction?.key === locId ? prediction : null
  const series = live ? live.series[polId] : null
  const showRange = live?.model === 'average' // a single model has no range
  const forecastDates = series ? series.map((d) => d.date) : FORECAST_DATES
  // The picker only chooses a date. Once a prediction is loaded, the panel and chart stay on the date
  // that was last run (live.shownDate) until "Run prediction" is pressed again.
  const shownIdx = series ? Math.max(0, series.findIndex((d) => toISO(d.date) === live.shownDate)) : 0
  const forecast = series?.[shownIdx] ?? null
  const targetDate = forecast ? forecast.date : pickedDate
  const dayOffset = daysBetween(TODAY, targetDate) // 0 = today, 1 = tomorrow
  const dayLabel = dayOffset === 0 ? 'Today' : dayOffset === 1 ? 'Tomorrow' : fmtShort(targetDate)
  // Yesterday's real reading, from the same file as the forecast. Before a prediction is loaded the
  // card still shows the sample history; once loaded, a missing reading shows "—" instead of a made-up one.
  const observedValue = live?.observed?.[polId] ?? null
  const latest = live ? observedValue : (history.at(-1)?.value ?? null)
  const latestDate = live?.observed?.date ? parseISO(live.observed.date) : LAST_AQ_OBSERVED
  const change = forecast && latest > 0 ? ((forecast.mean - latest) / latest) * 100 : null

  // Loads the latest ML predictions for this site from the Express backend
  async function runPrediction() {
    setRunning(true)
    setPredError(false)
    try {
      const res = await fetch(`/api/predictions?site=${locId}`)
      if (!res.ok) throw new Error(`Prediction request failed (${res.status})`)
      const data = await res.json()
      const made = new Date(data.generatedAt)
      // dates arrive as 'YYYY-MM-DD' strings; the chart wants Date objects
      const parsed = Object.fromEntries(
        Object.entries(data.series).map(([id, rows]) => [id, rows.map((r) => ({ ...r, date: parseISO(r.date) }))]),
      )
      // show the date picked in the picker, or the first available day if the file doesn't have it
      const dates = parsed.aqi.map((r) => r.date)
      const shown = dates.find((d) => toISO(d) === toISO(pickedDate)) ?? dates[0]
      setPrediction({
        key: locId,
        observed: data.observed ?? null,
        model: data.model,
        series: parsed,
        shownDate: toISO(shown),
        completedAt: `${fmtShort(made)}, ${made.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`,
      })
      setPickedDate(shown)
    } catch {
      setPredError(true)
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="page">
      <header className="topbar">
        <div className="container topbar-inner">
          <a className="brand" href="#overview" onClick={() => setTab('overview')}>
            <span className="brand-mark"><WindIcon /></span>
            <span className="brand-name">aeris</span>
            <span className="brand-tag">Air intelligence</span>
          </a>
          <nav className="tabs" aria-label="Sections">
            {[
              ['overview', 'Overview'],
              ['daily', 'Daily'],
              ['methodology', 'Methodology'],
              ['sources', 'Data sources'],
            ].map(([id, label]) => (
              <a
                key={id}
                href={`#${id}`}
                className={`tab ${tab === id ? 'is-active' : ''}`}
                onClick={(e) => {
                e.preventDefault()
                setTab(id)
                window.history.pushState(null, '', `#${id}`)
              }}
              >
                {label}
              </a>
            ))}
          </nav>
          <div className="topbar-loc">
            <PinIcon /> {loc.name}, {loc.region}
          </div>
        </div>
      </header>

        {tab === 'methodology' ? ( <MethodologyPage /> ) : 
        tab === 'daily' ? (<DailyPage loc={loc} locId={locId} onLocChange={setLocId} onBack={() => setTab('overview')} 
        tempUnit={tempUnit} />) :
        tab === 'sources' ? ( <DataSourcesPage />) : (
        <main className="container" id="overview">
        <section className="hero">
          <div>
            <h1>A clearer view of the air ahead.</h1>
            <p>Explore local air quality, understand the trends, and look up to {FORECAST_DAYS-1} days ahead.</p>
          </div>
          <div className="hero-meta">
            <div>Daily averages · Local time</div>
          </div>
        </section>

        <section className="card controls" aria-label="Prediction settings">
          <div className="controls-grid">
            <Field label="Monitoring location" icon={<PinIcon />}>
              <select value={locId} onChange={(e) => setLocId(e.target.value)}>
                {LOCATIONS.map((l) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Pollutant" icon={<LayersIcon />}>
              <select value={polId} onChange={(e) => setPolId(e.target.value)}>
                {POLLUTANTS.map((p) => (
                  <option key={p.id} value={p.id}>{p.code} · {p.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Prediction date" icon={<CalendarIcon />}>
              <input
                type="date"
                value={toISO(pickedDate)}
                min={toISO(forecastDates[0])}
                max={toISO(forecastDates.at(-1))}
                onClick={(e) => e.currentTarget.showPicker?.()}
                onChange={(e) => {
                  if (!e.target.value) return
                  const picked = forecastDates.find((d) => toISO(d) === e.target.value)
                  if (picked) setPickedDate(picked)
                }}
              />
            </Field>
            <div className="field field-action">
              <span className="field-label" aria-hidden="true">&nbsp;</span>
              <button className="btn-primary" onClick={runPrediction} disabled={running}>
                {running ? <span className="spinner" /> : <SparkleIcon />}
                {running ? 'Running…' : 'Run prediction'}
              </button>
            </div>
          </div>
          <div className="controls-foot">
            <span>{LOCATIONS.length} supported monitoring {LOCATIONS.length === 1 ? 'location' : 'locations'} · Forecast available for the next {FORECAST_DAYS} days</span>
            <span className={`status ${forecast ? 'is-done' : ''}`} aria-live="polite">
              {running ? (
                'Running prediction…'
              ) : predError ? (
                'Predictions couldn’t be loaded'
              ) : forecast ? (
                toISO(pickedDate) !== toISO(forecast.date) ? (
                  <>Showing {fmtShort(forecast.date)} · Run prediction to view {fmtShort(pickedDate)}</>
                ) : (
                  <><CheckIcon /> Prediction complete · {prediction.completedAt}</>
                )
              ) : (
                'Run a prediction for this selection'
              )}
            </span>
          </div>
        </section>

        <section className="main-grid">
          <article className="card trend">
            <div className="trend-head">
              <div>
                <h2>Air quality over time</h2>
                <p className="sub">
                  {loc.name} · Illustrative history ·{' '}
                  {pol.isAqi ? 'Daily air quality index (the higher of PM2.5 and ozone)' : `Daily mean ${pol.code} concentration`}
                </p>
              </div>
            </div>

            <div className="stats">
              <Stat label={`Latest observed · ${fmtShort(latestDate)}`} value={latest} unit={pol.unit} decimals={decimals} />
              <Stat label="7-day average" value={weekAvg} unit={pol.unit} decimals={decimals} />
              <div className="stat">
                <div className="stat-label">{dayLabel} vs. latest</div>
                {change === null ? (
                  <div className="stat-value muted">—</div>
                ) : (
                  <div className="stat-value accent">
                    {change < 0 ? <TrendDownIcon /> : <TrendUpIcon />}
                    {Math.abs(change).toFixed(1)}%
                    <span className="stat-unit">{change < 0 ? 'lower' : 'higher'}</span>
                  </div>
                )}
              </div>
            </div>

            {history.length > 0 ? (
  <TrendChart
    data={history.slice(-7)}
    forecast={series ? series.slice(0, shownIdx + 1) : null}
    who={pol.who}
    showDots
    unit={pol.unit}
    decimals={decimals}
  />
) : (
  <div className="wc-empty">Loading history…</div>
)}

            <div className="legend">
              <div className="legend-items">
                <span><i className="lg-line" /> Historical</span>
                <span><i className="lg-dash" /> Forecast</span>
                {showRange && <span><i className="lg-box" /> Model range</span>}
              </div>
              <span>
                <i className="lg-who" />{' '}
                {pol.isAqi ? 'AQI 100: above this is unhealthy for sensitive groups' : `WHO daily guideline: ${pol.who} ${pol.unit}`}
              </span>
            </div>
          </article>

          <aside className="card outlook">
            <div className="outlook-head">
              <h2>{dayOffset === 0 ? 'Today’s outlook' : dayOffset === 1 ? 'Tomorrow’s outlook' : `${dayOffset}-day outlook`}</h2>
              <SparkleIcon className="outlook-icon" />
            </div>
            <div className="outlook-date">{fmtLong(targetDate)}</div>
            <div className="crumbs">
              {loc.name} <span>/</span> {pol.code}
              {live && <> <span>/</span> {MODEL_LABELS[live.model] ?? live.model}</>}
            </div>

            {forecast ? (
              <>
                <div className="outlook-label">{pol.isAqi ? 'Predicted air quality index' : 'Predicted daily mean'}</div>
                <div className="big-number">
                  {forecast.mean.toFixed(decimals)}<span>{pol.unit}</span>
                </div>

                {pol.isAqi ? (
                  <>
                    <div className={`guideline-status ${forecast.mean <= 100 ? '' : 'is-above'}`}>
                      <i className="aqi-swatch" style={{ background: aqiCategory(forecast.mean).color }} />
                      {aqiCategory(forecast.mean).name}
                      <span className="aqi-main">· mainly {forecast.main}</span>
                    </div>
                    <AqiBar value={forecast.mean} />
                  </>
                ) : (
                  <>
                    <div className={`guideline-status ${forecast.mean <= pol.who ? '' : 'is-above'}`}>
                      <CheckIcon />
                      {forecast.mean <= pol.who ? 'Below' : 'Above'} the WHO daily guideline
                    </div>
                    <GuidelineBar value={forecast.mean} who={pol.who} />
                  </>
                )}

                {showRange && (
                  <div className="interval">
                    <div>
                      <div className="interval-title">Model range</div>
                      <div className="interval-sub">Lowest to highest of the 3 models, not a guarantee</div>
                    </div>
                    <div className="interval-value">
                      {forecast.lo.toFixed(decimals)}–{forecast.hi.toFixed(decimals)}
                    </div>
                  </div>
                )}

                {change !== null && (
                  <div className="summary">
                    <div className="summary-title">
                      {change < 0 ? <TrendDownIcon /> : <TrendUpIcon />}
                      {headline(change, dayOffset)}
                    </div>
                    <p>
                      {pol.noun} are expected to {change < 0 ? 'fall' : 'rise'} {Math.abs(change).toFixed(1)}% from
                      yesterday’s observed {pol.isAqi ? 'value' : 'daily average'}.
                    </p>
                  </div>
                )}
              </>
            ) : (
              <div className="outlook-empty">
                <SparkleIcon />
                <p>Run a prediction to see the {pol.code} forecast for {loc.name}.</p>
              </div>
            )}
          </aside>
        </section>

        <WeatherComparison loc={loc} endDate={LAST_OBSERVED} tempUnit={tempUnit} onTempUnit={setTempUnit} />

        <section className="info" id="methodology">
          <Info icon={<LeafIcon />} kicker="Understanding the pollutant" title="Small particles. Meaningful context.">
            PM2.5 describes particles smaller than 2.5 micrometres. Lower concentrations mean less fine-particle
            pollution in the air.
          </Info>
          <Info icon={<ChartIcon />} kicker="How the prediction works" title="Built from patterns, not certainties.">
            The forecast model combines recent pollutant observations with weather patterns. The shaded interval shows
            forecast uncertainty, which widens the further ahead you look.
          </Info>
          <Info icon={<ShieldIcon />} kicker="Reading the guideline" title="One reference, not a safety line.">
            The WHO recommends a 24-hour PM2.5 average of 15 µg/m³ or less. Even lower levels can still carry health
            risks.
          </Info>
        </section>
      </main>
        )}
        <footer className="footer" id="sources">
          <div>
            <div className="footer-title">aeris / Air quality prediction project</div>
            <div className="footer-sub">Forecast from the project’s ML models · History chart is illustrative · Not health advice.</div>
          </div>
          <div className="footer-right">
            <div className="footer-links">
              <a href="https://open-meteo.com/en/docs" target="_blank" rel="noreferrer">
              Open-Meteo <ArrowIcon /></a>
              <a href="https://firms.modaps.eosdis.nasa.gov/" target="_blank" rel="noreferrer">
              NASA FIRMS <ArrowIcon /></a>
              <a href="https://www.epa.gov/outdoor-air-quality-data/download-daily-data" target="_blank" rel="noreferrer">
              EPA Download Daily Data <ArrowIcon /></a>
              <a href="https://www.who.int/publications/i/item/9789240034228" target="_blank" rel="noreferrer">
                WHO guidelines <ArrowIcon />
              </a>
            </div>
            <div className="footer-sub">Source framework for this demonstration · Model v1.2</div>
          </div>
        </footer>
    </div>
  )
}

function MethodologyPage() {
  const days = [
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
  ]

  return (
    <main className="container methodology-page">
      <section className="method-section">
        <div className="method-heading">
          <span className="method-number">01</span>
          <h1>From data to display</h1>
          <p>
            The backend uses Express.js to create APIs that retrieve
            machine-learning data and send it to the frontend for display.
          </p>
        </div>

        <div className="method-flow">
          <MethodCard
            kicker="Model data"
            title="Machine-learning data"
            description="The data retrieved by the backend for presentation in the application."
            icon="database"
          />
          <span className="method-arrow">→</span>
          <MethodCard
            kicker="Backend"
            title="Express.js APIs"
            description="Retrieve the machine-learning data and send it to the frontend."
            icon="code"
            highlighted
          />
          <span className="method-arrow">→</span>
          <MethodCard
            kicker="Presentation"
            title="Frontend display"
            description="Present the data received from the backend to the user."
            icon="layout"
          />
        </div>

        <p className="method-caption">
          <span>FIG. 01</span>
          Data delivery architecture. The APIs connect machine-learning data
          to the frontend display.
        </p>
      </section>

      <section className="method-section">
        <div className="method-heading">
          <span className="method-number">02</span>
          <h2>One week, one day at a time</h2>
          <p>
            The model forecasts PM2.5 and ozone for the current day and the next six days.
            Each day’s predicted values are used to predict the following day.
          </p>
        </div>

        <div className="method-notice">
          <span>▦</span>
          <p>
            If today is Sunday, the forecast begins today and extends
            through the following Saturday.
          </p>
          <strong>7 predicted days</strong>
        </div>

        <div className="forecast-example">
          <div className="forecast-labels">
            <span>Sunday-to-Saturday example</span>
          </div>

          <div className="forecast-flow">
            <ForecastDay day="Sunday" label="Today / t+1" current />
            {days.map((day, index) => (
              <React.Fragment key={day}>
                <span className="forecast-arrow">→</span>
                <ForecastDay day={day} label={`Day ${index + 2} / t+${index + 2}`} />
              </React.Fragment>
            ))}
          </div>

          <p className="method-caption">
            <span>FIG. 02</span>
            Recursive forecasting: outputs from one day become inputs for
            the next. This diagram shows the sequence, not pollutant concentrations.
          </p>
        </div>

        <div className="method-explanations">
          <article>
            <h3>Start with Sunday</h3>
            <p>
              Use the current-day prediction to predict Monday’s PM2.5 and ozone.
              Sunday is the first predicted day and is part of the seven-day forecast.
            </p>
          </article>
          <article>
            <h3>Feed each prediction forward</h3>
            <p>
              Use Monday’s predicted PM2.5 and ozone to predict Tuesday.
              Continue day by day, using each day’s predicted values, until
              the following Saturday.
            </p>
          </article>
        </div>
      </section>

      <div className="method-summary">
        <span>The method, in brief</span>
        <p>Express.js delivers the data. Recursive prediction builds the week ahead.</p>
      </div>
    </main>
  )
}

function MethodCard({ kicker, title, description, icon, highlighted = false }) {
  return (
    <article className={`method-card ${highlighted ? 'is-highlighted' : ''}`}>
      <div className="method-card-top">
        <span>{kicker}</span>
        <span aria-hidden="true">
          {icon === 'database' ? '▤' : icon === 'code' ? '{}' : '▣'}
        </span>
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
    </article>
  )
}

function ForecastDay({ day, label, current = false }) {
  return (
    <div className={`forecast-day ${current ? 'is-current' : ''}`}>
      <span className="forecast-day-label">{label}</span>
      <div className="forecast-day-card">
        <h3>{day}</h3>
        <p>PM2.5<br />Ozone</p>
      </div>
      <span className="forecast-day-foot">
        {current ? 'Predicted values' : 'Predicted values'}
      </span>
    </div>
  )
}

function DataSourcesPage() {
  const sources = [
    {
      title: 'Open-Meteo',
      tag: 'Weather input',
      subtitle: 'Forecast and historical weather API',
      category: 'WEATHER / FORECAST',
      description:
        'Forecast and historical weather data through APIs, including temperature, humidity, and wind.',
      reason:
        'Weather patterns help explain how particles disperse or accumulate over time.',
      caveat:
        'API variables, spatial resolution and historical coverage are not confirmed.',
      link: 'https://open-meteo.com/en/docs',
      linkLabel: 'open-meteo.com',
      weather: true,
    },
    {
      title: 'NASA FIRMS',
      tag: 'Fire input',
      subtitle: 'Historical active fire download, hotspot archive download, and daily fire data API',
      category: 'FIRE / SATELLITE OBSERVATIONS',
      description:
        'Historical active fire and hotspot observations available for download. Additonally, daily fire data can be retrieved through fire API. Fire data includes attributes such as fire radiative power (FRP).',
      reason:
        'Fire activity and fire radiative power help account for wildfire presence and intensity, which can influence air pollution and particulate matter concentrations.',
      caveat:
        'Archive downloads cover data older than the last 7 days and require authentication.',
      link: 'https://firms.modaps.eosdis.nasa.gov/',
      linkLabel: 'NASA-FIRMS.com',
    },
    {
      title: 'EPA Download Daily Data',
      tag: 'Observation input',
      subtitle: 'Daily criteria-pollutant summaries',
      category: 'AIR QUALITY RECORDS',
      description:
        'Daily criteria-pollutant summary statistics by monitor and geography, supplemented with preliminary AirNow data where AQS records are not yet available.',
      reason:
        'Recent daily summaries help fill gaps in observation coverage and support short-term concentration context.',
      caveat:
        'Query parameters, geography filters and preliminary AirNow usage are not confirmed.',
      link: 'https://www.epa.gov/outdoor-air-quality-data/download-daily-data',
      linkLabel: 'EPA Download Daily Data',
    },
  ]

  return (
    <main className="container sources-page" id="sources">
      <section className="sources-hero">
        <div>
          <h1>The data behind the outlook.</h1>
          <p>
            Where our source framework comes from, what it contributes,
            and what to keep in mind.
          </p>
        </div>

        <div className="sources-meta">
          <strong>SOURCE FRAMEWORK</strong>
          <span>Two input categories · One guideline reference</span>
        </div>
      </section>

      <div className="sources-notice">
        <ShieldIcon />
        <p>
          An illustrative demonstration, not a live data feed. Dashboard
          values are illustrative; dataset ingestion and implementation
          details are not verified.
        </p>
      </div>

      <section className="sources-section">
        <div className="sources-section-heading">
          <h2>Three sources. Distinct roles.</h2>
          <span>The framework behind this demonstration</span>
        </div>

        <div className="source-grid">
          {sources.map((source) => (
            <article className="source-card" key={source.title}>
              <div className="source-card-top">
                <span className="source-icon">
                  {source.weather ? <WeatherIcon /> : source.title === "NASA FIRMS" ? <FireIcon /> : <LayersIcon />}
                </span>
                <span className="source-tag">{source.tag}</span>
              </div>

              <h3>{source.title}</h3>
              <p className="source-subtitle">{source.subtitle}</p>

              <div className="source-category">{source.category}</div>
              <p className="source-description">{source.description}</p>

              <h4>Why it matters</h4>
              <p className="source-reason">{source.reason}</p>

              <div className="source-card-bottom">
                <p>{source.caveat}</p>
                <a href={source.link} target="_blank" rel="noreferrer">
                  {source.linkLabel} <ArrowIcon />
                </a>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="workflow-card">
        <div className="sources-section-heading">
          <h2>From observations to a day ahead</h2>
          <span>Conceptual path · Not a verified pipeline</span>
        </div>

        <div className="workflow-steps">
          <div className="workflow-step">
            <WeatherIcon />
            <div>
              <h3>Weather input</h3>
              <p>
                Forecast and historical weather data from Open-Meteo.
              </p>
            </div>
          </div>

          <span className="workflow-arrow">→</span>

          <div className="workflow-step">
            <FireIcon />
            <div>
              <h3>Fire input</h3>
              <p>
                Historical active fire download, hotspot archive download, and daily fire data API
              </p>
            </div>
          </div>

          <span className="workflow-arrow">→</span>

          <div className="workflow-step">
            <LayersIcon />
            <div>
              <h3>Observation input</h3>
              <p>
                Files and EPA Download Daily Data.
              </p>
            </div>
          </div>

          <span className="workflow-arrow">→</span>

          <div className="workflow-step workflow-step-result">
            <SparkleIcon />
            <div>
              <h3>PM2.5 daily-mean forecast</h3>
              <p>
                An illustrative next-day estimate in µg/m³, shown with
                forecast uncertainty.
              </p>
            </div>
          </div>
        </div>

        <div className="workflow-guideline">
          <ShieldIcon />
          <strong>WHO guidelines → interpretation</strong>
          <span>
            Used to contextualize the displayed concentration after
            prediction; not fed into the model.
          </span>
        </div>
      </section>

      <section className="sources-bottom-grid">
        <article className="sources-info-card">
          <h2><LayersIcon /> Coverage has limits</h2>
          <ul>
            <li>
              <strong>Weather is context, not a street-level measurement</strong>
              <p>
                Open-Meteo represents conditions at a grid point. Local
                conditions may differ; forecast and historical weather
                data are not a live weather feed.
              </p>
            </li>
            <li>
              <strong>Fire detections are satellite observations, not confirmed fire perimeters</strong>
              <p>
                NASA FIRMS detects active fire and thermal anomalies using
                satellite observations. Detection accuracy, spatial resolution,
                cloud cover and satellite overpass frequency can affect
                coverage. Fire detections do not necessarily represent the
                full extent or intensity of a wildfire.
              </p>
            </li>
            <li>
              <strong>Observation availability and quality vary by provider and location</strong>
              <p>
                EPA AQS Download Daily Data are access 
                routes to overlapping EPA records.
                Station coverage, pollutant selection and preliminary
                AirNow usage have not been verified.
              </p>
            </li>
            <li>
              <strong>A forecast is an estimate</strong>
              <p>
                Missing observations, changing conditions and preliminary
                data can affect predictions. An uncertainty range is not
                a guarantee.
              </p>
            </li>
          </ul>
        </article>

        <article className="sources-info-card sources-unconfirmed">
          <h2><ShieldIcon /> What is not yet confirmed</h2>
          <p>
            These are source references, not evidence of a completed
            data integration. The following details remain unverified:
          </p>
          <ul className="unconfirmed-list">
            <li>Open-Meteo API variables and resolution</li>
            <li>Station selection and sample counts</li>
            <li>EPA AQS file selection and years</li>
            <li>Preliminary AirNow usage and validation</li>
            <li>EPA Download Daily Data query parameters</li>
            <li>Ingestion cadence and attribution terms</li>
          </ul>
          <p className="sources-disclaimer">
            Consult each source’s documentation and terms before reusing
            data. This project is not live monitoring or health advice.
          </p>
        </article>
      </section>
    </main>
  )
}

function WeatherIcon() {
  return (
    <Svg>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v2M12 18v2M4.93 4.93l1.42 1.42M17.65 17.65l1.42 1.42" />
      <path d="M3 15a4 4 0 0 1 4-4h1" />
      <path d="M15 7h.01M19 10h.01" />
    </Svg>
  )
}

function headline(change, dayOffset) {
  const day = dayOffset === 0 ? 'yesterday' : 'the latest reading'
  if (Math.abs(change) < 2) return `Much the same as ${day}`
  if (change < 0) return `${change < -20 ? 'Noticeably' : 'A little'} clearer than ${day}`
  return `${change > 20 ? 'Noticeably' : 'A little'} hazier than ${day}`
}

/* ------- WEATHER FACTORS COMPARISON ------- */
// The 11 Open-Meteo daily weather variables.
// `api`       = Open-Meteo daily variable name (also the field name the backend should send)
// `unit`      = unit the backend sends (Open-Meteo with wind_speed_unit=ms)
// `indexable` = false when the factor can't be drawn as a line (wind direction is an angle)
const COMPARE_FACTORS = [
  { id: 'temp_max', api: 'temperature_2m_max', label: 'Max temp', group: 'Temperature', unit: '°C', temp: true, color: '#1f4b34' },
  { id: 'temp_min', api: 'temperature_2m_min', label: 'Min temp', group: 'Temperature', unit: '°C', temp: true, color: '#7fae86' },
  { id: 'rh_mean', api: 'relative_humidity_2m_mean', label: 'Mean relative humidity', group: 'Relative humidity', unit: '%', color: '#2f6b4a' },
  { id: 'rh_min', api: 'relative_humidity_2m_min', label: 'Min relative humidity', group: 'Relative humidity', unit: '%', color: '#4f8fa0' },
  { id: 'wind_mean', api: 'wind_speed_10m_mean', label: 'Mean wind speed', group: 'Wind', unit: 'm/s', color: '#b0732e' },
  { id: 'wind_max', api: 'wind_speed_10m_max', label: 'Max wind speed', group: 'Wind', unit: 'm/s', color: '#c9a15b' },
  { id: 'gusts_max', api: 'wind_gusts_10m_max', label: 'Max wind gusts', group: 'Wind', unit: 'm/s', color: '#8a5a22' },
  {
    id: 'wind_dir', api: 'wind_direction_10m_dominant', label: 'Dominant wind direction', group: 'Wind', unit: '°', color: '#9c8f7a',
    indexable: false, strip: true, why: 'Wind direction is an angle, so it’s shown as arrows below the chart instead of a line.',
  },
  { id: 'precip', api: 'precipitation_sum', label: 'Precipitation sum', group: 'Precipitation', unit: 'mm', color: '#5e9a6c' },
  { id: 'pressure', api: 'surface_pressure_mean', label: 'Mean surface pressure', group: 'Surface pressure', unit: 'hPa', color: '#5f9a72' },
  { id: 'radiation', api: 'shortwave_radiation_sum', label: 'Shortwave radiation sum', group: 'Solar radiation', unit: 'MJ/m²', color: '#d4b06a' },
]
const COMPARE_GROUPS = [...new Set(COMPARE_FACTORS.map((f) => f.group))]
const DEFAULT_COMPARE = ['temp_max', 'temp_min', 'rh_mean', 'wind_mean', 'wind_max', 'precip', 'pressure']
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']

// Plain-language definitions shown under the chart for the hovered or pinned factor.
// Keys match the ids in COMPARE_FACTORS; factors without an entry simply show no definition.
const FACTOR_DEFS = {
  rh_mean:
    'How much water vapour the air holds compared with the most it could hold at that temperature, averaged over the day. 100% means the air is completely saturated.',
  wind_mean: 'The average speed of the wind over the whole day, measured 10 m above the ground.',
  precip:
    'The total rain (and any other precipitation) that fell during the day. 1 mm means a layer of water 1 millimetre deep on flat ground.',
  pressure:
    'The average weight of the air pressing down at ground level over the day. Higher pressure usually means calm, settled weather; lower pressure often brings wind and clouds.',
  radiation:
    'The total energy from sunlight that reached the ground during the day. It is higher on clear, sunny days and lower when it is cloudy.',
}

/*
 * BACKEND HAND-OFF
 * Replace the body of this function with a call to the backend.
 * It must resolve to one row per day, oldest first:
 *   [{ date: '2026-10-13', temperature_2m_max: 22.4, temperature_2m_min: 14.8, ... }, ...]
 * Units: °C, %, m/s, degrees, mm, hPa, MJ/m². Use null for missing values.
 */
async function getWeatherWeek(loc, endDate, days = 7) {
  const params = new URLSearchParams({ location: loc.id, end: toISO(endDate), days })
  const res = await fetch(`/api/weather?${params}`)
  if (!res.ok) throw new Error(`Weather request failed (${res.status})`)
  return res.json()
}

const cToF = (c) => (c * 9) / 5 + 32

// DATE
const parseISO = (iso) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d)
}

// GRAPH LINE SMOOTH CURVE
// never curves past the real data points
function monotonePath(pts) {
  const n = pts.length
  if (n < 3) return `M${pts.map((p) => `${p.x},${p.y}`).join(' L')}`
  const d = [] // slope of each segment
  for (let i = 0; i < n - 1; i++) d.push((pts[i + 1].y - pts[i].y) / (pts[i + 1].x - pts[i].x))
  const m = [d[0]]
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2)
  m.push(d[n - 2])
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0
      m[i + 1] = 0
      continue
    }
    const a = m[i] / d[i]
    const b = m[i + 1] / d[i]
    const r = a * a + b * b
    if (r > 9) {
      const t = 3 / Math.sqrt(r)
      m[i] = t * a * d[i]
      m[i + 1] = t * b * d[i]
    }
  }
  let path = `M${pts[0].x},${pts[0].y}`
  for (let i = 0; i < n - 1; i++) {
    const h = (pts[i + 1].x - pts[i].x) / 3
    path += ` C${pts[i].x + h},${pts[i].y + m[i] * h} ${pts[i + 1].x - h},${pts[i + 1].y - m[i + 1] * h} ${pts[i + 1].x},${pts[i + 1].y}`
  }
  return path
}

// Value as shown to the reader, in the chosen temperature unit
function displayValue(f, v, tempUnit) {
  if (v == null) return '—'
  if (f.id === 'wind_dir') return `${Math.round(v)}° ${COMPASS[Math.round(v / 45) % 8]}${isOffshore(v) ? ' · offshore' : ''}`
  if (f.temp) return `${(tempUnit === 'F' ? cToF(v) : v).toFixed(1)} °${tempUnit}`
  if (f.unit === '%') return `${Math.round(v)}%`
  return `${v.toFixed(1)} ${f.unit}`
}
const unitLabel = (f, tempUnit) => (f.temp ? `°${tempUnit}` : f.unit)

function WeatherComparison({ loc, endDate, tempUnit, onTempUnit }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(false)
  const [selected, setSelected] = useState(DEFAULT_COMPARE)
  const [listOpen, setListOpen] = useState(true)
  const [focus, setFocus] = useState(null) // factor being previewed (hovered)
  const [pinned, setPinned] = useState(null) // factor clicked to stay zoomed
  const togglePin = (id) => setPinned((p) => (p === id ? null : id))

  // Esc unpins
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && setPinned(null)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    let alive = true
    setRows(null)
    setError(false)
    getWeatherWeek(loc, endDate)
      .then((data) => alive && setRows(data))
      .catch(() => alive && setError(true))
    return () => {
      alive = false
    }
  }, [loc, endDate])

  const chosen = COMPARE_FACTORS.filter((f) => selected.includes(f.id))
  const allOn = selected.length === COMPARE_FACTORS.length
  const toggle = (id) => {
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
    if (pinned === id) setPinned(null) // unticking a pinned factor unpins it
  }

  // Each factor scaled to its own week: lowest day = 0, highest day = 100.
  // A factor that didn't change at all sits in the middle (50).
  const series = useMemo(() => {
    if (!rows) return []
    return chosen.map((f) => {
      if (f.indexable === false) return { f, points: null, why: f.why }
      const vals = rows.map((row) => row[f.api]).filter((v) => v != null)
      if (!vals.length) return { f, points: null, why: `No ${f.label.toLowerCase()} data this week.` }
      const min = Math.min(...vals)
      const max = Math.max(...vals)
      const scale = (v) => (max === min ? 50 : ((v - min) / (max - min)) * 100)
      return { f, min, max, points: rows.map((row) => (row[f.api] == null ? null : scale(row[f.api]))) }
    })
  }, [rows, selected]) // eslint-disable-line react-hooks/exhaustive-deps

  const firstDate = rows ? parseISO(rows[0].date) : null
  const lastDate = rows ? parseISO(rows.at(-1).date) : null
  const skipped = series.filter((s) => !s.points)

  return (
    <section className="card wcompare" aria-labelledby="wcompare-title">
      <div className="wc-head">
        <div>
          <h2 id="wcompare-title">Weather factors comparison</h2>
          <p className="sub">
            {loc.name}
            {firstDate && ` · ${firstDate.getDate()}–${fmtShort(lastDate)} ${lastDate.getFullYear()}`} · Select the
            factors shown on the weekly graph and review their relevance to air quality.
          </p>
        </div>
        <span className="wc-badge"><span className="dot" /> Weather data from Open-Meteo</span>
      </div>

      <div className="wc-grid">
        {/* ---- Factor picker ---- */}
        <div className="wc-panel wc-picker">
          <div className="kicker">Select factors to display</div>
          <h3>Choose the weather metrics you want to compare</h3>
          <span className="wc-pill">{selected.length} selected</span>

          <div className="wc-picker-bar">
            <button
              className="wc-collapse"
              aria-expanded={listOpen}
              aria-controls="wc-factor-list"
              onClick={() => setListOpen((o) => !o)}
            >
              <span>
                <strong>Select all that apply</strong>
                <small>{selected.length} of {COMPARE_FACTORS.length} metrics selected</small>
              </span>
              <ChevronIcon className={`wc-chevron ${listOpen ? 'is-open' : ''}`} />
            </button>
            <label className="wc-selectall">
              <input
                type="checkbox"
                checked={allOn}
                ref={(el) => el && (el.indeterminate = selected.length > 0 && !allOn)}
                onChange={() => setSelected(allOn ? [] : COMPARE_FACTORS.map((f) => f.id))}
              />
              <span>Select all</span>
            </label>
          </div>

          {listOpen && (
            <div className="wc-list" id="wc-factor-list">
              {COMPARE_GROUPS.map((g) => {
                const items = COMPARE_FACTORS.filter((f) => f.group === g)
                const on = items.filter((f) => selected.includes(f.id)).length
                return (
                  <fieldset key={g} className="wc-group">
                    <legend>
                      <span>{g}</span>
                      <small>{on} of {items.length} selected</small>
                    </legend>
                    {items.map((f) => (
                      <label key={f.id} className={`wc-option ${selected.includes(f.id) ? 'is-on' : ''}`}>
                        <input type="checkbox" checked={selected.includes(f.id)} onChange={() => toggle(f.id)} />
                        <span>{f.label}</span>
                      </label>
                    ))}
                  </fieldset>
                )
              })}
            </div>
          )}
        </div>

        {/* ---- Chart ---- */}
        <div className="wc-panel wc-chart-panel">
          <div className="wc-chart-top">
            <div>
              <div className="kicker">Weekly comparison</div>
              <h3>How each factor moved this week</h3>
              <span className="wc-pill">Each line runs from its weekly low to high · hover a line for real values</span>
            </div>
            <div className="segmented wc-units" role="group" aria-label="Temperature unit">
              {['C', 'F'].map((u) => (
                <button key={u} className={tempUnit === u ? 'is-active' : ''} aria-pressed={tempUnit === u} onClick={() => onTempUnit(u)}>
                  °{u}
                </button>
              ))}
            </div>
          </div>

          {error ? (
            <div className="wc-empty">Weather data couldn’t be loaded.</div>
          ) : !rows ? (
            <div className="wc-empty">Loading weather data…</div>
          ) : (
            <>
              <IndexChart
                rows={rows}
                series={series.filter((s) => s.points)}
                factors={chosen}
                showWind={selected.includes('wind_dir')}
                focus={focus}
                onFocusSeries={setFocus}
                pinned={pinned}
                onTogglePin={togglePin}
                tempUnit={tempUnit}
              />

              <div className="wc-legend">
                {series.map(({ f, points }) => (
                  <button
                    key={f.id}
                    className={`wc-legend-item ${points ? '' : 'is-off'} ${(pinned ?? focus) && (pinned ?? focus) !== f.id ? 'is-dim' : ''} ${pinned === f.id ? 'is-pinned' : ''}`}
                    aria-pressed={points ? pinned === f.id : undefined}
                    onMouseEnter={() => points && setFocus(f.id)}
                    onMouseLeave={() => setFocus(null)}
                    onFocus={() => points && setFocus(f.id)}
                    onBlur={() => setFocus(null)}
                    onClick={() => points && togglePin(f.id)}
                  >
                    <i style={{ background: f.color }} />
                    {f.label} ({unitLabel(f, tempUnit)}){!points && ' · arrows below chart'}
                  </button>
                ))}
              </div>
              <p className="wc-foot">
                Lines are scaled so each factor’s lowest day this week is at the bottom and its highest at the top, so
                they show when things rose and fell, not by how much. Hover the chart to see each day’s values. Click a line
                or legend item to pin it in its real units; click again, use ×, or press Esc to unpin.
                {skipped.map((s) => ` ${s.why}`).join('')}
              </p>
            </>
          )}
        </div>
      </div>
    </section>
  )
}

function IndexChart({ rows, series, factors, focus, onFocusSeries, pinned, onTogglePin, tempUnit, showWind }) {
  const wrapRef = useRef(null)
  const W = Math.max(useWidth(wrapRef), 280)
  const H = 300
  const pad = { l: 52, r: 12, t: 12, b: 30 }
  const n = rows.length
  const colW = (W - pad.l - pad.r) / n
  const x = (i) => pad.l + colW * (i + 0.5)
  const [hoverDay, setHoverDay] = useState(null)

  // Lines are plotted on a 0–100 scale: each factor's weekly low = 0, weekly high = 100.
  // Normal view: axis shows "Low" and "High".
  // A hovered or pinned factor: the axis zooms to that factor and is labelled in its real units.
  const activeId = pinned ?? focus
  const active = series.find((s) => s.f.id === activeId)
  let lo, hi, ticks, tickLabel
  if (active) {
    const { f, min, max } = active
    const toShown = (v) => (f.temp && tempUnit === 'F' ? cToF(v) : v) // backend unit -> displayed unit
    const fromShown = (v) => (f.temp && tempUnit === 'F' ? ((v - 32) * 5) / 9 : v)
    const toPlot = (shown) => (max === min ? 50 : ((fromShown(shown) - min) / (max - min)) * 100)
    let rMin = toShown(min)
    let rMax = toShown(max)
    const spread = Math.max(rMax - rMin, Math.abs(rMax) * 0.02, 1)
    rMin -= spread * 0.15
    rMax += spread * 0.15
    if (['mm', '%', 'm/s', 'MJ/m²'].includes(f.unit)) rMin = Math.max(0, rMin) // can't go below 0
    const step = niceStep(rMax - rMin)
    const start = Math.floor(rMin / step) * step
    const end = Math.ceil(rMax / step) * step
    const realTicks = []
    for (let t = start; t <= end + step / 2; t += step) realTicks.push(+t.toFixed(6))
    ;[lo, hi] = [toPlot(start), toPlot(end)].sort((a, b) => a - b)
    ticks = realTicks.map(toPlot)
    const decimals = Number.isInteger(step) ? 0 : step < 0.1 ? 2 : 1
    tickLabel = (t) => realTicks[ticks.indexOf(t)].toFixed(decimals)
  } else {
    lo = -10
    hi = 110
    ticks = [0, 50, 100]
    tickLabel = (t) => (t === 0 ? 'Low' : t === 100 ? 'High' : '')
  }
  const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - (v - lo) / (hi - lo))
  const plotBottom = H - pad.b

  // Which day is under the pointer (anywhere in its column)
  const onMove = (e) => {
    const box = e.currentTarget.getBoundingClientRect()
    const i = Math.floor((e.clientX - box.left - pad.l) / colW)
    setHoverDay(i >= 0 && i < n ? i : null)
  }
  const leaveChart = () => {
    setHoverDay(null)
    onFocusSeries(null)
  }

  // Tooltip content for the hovered day
  let tip = null
  if (hoverDay != null) {
    const row = rows[hoverDay]
    const prev = rows[hoverDay - 1]
    if (active) {
      const { f, points } = active
      const v = row[f.api]
      const p = prev?.[f.api]
      let change = null
      if (v != null && p != null && f.id !== 'wind_dir') {
        const shownDiff = f.temp && tempUnit === 'F' ? (v - p) * 1.8 : v - p
        const unit = unitLabel(f, tempUnit)
        const sign = shownDiff > 0 ? '+' : shownDiff < 0 ? '−' : '±'
        change = `${sign}${Math.abs(shownDiff).toFixed(f.unit === '%' ? 0 : 1)}${unit === '%' ? ' pts' : ` ${unit}`} vs day before`
      }
      tip = {
        top: points[hoverDay] == null ? pad.t + 20 : y(points[hoverDay]),
        title: fmtLong(parseISO(row.date)),
        rows: [{ f, value: displayValue(f, v, tempUnit), change }],
      }
    } else {
      tip = {
        list: true,
        top: pad.t,
        title: fmtLong(parseISO(row.date)),
        // every selected factor, including wind direction (which has no line)
        rows: factors.map((f) => ({ f, value: displayValue(f, row[f.api], tempUnit) })),
      }
    }
  }

  return (
    <div className="chart wc-chart" ref={wrapRef}>
      <div className="wc-axis-row">
        <div className="chart-unit wc-axis-title" style={active ? { color: active.f.color } : undefined}>
          {active
            ? `${active.f.label} · actual values (${unitLabel(active.f, tempUnit)})`
            : 'Weekly low to high · hover a line to preview it, click to pin it'}
        </div>
        {pinned && active && (
          <button className="wc-pin" onClick={() => onTogglePin(pinned)} aria-label={`Unpin ${active.f.label}`}>
            Pinned <span aria-hidden="true">×</span>
          </button>
        )}
      </div>
      <div className="wc-plot">
        <svg
          className={active ? 'is-zoomed' : ''}
          onMouseMove={onMove}
          onMouseLeave={leaveChart}
          width={W}
          height={H}
          role="img"
          aria-label="Weather factors over the week, each scaled from its weekly low to high"
        >
          <defs>
            <clipPath id="wc-plot">
              <rect x={pad.l} y={pad.t - 6} width={W - pad.l - pad.r} height={H - pad.t - pad.b + 12} />
            </clipPath>
          </defs>
          {hoverDay != null && (
            <rect className="wc-col-sel" x={pad.l + colW * hoverDay} y={pad.t} width={colW} height={plotBottom - pad.t} rx="6" />
          )}
          {ticks.map((t) => (
            <g key={t}>
              <line className="c-grid" x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
              <text
                className={`c-tick ${active ? 'wc-tick-real' : ''}`}
                style={active ? { fill: active.f.color } : undefined}
                x={pad.l - 10}
                y={y(t) + 4}
                textAnchor="end"
              >
                {tickLabel(t)}
              </text>
            </g>
          ))}
          {rows.map((row, i) => (
            <text key={row.date} className={`c-xlabel ${i === hoverDay ? 'is-f' : ''}`} x={x(i)} y={H - 6} textAnchor="middle">
              {/* narrow screens: day number only, month on the first label */}
              {colW >= 56 || i === 0 ? fmtShort(parseISO(row.date)) : parseISO(row.date).getDate()}
            </text>
          ))}
          {series.map(({ f, points }) => {
            const pts = points.map((v, i) => (v == null ? null : { x: x(i), y: y(v) })).filter(Boolean)
            const dim = activeId && activeId !== f.id
            const isActive = activeId === f.id
            // When a factor is pinned, the others can't be hovered (they're hidden)
            const hover = () => !pinned && onFocusSeries(f.id)
            return (
              <g key={f.id} clipPath="url(#wc-plot)" className={`wc-series ${dim ? 'is-dim' : ''} ${isActive ? 'is-focus' : ''}`}>
                {pts.length > 1 && <path d={monotonePath(pts)} fill="none" stroke={f.color} />}
                {/* wider invisible line so it's easy to hover and click */}
                {pts.length > 1 && (
                  <path className="wc-series-hit" d={monotonePath(pts)} onMouseEnter={hover} onClick={() => onTogglePin(f.id)} />
                )}
                {points.map((v, i) =>
                  v == null ? null : (
                    <circle
                      key={i}
                      cx={x(i)}
                      cy={y(v)}
                      r={isActive && i === hoverDay ? 5.5 : 3.5}
                      fill={f.color}
                      onMouseEnter={hover}
                      onClick={() => onTogglePin(f.id)}
                    />
                  ),
                )}
              </g>
            )
          })}
        </svg>

        {tip && (
          <div
            className={`wc-tip ${hoverDay >= n / 2 ? 'is-left' : ''} ${tip.list ? 'is-list' : ''}`}
            style={{ left: x(hoverDay), top: tip.list ? tip.top : Math.max(tip.top, 40) }}
            role="status"
          >
            <div className="wc-tip-title">{tip.title}</div>
            {tip.rows.map(({ f, value, change }) => (
              <div key={f.id} className="wc-tip-row">
                <i style={{ background: f.color }} />
                <span>{f.label}</span>
                <strong>{value}</strong>
                {change && <em>{change}</em>}
              </div>
            ))}
          </div>
        )}
      </div>
      
      {active && FACTOR_DEFS[active.f.id] && (
        <p className="wc-def">
          <strong>What is this?</strong> {FACTOR_DEFS[active.f.id]}
        </p>
      )}

      {showWind && <WindStrip rows={rows} W={W} pad={pad} colW={colW} x={x} hoverDay={hoverDay} onHoverDay={setHoverDay} />}
    </div>
  )
}

// Offshore wind
const isOffshore = (deg) => deg != null && deg <= 135

// Daily wind direction as arrows pointing where the wind blew to, lined up with the chart's days
function WindStrip({ rows, W, pad, colW, x, hoverDay, onHoverDay }) {
  const H = 74
  const cy = 30
  return (
    <div className="wc-strip">
      <div className="wc-strip-label">
        <i style={{ background: '#9c8f7a' }} /> Dominant wind direction
      </div>
      <svg width={W} height={H} role="img" aria-label="Daily dominant wind direction" onMouseLeave={() => onHoverDay(null)}>
        {hoverDay != null && <rect className="wc-col-sel" x={pad.l + colW * hoverDay} y={0} width={colW} height={H} rx="6" />}
        {rows.map((r, i) => {
          const deg = r.wind_direction_10m_dominant
          const off = isOffshore(deg)
          const from = deg == null ? '' : COMPASS[Math.round(deg / 45) % 8]
          return (
            <g key={i}>
              {deg == null ? (
                <text className="wc-strip-val" x={x(i)} y={cy + 4} textAnchor="middle">—</text>
              ) : (
                <g className="wc-arrow" transform={`translate(${x(i)},${cy}) rotate(${deg + 180})`}>
                  <circle r="15" />
                  {/* drawn pointing north, then rotated to where the wind blows toward */}
                  <path d="M0,-9 L5,-1 L1.6,-1 L1.6,9 L-1.6,9 L-1.6,-1 L-5,-1 Z" />
                </g>
              )}
              <text className="wc-strip-val" x={x(i)} y={H - 6} textAnchor="middle">
                {deg == null ? '' : colW >= 56 ? `from ${from}` : from}
              </text>
              <rect className="wc-hit" x={pad.l + colW * i} y={0} width={colW} height={H} onMouseEnter={() => onHoverDay(i)}>
                <title>{deg == null ? 'No data' : `${Math.round(deg)}° · from ${from}${off ? ' · offshore (Santa Ana pattern)' : ''}`}</title>
              </rect>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

/* ------- DAILY VIEW PAGE ------- */

// How far back / ahead the "Viewing day" control can go (in days from today).
// Open-Meteo keeps about 92 past days; raise DAILY_DAYS_AHEAD if the backend serves forecast days too.
const DAILY_DAYS_BACK = 90
const DAILY_DAYS_AHEAD = 0

const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const fmtDay = (d) => `${DAYS_SHORT[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
const COMPASS_WORDS = {
  N: 'north', NE: 'northeast', E: 'east', SE: 'southeast', S: 'south', SW: 'southwest', W: 'west', NW: 'northwest',
}
const compassOf = (deg) => COMPASS[Math.round(deg / 45) % 8]

// One entry per weather factor: page 1 = the reading, page 2 = how it may relate to air quality.
// `api` matches the field names the backend already sends for the weather comparison chart.
const DAILY_FACTORS = [
  {
    id: 'temp_max', api: 'temperature_2m_max', group: 'Temperature', label: 'Max temp', unit: '°C', icon: 'sun', visual: 'thermo',
    about: () => 'The day’s highest air temperature.',
    effect: 'o3', relTitle: 'Warmth & ozone',
    rel: () => 'Warmer air can favor ozone chemistry when sunlight and precursor gases are present. A daily maximum alone does not indicate ozone levels.',
  },
  {
    id: 'temp_min', api: 'temperature_2m_min', group: 'Temperature', label: 'Min temp', unit: '°C', icon: 'moon', visual: 'thermo',
    about: () => 'The day’s lowest air temperature.',
    effect: 'layers', relTitle: 'Cooling & mixing',
    rel: () => 'Nighttime surface cooling can favor inversions that limit mixing and trap particles near the ground. Minimum temperature alone cannot confirm an inversion.',
  },
  {
    id: 'rh_mean', api: 'relative_humidity_2m_mean', group: 'Relative humidity', label: 'Mean relative humidity', unit: '%', icon: 'drop', visual: 'bars',
    about: () => 'Average moisture relative to saturation.',
    effect: 'particle', relTitle: 'Moisture & particles',
    rel: () => 'Humidity can increase particle water uptake and alter aerosol chemistry. The response depends on particle composition; humidity alone does not wash pollution out.',
  },
  {
    id: 'rh_min', api: 'relative_humidity_2m_min', group: 'Relative humidity', label: 'Min relative humidity', unit: '%', icon: 'drop', visual: 'bars',
    about: () => 'The day’s lowest relative humidity.',
    effect: 'particle', relTitle: 'Dry air & aerosols',
    rel: () => 'Lower humidity can reduce water uptake by some particles and change aerosol chemistry. It does not by itself indicate lower particle mass or cleaner air.',
  },
  {
    id: 'wind_mean', api: 'wind_speed_10m_mean', group: 'Wind', label: 'Mean wind speed', unit: 'm/s', icon: 'wind', visual: 'dots',
    about: () => 'Average speed of the moving air.',
    effect: 'dots', relTitle: 'Dispersion & transport',
    rel: () => 'Sustained wind can dilute local pollution, but can also carry pollutants from elsewhere. Its effect depends on direction, sources and atmospheric mixing.',
  },
  {
    id: 'wind_max', api: 'wind_speed_10m_max', group: 'Wind', label: 'Max wind speed', unit: 'm/s', icon: 'wind', visual: 'dots',
    about: () => 'The highest sustained wind speed.',
    effect: 'dots', relTitle: 'Stronger air movement',
    rel: () => 'Peak sustained winds can enhance mixing and transport. They may disperse local emissions or bring pollution in; a daily peak does not describe all-day exposure.',
  },
  {
    id: 'gusts_max', api: 'wind_gusts_10m_max', group: 'Wind', label: 'Max wind gusts', unit: 'm/s', icon: 'wind', visual: 'dots',
    about: () => 'The strongest brief burst of wind.',
    effect: 'dots', relTitle: 'Gusts & dust',
    rel: () => 'Brief gusts can resuspend dust from dry, exposed surfaces, increasing coarse particles locally. The effect depends on soil moisture, land cover and nearby sources.',
  },
  {
    id: 'wind_dir', api: 'wind_direction_10m_dominant', group: 'Wind', label: 'Dominant wind direction', unit: '', icon: 'compass', visual: 'compass',
    about: (v) => (v == null ? 'No wind direction recorded for this day.' : `Wind most often arriving from the ${COMPASS_WORDS[compassOf(v)]}.`),
    effect: 'dots', relTitle: 'Where air comes from',
    rel: (v) => {
      if (v == null) return 'Wind direction suggests where air, and anything it carries, has come from. No direction is universally clean or dirty; local sources and air-mass history matter.'
      const word = COMPASS_WORDS[compassOf(v)]
      const article = word.startsWith('e') ? 'An' : 'A' // "An easterly", "A northwesterly"
      return `${article} ${word}erly wind suggests transport from sources to the ${word}. No direction is universally clean or dirty; local sources and air-mass history matter.`
    },
  },
  {
    id: 'precip', api: 'precipitation_sum', group: 'Precipitation', label: 'Precipitation sum', unit: 'mm', icon: 'rain', visual: 'rainbar',
    about: () => 'Total precipitation accumulated over the day.',
    effect: 'dots', relTitle: 'Rain & particle removal',
    rel: (v) =>
      v == null
        ? 'Rain can remove some particles through wet deposition. No precipitation data is available for this day.'
        : v > 0
          ? `Rain can remove some particles through wet deposition. ${v.toFixed(1)} mm fell on this day; how much it cleaned the air depends on its timing and intensity.`
          : 'Rain can remove some particles through wet deposition. No rain is shown for this day; that alone does not establish whether pollution will accumulate.',
  },
  {
    id: 'pressure', api: 'surface_pressure_mean', group: 'Surface pressure', label: 'Mean surface pressure', unit: 'hPa', icon: 'gauge', visual: 'hl',
    about: () => 'Average atmospheric pressure at the surface.',
    effect: 'layers', relTitle: 'A weather-pattern clue',
    rel: () => 'Pressure is an indirect indicator of weather patterns. Persistent high-pressure systems can favor stagnation, but pressure alone does not reveal mixing or pollution levels.',
  },
  {
    id: 'radiation', api: 'shortwave_radiation_sum', group: 'Solar radiation', label: 'Shortwave radiation sum', unit: 'MJ/m²', icon: 'sun', visual: 'rays',
    about: () => 'Total incoming shortwave energy per unit area.',
    effect: 'o3', relTitle: 'Sunlight & ozone',
    rel: () => 'Sunlight supports photochemical ozone formation when precursor gases are available. Daily shortwave energy is context, not a direct measure or prediction of ozone.',
  },
]

// "22.4", "64", "1018", or "NW"
function dailyValue(f, v) {
  if (v == null) return '—'
  if (f.id === 'wind_dir') return compassOf(v)
  if (f.unit === '%' || f.unit === 'hPa') return String(Math.round(v))
  return v.toFixed(1)
}

function DailyPage({ loc, locId, onLocChange, onBack, tempUnit}) {
  const today = useMemo(() => {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    return d
  }, [])
  const minDay = addDays(today, -DAILY_DAYS_BACK)
  const maxDay = addDays(today, DAILY_DAYS_AHEAD)
  const [day, setDay] = useState(today)
  const [row, setRow] = useState(null)
  const [status, setStatus] = useState('loading') // 'loading' | 'ready' | 'error'
  const [pages, setPages] = useState({}) // which side each card shows: 1 = reading, 2 = relationship
  const [allPage, setAllPage] = useState(1)

  useEffect(() => {
    let alive = true
    setStatus('loading')
    getWeatherWeek(loc, day, 1)
      .then((rows) => {
        if (!alive) return
        // the backend returns a list of days; pick the one we asked for
        setRow(rows.find((r) => r.date === toISO(day)) ?? rows.at(-1) ?? null)
        setStatus('ready')
      })
      .catch(() => alive && setStatus('error'))
    return () => {
      alive = false
    }
  }, [loc, day])

  const pageOf = (id) => pages[id] ?? allPage
  const flipCard = (id, p) => setPages((s) => ({ ...s, [id]: p }))
  const flipAll = () => {
    const next = allPage === 1 ? 2 : 1
    setAllPage(next)
    setPages({}) // every card follows the global side again
  }
  const moveDay = (n) => {
    const next = addDays(day, n)
    if (next >= minDay && next <= maxDay) setDay(next)
  }

  return (
    <main className="container daily-page" id="daily">
      <section className="hero dv-hero">
        <div>
          <div className="dv-crumbs">
            <a href="#overview" onClick={onBack}>Overview</a>
            <span>/</span>
            <strong>Daily weather</strong>
          </div>
          <h1>A day in the atmosphere.</h1>
          <p>Eleven weather factors. One local picture. Explore the conditions and their air quality context.</p>
        </div>
        <div className="hero-meta">
          <div>Daily summary · America/Los_Angeles</div>
        </div>
      </section>

      <section className="card controls dv-controls" aria-label="Daily view settings">
        <Field label="Monitoring location" icon={<PinIcon />}>
          <select value={locId} onChange={(e) => onLocChange(e.target.value)}>
            {LOCATIONS.map((l) => (
              <option key={l.id} value={l.id}>{l.name}</option>
            ))}
          </select>
        </Field>
        <div className="field">
          <span className="field-label">Viewing day</span>
          <div className="dv-day">
            <button className="dv-step" onClick={() => moveDay(-1)} disabled={day <= minDay} aria-label="Previous day">
              <ChevronIcon className="dv-chev-left" />
            </button>
            <label className="dv-date">
              <CalendarIcon />
              <span>{fmtDay(day)}</span>
              <input
                type="date"
                aria-label="Viewing day"
                value={toISO(day)}
                min={toISO(minDay)}
                max={toISO(maxDay)}
                onClick={(e) => e.currentTarget.showPicker?.()}
                onChange={(e) => {
                  if (!e.target.value) return
                  const picked = parseISO(e.target.value)
                  if (picked >= minDay && picked <= maxDay) setDay(picked)
                }}
              />
            </label>
            <button className="dv-step" onClick={() => moveDay(1)} disabled={day >= maxDay} aria-label="Next day">
              <ChevronIcon className="dv-chev-right" />
            </button>
          </div>
        </div>
      </section>

      <section className="dv-section" aria-labelledby="dv-title">
        <div className="dv-head">
          <div>
            <h2 id="dv-title">Daily view</h2>
            <p className="sub">
              {allPage === 1
                ? `${fmtLong(day)} · Daily readings for all ${DAILY_FACTORS.length} weather factors.`
                : 'How each weather factor may relate to air quality — not a forecast from weather alone.'}
            </p>
          </div>
          <div className="dv-head-actions">
            <button className="dv-mode" onClick={flipAll} aria-label="Switch every card between readings and air quality relationships">
              <span className="dot" />
              {allPage === 1 ? '01 / Daily readings' : '02 / Air quality relationships'}
            </button>
          </div>
        </div>

        {status === 'error' ? (
          <div className="wc-empty">Weather data for this day couldn’t be loaded.</div>
        ) : (
          <div className="dv-grid">
            {DAILY_FACTORS.map((f) => (
              <DailyCard
                key={f.id}
                f={f}
                value={status === 'ready' ? row?.[f.api] ?? null : undefined}
                page={pageOf(f.id)}
                onPage={(p) => flipCard(f.id, p)}
                tempUnit={tempUnit}
              />
            ))}
            <article className="dv-card dv-context">
              <div className="dv-context-kicker">
                <LeafIcon /> Weather is context
              </div>
              <h3>Conditions, not conclusions.</h3>
              <p>
                Weather helps explain how pollution forms, moves and clears. Emissions, local geography and pollutant
                observations complete the picture.
              </p>
              <div className="dv-context-foot">
                <span className="dv-dots" aria-hidden="true"><i /><i className="is-on" /></span>
                Each factor has a reading and a relationship.
              </div>
            </article>
          </div>
        )}
      </section>
    </main>
  )
}

function DailyCard({ f, value, page, onPage, tempUnit }) {
  const loading = value === undefined
  const isTemp = f.unit === `°C`
  const unit = isTemp ? `°${tempUnit}` : f.unit
  const shownValue = isTemp && tempUnit === 'F' && value != null ? cToF(value) : value
  const shown = loading ? '...' : dailyValue(f, shownValue)
  return (
    <article className={`dv-card ${loading ? 'is-loading' : ''}`} aria-live="polite">
      <div className="dv-card-top">
        <div>
          <div className="kicker">{f.group}</div>
          <h3>{f.label}</h3>
        </div>
        {page === 2 && <span className="dv-corner">{shown}{unit && value != null ? ` ${unit}` : ''}</span>}
      </div>

      {page === 1 ? (
        <>
          <div className="dv-reading">
            <div className="dv-value">
              {shown}
              {unit && value != null && <span>{unit}</span>}
            </div>
            <div className="dv-visual" aria-hidden="true">
              <DailyIcon name={f.icon} />
              <DailyVisual kind={f.visual} f={f} value={value} />
            </div>
          </div>
          <p className="dv-text">{loading ? 'Loading…' : f.about(value)}</p>
        </>
      ) : (
        <>
          <div className="dv-rel">
            <div className="dv-visual dv-visual-rel" aria-hidden="true">
              <DailyIcon name={f.icon} />
              <span className="dv-arrow">→</span>
              <EffectIcon name={f.effect} />
            </div>
            <strong>{f.relTitle}</strong>
          </div>
          <p className="dv-text">{loading ? 'Loading…' : f.rel(value)}</p>
        </>
      )}

      <div className="dv-card-foot">
        <span>{page === 1 ? '01 / Daily reading' : '02 / Air quality relationship'}</span>
        <div className="dv-nav">
          <span className="dv-dots" aria-hidden="true">
            <i className={page === 1 ? 'is-on' : ''} />
            <i className={page === 2 ? 'is-on' : ''} />
          </span>
          <button onClick={() => onPage(1)} disabled={page === 1} aria-label={`${f.label}: show reading`}>
            <ChevronIcon className="dv-chev-left" />
          </button>
          <button onClick={() => onPage(2)} disabled={page === 2} aria-label={`${f.label}: show air quality relationship`}>
            <ChevronIcon className="dv-chev-right" />
          </button>
        </div>
      </div>
    </article>
  )
}

// Small data-driven picture next to each reading
function DailyVisual({ kind, f, value }) {
  const v = value ?? null
  if (kind === 'thermo') {
    const level = v == null ? 0 : Math.min(1, Math.max(0, (v + 5) / 45)) // −5 °C … 40 °C
    return (
      <svg className="dv-mini" width="16" height="40" viewBox="0 0 16 40">
        <rect x="6" y="2" width="4" height="28" rx="2" className="dv-mini-track" />
        <rect x="6" y={2 + 28 * (1 - level)} width="4" height={28 * level} rx="2" className="dv-mini-fill" />
        <circle cx="8" cy="33" r="4" className="dv-mini-fill" />
      </svg>
    )
  }
  if (kind === 'bars') {
    const on = v == null ? 0 : Math.round(v / 20) // 0–5 segments
    return (
      <svg className="dv-mini" width="14" height="40" viewBox="0 0 14 40">
        {[0, 1, 2, 3, 4].map((i) => (
          <rect key={i} x="1" y={32 - i * 7.5} width="12" height="4.5" rx="2" className={i < on ? 'dv-mini-fill' : 'dv-mini-track'} />
        ))}
      </svg>
    )
  }
  if (kind === 'dots') {
    return (
      <svg className="dv-mini" width="22" height="40" viewBox="0 0 22 40">
        <circle cx="5" cy="10" r="1.8" className="dv-mini-fill" />
        <circle cx="14" cy="18" r="1.8" className="dv-mini-fill" />
        <circle cx="19" cy="28" r="1.8" className="dv-mini-fill" />
      </svg>
    )
  }
  if (kind === 'compass') {
    return <span className="dv-mini-text">{v == null ? '—' : compassOf(v)}</span>
  }
  if (kind === 'rainbar') {
    const w = v == null || v <= 0 ? 0 : Math.min(18, 4 + v * 2)
    return (
      <svg className="dv-mini" width="22" height="40" viewBox="0 0 22 40">
        <rect x="2" y="30" width="18" height="2" rx="1" className="dv-mini-track" />
        {w > 0 && <rect x="2" y="30" width={w} height="2" rx="1" className="dv-mini-fill" />}
      </svg>
    )
  }
  if (kind === 'hl') {
    return <span className="dv-mini-text">{v == null ? '—' : v >= 1013 ? 'H' : 'L'}</span>
  }
  if (kind === 'rays') {
    return (
      <svg className="dv-mini" width="22" height="40" viewBox="0 0 22 40" fill="none" strokeWidth="1.6" strokeLinecap="round">
        <path className="dv-mini-line" d="M7 8v22M4 26l3 4 3-4M15 8v22M12 26l3 4 3-4" />
      </svg>
    )
  }
  return null
}

function DailyIcon({ name }) {
  if (name === 'sun')
    return (
      <Svg size={24}>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </Svg>
    )
  if (name === 'moon') return <Svg size={24}><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" /></Svg>
  if (name === 'drop') return <Svg size={24}><path d="M12 3s-6 6.6-6 11a6 6 0 0 0 12 0c0-4.4-6-11-6-11z" /></Svg>
  if (name === 'wind') return <WindIcon />
  if (name === 'compass')
    return (
      <Svg size={24}>
        <circle cx="12" cy="12" r="9" />
        <path d="m15.5 8.5-2 5-5 2 2-5z" />
      </Svg>
    )
  if (name === 'rain')
    return (
      <Svg size={24}>
        <path d="M7 15a4 4 0 1 1 .8-7.9A5 5 0 0 1 17.5 8 3.5 3.5 0 0 1 17 15" />
        <path d="M9 17v3M13 17v3M16 16v2" />
      </Svg>
    )
  if (name === 'gauge')
    return (
      <Svg size={24}>
        <path d="M4 16a8 8 0 1 1 16 0" />
        <path d="m12 16 3.5-4.5" />
      </Svg>
    )
  return null
}

// What the factor may affect: ozone, trapped layers, particles, or moving particles
function EffectIcon({ name }) {
  if (name === 'o3') return <span className="dv-o3">O<sub>3</sub></span>
  if (name === 'layers')
    return (
      <svg className="dv-effect" width="34" height="28" viewBox="0 0 34 28" fill="none" strokeWidth="1.4" strokeLinecap="round">
        <path className="dv-mini-line" d="M2 5h30M2 11h30M2 17h30" />
        <circle cx="13" cy="23" r="1.6" className="dv-mini-fill" />
        <circle cx="20" cy="23" r="1.6" className="dv-mini-fill" />
      </svg>
    )
  if (name === 'particle')
    return (
      <svg className="dv-effect" width="28" height="28" viewBox="0 0 28 28" fill="none" strokeWidth="1.4">
        <circle cx="14" cy="14" r="11" className="dv-mini-line" strokeDasharray="2.5 2.5" />
        <circle cx="14" cy="14" r="5" className="dv-mini-fill" />
      </svg>
    )
  return (
    <svg className="dv-effect" width="30" height="28" viewBox="0 0 30 28">
      {[[6, 6], [16, 4], [22, 12], [8, 16], [16, 20], [6, 24]].map(([cx, cy], i) => (
        <circle key={i} cx={cx} cy={cy} r="1.8" className="dv-mini-fill" />
      ))}
    </svg>
  )
}

/* ------- REUSABLE APP UI COMPONENTS ------- */

function Field({ label, icon, children, chevron = true }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <span className="select">
        <span className="select-icon">{icon}</span>
        {children}
        {chevron && <ChevronIcon className="select-chevron" />}
      </span>
    </label>
  )
}

function Stat({ label, value, unit, decimals = 1 }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">
        {value == null ? '—' : value.toFixed(decimals)}
        {value != null && <span className="stat-unit">{unit}</span>}
      </div>
    </div>
  )
}

function Info({ icon, kicker, title, children }) {
  return (
    <div className="info-item">
      <div className="info-icon">{icon}</div>
      <div>
        <div className="kicker">{kicker}</div>
        <h3>{title}</h3>
        <p>{children}</p>
      </div>
    </div>
  )
}

function GuidelineBar({ value, who }) {
  const max = who * 2
  const pct = Math.min(value / max, 1) * 100
  return (
    <div className="gbar">
      <div className="gbar-track">
        <div className="gbar-fill" style={{ width: `${pct}%` }} />
        <div className="gbar-who" />
        <div className="gbar-marker" style={{ left: `${pct}%` }} />
      </div>
      <div className="gbar-labels">
        <span>0</span>
        <span className="gbar-who-label">{who} · WHO guideline</span>
        <span>{max} {UNIT}</span>
      </div>
    </div>
  )
}

/* ------- AQI COLOR BAR ------- */
function AqiBar({ value }) {
  const max = 200
  const pct = Math.min(value / max, 1) * 100
  const bands = AQI_CATEGORIES.filter((c) => c.max <= max)
  return (
    <div className="gbar aqi-bar">
      <div className="gbar-track aqi-track">
        {bands.map((c, i) => (
          <span key={c.name} style={{ left: `${(i * 50 * 100) / max}%`, width: `${(50 * 100) / max}%`, background: c.color }} />
        ))}
        <div className="gbar-marker" style={{ left: `${pct}%` }} />
      </div>
      <div className="gbar-labels aqi-labels">
        <span>0</span>
        <span>50</span>
        <span>100</span>
        <span>150</span>
        <span>200+</span>
      </div>
    </div>
  )
}

/* ------- CHART DESIGN ------- */

function useWidth(ref) {
  const [width, setWidth] = useState(800)
  useLayoutEffect(() => {
    const el = ref.current
    setWidth(el.getBoundingClientRect().width)
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return width
}

function smoothPath(pts) {
  let d = `M${pts[0].x},${pts[0].y}`
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i]
    const p1 = pts[i]
    const p2 = pts[i + 1]
    const p3 = pts[i + 2] || p2
    const c1x = p1.x + (p2.x - p0.x) / 6
    const c1y = p1.y + (p2.y - p0.y) / 6
    const c2x = p2.x - (p3.x - p1.x) / 6
    const c2y = p2.y - (p3.y - p1.y) / 6
    d += ` C${c1x},${c1y} ${c2x},${c2y} ${p2.x},${p2.y}`
  }
  return d
}

function niceStep(max) {
  const raw = max / 5
  const pow = 10 ** Math.floor(Math.log10(raw))
  return [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw)
}

function TrendChart({ data, forecast, who, showDots, unit = UNIT, decimals = 1 }) {
  const wrapRef = useRef(null)
  const W = Math.max(useWidth(wrapRef), 300)
  const H = 260
  const pad = { l: 40, r: 40, t: 14, b: 30 }

  const f = forecast || []
  const slots = data.length + f.length
  const step = (W - pad.l - pad.r) / (slots - 1)
  const x = (i) => pad.l + i * step

  const peak = Math.max(...data.map((d) => d.value), who, ...f.map((p) => p.hi))
  const tick = niceStep(peak * 1.1)
  const yMax = Math.ceil((peak * 1.1) / tick) * tick
  const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - v / yMax)
  const ticks = Array.from({ length: Math.round(yMax / tick) + 1 }, (_, i) => i * tick)

  const pts = data.map((d, i) => ({ x: x(i), y: y(d.value) }))
  const line = smoothPath(pts)
  const last = pts.at(-1)
  const area = `${line} L${last.x},${y(0)} L${pts[0].x},${y(0)} Z`
  const labelEvery = (slots > 16 ? [5, 10] : [1, 2]).find((k) => step * k >= 48) || 10

  const fpts = f.map((p, i) => ({ x: x(data.length + i), y: y(p.mean) }))
  const target = f.at(-1)
  const tpt = fpts.at(-1)
  const intervalPts = [
    `${last.x},${last.y}`,
    ...f.map((p, i) => `${fpts[i].x},${y(p.hi)}`),
    ...f.map((p, i) => `${fpts[i].x},${y(p.lo)}`).reverse(),
  ].join(' ')

  const box = { w: 150, h: 50 }
  const boxX = tpt ? Math.min(tpt.x + 30, W - 2) - box.w : 0

  return (
    <div className="chart" ref={wrapRef}>
      <div className="chart-unit">{unit}</div>
      <svg width={W} height={H} role="img" aria-label="Daily concentration chart">
        {target && (
          <rect className="c-band" x={last.x} y={pad.t} width={W - last.x - 2} height={y(0) - pad.t} rx="4" />
        )}
        {ticks.map((t) => (
          <g key={t}>
            <line className="c-grid" x1={pad.l - 12} x2={W - 2} y1={y(t)} y2={y(t)} />
            <text className="c-tick" x={pad.l - 22} y={y(t) + 4} textAnchor="end">{t}</text>
          </g>
        ))}
        <path className="c-area" d={area} />
        <line className="c-who" x1={pad.l} x2={W - 2} y1={y(who)} y2={y(who)} />
        <path className="c-line" d={line} />
        {showDots &&
          pts.map((p, i) => (
            <circle key={i} className="c-dot" cx={p.x} cy={p.y} r="3.5">
              <title>{`${fmtShort(data[i].date)}: ${data[i].value} ${unit}`}</title>
            </circle>
          ))}
        {target && (
          <>
            {f.some((p) => p.hi !== p.lo) && <polygon className="c-interval" points={intervalPts} />}
            <polyline
              className="c-forecast"
              fill="none"
              points={[last, ...fpts].map((p) => `${p.x},${p.y}`).join(' ')}
            />
            {fpts.map((p, i) => (
              <circle key={i} className="c-fdot" cx={p.x} cy={p.y} r={i === fpts.length - 1 ? 4.5 : 3}>
                <title>{`${fmtShort(f[i].date)} forecast: ${f[i].mean} ${unit}`}</title>
              </circle>
            ))}
            <g transform={`translate(${boxX},${pad.t + 10})`}>
              <rect className="c-callout" width={box.w} height={box.h} rx="6" />
              <text className="c-callout-k" x="12" y="19">{fmtShort(target.date).toUpperCase()} · FORECAST</text>
              <text className="c-callout-v" x="12" y="40">{target.mean.toFixed(decimals)} {unit}</text>
            </g>
          </>
        )}
        {Array.from({ length: slots }, (_, i) => i)
          .filter((i) => (slots - 1 - i) % labelEvery === 0)
          .map((i) => {
            const isF = i >= data.length
            const date = isF ? f[i - data.length].date : data[i].date
            return (
              <text
                key={i}
                className={`c-xlabel ${i === slots - 1 && target ? 'is-f' : ''}`}
                x={x(i)}
                y={H - 6}
                textAnchor="middle"
              >
                {fmtShort(date)}
              </text>
            )
          })}
      </svg>
    </div>
  )
}

/* ------- ICONS ------ */

const Svg = ({ children, className, size = 18 }) => (
  <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
)
const WindIcon = () => (
  <Svg size={20}><path d="M3 8h10a3 3 0 1 0-3-3" /><path d="M3 12h15a3 3 0 1 1-3 3" /><path d="M3 16h7" /></Svg>
)
const PinIcon = () => (
  <Svg><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></Svg>
)
const LayersIcon = () => (
  <Svg><path d="m12 3 9 5-9 5-9-5 9-5z" /><path d="m3 13 9 5 9-5" /></Svg>
)
const CalendarIcon = () => (
  <Svg><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M8 3v4M16 3v4M3.5 10h17" /></Svg>
)
const SparkleIcon = ({ className }) => (
  <Svg className={className} size={20}>
    <path d="M10 4l1.6 4.4L16 10l-4.4 1.6L10 16l-1.6-4.4L4 10l4.4-1.6z" /><path d="M18 3v4M16 5h4M18 15v4M16 17h4" />
  </Svg>
)
const CheckIcon = () => (
  <Svg size={16}><circle cx="12" cy="12" r="9" /><path d="m8.5 12.5 2.3 2.3 4.7-5" /></Svg>
)
const TrendDownIcon = () => (
  <Svg size={20}><path d="m3 7 6 6 4-4 8 8" /><path d="M15 17h6v-6" /></Svg>
)
const TrendUpIcon = () => (
  <Svg size={20}><path d="m3 17 6-6 4 4 8-8" /><path d="M15 7h6v6" /></Svg>
)
const ChevronIcon = ({ className }) => (
  <Svg className={className} size={16}><path d="m6 9 6 6 6-6" /></Svg>
)
const LeafIcon = () => (
  <Svg><path d="M5 19c0-8 5-13 14-14 0 9-5 14-13 14z" /><path d="M5 19c3-4 6-7 9-9" /></Svg>
)
const ChartIcon = () => (
  <Svg><path d="M4 20h16" /><path d="M7 16v-3M11 16V9M15 16v-5M19 16V6" /></Svg>
)
const ShieldIcon = () => (
  <Svg><path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6l-7-3z" /><path d="m9.5 12 1.8 1.8 3.4-3.6" /></Svg>
)
const ArrowIcon = () => (
  <Svg size={12}><path d="M7 17 17 7M8 7h9v9" /></Svg>
)

const FireIcon = () => (
  <Svg size={20}>
    <path d="M12 22c4.4 0 7-3.1 7-7 0-3.2-2-5.5-4-7-0.2 2-1.2 3.2-2.5 4C12.5 7.5 10 4 7 2c.5 4-1 6-2.5 8.5C3.5 12 3 13.5 3 15c0 4 3.5 7 9 7z" />
    <path d="M12 22c-2 0-3.5-1.5-3.5-3.5 0-1.5 1-3 2.5-4.5.5 1.5 1.5 2.5 2.5 3.5 1 1.5.5 4.5-1.5 4.5z" />
  </Svg>
)