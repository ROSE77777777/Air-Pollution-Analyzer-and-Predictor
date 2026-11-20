"""
Creates a pm2.5 csv and ozone csv for each site in the selected city by utilizing the pm2.5 and ozone datasets from epa.gov. 
"""

import os

import pandas as pd

START, END = pd.Timestamp("2002-01-01"), pd.Timestamp("2026-11-20")


counties = {
    "San Diego": {
        "subfolder": "sandiego",
        "sites": {
            "060731006": "Alpine",
            "060731014": "Donovan",
            "060731016": "San Diego - Kearny Villa Rd.",
            "060731008": "Camp Pendleton",
            "060730001": "Chula Vista",
            "060731022": "El Cajon - Lexington Elementary School"
        }
    }

}


#Gets every csv file in the folder, in order by file name
def csv_files(folder):
    files = []
    for file in os.listdir(folder):
        if file.lower().endswith(".csv"):
            files.append(os.path.join(folder, file))

    return sorted(files)


#Loading the pollutants
def load_pollutant(files):
    frames = []

    for file in files:
        #Data holds all of the data in this file
        data = pd.read_csv(file, dtype={"Site ID": str, "POC": str})

        #Renames the 5th column (index 4) which is Daily Max 8-hour Ozone Concentration or Daily Mean PM2.5 Concentration to be value instead
        frames.append(data.rename(columns={data.columns[4]: "value"}))

    #Combine all of the years into one dataframe
    df = pd.concat(frames, ignore_index=True)

    #The EPA files have a Date column like 01/31/2020 so turn it into a real date called date
    df["date"] = pd.to_datetime(df["Date"], format="%m/%d/%Y")

    #make it that there's only one value per site per date by choosing AQS validated rows and preferring POC (monitors) with most data
    df["is_aqs"] = df["Source"].eq("AQS")
    df["poc_count"] = df.groupby(["Site ID", "POC"])["date"].transform("count")
    df = df.sort_values(["is_aqs", "poc_count"], ascending=False).drop_duplicates(["Site ID", "date"])

    return df[["Site ID", "Local Site Name", "Site Latitude", "Site Longitude", "date", "value"]].reset_index(drop=True)


#Looking at one site and putting its value into each calendar date (no averaging here, every site stays separate)
def build_daily(df, site_id, start, end):
    site_df = df[(df["Site ID"] == site_id) & (df["date"] >= start) & (df["date"] <= end)]
    out_df = site_df.set_index("date")[["value"]]
    #Fills in missing dates but leaves them empty (NaN) instead of using the value before it, so no values get made up
    out_df = out_df.reindex(pd.date_range(start, end))
    return out_df


#Builds the daily table for one city and one pollutant, with one row per site per day
def site_tables(pollutant, root, city, cfg, start, end):
    folder = os.path.join(root, cfg["subfolder"])
    df = load_pollutant(csv_files(folder))
    #Use only the sites listed for this city
    site_ids = sorted(cfg["sites"])

    #Stop early if there are no sites at all 
    if not site_ids:
        raise SystemExit(f"{city} / {pollutant}: no sites found in {folder}")

    #Stop early if a Site ID isn't in the data (usually a typo)
    missing_sites = [s for s in site_ids if s not in set(df["Site ID"])]
    if missing_sites:
        raise SystemExit(f"{city} / {pollutant}: site(s) {missing_sites} not found in {folder}")

    tables = []
    for site_id in site_ids:
        out_df = build_daily(df, site_id, start, end)
        out_df.index.name = "date"
        out_df = out_df.rename(columns={"value": f"{pollutant}_today"}).reset_index()
        out_df.insert(0, "site_name", df.loc[df["Site ID"] == site_id, "Local Site Name"].iloc[0])
        out_df.insert(0, "site_id", site_id)
        out_df.insert(0, "city", city)

        #each site keeps its own location so the weather can be pulled for that exact spot
        loc = df[df["Site ID"] == site_id].iloc[0]
        out_df["lat"] = round(loc["Site Latitude"], 4)
        out_df["lon"] = round(loc["Site Longitude"], 4)
        out_df["month"] = out_df["date"].dt.month
        tables.append(out_df)

    return pd.concat(tables, ignore_index=True)


def main():
    base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    pm25_dir = os.path.join(base, "data", "raw", "pm25")
    ozone_dir = os.path.join(base, "data", "raw", "ozone")
    processed_dir = os.path.join(base, "data", "processed")
    os.makedirs(processed_dir, exist_ok=True)

    #Go through each pollutant and create the site table
    for pollutant, root in (("pm25", pm25_dir), ("ozone", ozone_dir)):
        site_tables_list= []
        curr_county_folder = ""
        for county, cfg in counties.items():
            curr_county_folder = cfg["subfolder"]
            site_tables_list.append(site_tables(pollutant, root, county, cfg, START, END))
        site_out = pd.concat(site_tables_list, ignore_index=True)        
        site_out = site_out.sort_values(["city", "site_id", "date"]).reset_index(drop=True)
        #Yesterday's value is the day before, shifted within each site so one site never uses another site's data
        site_out[f"{pollutant}_yesterday"] = site_out.groupby("site_id")[f"{pollutant}_today"].shift(1)
        site_out = site_out[["city", "site_id", "site_name", "date", "lat", "lon", "month", f"{pollutant}_yesterday", f"{pollutant}_today"]]

        #Save the site file for this pollutant (this is the one the weather gets joined onto using lat, lon, and date)
        site_path = os.path.join(processed_dir, f"{curr_county_folder}_site_daily_{pollutant}.csv")
        site_out.to_csv(site_path, index=False)

        #Summary to check how many rows are usable (both today and yesterday present) for each site
        usable = site_out[f"{pollutant}_today"].notna() & site_out[f"{pollutant}_yesterday"].notna()
        summary = pd.DataFrame({
            "rows": site_out.groupby("site_id").size(),
            "usable_rows": usable.groupby(site_out["site_id"]).sum(),
            "missing_today": site_out[f"{pollutant}_today"].isna().groupby(site_out["site_id"]).sum(),
            "site_name": site_out.groupby("site_id")["site_name"].first(),
            "lat": site_out.groupby("site_id")["lat"].first(),
            "lon": site_out.groupby("site_id")["lon"].first(),
        })
        print(f"\n===== {pollutant.upper()} =====")
        print(f"wrote {site_path}  ({len(site_out)} rows, {site_out['date'].min().date()} to {site_out['date'].max().date()})")
        print("usable_rows = both today and yesterday present")
        print(summary.to_string())


if __name__ == "__main__":
    main()