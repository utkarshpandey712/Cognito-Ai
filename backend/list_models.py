import json, urllib.request

env_path = r"C:\Users\UTKARSH PANDEY\Desktop\cognito\CognitoAI-Phase4-Ready\CognitoAI-Phase4-Ready\.env"
lines = open(env_path, encoding="utf-8").read().splitlines()
matches = [l.split("=", 1)[1].strip().strip('"').strip("'") for l in lines if l.startswith("GEMINI_API_KEY=")]
key = matches[0] if matches else ""

url = f"https://generativelanguage.googleapis.com/v1beta/models?key={key}"
data = json.loads(urllib.request.urlopen(url).read().decode("utf-8"))
models = [m["name"] for m in data.get("models", []) if "generateContent" in m.get("supportedGenerationMethods", [])]
print("\n".join(models))
