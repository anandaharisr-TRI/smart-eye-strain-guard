"""
Smart Eye-Strain Guard - Backend API (Flask + SQLite/PostgreSQL + CORS + PWA)
Siap dideploy ke Render, Railway, atau VPS Ubuntu (Gunicorn / Reverse Proxy HTTPS).
"""

from __future__ import annotations

import hmac
import os
import re
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS

try:
    import psycopg2
    from psycopg2.extras import RealDictCursor
except ImportError:
    psycopg2 = None
    RealDictCursor = None

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
SQLITE_PATH = Path(os.environ.get("SQLITE_DB_PATH", str(BASE_DIR / "eye_guard.db")))
DATABASE_URL = os.environ.get("DATABASE_URL", "").strip()
SENSOR_API_KEY = os.environ.get("SENSOR_API_KEY", "").strip()
OFFLINE_TIMEOUT_SECONDS = 15.0
PC_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{1,48}$")
ALLOWED_STATUSES = {"Aman", "Peringatan", "Bahaya"}

app = Flask(__name__, static_folder=str(STATIC_DIR), static_url_path="")

# Konfigurasi CORS aman: izinkan origin terdaftar atau same-origin
allowed_origins_env = [
    o.strip() for o in os.environ.get("ALLOWED_ORIGINS", "").split(",") if o.strip()
]
CORS(
    app,
    resources={
        r"/api/devices": {"origins": allowed_origins_env or "*"},
        r"/api/logs/*": {"origins": allowed_origins_env or "*"},
        r"/api/health": {"origins": "*"},
    },
)


def is_postgres() -> bool:
    return bool(DATABASE_URL and DATABASE_URL.startswith(("postgres://", "postgresql://")))


def get_db_connection():
    if is_postgres():
        if psycopg2 is None:
            raise RuntimeError("psycopg2-binary belum terinstal untuk PostgreSQL.")
        return psycopg2.connect(DATABASE_URL, cursor_factory=RealDictCursor)
    conn = sqlite3.connect(SQLITE_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        if is_postgres():
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS devices (
                    pc_id TEXT PRIMARY KEY,
                    distance_cm DOUBLE PRECISION NOT NULL,
                    lux DOUBLE PRECISION NOT NULL,
                    status TEXT NOT NULL,
                    violation_seconds INTEGER NOT NULL DEFAULT 0,
                    last_timestamp TEXT NOT NULL,
                    last_seen_epoch DOUBLE PRECISION NOT NULL,
                    total_violations INTEGER NOT NULL DEFAULT 0
                );
                """
            )
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS telemetry_logs (
                    id SERIAL PRIMARY KEY,
                    pc_id TEXT NOT NULL,
                    distance_cm DOUBLE PRECISION NOT NULL,
                    lux DOUBLE PRECISION NOT NULL,
                    status TEXT NOT NULL,
                    violation_seconds INTEGER NOT NULL DEFAULT 0,
                    timestamp TEXT NOT NULL,
                    created_at_epoch DOUBLE PRECISION NOT NULL
                );
                """
            )
            cur.execute(
                "CREATE INDEX IF NOT EXISTS idx_logs_pc_epoch ON telemetry_logs (pc_id, created_at_epoch DESC);"
            )
        else:
            cur.execute("PRAGMA journal_mode = WAL;")
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS devices (
                    pc_id TEXT PRIMARY KEY,
                    distance_cm REAL NOT NULL,
                    lux REAL NOT NULL,
                    status TEXT NOT NULL,
                    violation_seconds INTEGER NOT NULL DEFAULT 0,
                    last_timestamp TEXT NOT NULL,
                    last_seen_epoch REAL NOT NULL,
                    total_violations INTEGER NOT NULL DEFAULT 0
                );
                """
            )
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS telemetry_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    pc_id TEXT NOT NULL,
                    distance_cm REAL NOT NULL,
                    lux REAL NOT NULL,
                    status TEXT NOT NULL,
                    violation_seconds INTEGER NOT NULL DEFAULT 0,
                    timestamp TEXT NOT NULL,
                    created_at_epoch REAL NOT NULL
                );
                """
            )
            cur.execute(
                "CREATE INDEX IF NOT EXISTS idx_logs_pc_epoch ON telemetry_logs (pc_id, created_at_epoch DESC);"
            )
        conn.commit()
    finally:
        conn.close()


init_db()


def _ph() -> str:
    return "%s" if is_postgres() else "?"


def _validate_api_key(provided: str | None) -> bool:
    if not SENSOR_API_KEY or not provided:
        return False
    return hmac.compare_digest(provided.strip(), SENSOR_API_KEY)


def _validate_payload(body: Any) -> tuple[bool, dict[str, Any] | str]:
    if not isinstance(body, dict):
        return False, "Payload harus berupa objek JSON."

    pc_id = str(body.get("pc_id", "")).strip()
    if not PC_ID_PATTERN.match(pc_id):
        return False, "Field pc_id wajib diisi (1-48 karakter alfanumerik, '-' atau '_')."

    try:
        distance_cm = float(body["distance_cm"])
        lux = float(body["lux"])
        violation_seconds = int(body["violation_seconds"])
    except (KeyError, TypeError, ValueError):
        return False, "Field distance_cm, lux, dan violation_seconds harus berupa angka valid."

    if not (0 <= distance_cm <= 500) or not (0 <= lux <= 100000) or not (0 <= violation_seconds <= 86400):
        return False, "Nilai sensor di luar rentang wajar."

    status = str(body.get("status", "")).strip()
    if status not in ALLOWED_STATUSES:
        return False, "Field status harus bernilai 'Aman', 'Peringatan', atau 'Bahaya'."

    raw_ts = str(body.get("timestamp", "")).strip()
    if not raw_ts:
        return False, "Field timestamp wajib diisi dalam format ISO-8601."
    try:
        parsed_dt = datetime.fromisoformat(raw_ts.replace("Z", "+00:00"))
        normalized_ts = parsed_dt.astimezone(timezone.utc).isoformat()
    except ValueError:
        return False, "Format timestamp ISO-8601 tidak valid."

    return True, {
        "pc_id": pc_id,
        "distance_cm": round(distance_cm, 1),
        "lux": round(lux, 1),
        "status": status,
        "violation_seconds": violation_seconds,
        "timestamp": normalized_ts,
    }


@app.get("/api/health")
def health_check():
    return jsonify({"ok": True, "service": "smart-eye-strain-guard-flask"})


@app.post("/api/sensor-data")
def ingest_sensor_data():
    if not SENSOR_API_KEY:
        return jsonify({"error": "SENSOR_API_KEY belum diatur di environment server."}), 503

    if not _validate_api_key(request.headers.get("X-API-Key")):
        return jsonify({"error": "Unauthorized: X-API-Key tidak valid."}), 401

    ok, result = _validate_payload(request.get_json(silent=True))
    if not ok:
        return jsonify({"error": result}), 400

    data = result  # type: ignore[assignment]
    now_epoch = datetime.now(timezone.utc).timestamp()
    is_violation = 1 if (data["status"] != "Aman" or data["violation_seconds"] >= 5) else 0
    p = _ph()

    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute(f"SELECT total_violations FROM devices WHERE pc_id = {p}", (data["pc_id"],))
        row = cur.fetchone()
        prev_violations = int(row["total_violations"]) if row else 0
        next_violations = prev_violations + is_violation

        cur.execute(
            f"""
            INSERT INTO devices (
                pc_id, distance_cm, lux, status, violation_seconds,
                last_timestamp, last_seen_epoch, total_violations
            ) VALUES ({p}, {p}, {p}, {p}, {p}, {p}, {p}, {p})
            ON CONFLICT(pc_id) DO UPDATE SET
                distance_cm = EXCLUDED.distance_cm,
                lux = EXCLUDED.lux,
                status = EXCLUDED.status,
                violation_seconds = EXCLUDED.violation_seconds,
                last_timestamp = EXCLUDED.last_timestamp,
                last_seen_epoch = EXCLUDED.last_seen_epoch,
                total_violations = EXCLUDED.total_violations
            """,
            (
                data["pc_id"],
                data["distance_cm"],
                data["lux"],
                data["status"],
                data["violation_seconds"],
                data["timestamp"],
                now_epoch,
                next_violations,
            ),
        )

        cur.execute(
            f"""
            INSERT INTO telemetry_logs (
                pc_id, distance_cm, lux, status, violation_seconds, timestamp, created_at_epoch
            ) VALUES ({p}, {p}, {p}, {p}, {p}, {p}, {p})
            """,
            (
                data["pc_id"],
                data["distance_cm"],
                data["lux"],
                data["status"],
                data["violation_seconds"],
                data["timestamp"],
                now_epoch,
            ),
        )
        conn.commit()
    finally:
        conn.close()

    return jsonify({"ok": True, "pc_id": data["pc_id"], "status": data["status"]}), 200


@app.get("/api/devices")
def get_devices():
    now_epoch = datetime.now(timezone.utc).timestamp()
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute(
            """
            SELECT pc_id, distance_cm, lux, status, violation_seconds,
                   last_timestamp, last_seen_epoch, total_violations
            FROM devices
            ORDER BY last_seen_epoch DESC, pc_id ASC
            """
        )
        device_rows = [dict(r) for r in cur.fetchall()]

        cur.execute(
            """
            SELECT id, pc_id, distance_cm, lux, status, violation_seconds, timestamp, created_at_epoch
            FROM telemetry_logs
            WHERE status != 'Aman' OR violation_seconds > 0
            ORDER BY created_at_epoch DESC, id DESC
            LIMIT 30
            """
        )
        violation_rows = [dict(r) for r in cur.fetchall()]
    finally:
        conn.close()

    devices = []
    online_count = safe_count = warning_count = danger_count = offline_count = 0

    for d in device_rows:
        is_online = (now_epoch - float(d["last_seen_epoch"])) <= OFFLINE_TIMEOUT_SECONDS
        display_status = d["status"] if is_online else "Offline"
        if is_online:
            online_count += 1
            if d["status"] == "Aman":
                safe_count += 1
            elif d["status"] == "Peringatan":
                warning_count += 1
            else:
                danger_count += 1
        else:
            offline_count += 1

        devices.append(
            {
                "pc_id": d["pc_id"],
                "distance_cm": d["distance_cm"],
                "lux": d["lux"],
                "status": d["status"],
                "display_status": display_status,
                "violation_seconds": d["violation_seconds"],
                "last_timestamp": d["last_timestamp"],
                "last_seen_ms": int(float(d["last_seen_epoch"]) * 1000),
                "is_online": is_online,
                "total_violations": d["total_violations"],
            }
        )

    return jsonify(
        {
            "server_time": datetime.now(timezone.utc).isoformat(),
            "summary": {
                "totalDevices": len(devices),
                "onlineCount": online_count,
                "offlineCount": offline_count,
                "safeCount": safe_count,
                "warningCount": warning_count,
                "dangerCount": danger_count,
            },
            "devices": devices,
            "recent_violations": violation_rows,
        }
    )


@app.get("/api/logs/<pc_id>")
def get_device_logs(pc_id: str):
    if not PC_ID_PATTERN.match(pc_id):
        return jsonify({"error": "Format pc_id tidak valid."}), 400

    p = _ph()
    conn = get_db_connection()
    try:
        cur = conn.cursor()
        cur.execute(
            f"""
            SELECT id, pc_id, distance_cm, lux, status, violation_seconds, timestamp, created_at_epoch
            FROM telemetry_logs
            WHERE pc_id = {p}
            ORDER BY created_at_epoch DESC, id DESC
            LIMIT 50
            """,
            (pc_id,),
        )
        rows = [dict(r) for r in cur.fetchall()]
    finally:
        conn.close()

    return jsonify({"pc_id": pc_id, "logs": rows})


@app.get("/")
def serve_index():
    return send_from_directory(STATIC_DIR, "index.html")


@app.get("/manifest.json")
def serve_manifest():
    return send_from_directory(STATIC_DIR, "manifest.json", mimetype="application/manifest+json")


@app.get("/sw.js")
def serve_sw():
    return send_from_directory(STATIC_DIR, "sw.js", mimetype="application/javascript")


@app.get("/icon.svg")
def serve_icon():
    return send_from_directory(STATIC_DIR, "icon.svg", mimetype="image/svg+xml")


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    app.run(host="0.0.0.0", port=port, debug=False)
