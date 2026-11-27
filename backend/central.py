'''
Central file to run ML model on current data (live data for the day) and produces a .json
file for back-end server to use.
'''

import os                                   # build file paths to the .pkl files where ML training/testing data is stored
import math                                 # math.floor for truncating concentrations within calc_aqi (per epa standard)
from datetime import date, timezone, datetime         # prediction date

import numpy as np                          # need for sin/cos for wind direction and month
import pandas as pd            
import joblib                               # load the saved .pkl models
import glob
import subprocess
import sys
import json
from functools import lru_cache             # add cache so each file loads once


###############
# LIVE INPUTS #
###############
# PREDICT_DATE = date(2026, 11, 22)

# folder path set up
MODEL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "machine-learning", "model", "model-outputs")
LIVE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)),"machine-learning", "data", "live-values")
API_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "machine-learning", "api-model")

OUTPUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "machine-learning", "data", "predictions")

# change depending on sources
SITES = ["Chula Vista", "Alpine", "Camp Pendleton", "Donovan",
         "San Diego - Kearny Villa Rd.", 
         "El Cajon - Lexington Elementary School"]

# set to False to skip api calls + reuse the newest saved files
FETCH = False

#########################################################
# EPA AQI Categories and Ranges/ Breakpoints            #
# Good > Moderate > Unhealthy for sensitive individuals #
# > Unhealthy > Very unhealthy > Hazardous              #
#########################################################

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

# list of weather col names
WEATHER_COLS = ["temp_max_c", "temp_min_c","wind_speed_max_kmh", "wind_speed_mean_kmh",
                "wind_gust_max_kmh", "wind_dir_deg", "solar_radiation_mj", "rain_mm",
                "pressure_hpa","humidity_mean_pct", "humidity_min_pct"]

WEATHER_COLS_NO_DIR = ["temp_max_c", "temp_min_c", "wind_speed_max_kmh", "wind_speed_mean_kmh",
                       "wind_gust_max_kmh", "solar_radiation_mj", "rain_mm", "pressure_hpa",
                       "humidity_mean_pct", "humidity_min_pct"]

# fire col names
FIRE_COLS = ["fires_within_250km", "nearest_fire_km", "frp_sum_250km"]


################
# HELPER FUNCS #
################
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

# finds saved .pkl file that ML models produce and loads them
@lru_cache(maxsize=None)
def load_model(pollutant, suffix):
    path = os.path.join(MODEL_DIR, f"{pollutant}_{suffix}.pkl")
    
    if os.path.exists(path):
        return joblib.load(path)
    
    return None

# finds the newest live api files
def newest_file(pattern):
    files = glob.glob(os.path.join(LIVE_DIR, pattern))
    
    return max(files, key=os.path.getmtime)

# runs api scripts as its own process
def run_script(filename):
    subprocess.run([sys.executable, os.path.join(API_DIR, filename)], check=True)
    
# reads newest live files + returns one site's inputs as a dictionary
# allows rest of codet ohave one place to look for values
# reads the newest merged files + returns one site's inputs as a dictionary
def get_live_inputs(site_name):

    # "sandiego_ozone_2*" matches merged files (ex: sandiego_ozone_20261123.csv)
    # skips raw files (ex: sandiego_ozone_live_*)
    ozone_df = pd.read_csv(newest_file("sandiego_ozone_2*.csv"), parse_dates=["date"])
    pm25_df = pd.read_csv(newest_file("sandiego_pm25_2*.csv"), parse_dates=["date"])

    # each file has 7 days per site
    # starting today = earliest date is the prediction day
    oz_rows = ozone_df[ozone_df["site_name"] == site_name].sort_values("date")
    pm_rows = pm25_df[pm25_df["site_name"] == site_name].sort_values("date")
    
    days = []
    
    # for loop used to "staircase" future predictions
    for i in range(len(oz_rows)):
        
        oz = oz_rows.iloc[i]
        pm = pm_rows.iloc[i]

        inputs = {
            "site_name": site_name,
            "date": oz["date"].date(),
            "lat": oz["lat"],
            "lon" : oz["lon"],
            "ozone_yesterday": oz["ozone_yesterday"],           # only day 0 would have the real value
            "pm25_yesterday": pm["pm25_yesterday"],
        }
        
        # weather and fire values are identical in both files
        # read values from just one file instead
        for col in WEATHER_COLS + FIRE_COLS:
            inputs[col] = oz[col]
        
        days.append(inputs)

    return days

######################################
# FINAL STEP HELPER FOR MAIN CALLING #
######################################
# runs all models for one site
# returns the results as a dictionary

# name, file suffix
MODEL_SPECS = [("linear_regression", "lr"), ("random_forest", "rf"), ("gradient_boosting", "gb")]

def predict_site(site_name):
    
    # getting sites raw values from merged csv files
    days = get_live_inputs(site_name)

    # dict func returns --> json file
    # + convert into json friendly formatting
    result = {
        "site_name": site_name,
        "date" : str(days[0]["date"]),
        "lat": float(days[0]["lat"]),
        "lon": float(days[0]["lon"]),
        "forecast": [],
    }
    
    # model's latest prediction per pollutant --> use as next day's "yesterday_pollutant"
    carry = {}
    
    # LOOP!!!
    # loop over the next 6 days
    for day_num, inputs in enumerate(days):

        # models need values that aren't raw inputs (aka derived features)
        rad = np.deg2rad(inputs["wind_dir_deg"])    # convert from deg to rad
        month = inputs["date"].month
        
        # creating one dictionary to hold every raw and derived value
        # --> col can be pulled out by just their name
        features = dict(inputs)
        features.update({
            "wind_dir_sin": np.sin(rad), "wind_dir_cos": np.cos(rad),   # circular encoding of wind dir
            "month": month,
            "month_sin": np.sin((2 * np.pi * month) / 12),              # circular encoding of month
            "month_cos": np.cos((2 * np.pi * month) / 12),
            "date_ordinal": inputs["date"].toordinal(),                 # random forest + grad boosting
        })
        
        day_result = {"date": str(inputs["date"]), "day":day_num,
                      "pollutants": {}, "overall_aqi": {}}

        overall = {}

        # for loop to run through every model once for ozone and pm2./5
        for pollutant in ("ozone", "pm25"):
            lag = f"{pollutant}_yesterday"              # yesterday's reading col for pollutant
            entry = {"models": {}}
            day_result["pollutants"][pollutant] = entry

            # 18 features
            # linear reg: trained with sin/cos col instead of raw wind dir
            lr_cols = [lag] + WEATHER_COLS_NO_DIR + FIRE_COLS + ["wind_dir_sin", "wind_dir_cos", "month_sin", "month_cos"]
            
            # 19 features
            # random forest/grad boosting: trained with ordinal and raw wind dir
            rf_cols = ["date_ordinal", "lat", "lon", "month", lag] + WEATHER_COLS + FIRE_COLS

            # # all of the 1 row tables
            # lr_row = pd.DataFrame([[features[c] for c in lr_cols]], columns=lr_cols)
            # rf_row = pd.DataFrame([[features[c] for c in rf_cols]], columns=rf_cols)

            # models = [
            #     ("linear_regression", "lr", lr_row),
            #     ("random_forest","rf", rf_row.values),
            #     ("gradient_boosting", "gb",rf_row.values),
            # ]

            for name, suffix in MODEL_SPECS:
                
                #model = load_model(pollutant, suffix)
                
                if day_num == 0:
                    lag_value = features[lag]
                else:
                    lag_value = carry.get((name, pollutant), np.nan)
                    
                # models can't predict without yesterday's reading
                # skip instead of crashing
                if pd.isna(lag_value):
                    entry["models"][name] = {"status": "skipped: no yesterday value"}
                    continue
                
                model = load_model(pollutant, suffix)

                # missing .pkl file = record it + move on to next model
                if model is None:
                    entry["models"][name] = {"status": "model file not found"}
                    continue
                
                # mode's row with own "yesterday_pollutant" value swapped in instead
                row_features = dict(features)
                row_features[lag] = lag_value
                
                # pick which column the model was trained on
                # note that else is for both rf and gd; they just share the same layout
                if name == "linear_regression":
                    cols = lr_cols
                else:
                    cols = rf_cols
                
                # get values for the cols; same order as cols
                values= []
                for c in cols:
                    values.append(row_features[c])
                
                # one-row table w col names attached
                row = pd.DataFrame([values], columns=cols)

                # linear reg trained on table w col names
                # rf and gd trained on plain array -> strip names
                if name == "linear_regression":
                    X = row
                else:
                    X = row.values

                pred = float(model.predict(X)[0])       # predicted conc
                aqi = calc_aqi(pollutant, pred)         # converted to AQI value
                
                # tomorrows "yesterday_pollutant"
                carry[(name, pollutant)] = pred
                
                entry["models"][name] = {
                    "predicted_concentration": round(pred, 4),
                    "aqi": aqi,
                    "category": category(aqi),
                    "yesterday_value": round(float(lag_value), 4),
                    "yesterday_source": "observed" if day_num == 0 else "predicted",        # from API or our own prediction
                }
                
                # AQI for overall calc
                overall.setdefault(name, {})[pollutant] = aqi

        # overall AQI per model = the higher of ozone and PM2.5
        # per EPA we report the worst pollutant
        for name, aqis in overall.items():
            
            # determine which pollutant has higher AQI
            driver = max(aqis, key=aqis.get)  
            
            day_result["overall_aqi"][name] = {
                "aqi" : aqis[driver],
                "category": category(aqis[driver]),
                "driving_pollutant": driver,
            }
            
        result["forecast"].append(day_result)

    return result

########
# MAIN #
########
def main():
    
    # merge script runs last bc it reads other scripts' outputs
    if FETCH:
        os.makedirs(LIVE_DIR, exist_ok=True)
        run_script("fire_api.py")
        run_script("open_metro_api.py")
        run_script("airnow_api.py")
        run_script("merge_live_values.py")
        
    # testing
    # result = predict_site("Chula Vista")
    # print(json.dumps(result, indent=2))
    
    sites = []
    
    # run every site
    # if one fails --> doesn't stop the others or it shouldn't
    for site in SITES:
        try:
            sites.append(predict_site(site))
        except Exception as e:
            print(f"[warn] {site} failed: {e}")
            sites.append({"site_name": site, "status": f"failed: {e}"})


    output = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "sites": sites,
    }

    # save a dated copy + latest copy that the backend always reads
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    
    date_tag = "unknown"
    for s in sites:
        if "date" in s:                             # failed sites shouldn't have a date
            date_tag =s["date"].replace("-", "")    # just converting date e.g. 2026-11-23 to 20261123
            break
    
    for filename in (f"aqi_predictions_{date_tag}.json", "aqi_predictions_latest.json"):
        with open(os.path.join(OUTPUT_DIR, filename), "w") as f:
            json.dump(output, f, indent=2)

    print(f"Wrote {len(sites)} sites to {OUTPUT_DIR}")
    

if __name__ == "__main__":
    main()