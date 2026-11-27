"""
Combines the per site weather csv files (from open-meteo) into the per site daily pm2.5 and ozone files. 
Every row in the pollutant file is kept, and the weather for that site on that date is added to the row. 
"""

import os
import re

import pandas as pd


base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
processed_dir = os.path.join(base, "data", "processed")

counties = {
    "San Diego": {
        "subfolder": "sandiego"
    }
}

#The {subfolder} gets replaced with the subfolder of each county, so San Diego looks for sandiego_site_daily_pm25.csv
pollutant_files = {
    "pm25": "{subfolder}_site_daily_pm25.csv",
    "ozone": "{subfolder}_site_daily_ozone.csv"
}

#If a weather file name doesn't match the site name in the pollutant files then add it here into names_overrides
name_overrides = {}

#Open-Meteo column names with the same column names with their unites 
weather_columns = {
    "temperature_2m_max": "temp_max_c",
    "temperature_2m_min": "temp_min_c",
    "wind_speed_10m_max": "wind_speed_max_kmh",
    "wind_speed_10m_mean": "wind_speed_mean_kmh",
    "wind_gusts_10m_max": "wind_gust_max_kmh",
    "wind_direction_10m_dominant": "wind_dir_deg",
    "shortwave_radiation_sum": "solar_radiation_mj",
    "precipitation_sum": "rain_mm",
    "surface_pressure_mean": "pressure_hpa",
    "relative_humidity_2m_mean": "humidity_mean_pct",
    "relative_humidity_2m_min": "humidity_min_pct"
}


#Lowercase everything and remove any special characters inside of site name. 
def site_key(name):
    return re.sub(r"[^a-z0-9]", "", str(name).lower())


#Loads each weather csv 
def load_weather(file):
    #Open-Meteo puts a few lines of location info at the top, so find the line where the real table starts (starts with time)
    with open(file, encoding="utf-8") as f:
        lines = f.read().splitlines()
    start = next(i for i, line in enumerate(lines) if line.startswith("time,"))
    data = pd.read_csv(file, skiprows=start, encoding="utf-8")

    #Takes the units off the column names, like "temperature_2m_max (°C)" -> "temperature_2m_max"
    data.columns = [col.split(" (")[0] for col in data.columns]
    data["date"] = pd.to_datetime(data["time"])
    data = data.rename(columns=weather_columns)

    #Only keep the date and the weather columns we renamed. Exclude the latitude and longitude from open-meteo since they're adjusted. 
    keep = ["date"] + [col for col in weather_columns.values() if col in data.columns]
    return data[keep]


#Puts all of the weather csv from every site into one dataframe where it matches the name of the weather.csv to site_key 
def load_all_weather(weather_dir):
    frames = []
    for file in sorted(os.listdir(weather_dir)):
        if file.lower().endswith(".csv"):
            data = load_weather(os.path.join(weather_dir, file))
            data["site_key"] = site_key(os.path.splitext(file)[0])
            frames.append(data)

    weather = pd.concat(frames, ignore_index=True)
    return weather


#Adds the weather to one pollutant file
def add_weather(pollutant, weather, pollutant_file):
    path = os.path.join(processed_dir, pollutant_file)
    df = pd.read_csv(path, dtype={"site_id": str}, parse_dates=["date"])
    df["site_key"] = df["site_name"].map(lambda name: site_key(name_overrides.get(name, name)))

    #Sites in the pollutant file that don't have a weather file (fix with name_overrides or the weather file name)
    no_weather = sorted(set(df.loc[~df["site_key"].isin(weather["site_key"]), "site_name"]))
    #Weather files that didn't match any site in the pollutant file
    unused = sorted(set(weather["site_key"]) - set(df["site_key"]))

    #Left merge so every pollutant row is kept, weather is added where the site and date match
    merged = df.merge(weather, on=["site_key", "date"], how="left", validate="many_to_one")
    if len(merged) != len(df):
        raise SystemExit(f"{pollutant}: merge changed the number of rows ({len(df)} to {len(merged)})")
    merged = merged.drop(columns="site_key")

    out_path = path.replace(".csv", "_weather.csv")
    merged.to_csv(out_path, index=False)

    #Check merge results in summary
    weather_cols = [col for col in weather_columns.values() if col in merged.columns]
    missing_weather = merged[weather_cols].isna().all(axis=1)
    print(f"\n===== {pollutant.upper()} =====")
    print(f"wrote {out_path} ({len(merged)} rows)")
    print("sites with no weather file:", no_weather if no_weather else "none")
    print("weather files that matched no site:", unused if unused else "none")
    print("rows with no weather, by site (0 is what you want):")
    print(missing_weather.groupby(merged["site_name"]).sum().to_string())


def main():
    #Goes through each county/city and add the weather to its pm2.5 and ozone files
    for county, cfg in counties.items():
        weather_dir = os.path.join(base, "data", "raw", "weather", cfg["subfolder"])
        print(f"\n########## {county} ##########")

        #Don't do a county if its weather folder or any of its pollutant files are missing 
        if not os.path.isdir(weather_dir):
            print(f"skipping {county}: weather folder not found at {weather_dir}")
            continue
        missing_files = [name.format(subfolder=cfg["subfolder"]) for name in pollutant_files.values()
                         if not os.path.exists(os.path.join(processed_dir, name.format(subfolder=cfg["subfolder"])))]
        if missing_files:
            print(f"skipping {county}: pollutant file(s) not found in {processed_dir}: {missing_files}")
            continue

        weather = load_all_weather(weather_dir)
        print(f"loaded weather for {weather['site_key'].nunique()} sites: {weather['date'].min().date()} to {weather['date'].max().date()}")
        for pollutant, name in pollutant_files.items():
            add_weather(pollutant, weather, name.format(subfolder=cfg["subfolder"]))


if __name__ == "__main__":
    main()