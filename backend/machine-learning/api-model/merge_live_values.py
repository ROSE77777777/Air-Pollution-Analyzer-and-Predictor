"""
Merged all live csv files together: fire, weather, and ozone | fire, weather, and pm25 
"""
import pandas as pd 
import os
from datetime import datetime


def main():
    base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    live_values_dir = os.path.join(base, "data", "live-values")

    #site name -> site id (kept as text so the leading 0 doesn't get lost)
    site_ids = {
        "Alpine": "060731006",
        "Donovan": "060731014",
        "San Diego - Kearny Villa Rd.": "060731016",
        "Camp Pendleton": "060731008",
        "Chula Vista": "060730001",
        "El Cajon - Lexington Elementary School": "060731022"
    }

    today = datetime.now().strftime("%Y%m%d")

    #retrieve the fire and weather csv 
    fires = pd.read_csv(os.path.join(live_values_dir, f"sandiego_wildfires_live_{today}.csv"), parse_dates=["date"])
    weather = pd.read_csv(os.path.join(live_values_dir, f"sandiego_weather_live_{today}.csv"), parse_dates=["date"])

    #only keep the columns we need from fires (the fire file also has site_id, which would create duplicate columns when merged)
    fires = fires[["site_name", "date", "fires_within_250km", "nearest_fire_km", "frp_sum_250km"]]

    #weather and the pollutant files both have lat and lon, which is what created lat_x/lat_y and lon_x/lon_y ; keep only the pollutant file's copy
    weather = weather.drop(columns=["lat", "lon"])

    for pollutant in ("pm25", "ozone"):
        input_file = os.path.join(live_values_dir, f"sandiego_{pollutant}_live_{today}.csv")
        output_file = os.path.join(live_values_dir, f"sandiego_{pollutant}_{today}.csv")

        df = pd.read_csv(input_file, dtype={"site_id": str}, parse_dates=["date"])

        #merge weather and pollutant data
        merged_df = weather.merge(df, on=["site_name", "date"], how="left")

        #merge wildfire data
        merged_df = merged_df.merge(fires, on=["date", "site_name"], how="left")

        #replace the missing fire values with the same "no fire" values the training data used (0 fires, nearest fire = 250, 0 intensity)
        merged_df["fires_within_250km"] = merged_df["fires_within_250km"].fillna(0).astype(int)
        merged_df["nearest_fire_km"] = merged_df["nearest_fire_km"].fillna(250)
        merged_df["frp_sum_250km"] = merged_df["frp_sum_250km"].fillna(0)

        #city, lat and lon only exist on the first row of each site (the pollutant file only has today), so copy them onto every row for that site
        merged_df[["city", "lat", "lon"]] = merged_df.groupby("site_name")[["city", "lat", "lon"]].transform("first")

        #populate month for all dates
        merged_df["month"] = merged_df["date"].dt.month

        #add the site id from the site name
        merged_df["site_id"] = merged_df["site_name"].map(site_ids)

        #organize columns to match the same training data format
        columns = [
            "city",
            "site_id",
            "site_name",
            "date",
            "lat",
            "lon",
            "month",
            f"{pollutant}_yesterday",
            f"{pollutant}_today",
            "temp_max_c",
            "temp_min_c",
            "wind_speed_max_kmh",
            "wind_speed_mean_kmh",
            "wind_gust_max_kmh",
            "wind_dir_deg",
            "solar_radiation_mj",
            "rain_mm",
            "pressure_hpa",
            "humidity_mean_pct",
            "humidity_min_pct",
            "fires_within_250km",
            "nearest_fire_km",
            "frp_sum_250km"
        ]
        merged_df = merged_df[columns]

        merged_df.to_csv(output_file, index=False)

        print(f"\n===== {pollutant.upper()} =====")
        print(f"wrote {output_file} ({len(merged_df)} rows)")


if __name__ == "__main__":
    main()