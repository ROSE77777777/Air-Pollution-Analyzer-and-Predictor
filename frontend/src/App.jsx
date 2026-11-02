import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import React from 'react'

/* ------------------------------------------------------------------ */
/* Sample data — replace with real API calls once the backend exists  */
/* ------------------------------------------------------------------ */

// MONITORED LOCATIONS (add more later on)
const LOCATIONS = [{ id: 'san-diego', name: 'San Diego', region: 'California' }]

// `who` = WHO 2021 24-hour guideline (µg/m³)
const POLLUTANTS = [
  { id: 'pm25', code: 'PM2.5', name: 'Fine particles', who: 15, base: 15, noun: 'Fine particle levels' },
  { id: 'o3', code: 'Ozone', name: 'Inorganic gas', who: 100, base: 60, noun: 'Ozone' }
]

const UNIT = 'µg/m³'
const TODAY = new Date()
TODAY.setHours(0, 0, 0, 0)
const LAST_OBSERVED = TODAY
const HISTORY_DAYS = 30
const FORECAST_DAYS = 7 // how many days ahead you can pick (for right now max 1 week)

function addDays(date, n) {
  const d = new Date(date)
  d.setDate(d.getDate() + n)
  return d
}
const FORECAST_DATES = Array.from({ length: FORECAST_DAYS }, (_, i) => addDays(LAST_OBSERVED, i + 1))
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

// FOR SAMPLE DATA PURPOSES (remove once backend is connected)
function seed(str) {
  let h = 1779033703 ^ str.length
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353)
    h = (h << 13) | (h >>> 19)
  }
  let a = h >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function makeHistory(locId, pol) {
  const r = seed(locId + pol.id)
  const level = pol.base * (0.7 + r() * 0.6)
  let v = level
  const values = []
  for (let i = 0; i < HISTORY_DAYS; i++) {
    v = v + (level - v) * 0.35 + (r() - 0.5) * pol.base * 0.35
    values.push(Math.max(1, round1(v)))
  }
  // Match the Figma design for the default selection
  if (locId === 'san-diego' && pol.id === 'pm25') {
    values.splice(-7, 7, 16.1, 18.0, 14.1, 15.5, 19.2, 16.4, 14.1)
  }
  return values.map((value, i) => ({ date: addDays(LAST_OBSERVED, i - HISTORY_DAYS + 1), value }))
}

// Returns one forecast per day for the next FORECAST_DAYS days
function makeForecast(locId, pol) {
  const isDesignDefault = locId === 'san-diego' && pol.id === 'pm25'
  const history = makeHistory(locId, pol)
  const r = seed(locId + pol.id + 'forecast')
  const week = avg(history.slice(-7).map((d) => d.value))
  let v = history.at(-1).value
  return FORECAST_DATES.map((date, i) => {
    if (i === 0 && isDesignDefault) {
      v = 12.4
      return { date, mean: 12.4, lo: 9.8, hi: 15.0 }
    }
    const mean = Math.max(1, round1(v + (week - v) * 0.4 + (r() - 0.5) * pol.base * 0.3))
    v = mean
    const spread = 0.21 + i * 0.025 // uncertainty grows the further ahead you look
    return { date, mean, lo: Math.max(0, round1(mean * (1 - spread))), hi: round1(mean * (1 + spread)) }
  })
}

/* ------- APP FUNCTIONALITY ------- */

export default function App() {
  const [locId, setLocId] = useState(LOCATIONS[0].id)
  const loc = LOCATIONS.find((l) => l.id === locId)
  const [polId, setPolId] = useState('pm25')
  const [dateIdx, setDateIdx] = useState(0)
  const [range, setRange] = useState(7)
  const [tab, setTab] = useState('overview')
  const [running, setRunning] = useState(false)
  const [prediction, setPrediction] = useState(null) 
  const timer = useRef()
  useEffect(() => () => clearTimeout(timer.current), [])

  const pol = POLLUTANTS.find((p) => p.id === polId)
  const key = `${locId}|${polId}`

  const history = useMemo(() => makeHistory(locId, pol), [locId, pol])
  const latest = history.at(-1).value
  const weekAvg = round1(avg(history.slice(-7).map((d) => d.value)))
  const series = prediction?.key === key ? prediction.forecast : null
  const forecast = series ? series[dateIdx] : null
  const targetDate = FORECAST_DATES[dateIdx]
  const isTomorrow = dateIdx === 0
  const change = forecast ? ((forecast.mean - latest) / latest) * 100 : null

  function runPrediction() {
    setRunning(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      const now = new Date()
      setPrediction({
        key,
        forecast: makeForecast(locId, pol),
        completedAt: `${fmtShort(now)}, ${now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`,
      })
      setRunning(false)
    }, 900)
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
                onClick={() => setTab(id)}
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
        tab === 'sources' ? ( <DataSourcesPage />) : (
        <main className="container" id="overview">
        <section className="hero">
          <div>
            <h1>A clearer view of the air ahead.</h1>
            <p>Explore local air quality, understand the trends, and look up to {FORECAST_DAYS} days ahead.</p>
          </div>
          <div className="hero-meta">
            <div className="hero-meta-strong">
              <span className="dot" /> Data through {fmtShort(LAST_OBSERVED)} {LAST_OBSERVED.getFullYear()}
            </div>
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
                value={toISO(targetDate)}
                min={toISO(FORECAST_DATES[0])}
                max={toISO(FORECAST_DATES.at(-1))}
                onClick={(e) => e.currentTarget.showPicker?.()}
                onChange={(e) => {
                  if (!e.target.value) return
                  const [yy, mm, dd] = e.target.value.split('-').map(Number)
                  const days = daysBetween(FORECAST_DATES[0], new Date(yy, mm - 1, dd))
                  setDateIdx(Math.min(Math.max(days, 0), FORECAST_DAYS - 1))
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
              ) : forecast ? (
                <><CheckIcon /> Prediction complete · {prediction.completedAt}</>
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
                <p className="sub">{loc.name} · Daily mean {pol.code} concentration</p>
              </div>
              <div className="segmented" role="group" aria-label="Time range">
                {[7, 30].map((n) => (
                  <button key={n} className={range === n ? 'is-active' : ''} onClick={() => setRange(n)}>
                    {n} days
                  </button>
                ))}
              </div>
            </div>

            <div className="stats">
              <Stat label={`Latest observed · ${fmtShort(LAST_OBSERVED)}`} value={latest} unit={UNIT} />
              <Stat label="7-day average" value={weekAvg} unit={UNIT} />
              <div className="stat">
                <div className="stat-label">{isTomorrow ? 'Tomorrow' : fmtShort(targetDate)} vs. latest</div>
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

            <TrendChart
              data={history.slice(-range)}
              forecast={series ? series.slice(0, dateIdx + 1) : null}
              who={pol.who}
              showDots={range <= 7}
            />

            <div className="legend">
              <div className="legend-items">
                <span><i className="lg-line" /> Historical</span>
                <span><i className="lg-dash" /> Forecast</span>
                <span><i className="lg-box" /> 80% interval</span>
              </div>
              <span><i className="lg-who" /> WHO daily guideline: {pol.who} {UNIT}</span>
            </div>
          </article>

          <aside className="card outlook">
            <div className="outlook-head">
              <h2>{isTomorrow ? 'Tomorrow’s outlook' : `${dateIdx + 1}-day outlook`}</h2>
              <SparkleIcon className="outlook-icon" />
            </div>
            <div className="outlook-date">{fmtLong(targetDate)}</div>
            <div className="crumbs">{loc.name} <span>/</span> {pol.code}</div>

            {forecast ? (
              <>
                <div className="outlook-label">Predicted daily mean</div>
                <div className="big-number">
                  {forecast.mean.toFixed(1)}<span>{UNIT}</span>
                </div>
                <div className={`guideline-status ${forecast.mean <= pol.who ? '' : 'is-above'}`}>
                  <CheckIcon />
                  {forecast.mean <= pol.who ? 'Below' : 'Above'} the WHO daily guideline
                </div>
                <GuidelineBar value={forecast.mean} who={pol.who} />

                <div className="interval">
                  <div>
                    <div className="interval-title">80% prediction interval</div>
                    <div className="interval-sub">A likely range, not a guarantee</div>
                  </div>
                  <div className="interval-value">
                    {forecast.lo.toFixed(1)}–{forecast.hi.toFixed(1)}
                  </div>
                </div>

                <div className="summary">
                  <div className="summary-title">
                    {change < 0 ? <TrendDownIcon /> : <TrendUpIcon />}
                    {headline(change, isTomorrow)}
                  </div>
                  <p>
                    {pol.noun} are expected to {change < 0 ? 'fall' : 'rise'} {Math.abs(change).toFixed(1)}% from
                    the latest observed daily average.
                  </p>
                </div>
              </>
            ) : (
              <div className="outlook-empty">
                <SparkleIcon />
                <p>Run a prediction to see the {pol.code} forecast for {loc.name}.</p>
              </div>
            )}
          </aside>
        </section>

        <WeatherComparison loc={loc} endDate={LAST_OBSERVED} />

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
            <div className="footer-sub">Illustrative data and forecast · Not live monitoring data or health advice.</div>
          </div>
          <div className="footer-right">
            <div className="footer-links">
              <a href="https://open-meteo.com/en/docs" target="_blank" rel="noreferrer">
              Open-Meteo <ArrowIcon /></a>
              <a href="https://www.epa.gov/outdoor-air-quality-data/download-daily-data" target="_blank" rel="noreferrer">
              EPA AQS Pre-Generated Data Files <ArrowIcon /></a>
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
    'Sunday',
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
            The model forecasts PM2.5 and ozone for the next seven days.
            Each day’s predicted values are used to predict the following day.
          </p>
        </div>

        <div className="method-notice">
          <span>▦</span>
          <p>
            If today is Sunday, the forecast begins on Monday and extends
            through the following Sunday.
          </p>
          <strong>7 predicted days</strong>
        </div>

        <div className="forecast-example">
          <div className="forecast-labels">
            <span>Sunday-to-Sunday example</span>
            <span>□ Current-day inputs　 ■ Predicted values</span>
          </div>

          <div className="forecast-flow">
            <ForecastDay day="Sunday" label="Today / t" current />
            {days.map((day, index) => (
              <React.Fragment key={day}>
                <span className="forecast-arrow">→</span>
                <ForecastDay day={day} label={`Day ${index + 1} / t+${index + 1}`} />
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
            <h3>Start with Monday</h3>
            <p>
              Use the current-day inputs to predict Monday’s PM2.5 and ozone.
              Monday is the first predicted day; today remains the starting
              point, not part of the seven-day forecast.
            </p>
          </article>
          <article>
            <h3>Feed each prediction forward</h3>
            <p>
              Use Monday’s predicted PM2.5 and ozone to predict Tuesday.
              Continue day by day, using each day’s predicted values, until
              the following Sunday.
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
        {current ? 'Current-day inputs' : 'Predicted values'}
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
        'Forecast and historical weather data through APIs, including temperature, humidity and wind.',
      reason:
        'Weather patterns help explain how particles disperse or accumulate over time.',
      caveat:
        'API variables, spatial resolution and historical coverage are not confirmed.',
      link: 'https://open-meteo.com/en/docs',
      linkLabel: 'open-meteo.com',
      weather: true,
    },
    {
      title: 'EPA AQS Pre-Generated Data Files',
      tag: 'Observation input',
      subtitle: 'Bulk air-quality monitoring records',
      category: 'AIR QUALITY RECORDS',
      description:
        'Downloadable bulk air-quality monitoring records, including hourly, daily and annual summaries, grouped by pollutant and year.',
      reason:
        'Bulk records provide a foundation for historical pollutant trends and station metadata.',
      caveat:
        'Downloaded files, selected pollutants, years and station coverage are not confirmed.',
      link: 'https://aqs.epa.gov/aqsweb/airdata/download_files.html',
      linkLabel: 'EPA AQS Pre-Generated Data Files',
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
                  {source.weather ? <WeatherIcon /> : <LayersIcon />}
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
            <LayersIcon />
            <div>
              <h3>Observation input</h3>
              <p>
                Air-quality records from EPA AQS Pre-Generated Data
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
              <strong>Observation availability and quality vary by provider and location</strong>
              <p>
                EPA AQS Pre-Generated Data Files and EPA Download Daily
                Data are access routes to overlapping EPA records.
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

function headline(change, isTomorrow) {
  const day = isTomorrow ? 'today' : 'the latest reading'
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

/*
 * BACKEND HAND-OFF
 * Replace the body of this function with a call to the backend.
 * It must resolve to one row per day, oldest first:
 *   [{ date: '2026-10-13', temperature_2m_max: 22.4, temperature_2m_min: 14.8, ... }, ...]
 * Units: °C, %, m/s, degrees, mm, hPa, MJ/m². Use null for missing values.
 */
async function getWeatherWeek(loc, endDate, days = 7) {
  // SAMPLE DATA (remove once the backend is connected)
  const r = seed(loc.id + toISO(endDate) + 'weather')
  const base = {
    temperature_2m_max: 22, temperature_2m_min: 15, relative_humidity_2m_mean: 70, relative_humidity_2m_min: 48,
    wind_speed_10m_mean: 3.2, wind_speed_10m_max: 5.5, wind_gusts_10m_max: 9, wind_direction_10m_dominant: 260,
    precipitation_sum: 0, surface_pressure_mean: 1012, shortwave_radiation_sum: 14,
  }
  return Array.from({ length: days }, (_, i) => {
    const date = toISO(addDays(endDate, i - days + 1))
    const wobble = (scale) => (r() - 0.5) * scale
    const rain = r() > 0.8 ? round1(r() * 4) : 0
    return {
      date,
      temperature_2m_max: round1(base.temperature_2m_max + Math.sin(i / 1.4) * 1.6 + wobble(1.5)),
      temperature_2m_min: round1(base.temperature_2m_min + Math.sin(i / 1.6) * 1 + wobble(1)),
      relative_humidity_2m_mean: Math.round(base.relative_humidity_2m_mean + wobble(14)),
      relative_humidity_2m_min: Math.round(base.relative_humidity_2m_min + wobble(18)),
      wind_speed_10m_mean: round1(base.wind_speed_10m_mean + wobble(1.4)),
      wind_speed_10m_max: round1(base.wind_speed_10m_max + wobble(2.4)),
      wind_gusts_10m_max: round1(base.wind_gusts_10m_max + wobble(4)),
      wind_direction_10m_dominant: i === 5 ? 62 : Math.round((base.wind_direction_10m_dominant + wobble(60) + 360) % 360),
      precipitation_sum: i === 2 ? 3.2 : i === 3 ? 0.6 : rain,
      surface_pressure_mean: round1(base.surface_pressure_mean + wobble(6)),
      shortwave_radiation_sum: round1(base.shortwave_radiation_sum + wobble(5)),
    }
  })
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

function WeatherComparison({ loc, endDate }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(false)
  const [selected, setSelected] = useState(DEFAULT_COMPARE)
  const [listOpen, setListOpen] = useState(true)
  const [tempUnit, setTempUnit] = useState('F')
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
        <span className="wc-badge"><span className="dot" /> Illustrative example data</span>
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
                <button key={u} className={tempUnit === u ? 'is-active' : ''} aria-pressed={tempUnit === u} onClick={() => setTempUnit(u)}>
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

function Stat({ label, value, unit }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">
        {value.toFixed(1)}
        <span className="stat-unit">{unit}</span>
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

function TrendChart({ data, forecast, who, showDots }) {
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
      <div className="chart-unit">{UNIT}</div>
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
              <title>{`${fmtShort(data[i].date)}: ${data[i].value} ${UNIT}`}</title>
            </circle>
          ))}
        {target && (
          <>
            <polygon className="c-interval" points={intervalPts} />
            <polyline
              className="c-forecast"
              fill="none"
              points={[last, ...fpts].map((p) => `${p.x},${p.y}`).join(' ')}
            />
            {fpts.map((p, i) => (
              <circle key={i} className="c-fdot" cx={p.x} cy={p.y} r={i === fpts.length - 1 ? 4.5 : 3}>
                <title>{`${fmtShort(f[i].date)} forecast: ${f[i].mean} ${UNIT}`}</title>
              </circle>
            ))}
            <g transform={`translate(${boxX},${pad.t + 10})`}>
              <rect className="c-callout" width={box.w} height={box.h} rx="6" />
              <text className="c-callout-k" x="12" y="19">{fmtShort(target.date).toUpperCase()} · FORECAST</text>
              <text className="c-callout-v" x="12" y="40">{target.mean.toFixed(1)} {UNIT}</text>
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