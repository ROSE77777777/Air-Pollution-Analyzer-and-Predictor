import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import './App.css'

/* ------------------------------------------------------------------ */
/* Sample data — replace with real API calls once the backend exists  */
/* ------------------------------------------------------------------ */

// MONITORED LOCATIONS (add more later on)
const LOCATIONS = [{ id: 'san-diego', name: 'San Diego', region: 'California' }]

// `who` = WHO 2021 24-hour guideline (µg/m³)
const POLLUTANTS = [
  { id: 'pm25', code: 'PM2.5', name: 'Fine particles', who: 15, base: 15, noun: 'Fine particle levels' },
  { id: 'pm10', code: 'PM10', name: 'Coarse particles', who: 45, base: 32, noun: 'Coarse particle levels' },
  { id: 'no2', code: 'NO₂', name: 'Nitrogen dioxide', who: 25, base: 20, noun: 'Nitrogen dioxide levels' },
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

        {tab === 'sources' ? ( <DataSourcesPage />) : (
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
      </main>
        )}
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

      <footer className="sources-footer">
        <div>
          <strong>aeris / Air quality prediction project</strong>
          <p>
            Illustrative data and forecast · Not live monitoring data
            or health advice.
          </p>
        </div>

        <div className="sources-footer-right">
          <div>
            <a href="https://open-meteo.com/en/docs" target="_blank" rel="noreferrer">
              Open-Meteo <ArrowIcon />
            </a>
            <a href="https://www.epa.gov/outdoor-air-quality-data/download-daily-data" target="_blank" rel="noreferrer">
              EPA AQS Pre-Generated Data Files <ArrowIcon />
            </a>
            <a href="https://www.who.int/publications/i/item/9789240034228" target="_blank" rel="noreferrer">
              WHO guidelines <ArrowIcon />
            </a>
          </div>
          <p>Source framework for this demonstration · Model v1.2</p>
        </div>
      </footer>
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