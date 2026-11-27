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
import os 

base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
processed_dir = os.path.join(base, "data", "processed")

INPUT_FILE = "fire_archive_M-C61_857010.json"
OUTPUT_FILE = os.path.join(processed_dir, "sandiego_daily_wildfires.csv"); 

# make sure it fills this entire time frame
START_DATE = "2002-01-01"
END_DATE = "2025-12-31"

latitude = 32.7157
longitude = -117.1611
max_km = 250
min_confidence = 30                             # confidence < 30 = "low confidence" ; drop ; unlikely to be a fire

# DIFFERENT SITES
sites = {
    "Chula Vista": (32.6312, -117.0591),
    "Alpine": (32.8423, -116.7683),
    "Camp Pendleton": (33.2170, -117.3962),
    "Donovan": (32.5782, -116.9214),
    "San Diego - Kearny Villa Rd.": (32.8457, -117.1240),
    "El Cajon - Lexington Elementary School": (32.7896, -116.9443),
}


# LOADING THE FILE
fires = pd.read_json(INPUT_FILE, dtype={"confidence": str})
fires["date"] = pd.to_datetime(fires["acq_date"])                       # convert date text into computer readable format

# keep track of all the days including ones without fires
first_day = pd.Timestamp(START_DATE)
last_day = pd.Timestamp(END_DATE)
fires = fires[(fires["date"] >= first_day) & (fires["date"] <= last_day)]

fires = fires[pd.to_numeric(fires["confidence"]) >= min_confidence]     # drop low-confidence fires

# HAVERSINE FORMULA : allows us to measure distance over the earth's curved surface ; needs to be in radians
lat_fire = np.radians(fires["latitude"])
lon_fire = np.radians(fires["longitude"])
earth_radius = 6371

# LOOPING THROUGH ALL OF THE DIFFERENT SITES
site_tables = []

for site_name, (latitude, longitude) in sites.items():
    # haversine formula

    lat_site = np.radians(latitude)
    lon_site = np.radians(longitude)

    a = np.sin((lat_fire - lat_site) / 2) ** 2 + np.cos(lat_site) * np.cos(lat_fire) * np.sin((lon_fire - lon_site) / 2) ** 2
    dist_km = earth_radius * 2 * np.arcsin(np.sqrt(a))   
 
    nearby_fires = fires.assign(dist_km=dist_km)   # keep only detections that are within the 250km range
    nearby_fires = nearby_fires[nearby_fires["dist_km"] <= max_km].copy()

    nearby_fires["square"] = nearby_fires["latitude"].round(1).astype(str) + "_" + nearby_fires["longitude"].round(1).astype(str)

    # group all detections by date --> then compute for columns
    daily = nearby_fires.groupby("date").agg(
        fires_within_250km=("square", "nunique"),   # number of distinct squares = separate fire areas
        nearest_fire_km=("dist_km", "min"),         # smallest distance = the closest fire
        frp_sum_250km=("frp", "sum"),               # add up fire power (FRP, in megawatts)
    )

    # fill in days with no fires : no fires = 0 ; nearest fire has placeholder of 250 ; no fire intensity = 0
    daily = daily.reindex(pd.date_range(first_day, last_day, name="date"))
    daily["fires_within_250km"] = daily["fires_within_250km"].fillna(0).astype(int)
    daily["nearest_fire_km"] = daily["nearest_fire_km"].fillna(max_km).round(1)
    daily["frp_sum_250km"] = daily["frp_sum_250km"].fillna(0).round(1)
    
    daily = daily.reset_index()
    daily.insert(0, "site", site_name)
    site_tables.append(daily)

# save to output file
all_sites = pd.concat(site_tables, ignore_index=True)
all_sites.to_csv(OUTPUT_FILE, index=False)