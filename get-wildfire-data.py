'''
file reads NASA FIRMS file (which is a list of satellite fire detections) and converts all of the this data:

Data key:
    - latitude, longitude = where the fire is
    - acq_day = day of detection (date)
    - frp = intensity of the fire; helps us separate big fires from small ones
    - fires_within_250km = counts separate fire areas that satellites detected on that day within 250 km of the area
    - nearest_fire_km = closest detected fire; smaller = closer; no fire = 250 (nothing nearby)
    - confidence = how sure the satellite is that it's an actual fire; drop low-confidence ones; tbd: level of 30+ (?)

into a table with daily information with three output columns (fires_within_250km, nearest_fire_km, frp_sum_250km). 
Also note that frp_sum_250km is basically the total fire intensity of the area (within 250km).

'''

import numpy as np
import pandas as pd

INPUT_FILE = "fire_archive_M-C61_830794.json"
OUTPUT_FILE = "test_fires.csv"
latitude = 32.7157
longitude = -117.1611
max_km = 250
min_confidence = 30                             # confidence < 30 = "low confidence" ; drop ; unlikely to be a fire

# LOADING THE FILE
fires = pd.read_json(INPUT_FILE, dtype={"confidence": str})
fires["date"] = pd.to_datetime(fires["acq_date"])                       # convert date text into computer readable format

# keep track of all the days including ones without fires
first_day = fires["date"].min()
last_day = fires["date"].max()

fires = fires[pd.to_numeric(fires["confidence"]) >= min_confidence]     # drop low-confidence fires

# HAVERSINE FORMULA : allows us to measure distance over the earth's curved surface ; needs to be in radians
lat_sd = np.radians(latitude)
lon_sd = np.radians(longitude)
lat_fire = np.radians(fires["latitude"])
lon_fire = np.radians(fires["longitude"])
earth_radius = 6371

a = np.sin((lat_fire - lat_sd) / 2) ** 2 + np.cos(lat_sd) * np.cos(lat_fire) * np.sin((lon_fire - lon_sd) / 2) ** 2
fires["dist_km"] = earth_radius * 2 * np.arcsin(np.sqrt(a))   
 
fires = fires[fires["dist_km"] <= max_km]   # keep only detections that are within the 250km range

fires["square"] = fires["latitude"].round(1).astype(str) + "_" + fires["longitude"].round(1).astype(str)

# group all detections by date --> then compute for columns
daily = fires.groupby("date").agg(
    fires_within_250km=("square", "nunique"),   # number of distinct squares = separate fire areas
    nearest_fire_km=("dist_km", "min"),         # smallest distance = the closest fire
    frp_sum_250km=("frp", "sum"),               # add up fire power (FRP, in megawatts)
)

# fill in days with no fires : no fires = 0 ; nearest fire has placeholder of 250 ; no fire intensity = 0
daily = daily.reindex(pd.date_range(first_day, last_day, name="date"))
daily["fires_within_250km"] = daily["fires_within_250km"].fillna(0).astype(int)
daily["nearest_fire_km"] = daily["nearest_fire_km"].fillna(max_km).round(1)
daily["frp_sum_250km"] = daily["frp_sum_250km"].fillna(0).round(1)

# save to output file
daily.to_csv(OUTPUT_FILE)
print(daily.head(10))