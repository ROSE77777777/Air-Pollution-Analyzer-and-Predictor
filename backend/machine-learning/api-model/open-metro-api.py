
import openmeteo_requests
import pandas as pd
import os 
from datetime import datetime 


#declare variables
openmeteo = openmeteo_requests.Client()
url = "https://api.open-meteo.com/v1/forecast"

locations = {
    "Chula Vista": (32.6312, -117.0591),
    "Alpine": (32.8423, -116.7683),
    "Camp Pendleton": (33.2170, -117.3962),
    "Donovan": (32.5782, -116.9214),
    "San Diego - Kearny Villa Rd.": (32.8457, -117.1240),
    "El Cajon - Lexington Elementary School": (32.7896, -116.9443)
}


#path to save file 
base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
live_value_dir = os.path.join(base, "data", "live-values")

def get_weather(lat, lon):
    params = {
        "latitude": lat,
        "longitude": lon,
        "daily": [
            "temperature_2m_max",
            "temperature_2m_min",
            "wind_speed_10m_max",
            "wind_speed_10m_mean",
            "wind_gusts_10m_max",
            "wind_direction_10m_dominant",
            "shortwave_radiation_sum",
            "precipitation_sum",
            "surface_pressure_mean",
            "relative_humidity_2m_mean",
            "relative_humidity_2m_min"
        ],
        "forecast_days": 7,
        "timezone": "auto",
    }

    responses = openmeteo.weather_api(url, params=params)
    return responses


def main():
    all_weather = []

    #loops through all of the locations 
    for name, coordinates in locations.items():

        print(f"Getting the open-metro data for {name}...")

        responses = get_weather(coordinates[0], coordinates[1])

        response = responses[0]
        daily = response.Daily()

        #get the current week days 
        dates = pd.date_range(
            start=pd.to_datetime(daily.Time(), unit="s", utc=True),
            periods=len(daily.Variables(0).ValuesAsNumpy()),
            freq="D"
        ).strftime("%Y-%m-%d")

        #get the weather values 
        daily_data = {
            "date": dates,
            "location": name,
            "lat": [coordinates[0]] * len(dates),
            "lon": [coordinates[1]] * len(dates),
            "temp_max_c": daily.Variables(0).ValuesAsNumpy(),
            "temp_min_c": daily.Variables(1).ValuesAsNumpy(),
            "wind_speed_max_kmh": daily.Variables(2).ValuesAsNumpy(),
            "wind_speed_mean_kmh": daily.Variables(3).ValuesAsNumpy(),
            "wind_gust_max_kmh": daily.Variables(4).ValuesAsNumpy(),
            "wind_dir_deg": daily.Variables(5).ValuesAsNumpy(),
            "solar_radiation_mj": daily.Variables(6).ValuesAsNumpy(),
            "rain_mm": daily.Variables(7).ValuesAsNumpy(),
            "pressure_hpa": daily.Variables(8).ValuesAsNumpy(),
            "humidity_mean_pct": daily.Variables(9).ValuesAsNumpy(),
            "humidity_min_pct": daily.Variables(10).ValuesAsNumpy()
        }

        weather_df = pd.DataFrame(daily_data)
        all_weather.append(weather_df)

    #combines all of the weather across all sites into one dataframe 
    final_df = pd.concat(all_weather, ignore_index=True)

    print(final_df)

    #save the csv so it can be used 
    filename = "san_diego_weather_forecast_" + datetime.now().strftime("%Y%m%d") + ".csv"
    output_path = os.path.join(live_value_dir, filename)
    final_df.to_csv(output_path, index=False)

if __name__ == "__main__":
    main()
