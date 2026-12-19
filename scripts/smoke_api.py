"""Read-only API smoke test. Generating a preview does not save to Supabase."""
import httpx
import sys

with httpx.Client(base_url=(sys.argv[1].rstrip("/") if len(sys.argv) > 1 else "http://127.0.0.1:8000"), timeout=90) as client:
    response = client.get("/health")
    response.raise_for_status()
    assert response.json()["status"] == "healthy"
    print("PASS: health check")

    response = client.get("/api/data", params={"year":2027,"month":1})
    response.raise_for_status()
    data = response.json()
    assert len(data["employees"]) >= 30
    for field in ("employees","brands","processes","assignments","coverage_overrides"):
        assert field in data
    print("PASS: scheduling input data")

    response = client.post("/api/rosters/generate", json={"year":2027,"month":1})
    response.raise_for_status()
    roster = response.json()
    assert roster["validation"] is not None
    assert len(roster["entries"])==len(data["employees"])*31
    assert not roster["validation"]["hard_violations"]
    print("PASS: monthly generation",roster["solver_status"],roster["validation"]["coverage_percentage"])

    response = client.post("/api/rosters/validate",json={"year":2027,"month":1,"entries":roster["entries"]})
    response.raise_for_status()
    assert response.json()["is_valid"]==roster["validation"]["is_valid"]
    print("PASS: independent server validation")

    response = client.get("/api/manage")
    assert response.status_code in (403,503)
    print("PASS: configuration access protected")

    response = client.post("/api/rosters/save",json={"year":2027,"month":1,"entries":[]})
    assert response.status_code in (403,503)
    print("PASS: persistent roster saving protected")

    response = client.get("/api/rosters")
    response.raise_for_status()
    assert isinstance(response.json(),list)
    print("PASS: saved roster listing")
