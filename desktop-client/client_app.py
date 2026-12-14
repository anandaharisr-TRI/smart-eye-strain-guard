"""
Smart Eye-Strain Guard - Windows Desktop Client
Menggantikan peluncur .vbs dengan aplikasi desktop resmi berbasis GUI Tkinter + System Tray.
Membaca sensor jarak (VL53L0X) & cahaya (LDR) dari ESP32 melalui USB Serial,
menjalankan logika countdown pelanggaran 5 detik & peringatan layar lokal,
serta mengirim telemetri ke server online secara asynchronous melalui HTTPS + X-API-Key.
"""

from __future__ import annotations

import json
import os
import queue
import sys
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional
from urllib.parse import urlparse

import requests
import serial
import serial.tools.list_ports
import tkinter as tk
from tkinter import messagebox, ttk
from PIL import Image, ImageDraw
import pystray

APP_NAME = "Smart Eye-Strain Guard"
CONFIG_DIR_NAME = "SmartEyeStrainGuard"
DEFAULT_BAUD_RATE = 115200
VIOLATION_THRESHOLD_SEC = 5
SERIAL_RECONNECT_DELAY_SEC = 2.0
HTTP_TIMEOUT_SEC = 5.0
SEND_INTERVAL_SEC = 1.0


def get_config_path() -> Path:
    """Mengembalikan path file config.json di folder AppData user (Windows) atau ~/.config."""
    if os.name == "nt":
        base_dir = Path(os.environ.get("APPDATA", Path.home() / "AppData" / "Roaming"))
    else:
        base_dir = Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config"))
    app_dir = base_dir / CONFIG_DIR_NAME
    app_dir.mkdir(parents=True, exist_ok=True)
    return app_dir / "config.json"


def load_config() -> dict[str, Any]:
    config_file = get_config_path()
    defaults = {
        "com_port": "",
        "pc_id": "PC-01",
        "server_url": "https://your-dashboard-domain.com/api/sensor-data",
        "api_key": "",
        "auto_start_reading": True,
        "enable_screen_alert": True,
    }
    if config_file.exists():
        try:
            with config_file.open("r", encoding="utf-8") as fh:
                saved = json.load(fh)
            if isinstance(saved, dict):
                defaults.update(saved)
        except (OSError, json.JSONDecodeError):
            pass
    return defaults


def save_config(cfg: dict[str, Any]) -> None:
    config_file = get_config_path()
    tmp_file = config_file.with_suffix(".tmp")
    with tmp_file.open("w", encoding="utf-8") as fh:
        json.dump(cfg, fh, indent=2)
    tmp_file.replace(config_file)


def evaluate_safety_status(distance_cm: float, lux: float) -> str:
    """Menentukan status Aman / Peringatan / Bahaya sesuai ambang sensor ergonomis."""
    if distance_cm < 40.0 or lux < 150.0:
        return "Bahaya"
    if distance_cm < 50.0 or lux < 250.0:
        return "Peringatan"
    return "Aman"


def parse_esp32_line(raw_line: str) -> Optional[dict[str, Any]]:
    """
    Mem-parsing baris serial dari ESP32.
    Mendukung format JSON: {"distance_cm": 55.2, "lux": 320, "status": "Aman"}
    atau format CSV: 55.2,320,Aman
    """
    line = raw_line.strip()
    if not line:
        return None

    if line.startswith("{") and line.endswith("}"):
        try:
            data = json.loads(line)
            distance_cm = float(data.get("distance_cm", data.get("distance", 0)))
            lux = float(data.get("lux", 0))
            raw_status = str(data.get("status", "")).strip()
            status = (
                raw_status
                if raw_status in ("Aman", "Peringatan", "Bahaya")
                else evaluate_safety_status(distance_cm, lux)
            )
            return {
                "distance_cm": round(max(0.0, distance_cm), 1),
                "lux": round(max(0.0, lux), 1),
                "status": status,
            }
        except (ValueError, TypeError, json.JSONDecodeError):
            return None

    parts = [p.strip() for p in line.split(",")]
    if len(parts) >= 2:
        try:
            distance_cm = float(parts[0].replace("DIST:", ""))
            lux = float(parts[1].replace("LUX:", ""))
            raw_status = parts[2] if len(parts) >= 3 else ""
            status = (
                raw_status
                if raw_status in ("Aman", "Peringatan", "Bahaya")
                else evaluate_safety_status(distance_cm, lux)
            )
            return {
                "distance_cm": round(max(0.0, distance_cm), 1),
                "lux": round(max(0.0, lux), 1),
                "status": status,
            }
        except ValueError:
            return None

    return None


def validate_server_url(url: str) -> bool:
    parsed = urlparse(url.strip())
    if parsed.scheme == "https" and bool(parsed.netloc):
        return True
    if parsed.scheme == "http" and parsed.hostname in ("localhost", "127.0.0.1"):
        return True
    return False


def create_tray_image(color: str = "#0284C7") -> Image.Image:
    """Membuat ikon System Tray secara programatik tanpa bergantung file gambar eksternal."""
    size = 64
    img = Image.new("RGBA", (size, size), (15, 23, 42, 255))
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle((4, 4, 60, 60), radius=14, fill=(15, 23, 42, 255), outline=color, width=4)
    draw.arc((14, 20, 50, 44), start=180, end=360, fill=(224, 242, 254, 255), width=3)
    draw.arc((14, 20, 50, 44), start=0, end=180, fill=(224, 242, 254, 255), width=3)
    draw.ellipse((24, 24, 40, 40), fill=color)
    draw.ellipse((29, 29, 35, 35), fill=(248, 250, 252, 255))
    return img


class EyeGuardClientApp:
    def __init__(self, start_minimized: bool = False) -> None:
        self.config = load_config()
        self.start_minimized = start_minimized

        self.root = tk.Tk()
        self.root.title(APP_NAME)
        self.root.geometry("560x620")
        self.root.minsize(500, 560)
        self.root.protocol("WM_DELETE_WINDOW", self.hide_to_tray)

        # Runtime state
        self.stop_event = threading.Event()
        self.reading_active = threading.Event()
        self.telemetry_queue: queue.Queue[dict[str, Any]] = queue.Queue(maxsize=200)
        self.ui_lock = threading.Lock()

        self.serial_status = "Disconnected"
        self.server_status = "Menunggu Data"
        self.last_distance: Optional[float] = None
        self.last_lux: Optional[float] = None
        self.last_safety_status = "Aman"
        self.violation_seconds = 0
        self.last_sync_text = "-"
        self.last_error_text = ""

        # Local screen alert overlay window
        self.alert_window: Optional[tk.Toplevel] = None
        self.alert_label_var = tk.StringVar(value="")

        # Tk Variables
        self.com_port_var = tk.StringVar(value=self.config.get("com_port", ""))
        self.pc_id_var = tk.StringVar(value=self.config.get("pc_id", "PC-01"))
        self.server_url_var = tk.StringVar(value=self.config.get("server_url", ""))
        self.api_key_var = tk.StringVar(value=self.config.get("api_key", ""))
        self.screen_alert_var = tk.BooleanVar(value=bool(self.config.get("enable_screen_alert", True)))
        self.show_api_key = False

        self.serial_status_var = tk.StringVar(value="Disconnected")
        self.server_status_var = tk.StringVar(value="Menunggu Data")
        self.telemetry_var = tk.StringVar(value="Jarak: -- cm  |  Cahaya: -- lux")
        self.safety_var = tk.StringVar(value="Status: Menunggu Sensor  |  Countdown: 0 / 5 dtk")
        self.toggle_btn_var = tk.StringVar(value="Mulai Pembacaan")

        self._build_ui()
        self.refresh_ports()

        # Worker threads
        self.serial_thread = threading.Thread(target=self._serial_worker, daemon=True)
        self.http_thread = threading.Thread(target=self._http_worker, daemon=True)
        self.serial_thread.start()
        self.http_thread.start()

        # Tray icon thread
        self.tray_icon: Optional[pystray.Icon] = None
        self.tray_thread = threading.Thread(target=self._run_tray, daemon=True)
        self.tray_thread.start()

        if self.config.get("auto_start_reading", True) and self.com_port_var.get().strip():
            self.start_reading()

        if self.start_minimized:
            self.root.after(100, self.hide_to_tray)

        self.root.after(250, self._poll_ui_state)

    def _build_ui(self) -> None:
        style = ttk.Style()
        try:
            style.theme_use("vista" if os.name == "nt" else "clam")
        except tk.TclError:
            pass

        main_frame = ttk.Frame(self.root, padding=18)
        main_frame.pack(fill=tk.BOTH, expand=True)

        header = ttk.Label(
            main_frame,
            text="Smart Eye-Strain Guard",
            font=("Segoe UI", 16, "bold"),
        )
        header.pack(anchor=tk.W)

        sub = ttk.Label(
            main_frame,
            text="Klien Desktop USB Serial & Sinkronisasi Dashboard Online",
            font=("Segoe UI", 9),
        )
        sub.pack(anchor=tk.W, pady=(2, 14))

        # Konfigurasi Koneksi
        cfg_frame = ttk.LabelFrame(main_frame, text="Pengaturan Perangkat & Server", padding=12)
        cfg_frame.pack(fill=tk.X, pady=(0, 12))
        cfg_frame.columnconfigure(1, weight=1)

        ttk.Label(cfg_frame, text="COM Port ESP32:").grid(row=0, column=0, sticky=tk.W, pady=6)
        port_row = ttk.Frame(cfg_frame)
        port_row.grid(row=0, column=1, sticky=tk.EW, pady=6, padx=(8, 0))
        port_row.columnconfigure(0, weight=1)
        self.port_combo = ttk.Combobox(port_row, textvariable=self.com_port_var, state="readonly")
        self.port_combo.grid(row=0, column=0, sticky=tk.EW)
        ttk.Button(port_row, text="Refresh", command=self.refresh_ports, width=10).grid(
            row=0, column=1, padx=(6, 0)
        )

        ttk.Label(cfg_frame, text="PC ID:").grid(row=1, column=0, sticky=tk.W, pady=6)
        ttk.Entry(cfg_frame, textvariable=self.pc_id_var).grid(
            row=1, column=1, sticky=tk.EW, pady=6, padx=(8, 0)
        )

        ttk.Label(cfg_frame, text="Server URL (HTTPS):").grid(row=2, column=0, sticky=tk.W, pady=6)
        ttk.Entry(cfg_frame, textvariable=self.server_url_var).grid(
            row=2, column=1, sticky=tk.EW, pady=6, padx=(8, 0)
        )

        ttk.Label(cfg_frame, text="API Key (X-API-Key):").grid(row=3, column=0, sticky=tk.W, pady=6)
        key_row = ttk.Frame(cfg_frame)
        key_row.grid(row=3, column=1, sticky=tk.EW, pady=6, padx=(8, 0))
        key_row.columnconfigure(0, weight=1)
        self.api_key_entry = ttk.Entry(key_row, textvariable=self.api_key_var, show="*")
        self.api_key_entry.grid(row=0, column=0, sticky=tk.EW)
        self.toggle_key_btn = ttk.Button(
            key_row, text="Lihat", command=self._toggle_api_key_visibility, width=8
        )
        self.toggle_key_btn.grid(row=0, column=1, padx=(6, 0))

        ttk.Checkbutton(
            cfg_frame,
            text="Aktifkan peringatan layar lokal jika pelanggaran >= 5 detik",
            variable=self.screen_alert_var,
        ).grid(row=4, column=0, columnspan=2, sticky=tk.W, pady=(8, 2))

        btn_row = ttk.Frame(cfg_frame)
        btn_row.grid(row=5, column=0, columnspan=2, sticky=tk.EW, pady=(10, 0))
        ttk.Button(btn_row, text="Simpan Pengaturan", command=self.on_save_clicked).pack(
            side=tk.LEFT
        )
        self.toggle_btn = ttk.Button(
            btn_row, textvariable=self.toggle_btn_var, command=self.toggle_reading
        )
        self.toggle_btn.pack(side=tk.LEFT, padx=(8, 0))
        ttk.Button(btn_row, text="Sembunyikan ke Tray", command=self.hide_to_tray).pack(
            side=tk.RIGHT
        )

        # Status Live
        status_frame = ttk.LabelFrame(main_frame, text="Status Pemantauan Live", padding=12)
        status_frame.pack(fill=tk.BOTH, expand=True)
        status_frame.columnconfigure(1, weight=1)

        ttk.Label(status_frame, text="Koneksi Serial ESP32:").grid(row=0, column=0, sticky=tk.W, pady=5)
        ttk.Label(status_frame, textvariable=self.serial_status_var, font=("Segoe UI", 9, "bold")).grid(
            row=0, column=1, sticky=tk.W, padx=(10, 0), pady=5
        )

        ttk.Label(status_frame, text="Koneksi Server Online:").grid(row=1, column=0, sticky=tk.W, pady=5)
        ttk.Label(status_frame, textvariable=self.server_status_var, font=("Segoe UI", 9, "bold")).grid(
            row=1, column=1, sticky=tk.W, padx=(10, 0), pady=5
        )

        ttk.Label(status_frame, text="Pembacaan Sensor:").grid(row=2, column=0, sticky=tk.W, pady=5)
        ttk.Label(status_frame, textvariable=self.telemetry_var, font=("Consolas", 10)).grid(
            row=2, column=1, sticky=tk.W, padx=(10, 0), pady=5
        )

        ttk.Label(status_frame, text="Evaluasi Ergonomis:").grid(row=3, column=0, sticky=tk.W, pady=5)
        ttk.Label(status_frame, textvariable=self.safety_var, font=("Segoe UI", 9, "bold")).grid(
            row=3, column=1, sticky=tk.W, padx=(10, 0), pady=5
        )

        ttk.Label(
            status_frame,
            text=f"File Konfigurasi: {get_config_path()}",
            font=("Segoe UI", 8),
        ).grid(row=4, column=0, columnspan=2, sticky=tk.W, pady=(16, 0))

    def _toggle_api_key_visibility(self) -> None:
        self.show_api_key = not self.show_api_key
        self.api_key_entry.configure(show="" if self.show_api_key else "*")
        self.toggle_key_btn.configure(text="Sembunyi" if self.show_api_key else "Lihat")

    def refresh_ports(self) -> None:
        ports = serial.tools.list_ports.comports()
        port_values = [f"{p.device} - {p.description}" for p in ports]
        self.port_combo["values"] = port_values
        current = self.com_port_var.get().strip()
        if current:
            matched = [v for v in port_values if v.startswith(current)]
            if matched:
                self.com_port_var.set(matched[0])
                return
        if port_values and not current:
            self.com_port_var.set(port_values[0])

    def _extract_port_device(self) -> str:
        raw = self.com_port_var.get().strip()
        return raw.split(" - ")[0].strip() if raw else ""

    def on_save_clicked(self) -> None:
        pc_id = self.pc_id_var.get().strip()
        server_url = self.server_url_var.get().strip()
        api_key = self.api_key_var.get().strip()
        com_port = self._extract_port_device()

        if not pc_id:
            messagebox.showerror(APP_NAME, "PC ID tidak boleh kosong.")
            return
        if not validate_server_url(server_url):
            messagebox.showerror(
                APP_NAME,
                "Server URL harus menggunakan HTTPS (kecuali localhost/127.0.0.1 untuk uji lokal).",
            )
            return

        self.config.update(
            {
                "com_port": com_port,
                "pc_id": pc_id,
                "server_url": server_url,
                "api_key": api_key,
                "auto_start_reading": self.reading_active.is_set(),
                "enable_screen_alert": self.screen_alert_var.get(),
            }
        )
        save_config(self.config)
        messagebox.showinfo(APP_NAME, "Pengaturan berhasil disimpan ke AppData.")

    def start_reading(self) -> None:
        if not self._extract_port_device():
            messagebox.showwarning(APP_NAME, "Pilih COM Port ESP32 terlebih dahulu.")
            return
        self.config["com_port"] = self._extract_port_device()
        self.config["pc_id"] = self.pc_id_var.get().strip() or "PC-01"
        self.config["server_url"] = self.server_url_var.get().strip()
        self.config["api_key"] = self.api_key_var.get().strip()
        self.config["auto_start_reading"] = True
        self.config["enable_screen_alert"] = self.screen_alert_var.get()
        save_config(self.config)
        self.reading_active.set()
        self.toggle_btn_var.set("Hentikan Pembacaan")

    def stop_reading(self) -> None:
        self.reading_active.clear()
        self.config["auto_start_reading"] = False
        save_config(self.config)
        with self.ui_lock:
            self.serial_status = "Stopped"
            self.violation_seconds = 0
        self.toggle_btn_var.set("Mulai Pembacaan")
        self._dismiss_screen_alert()

    def toggle_reading(self) -> None:
        if self.reading_active.is_set():
            self.stop_reading()
        else:
            self.start_reading()

    def _serial_worker(self) -> None:
        ser: Optional[serial.Serial] = None
        violation_start: Optional[float] = None
        last_enqueue = 0.0

        while not self.stop_event.is_set():
            if not self.reading_active.is_set():
                if ser and ser.is_open:
                    try:
                        ser.close()
                    except OSError:
                        pass
                    ser = None
                violation_start = None
                time.sleep(0.25)
                continue

            port_name = self._extract_port_device()
            if not port_name:
                with self.ui_lock:
                    self.serial_status = "Port Belum Dipilih"
                time.sleep(1.0)
                continue

            if ser is None or not ser.is_open:
                try:
                    ser = serial.Serial(port=port_name, baudrate=DEFAULT_BAUD_RATE, timeout=1.0)
                    with self.ui_lock:
                        self.serial_status = f"Connected ({port_name})"
                except (serial.SerialException, OSError):
                    with self.ui_lock:
                        self.serial_status = f"Disconnected (Auto-reconnect {port_name}...)"
                    ser = None
                    time.sleep(SERIAL_RECONNECT_DELAY_SEC)
                    continue

            try:
                raw_bytes = ser.readline()
                if not raw_bytes:
                    continue
                decoded = raw_bytes.decode("utf-8", errors="ignore")
                parsed = parse_esp32_line(decoded)
                if not parsed:
                    continue

                now_mono = time.monotonic()
                status = parsed["status"]
                if status in ("Peringatan", "Bahaya"):
                    if violation_start is None:
                        violation_start = now_mono
                    violation_sec = int(now_mono - violation_start)
                else:
                    violation_start = None
                    violation_sec = 0

                with self.ui_lock:
                    self.serial_status = f"Connected ({port_name})"
                    self.last_distance = parsed["distance_cm"]
                    self.last_lux = parsed["lux"]
                    self.last_safety_status = status
                    self.violation_seconds = violation_sec

                if now_mono - last_enqueue >= SEND_INTERVAL_SEC:
                    last_enqueue = now_mono
                    payload = {
                        "pc_id": self.pc_id_var.get().strip() or "PC-01",
                        "distance_cm": parsed["distance_cm"],
                        "lux": parsed["lux"],
                        "status": status,
                        "violation_seconds": violation_sec,
                        "timestamp": datetime.now(timezone.utc).isoformat(),
                    }
                    try:
                        self.telemetry_queue.put_nowait(payload)
                    except queue.Full:
                        try:
                            self.telemetry_queue.get_nowait()
                            self.telemetry_queue.put_nowait(payload)
                        except queue.Empty:
                            pass

            except (serial.SerialException, OSError):
                with self.ui_lock:
                    self.serial_status = f"Disconnected (Kabel Terputus - Reconnecting...)"
                try:
                    ser.close()
                except OSError:
                    pass
                ser = None
                time.sleep(SERIAL_RECONNECT_DELAY_SEC)

        if ser and ser.is_open:
            try:
                ser.close()
            except OSError:
                pass

    def _http_worker(self) -> None:
        session = requests.Session()
        while not self.stop_event.is_set():
            try:
                payload = self.telemetry_queue.get(timeout=0.5)
            except queue.Empty:
                continue

            server_url = self.server_url_var.get().strip()
            api_key = self.api_key_var.get().strip()

            if not validate_server_url(server_url):
                with self.ui_lock:
                    self.server_status = "Offline (URL harus HTTPS)"
                continue

            if not api_key:
                with self.ui_lock:
                    self.server_status = "Offline (API Key Kosong)"
                continue

            try:
                resp = session.post(
                    server_url,
                    json=payload,
                    headers={
                        "Content-Type": "application/json",
                        "X-API-Key": api_key,
                    },
                    timeout=HTTP_TIMEOUT_SEC,
                    verify=True,
                )
                if 200 <= resp.status_code < 300:
                    now_str = datetime.now().strftime("%H:%M:%S")
                    with self.ui_lock:
                        self.server_status = f"Online (Sinkron {now_str})"
                elif resp.status_code == 401:
                    with self.ui_lock:
                        self.server_status = "Offline (401 API Key Ditolak)"
                else:
                    with self.ui_lock:
                        self.server_status = f"Offline (HTTP {resp.status_code})"
            except requests.RequestException:
                with self.ui_lock:
                    self.server_status = "Offline (Koneksi Wi-Fi/Server Terputus)"

    def _show_or_update_screen_alert(self, distance: float, lux: float, sec: int) -> None:
        if not self.screen_alert_var.get():
            self._dismiss_screen_alert()
            return

        msg = (
            f"PERINGATAN KESEHATAN MATA ({sec} dtk)\n\n"
            f"Jarak mata: {distance:.1f} cm  |  Cahaya: {lux:.0f} lux\n"
            "Mundurkan posisi duduk (>= 50 cm) atau tambah pencahayaan ruangan."
        )
        self.alert_label_var.set(msg)

        if self.alert_window is None or not self.alert_window.winfo_exists():
            win = tk.Toplevel(self.root)
            win.title("Peringatan Ergonomis")
            win.attributes("-topmost", True)
            win.configure(bg="#991B1B")
            win.geometry("460x170+40+40")
            win.resizable(False, False)

            lbl = tk.Label(
                win,
                textvariable=self.alert_label_var,
                bg="#991B1B",
                fg="#FFFFFF",
                font=("Segoe UI", 11, "bold"),
                justify=tk.CENTER,
                padx=16,
                pady=16,
            )
            lbl.pack(fill=tk.BOTH, expand=True)
            self.alert_window = win

    def _dismiss_screen_alert(self) -> None:
        if self.alert_window is not None and self.alert_window.winfo_exists():
            self.alert_window.destroy()
        self.alert_window = None

    def _poll_ui_state(self) -> None:
        if self.stop_event.is_set():
            return

        with self.ui_lock:
            serial_st = self.serial_status
            server_st = self.server_status
            dist = self.last_distance
            lux = self.last_lux
            safety = self.last_safety_status
            v_sec = self.violation_seconds

        self.serial_status_var.set(serial_st)
        self.server_status_var.set(server_st)

        if dist is not None and lux is not None:
            self.telemetry_var.set(f"Jarak: {dist:.1f} cm  |  Cahaya: {lux:.0f} lux")
            self.safety_var.set(
                f"Status: {safety}  |  Countdown: {min(v_sec, VIOLATION_THRESHOLD_SEC)} / {VIOLATION_THRESHOLD_SEC} dtk (Total: {v_sec} dtk)"
            )
            if v_sec >= VIOLATION_THRESHOLD_SEC and safety != "Aman":
                self._show_or_update_screen_alert(dist, lux, v_sec)
            else:
                self._dismiss_screen_alert()
        else:
            self.telemetry_var.set("Jarak: -- cm  |  Cahaya: -- lux")
            self.safety_var.set("Status: Menunggu Data  |  Countdown: 0 / 5 dtk")

        self.root.after(250, self._poll_ui_state)

    def _run_tray(self) -> None:
        menu = pystray.Menu(
            pystray.MenuItem("Buka Dashboard Status", self._tray_open_window, default=True),
            pystray.MenuItem("Mulai/Hentikan Pembacaan", self._tray_toggle_reading),
            pystray.Menu.SEPARATOR,
            pystray.MenuItem("Keluar", self._tray_quit),
        )
        self.tray_icon = pystray.Icon(
            "SmartEyeStrainGuard",
            create_tray_image(),
            APP_NAME,
            menu=menu,
        )
        self.tray_icon.run()

    def _tray_open_window(self, _icon: pystray.Icon, _item: pystray.MenuItem) -> None:
        self.root.after(0, self.show_window)

    def _tray_toggle_reading(self, _icon: pystray.Icon, _item: pystray.MenuItem) -> None:
        self.root.after(0, self.toggle_reading)

    def _tray_quit(self, _icon: pystray.Icon, _item: pystray.MenuItem) -> None:
        self.root.after(0, self.quit_app)

    def show_window(self) -> None:
        self.root.deiconify()
        self.root.lift()
        self.root.focus_force()

    def hide_to_tray(self) -> None:
        self.root.withdraw()

    def quit_app(self) -> None:
        self.stop_event.set()
        self.reading_active.clear()
        self._dismiss_screen_alert()
        if self.tray_icon is not None:
            try:
                self.tray_icon.stop()
            except Exception:
                pass
        self.root.destroy()

    def run(self) -> None:
        self.root.mainloop()


if __name__ == "__main__":
    minimized_flag = "--minimized" in sys.argv
    app = EyeGuardClientApp(start_minimized=minimized_flag)
    app.run()
