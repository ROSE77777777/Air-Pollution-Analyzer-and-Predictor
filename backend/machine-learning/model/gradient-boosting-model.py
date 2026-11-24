"""
Gradient Boosting Model 
"""
import pandas as pd
import numpy as np 
import matplotlib.pyplot as plt 
import warnings 
import os 
import joblib

from sklearn.model_selection import train_test_split
from sklearn.ensemble import GradientBoostingRegressor 
from sklearn.metrics import mean_squared_error, r2_score,mean_absolute_error
from sklearn.preprocessing import LabelEncoder
from sklearn.metrics import accuracy_score
from sklearn.datasets import load_digits



base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
processed_dir = os.path.join(base, "data", "processed")
model_dir = os.path.join(base, "model", "model-outputs")
os.makedirs(model_dir, exist_ok=True)

def preprocessing(df): 
    #Make columns with empty string and text be nan 
    df.replace(r'^\s*$', np.nan, regex=True, inplace=True)
    #Drop the rows with nan columns 
    df = df.dropna()    
    #Extract features starting at index 3 (ignoring the target index = 8) till the end 
    X = np.concatenate([df.iloc[:, 3:8].values, df.iloc[:, 9:].values], axis=1)
    #Extract target variable at index 8 as ozone_today or pm25_today 
    y = df.iloc[:,8].values 


    #Create training and testing spilt based on dates 
    df['date'] = pd.to_datetime(df['date'])
    df_train = df[df['date'] < '2024-01-01']
    df_test = df[df['date'] >= '2024-01-01']

    #Convert date into numerical values for Random Forest
    df_train['date'] = df_train['date'].map(pd.Timestamp.toordinal)
    df_test['date'] = df_test['date'].map(pd.Timestamp.toordinal)

    #Extract features (X) and target (y) into training subsets 
    X_train = np.concatenate([df_train.iloc[:, 3:8].values, df_train.iloc[:, 9:].values], axis=1)
    y_train = df_train.iloc[:,8].values 

    #Extract features (X) and target (y) into testing subsets 
    X_test = np.concatenate([df_test.iloc[:, 3:8].values, df_test.iloc[:, 9:].values], axis=1)
    y_test= df_test.iloc[:,8].values 

    return X_train, y_train, X_test, y_test 

def random_forest_model(X_train,y_train,X_test,y_test): 
    SEED = 42 
    gbr = GradientBoostingRegressor(loss='absolute_error',learning_rate=0.1, n_estimators=300, max_depth = 1, random_state = SEED, max_features = 5)

    gbr.fit(X_train, y_train)


    y_pred = gbr.predict(X_test)
    rmse = np.sqrt(mean_squared_error(y_test, y_pred))
    mae = mean_absolute_error(y_test, y_pred)
    r2 = r2_score(y_test, y_pred)

    print(f"RSME: {rmse:.3f}")
    print(f"MAE: {mae:.3f}")
    print(f"RÂ²: {r2:.3f}\n")
    return gbr 

def create_and_save_model(): 
    for pollutant in ("ozone","pm25"):
        df = pd.read_csv(os.path.join(processed_dir, f"sandiego_site_daily_{pollutant}_weather_fire.csv"))
        X_train, y_train, X_test, y_test = preprocessing(df)
        
        if(pollutant == "pm25"): 
            print("pm25_today")
            pm25_random_forest = random_forest_model(X_train, y_train, X_test, y_test)
            #Saves the model and if want it saved to a specific area then change it 
            joblib.dump(pm25_random_forest, os.path.join(model_dir, "pm25_gb.pkl"))

        else: 
            print("ozone_today")
            ozone_random_forest = random_forest_model(X_train, y_train, X_test, y_test)
            #Saves the model and if want it saved to a specific area then change it 
            joblib.dump(ozone_random_forest, os.path.join(model_dir, "ozone_gb.pkl"))


def main(): 
    #Creates the random forest model and saves it to be used 
    create_and_save_model()
    


if __name__ == "__main__":
    main()
