"""Single shared demo behind HTTPS at the hosting provider."""
import os
from secrets import compare_digest
from flask import request, Response
from app import app

password = os.environ["DEMO_PASSWORD"].encode()
if len(password) < 16:
    raise ValueError("Use a long random demo password")
host = os.environ["RENDER_EXTERNAL_HOSTNAME"]
app.config["TRUSTED_HOSTS"] = [host, "localhost", "127.0.0.1"]

@app.before_request
def authorize():
    auth = request.authorization
    if not (auth and auth.type == "basic" and auth.username == "demo"
            and compare_digest((auth.password or "").encode(), password)):
        return Response("Sign in to PulseGuard", 401, {"WWW-Authenticate": 'Basic realm="PulseGuard"'})
    if request.method == "POST" and request.origin and request.origin != "https://" + host:
        return Response("Invalid origin", 403)
