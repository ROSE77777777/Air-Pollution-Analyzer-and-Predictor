# Linear Regression ML model

'''
Reasons for including:

Unlike the Random Forest model, linear regression finds one weight per column and the prediction would
be a weighted sum. In contrast, Random Forest learns if/then rules to pick up curved relationships and combinations.

We'll be including a linear regression ML model to compare against the Random Forest model and treat the linear regression
model as a baseline.
'''

import pandas as pd
import numpy as np
from sklearn.linear_model import LinearRegression
from sklearn.preprocessing import StandardScaler                                    # takes all of the features and puts them on the same scale
from sklearn.impute import SimpleImputer                                            # csv has some blank cells --> fill those in
from sklearn.pipeline import make_pipeline                                          # helps chain all the steps into a single model
from sklearn.metrics import mean_squared_error, mean_absolute_error, r2_score       # RSME, MAE, R-squared
import joblib
import os                                                                           # to save our training/testing

base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
processed_dir = os.path.join(base, "data", "processed")
model_dir = os.path.join(base, "model")
os.makedirs(model_dir, exist_ok=True)

DATASETS = [
    ("ozone_today", os.path.join(processed_dir, "sandiego_site_daily_ozone_weather_fire.csv")),
    ("pm25_today",  os.path.join(processed_dir, "sandiego_site_daily_pm25_weather_fire.csv")),
]

'''
Loop over both datasets (ozone and PM2.5)
- 'target' = column we're predicting
- 'path' = file to read
'''
for target, path in DATASETS:
       
    df = pd.read_csv(path, parse_dates=["date"])
    df["year"] = df["date"].dt.year                 # add year column --> split into train/testing years


    # encode circular variables (e.g. wind direction is a compass angle)
    rad = np.deg2rad(df["wind_dir_deg"])                                # convert from deg to rad
    df["wind_dir_sin"] = np.sin(rad)
    df["wind_dir_cos"] = np.cos(rad)

    # e.g. months
    df["month_sin"] = np.sin(2* np.pi *df["month"]/12)
    df["month_cos"] = np.cos(2* np.pi *df["month"]/12)

    # drop empty rows that we can't fill in reasonably
    # target and yesterday's reading
    lag_col = target.replace("_today", "_yesterday")
    df = df.dropna(subset=[target, lag_col])


    # organize the data and choose columns the model will use as inputs/features
    # excluding: identifiers like city, site_id, site_name, date; year; month/wind_dir and replaced with above
    # lat/lon, and the target itself (because it'd be cheating)
    #drop = ["city", "site_id", "site_name", "date", "year", "month", "wind_dir_deg", "lat", "lon", target]
    
    feats = [lag_col, "temp_max_c", "temp_min_c", "wind_speed_max_kmh", "wind_speed_mean_kmh", "wind_gust_max_kmh", "solar_radiation_mj",
         "rain_mm", "pressure_hpa", "humidity_mean_pct", "humidity_min_pct", "fires_within_250km", "nearest_fire_km", "frp_sum_250km",
         "wind_dir_sin", "wind_dir_cos", "month_sin", "month_cos"]

    # find yesterday column for ozone/pm2.5 and use it for baseline comparison
    #lag = lag_col
        
    # split data by train/testing years
    train = df[df["year"].between(2016, 2023)]
    test  = df[df["year"].between(2024, 2025)]


    # BUILD THE ACTUAL MODEL
    model = make_pipeline(SimpleImputer(strategy="median"), StandardScaler(), LinearRegression())
    
    # train --> learning weights from training years
    model.fit(train[feats], train[target])
    
    os.makedirs("model", exist_ok=True)
    joblib.dump(model, f"model/{target.replace('_today', '')}_lr.pkl")

    # predict on test years + score it
    pred = model.predict(test[feats])           # model's guesses
    y = test[target]                            # v.s. the true values
    
    # RSME = typical error; penalize big misses more heavily
    rmse = np.sqrt(mean_squared_error(y, pred))

    # baseline for context aka "today = yesterday"
    m = test[lag_col].notna()
    base_rmse = np.sqrt(mean_squared_error(y[m], test.loc[m, lag_col]))

    '''
    REPORTING RESULTS:
    - RSME: typical error (where lower is better)
    - MAE: avg abs error (lower is better)
    - R2: share of day to day variation (1.0 = perfect; 0 = no better than guessing avg)
    - Baseline RSME: model's RSME should be lower than this ideally
    '''
    
    # calculate mae and r2
    mae = mean_absolute_error(y, pred)
    r2 = r2_score(y, pred)

    print(target)
    print(f"RSME: {rmse:.5f}")
    print(f"MAE: {mae:.5f}")
    print(f"R²: {r2:.5f}")
    print(f"Baseline RMSE: {base_rmse:.5f}\n")
    
