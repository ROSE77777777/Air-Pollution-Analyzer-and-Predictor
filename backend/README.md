# Setup 
For Macbook: 
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

For Windows: 
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt

# Air-Pollution-Analyzer-and-Predictor

In order to reproduce sandiego_daily_wildfires.csv:
1. Go to https://firms.modaps.eosdis.nasa.gov/download/create.php to request a download of archive fire data
2. Use these exact settings:
    a. Region - Custom region with the longitude, latitude of -120.1,30.3,-114.0,35.5
    b. Source - MODIS only
    c. Dates - 2026-01-01 to 2025-12-31
    d. Format - .json
3. Download archive data once emailed to you.
4. Put file in the same folder as the script and change INPUT_FILE to whatever the file name is.
