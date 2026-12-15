import json,datetime as dt
now=dt.datetime.now(dt.timezone.utc).replace(minute=0,second=0,microsecond=0)
points={"properties":{"forecastHourly":"https://api.weather.gov/gridpoints/OKX/33,35/forecast/hourly","forecastOffice":"https://api.weather.gov/offices/OKX"}}
periods=[]
dirs=['WNW','W','WSW','SW','SW','SSW','S','S']
for i in range(30):
    t=(now+dt.timedelta(hours=i)).astimezone(dt.timezone(dt.timedelta(hours=-5)))
    periods.append({"startTime":t.isoformat(),"endTime":(t+dt.timedelta(hours=1)).isoformat(),"temperature":43-i,"temperatureUnit":"F","windSpeed":(f"{12+i%3} mph" if i%2 else f"10 to {15+i} mph") if i<10 else "15 to 20 mph" if i<18 else "10 to 14 mph","windDirection":dirs[i%8] if i<10 else 'N' if i<18 else 'S',"shortForecast":"Mostly Cloudy" if i<4 else "Chance Light Rain","isDaytime":False,"probabilityOfPrecipitation":{"unitCode":"wmoUnit:percent","value":i*7}})
hourly={"properties":{"periods":periods}}
obs={"properties":{"timestamp":now.isoformat(),"textDescription":"Cloudy","temperature":{"unitCode":"wmoUnit:degC","value":6.1},"windSpeed":{"unitCode":"wmoUnit:km_h-1","value":24.1},"windGust":{"unitCode":"wmoUnit:km_h-1","value":38.9},"windDirection":{"unitCode":"wmoUnit:degree_(angle)","value":290}}}
alerts={"features":[{"id":"a1","properties":{"id":"a1","event":"Small Craft Advisory","headline":"Small Craft Advisory issued December 1 at 3:12PM EST until December 2 at 6:00AM EST by NWS Upton NY","severity":"Minor","ends":None}}]}
noalerts={"features":[]}
json.dump(dict(points=points,hourly=hourly,obs=obs,alerts=alerts,noalerts=noalerts),open('tests/fixtures/weather.json','w'))
