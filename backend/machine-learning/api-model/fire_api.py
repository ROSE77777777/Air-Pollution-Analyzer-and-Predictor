import pandas as pd
import os 
import numpy as np
from datetime import datetime
from dotenv import load_dotenv

#loads the variables from the .env file to be system environment variables
load_dotenv()

#declare variables
base_url = "https://firms.modaps.eosdis.nasa.gov/api/area/csv"
source = "MODIS_NRT"
sites = {
    "Chula Vista": (32.6312, -117.0591),
    "Alpine": (32.8423, -116.7683),
    "Camp Pendleton": (33.2170, -117.3962),
    "Donovan": (32.5782, -116.9214),
    "San Diego - Kearny Villa Rd.": (32.8457, -117.1240),
    "El Cajon - Lexington Elementary School": (32.7896, -116.9443)
}
max_km = 250
min_confidence = 30        
bbox = '-120.1,30.3,-114.1,35.5' #bbox = the whole area that will be requested that contains all of the sites 
forecast_days = 6
current_day_offset = 0 

#path to save file 
base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
live_value_dir = os.path.join(base, "data", "live-values")

#calls the nasa firms api to retrieve all of the fires in the bbox area and return it as a csv file 
def get_fire(current_day):

    area_url = f"{base_url}/{os.getenv("MAP_KEY")}/{source}/{bbox}/1/{current_day.strftime('%Y-%m-%d')}"
    df_area = pd.read_csv(area_url)
    return df_area 

#uses the csv file (detections) and formats it in the same way the training data formatted it
def build_daily_table(detections, sites, current_day, last_day): 
    fires = detections.copy()
    fires["date"] = pd.to_datetime(fires["acq_date"])
    fires = fires[(fires["date"] >= current_day) & (fires["date"] <= last_day)]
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
        daily = daily.reindex(pd.date_range(current_day, last_day, name="date"))
        daily["fires_within_250km"] = daily["fires_within_250km"].fillna(0).astype(int)
        daily["nearest_fire_km"] = daily["nearest_fire_km"].fillna(max_km).round(1)
        daily["frp_sum_250km"] = daily["frp_sum_250km"].fillna(0).round(1)
        
        daily = daily.reset_index()
        daily.insert(0, "site_name", site_name)
        site_tables.append(daily)

    return pd.concat(site_tables, ignore_index=True)


def main():
    
    #get the dates that will be predicted
    current_day = pd.Timestamp(datetime.now().date()) - pd.Timedelta(days=current_day_offset)   
    last_day = current_day + pd.Timedelta(days=forecast_days)

    #retrieves the fire detection csv and create the daily table out of it 
    detections = get_fire(current_day)
    if detections.empty: 
        print("No fire detections were returned")
    daily = build_daily_table(detections,sites,current_day,last_day)

    #save the csv file into the lives-values folder
    os.makedirs(live_value_dir, exist_ok=True)
    filename = "sandiego_wildfires_live_" + datetime.now().strftime("%Y%m%d") + ".csv"
    output_path = os.path.join(live_value_dir, filename)
    daily.to_csv(output_path, index=False)
    print(daily)


if __name__ == "__main__":
    main()