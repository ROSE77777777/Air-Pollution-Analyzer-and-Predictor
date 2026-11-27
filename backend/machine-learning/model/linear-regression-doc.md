
## Imports for the Linear Regression Model
### StandardScaler
Current dataset has many different factors with vastly different units (ex: pressure is around 1,000 hPa, wind is around 10 km/h) so including StandardScaler helps
convert each column so it would have an average of 0 and a typical spread of 1. This makes it so that with our data, we can shrink everything into a similar size or put them onto a more standard way or rating like 0-10. This is important so that no column would look "more important" than another just because the numbers are bigger.

### SimpleImputer
The CSV files has some cells which are blank and the linear regression ML model would crash because of those blanks, so importing SimpleImputer helps us replace each blank with the median of that column from the training data. EX: if a factor goes missing on a day --> it'd just get the typical value instead of the entire row being thrown out. This wouldn't significantly mess with our results as we're taking the middle value rather than the average. It wouldn't really push the predictions up or down.

### Make_pipeline
There are separate steps when it comes to training the model: filling in the blanks/dropping rows, scaling and then fitting values and then we'd need to remember to repeat them identically on the test data. So instead of doing these steps separately the make_pipeline import helps us bundle everything into one object instead. This also helps us make sure the test data gets treated with the same numbers learned from the training data.

## Encoding Circular Variables
There are certain factors such as wind direction which is based of a compass angle so in these cases 359 degrees and 1 degree would actually almost be the same direction as each other but in the numerical sense, they're considered far apart which could potentially mislead our linear model. Because of this, in the code, there is a section to convert the angle to sin and cos which would give us two numbers that would behave correctly and accurately on a circle. This is also the case with months where December and January are right next to each other. We want to consider months as well because a sin/cos pair of this lets the model fit a seasonal curve which means that seasonality could carry a signal.

## Dropping Rows
There are parts of the data which have empty rows or cells of data (e.g. the target "today's reading" or "yesterday's reading" was missing) and this kind of data wouldn't have been able to be guessed reasonably without being possibly very wrong. Because of this, these rows were dropped. Doing this wouldn't necessarily make the model more accurate, but it makes the results become much more "honest" or "trustworthy" as we're not making up data to fill in these gaps.

## Results and Analysis
Linear regression trained on 2016-2023 data and tested on 2024-2025 predicts today's pollution from the previous day's reading, weather and fire data. For the results, the model beats the "today = yesterday" baseline for both Ozone and PM2.5.

```
                    Ozone                           PM2.5
Model RSME          0.00520 ppm (~5.2ppb)           3.195 µg/m³
Baseline RSME       0.00613 ppm (~6.1 ppb)          3.583 µg/m³
Error reduction     ~15%                            ~11%
MAE                 0.00399 ppm (~4.0 ppb)          2.211 µg/m³
R^2                 0.633                           0.596
```

- Typical error:
    - Ozone predictions miss by about 4 ppb on average
    - PM2.5 predictions miss by about 2.2 µg/m³
- (Explained variation) the model captures about 60-63% of the day-to-day changes
- The most significant factors that matter are yesterday's readings > temperature > sunlight > humidity > wind and fire features contributed the least. This is most likely due to the infrequency and low number of data for this factor.

Takeaway from the model
- The model is able to beat obvious guesses as repeating yesterday's reading becomes a strong baseline for air quality because pollution changes fairly slowly
- But because of this, most of the predictive power is from yesterday's reading and weather adds only a modest improvement on top. So what happens is that the linear model is essentially incapable of capturing suddeny changes.
- This is shown in how 60% of variation is explained but ~40% isn't due to plausible extreme days with heat waves, high smoke events (etc.) so something like the Random Forest may ultimately do far better
- However, the linear regression model still works as a good baseline or benchmark for Random Forest which can show these non-linear patterns instead.

