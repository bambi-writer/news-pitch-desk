"""Validate the example netlify.toml: parses, has a schedule, has CSP. Run: python3 validate-netlify-toml.py"""
import pathlib, tomllib

cfg = tomllib.loads((pathlib.Path(__file__).parent / "netlify.toml").read_text())
assert cfg["build"]["publish"] == "public"
assert cfg["functions"]["digest-tick"]["schedule"] == "*/30 * * * *"
headers = {h["for"]: h["values"] for h in cfg["headers"]}
csp = headers["/*"]["Content-Security-Policy"]
assert "frame-ancestors 'none'" in csp and "'unsafe-inline'" not in csp
assert headers["/sw.js"]["Cache-Control"] == "no-cache"
print("netlify.toml OK:", len(cfg["headers"]), "header rules")
