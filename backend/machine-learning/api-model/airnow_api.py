import os
import sys 
import urllib 
import urllib.request
import urllib.parse
import pandas as pd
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

pacific = timezone(timedelta(hours=-8))

#path to save file
base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
live_value_dir = os.path.join(base, "data", "live-values")
city_name = "San Diego"

#airnow response columns
columns = ["longitude", "utc", "pollutant", "value", "unit", "aqi", "extra"]


def get_air_pollutants(lat, lon): 
    buffer = 0.01 

    #calculate yesterday's date in pacific time
    #airnow dates are in utc, so midnight pacific is 08:00 utc
    #the last hour of yesterday is 07:00 utc the next day
    yesterday = (datetime.now(pacific) - timedelta(days=1)).date()
    start = datetime(yesterday.year, yesterday.month, yesterday.day, 8)
    end = start + timedelta(hours=23)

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

    # onvert the values to numbers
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

    # alculate the rolling 8-hour averages
    #min_periods=6 allows a window to be calculated with at least 6 available hours
    #shift(-7) labels each window with its starting hour instead of its ending hour
    windows = hourly.rolling(8, min_periods=6).mean().shift(-7)

    #only count the 17 windows that start inside the day
    windows = windows.iloc[:17]

    #divide by 1000 to convert ppb into ppm and round to 3 decimal places
    return round(windows.max() / 1000, 3)


def main(): 

    all_pollutants = []

    for name, coordinates in locations.items():
        print(f"Getting the airnow data for {name}...")

        df = get_air_pollutants(coordinates[0], coordinates[1])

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

    """ 
    download_file_name = "san_diego_air_pollutants" + (datetime.now(pacific) - timedelta(days=1)).date().strftime("_%Y%m%d.csv")
    download_file = os.path.join(live_value_dir, download_file_name)

    #save the csv
    final_df.to_csv(download_file, index=False)

    #download complete
    print("Download File: %s" % download_file)
    """

    #transform the hourly rows into one row per site for each pollutant
    yesterday = (datetime.now(pacific) - timedelta(days=1)).date()
    day = pd.Timestamp(yesterday)
    predict_date = yesterday + timedelta(days=1)

    live_rows = {"ozone": [], "pm25": []}

    for name, (lat, lon) in locations.items():

        # get the data for the current location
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
            f"sandiego_{pollutant}_live_" + predict_date.strftime("%Y%m%d.csv")
        )

        live_df.to_csv(live_file, index=False)

        print(f"\n===== {pollutant.upper()} live values for {predict_date} =====")
        print(live_df.to_string(index=False))
        print("Live File: %s" % live_file)


if __name__ == "__main__":
    main()
