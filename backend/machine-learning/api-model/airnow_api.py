import os
import sys 
import urllib 
import urllib.request
import urllib.parse
import pandas as pd
import json
import math    
from datetime import datetime, timedelta, timezone
from dotenv import load_dotenv

#loads the variables from the .env file to be system environment variables
load_dotenv()

#all site locations
locations = {
    "Chula Vista": (32.6312, -117.0591),
    "Alpine": (32.8423, -116.7683),
    "Camp Pendleton": (33.2170, -117.3962),
    "Donovan": (32.5782, -116.9214),
    "San Diego - Kearny Villa Rd.": (32.8457, -117.1240),
    "El Cajon - Lexington Elementary School": (32.7896, -116.9443)
}

# Ozone level (ppm) tuples (following the category order above): 8hr run avg
# [low_range, high_range, aqi_low, aqi_high]
OZONE_BP = [(0.000, 0.054, 0, 50),
            (0.055, 0.070, 51, 100),
            (0.071, 0.085, 101, 150),
            (0.086, 0.105, 151, 200),
            (0.106, 0.200, 201, 300)]       

# 24-Hour PM2.5 AQI Concentration ranges (µg/m³ scale)
PM25_BP = [(0.0, 9.0, 0, 50),
           (9.1, 35.4, 51, 100),
           (35.5, 55.4, 101, 150),
           (55.5, 125.4, 151, 200),
           (125.5, 225.4, 201, 300),
           (225.5, 325.4, 301, 500)]

pacific = timezone(timedelta(hours=-8))

#path to save file
base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
live_value_dir = os.path.join(base, "data", "live-values")
city_name = "San Diego"
OUTPUT_DIR = os.path.join(base, "data", "predictions")


#airnow response columns
columns = ["longitude", "utc", "pollutant", "value", "unit", "aqi", "extra"]

current_date = datetime.now(pacific)

def calc_aqi(pollutant, conc):
    
    # make sure concentration is never below 0
    conc = max(conc, 0)
    
    # picking the table + truncate the extra digits (not rounding!!) per EPA standard
    if pollutant == "ozone":
        table = OZONE_BP
        conc = math.floor(conc*1000)/1000       # keep to 3 decimals for ozone
    elif pollutant == "pm25":
        table = PM25_BP
        conc = math.floor(conc*10)/10           # keep 1 decimal for pm2.5
        
    # categorize the concentration based on epa aqi breakpoints
    for c_lo, c_hi, a_lo, a_hi in table:
        if conc <= c_hi:
            # convert concentration to AQI
            aqi = (a_hi - a_lo)/(c_hi - c_lo)*(conc - c_lo) + a_lo
            return round(aqi)

    return table[-1][-1]        # return top AQI of the table


def get_air_pollutants(lat, lon,start,end): 
    buffer = 0.01 

    options = {
        "url": "https://www.airnowapi.org/aq/data/", 
        "startDate": start.strftime("%Y-%m-%dT%H"), 
        "endDate": end.strftime("%Y-%m-%dT%H"),
        "parameters": "O3,PM25", 
        "BBOX": f"{round(lon-buffer, 4)},{round(lat-buffer, 4)},{round(lon+buffer, 4)},{round(lat+buffer, 4)}",
        "dataType": "B", 
        "format": "text/csv",
        "API_KEY": os.getenv("AIRNOW_API_KEY")
    }
     
    #build the url by appending the values from options above
    REQUEST_URL = options["url"] + "?" + urllib.parse.urlencode({k: v for k, v in options.items() if k != "url"})

    try:

        #perform the airnow api data request
        api_data = urllib.request.urlopen(REQUEST_URL)

        #header=none because the response has no header row, names gives the columns their names
        data = pd.read_csv(api_data, header=None, names=columns)

        return data

    except Exception as e:
        print("Unable perform AirNowAPI request. %s" % e)
        sys.exit(1)

#create a df with the 24 hours of one parameter for that day
def hourly_values(df, parameter, day):

    #copy the dataframe with the correct parameter
    parameters = df["pollutant"]
    matching_rows = parameter == parameters 
    rows = df[matching_rows].copy()

    #convert utc time to pacific time
    rows["local"] = pd.to_datetime(rows["utc"]) + timedelta(hours=-8)

    #create a list of all 24 hours for yesterday
    hours = pd.date_range(day, periods=24, freq="h")

    #convert the values to numbers
    rows["value"] = pd.to_numeric(rows["value"], errors="coerce")

    #remove invalid airnow measurements such as -999
    rows.loc[rows["value"] < 0, "value"] = float("nan")

    #group by the hour and take the mean for that hour
    #reindex adds any missing hours as nan
    return rows.groupby("local")["value"].mean().reindex(hours)


#pm2.5 daily value = average of the hourly values
def daily_pm25(df, day):

    hourly = hourly_values(df, "PM2.5", day)

    return round(hourly.mean(), 1)


#ozone daily = highest 8-hour average in ppm
def daily_ozone(df, day):

    parameters = df["pollutant"]
    matching_rows = "OZONE" == parameters 
    rows = df[matching_rows]

    if not rows.empty and (rows["unit"].str.upper() != "PPB").any():
        sys.exit("Ozone did not come back in PPB so need to update conversion")

    hourly = hourly_values(df, "OZONE", day)



    #alculate the rolling 8-hour averages
    #min_periods=6 allows a window to be calculated with at least 6 available hours
    #shift(-7) labels each window with its starting hour instead of its ending hour
    windows = hourly.rolling(8, min_periods=6).mean().shift(-7)

    #only count the 17 windows that start inside the day
    windows = windows.iloc[:17]

    #get the max window value 
    max_value = windows.max()

    #fallback - if no 8-hour window had >= 6 hours, then just use the max of whatever hours exist
    if pd.isna(max_value):
        max_value = hourly.max()
      
    #divide by 1000 to convert ppb into ppm and round to 3 decimal places
    return round(max_value/ 1000, 3)

# takes AQI number + returns matching label from categories
def category(aqi):
    if aqi <= 50:
        return "Good"
    elif aqi <= 100:
        return "Moderate"
    elif aqi <= 150:
        return "Unhealthy for Sensitive Groups"
    elif aqi <= 200:
        return "Unhealthy"
    elif aqi <= 300:
        return "Very Unhealthy"
    else:
        return "Hazardous"

#retrieves the historical data for the last 7 days from the current day by calling the airnow api and doing the proper calculations 
def retrieve_historical_data():
    all_pollutants = []
    sites = []

    for name, coordinates in locations.items():
        print(f"Getting the historical airnow data for {name}...")

        #calculate yesterday's date in pacific time
        #airnow dates are in utc, so midnight pacific is 08:00 utc
        #the last hour of yesterday is 07:00 utc the next day
        yesterday = (datetime.now(pacific) - timedelta(days=1)).date()

        #start is 6 days before the start of yesterday, end is the last hour of yesterday (07:00 utc the next day)
        #before, end was only the START of yesterday so yesterday was never included
        start = datetime(yesterday.year, yesterday.month, yesterday.day, 8) - timedelta(days=6)
        end = datetime(yesterday.year, yesterday.month, yesterday.day, 8) + timedelta(hours=23)

        df = get_air_pollutants(coordinates[0], coordinates[1], start, end)

        #add latitude and location because airnow's response does not include them
        df["latitude"] = coordinates[0]
        df["location"] = name

        all_pollutants.append(df)

    #combine all of the pollution data across all sites into one dataframe
    final_df = pd.concat(all_pollutants, ignore_index=True)

    #arrange the columns in the desired order and rename latitude and longitude
    final_df = final_df[
        ["latitude", "longitude", "utc", "pollutant", "value",
         "unit", "aqi", "extra", "location"]
    ]

    final_df = final_df.rename(columns={
        "latitude": "lat",
        "longitude": "lon"
    })


    for name, (lat, lon) in locations.items():
        #get only the rows for a specific site
        #.copy() so adding a column below does not warn / modify a slice
        site_df = final_df[final_df["location"] == name].copy()

        #create the site header
        result = {
            "site_name": name,
            "date": current_date.strftime("%Y-%m-%d"),
            "lat": lat,
            "lon": lon,
            "forecast": [],
        }

        #group by the pacific date instead of the utc date
        #before, each "day" was pacific 4pm to 4pm, which put hours in the wrong place for the 24 hour index and ozone windows
        site_df["local_date"] = (pd.to_datetime(site_df["utc"]) + timedelta(hours=-8)).dt.strftime("%Y-%m-%d")

        #loop through each date for a site to put the corresponding pollutant into the correct date
        dates = sorted(site_df["local_date"].unique())

        for day_num, date in enumerate(dates):
            date_df = site_df[site_df["local_date"] == date]
            day = pd.Timestamp(date)

            #retrieve the ozone (value, aqi, category) and pm2.5 (vaue,aqi,category) so it can be saved in the json 
            ozone_value = daily_ozone(date_df,day)
            pm25_value = daily_pm25(date_df,day)

            #skip days with missing data
            if pd.isna(ozone_value) or pd.isna(pm25_value):
                continue

            ozone_aqi = calc_aqi("ozone",ozone_value)
            pm25_aqi = calc_aqi("pm25",pm25_value)
            ozone_category = category(ozone_aqi)
            pm25_category = category(pm25_aqi)

            #take the max aqi as the overall aqi 
            if ozone_aqi < pm25_aqi: 
                overall_aqi_result = {
                        "aqi": pm25_aqi,
                        "category": pm25_category,
                        "driving_pollutant": "pm25"
                    }
            else: 
                overall_aqi_result = {
                        "aqi": ozone_aqi,
                        "category": ozone_category,
                        "driving_pollutant": "ozone"
                    }

            #create the day result where it stores information for ozone, pm25, and overall aqi so it can later be saved in a json 
            day_result = {
                "date": str(date),
                "day": day_num,
                "ozone": {
                    "predicted_concentration": ozone_value,
                    "aqi": ozone_aqi,
                    "category": ozone_category
                },
                "pm25": {
                    "predicted_concentration": pm25_value,
                    "aqi": pm25_aqi,
                    "category": pm25_category
                },
                "overall_aqi": overall_aqi_result
            }
            result["forecast"].append(day_result)

        sites.append(result)

    output = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "sites": sites,
    }

    return output

def main(): 
    all_pollutants = []

    for name, coordinates in locations.items():
        print(f"Getting the airnow data for {name}...")
        #calculate yesterday's date in pacific time
        #airnow dates are in utc, so midnight pacific is 08:00 utc
        #the last hour of yesterday is 07:00 utc the next day
        yesterday = (datetime.now(pacific) - timedelta(days=1)).date()
        start = datetime(yesterday.year, yesterday.month, yesterday.day, 8)
        end = start + timedelta(hours=23)

        df = get_air_pollutants(coordinates[0], coordinates[1],start,end)

        #add latitude and location because airnow's response does not include them
        df["latitude"] = coordinates[0]
        df["location"] = name

        all_pollutants.append(df)

    #combine all of the pollution data across all sites into one dataframe
    final_df = pd.concat(all_pollutants, ignore_index=True)

    #arrange the columns in the desired order and rename latitude and longitude
    final_df = final_df[
        ["latitude", "longitude", "utc", "pollutant", "value",
         "unit", "aqi", "extra", "location"]
    ]

    final_df = final_df.rename(columns={
        "latitude": "lat",
        "longitude": "lon"
    })

    #create the live-values directory if it does not exist
    os.makedirs(live_value_dir, exist_ok=True)

    #transform the hourly rows into one row per site for each pollutant
    yesterday = (datetime.now(pacific) - timedelta(days=1)).date()
    day = pd.Timestamp(yesterday)
    predict_date = yesterday + timedelta(days=1)

    live_rows = {"ozone": [], "pm25": []}

    for name, (lat, lon) in locations.items():

        #get the data for the current location
        site_df = final_df[final_df["location"] == name]

        for pollutant, daily_value in (("ozone", daily_ozone), ("pm25", daily_pm25)):

            live_rows[pollutant].append({
                "city": city_name,
                "site_name": name,
                "date": predict_date,
                "lat": lat,
                "lon": lon,
                "month": predict_date.month,
                f"{pollutant}_yesterday": daily_value(site_df, day),
                f"{pollutant}_today": None
            })
    
    #download a csv file for ozone and a csv file for pm25
    for pollutant, rows in live_rows.items():

        live_df = pd.DataFrame(rows)

        live_file = os.path.join(
            live_value_dir,
            f"sandiego_{pollutant}_live.csv"
        )

        live_df.to_csv(live_file, index=False)

        print(f"\n===== {pollutant.upper()} live values for {predict_date} =====")
        print(live_df.to_string(index=False))
        print("Live File: %s" % live_file)
  
    # retrieves the historical data 
    output = retrieve_historical_data()

    # save a dated copy + latest copy that the backend always reads
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    
    date_tag = current_date.strftime("%Y%m%d")
    
    for filename in (f"aqi_predictions_historical_{date_tag}.json", "aqi_predictions_historical_latest.json"):
        with open(os.path.join(OUTPUT_DIR, filename), "w") as f:
            json.dump(output, f, indent=2)


if __name__ == "__main__":
    main()