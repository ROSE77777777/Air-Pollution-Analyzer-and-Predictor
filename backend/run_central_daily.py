import os
import sys
import subprocess
from zoneinfo import ZoneInfo

from apscheduler.schedulers.blocking import BlockingScheduler
from apscheduler.triggers.cron import CronTrigger

BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
API_DIR = os.path.join(BACKEND_DIR, "machine-learning", "api-model")


def job():
    
    # fetch fire, weather + airnow data --> merge them
    subprocess.run([sys.executable, os.path.join(API_DIR, "central_api.py")], check=True)
    
    # run the models on the new data
    # set FETCH = False in central.py so it doesn't fetch things twice
    subprocess.run([sys.executable, os.path.join(BACKEND_DIR, "central.py")], check=True)


scheduler = BlockingScheduler(timezone=ZoneInfo("America/Chicago"))
scheduler.add_job(job, CronTrigger(hour=2, minute=15))                      # set at 12:15 AM Pacific and run daily
print("Scheduler is running. Do not close this window. Keep the window open.")
scheduler.start()