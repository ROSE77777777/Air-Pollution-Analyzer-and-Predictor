"""
Merged wildfire csv with the ozone/weather csv and pm25/weather csv. 
"""
import pandas as pd 
import os

base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
processed_dir = os.path.join(base, "data", "processed")

#Get fire-csv, rename column site -> site name, and shift it by one date since will be using yesterday's fire date 
fires = pd.read_csv(os.path.join(processed_dir,"sandiego_daily_wildfires.csv"), parse_dates=["date"]);
fires = fires.rename(columns={'site' : 'site_name'}); 
#Rename columns to showcase it's the day before 

for pollutant in ("pm25","ozone"):
    input_file = os.path.join(processed_dir, f"sandiego_site_daily_{pollutant}_weather.csv"); 
    output_file = os.path.join(processed_dir, f"sandiego_site_daily_{pollutant}_weather_fire.csv"); 

    df = pd.read_csv(input_file, dtype={"site_id": str}, parse_dates=["date"])

    merged_df = df.merge(fires, on=["site_name","date"], how="left"); 

    merged_df.to_csv(output_file, index=False);

    print(f"\n===== {pollutant.upper()} =====")
    print(f"wrote {output_file} ({len(merged_df)} rows)")
