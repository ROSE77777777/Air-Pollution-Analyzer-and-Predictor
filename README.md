# Air-Pollution-Analyzer-and-Predictor
## Frontend Setup 
1. Change to the frontend directory: 

   ```bash
   cd frontend
   ```

2. Install dependencies:

   ```bash
   npm i
   ```

## Backend Setup 
### Node.js + Express Setup 
1. Change to the backend directory: 

   ```bash
   cd backend
   ```

2. Install dependencies:

   ```bash
   npm i
    ```

#### Windows 
1. Create File .env inside of Backend Folder

2. Inside of backend/.env: 
Add PORT=5000

#### Mac
If you have a Macbook then you will need to update these files:
1. Inside of frontend/vite.config.js: 
Replace '/api': 'http://localhost:5000/', -> '/api': 'http://localhost:3001/'

2. Create File .env inside of Backend Folder

3. Inside of backend/.env: 
Add PORT=3001

### Machine Learning Setup 
#### Mac

1. Create a virtual environment:

   ```bash
   python3 -m venv .venv
   ```

2. Activate the virtual environment:

   ```bash
   source .venv/bin/activate
   ```

3. Install the required Python packages:

    ```bash
   cd backend
   ```

   ```bash
    pip install -r requirements.txt
   ```

### Windows

1. Create a virtual environment:

   ```powershell
   py -m venv .venv
   ```

2. Activate the virtual environment:

   ```powershell
   .venv\Scripts\activate
   ```

3. Install the required Python packages:

   ```powershell
   cd backend
   ```

   ```powershell
   pip install -r requirements.txt
   ```
### Mac/Windows 
5. Run Each Machine Learning Model File (inside the folder: backend/machine-learning/model): 
    ```bash
   python backend/machine-learning/model/gradient-boosting-model.py
   ```

   ```bash
   python backend/machine-learning/model/lin-reg-model.py
   ```

    ```bash
   python backend/machine-learning/model/random-forest-model.py
   ```
Some of these files take a while to load so make sure to wait till it's done. You should see the model files saved in the folder path: backend/machine-learning/model/model-outputs. 

## Run Project 
NOTE: Need API keys inside of .env to run central.py or else this will result in errors when ran.
1. Run central.py (inside the folder: backend/central.py): 
    ```bash
    python backend/central.py
    ```

After running this then you should see a json file inside of backend/machine-learning/data/predictions that has the naming convention air_predictions_latest.json, air_predictions_currentdate.json, air_predictions_historical_latest.json, and air_predictions_historical_currentdate.json, 

2. Open a new terminal to start the backend and run these commands:
    ```bash
   cd backend
   ```

    ```bash
   npm run dev 
   ``` 

3. Open a new terminal to start the frontend and run these commands:
    ```bash
   cd frontend
   ```

    ```bash
   npm run dev 
   ``` 
