import { useState } from "react";
import "./App.css";

function App() {
  const [date, setDate] = useState("");
  const [prediction, setPrediction] = useState(null);

  function handlePredict() {
    if (!date) {
      alert("Please select a date.");
      return;
    }

    // Temporary sample data, not a real prediction.
    setPrediction({
      date: date,
      pm25: 12.5,
    });
  }

  return (
    <main>
      <h1>Air Quality Predictor</h1>
      <p>San Diego, California</p>

      <label htmlFor="prediction-date">
        Select a prediction date:
      </label>

      <input
        id="prediction-date"
        type="date"
        value={date}
        onChange={(event) => setDate(event.target.value)}
      />

      <button onClick={handlePredict}>
        Predict Air Quality
      </button>

      {prediction && (
        <section>
          <h2>Prediction Results</h2>
          <p>Date: {prediction.date}</p>
          <p>PM2.5: {prediction.pm25} µg/m³</p>
        </section>
      )}
    </main>
  );
}

export default App;