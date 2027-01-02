"""Runs on the CI machine, against RouteWise in the 2 GB virtual machine (vm.sh). Made-up orders only. Prints the result as Markdown."""
import json
import os
import statistics
import subprocess
import sys
import threading
import time
from pathlib import Path

import requests
import urllib3

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from test_orders import workbook  # noqa: E402

SITE = "https://localhost"
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
urllib3.disable_warnings()   # the test address has a test certificate


def vm(command: str) -> str:
    return subprocess.run(["ssh", "-F", os.environ["SSH_CONFIG"], "vm", command], check=True, capture_output=True, text=True).stdout.strip()


def uptime() -> float:
    return float(vm("cut -d' ' -f1 /proc/uptime"))


class Client:
    def __init__(self, username: str, password: str):
        self.http = requests.Session()
        self.http.verify = False
        self.http.headers["Origin"] = SITE
        self("POST", "/api/auth/login", json={"username": username, "password": password})
        self.http.headers["X-CSRF-Token"] = self("GET", "/api/auth/session")["csrf_token"]

    def __call__(self, method: str, path: str, **kw):
        r = self.http.request(method, SITE + path, timeout=60, **kw)
        if r.status_code >= 400:
            raise RuntimeError(f"{method} {path}: {r.status_code} {r.text[:300]}")
        return r.json()


admin = Client("admin", sys.argv[1])


def new_round(prefix: str, orders: int, riders: int) -> tuple[str, list[Client]]:
    preview = admin("POST", "/api/admin/imports", files={"file": ("orders.xlsx", workbook(orders), XLSX)})
    rid = admin("POST", f"/api/admin/imports/{preview['id']}/commit")["round_id"]
    clients = []
    for k in range(riders):
        name, password = f"{prefix}{k + 1}", os.urandom(12).hex()
        vehicle = ("scooter", "bike")[k % 2]
        rider = admin("POST", "/api/admin/riders", json={"username": name, "display_name": name, "default_vehicle": vehicle, "place": "A", "password": password})
        c = Client(name, password)
        c("PUT", "/api/rider/availability", json={"online": True})
        admin("PUT", f"/api/admin/rounds/{rid}/riders/{rider['id']}",
              json={"vehicle": vehicle, "capacity": orders // riders + 2, "start": ("office", "warehouse")[k // 2 % 2]})
        c("PUT", f"/api/rider/rounds/{rid}/destination", json={"kind": ("last_stop", "office", "warehouse")[k % 3]})
        c("POST", f"/api/rider/rounds/{rid}/confirm", json={"config_version": c("GET", f"/api/rider/rounds/{rid}")["config_version"]})
        clients.append(c)
    return rid, clients


phases: list[tuple[str, float, float]] = []


def plan(rid: str, label: str, mode: str) -> dict:
    admin("PUT", f"/api/admin/rounds/{rid}/mode", json={"mode": mode})
    begin, t0 = uptime(), time.monotonic()
    run = admin("POST", f"/api/admin/rounds/{rid}/optimize")
    while run["state"] in ("queued", "running"):
        time.sleep(0.25)
        run = admin("GET", f"/api/admin/planning-runs/{run['id']}")
    seconds = time.monotonic() - t0
    if run["state"] != "succeeded":
        raise RuntimeError(f"{label}: {run['state']} {run.get('error')}")
    phases.append((label, begin, uptime()))
    timings = run["timings"]
    print(f"{label}: {seconds:.1f} s, {timings}", file=sys.stderr)
    return {"label": label, "seconds": seconds, "map": timings["matrix_s"], "solver": timings["solve_s"]}


class Traffic:
    """A round on the road while the office plans another one: two riders change statuses, the office watches Live."""

    def __init__(self, live_rid: str, planning_rid: str, riders: list[Client]):
        self.live_rid, self.planning_rid, self.riders = live_rid, planning_rid, riders
        self.times: dict[str, list[float]] = {"Rider changes a status": [], "Live": [], "Rider opens the route": []}
        self.stop, self.errors = threading.Event(), []

    def timed(self, what: str, call):
        t0 = time.monotonic()
        out = call()
        self.times[what].append(time.monotonic() - t0)
        return out

    def rider(self, c: Client):
        order = c("GET", f"/api/rider/rounds/{self.live_rid}/deliveries")["sequence"][0]["orders"][0]
        while not self.stop.wait(0.5):
            status = "Postponed" if order["status"] == "Pending" else "Pending"
            order = self.timed("Rider changes a status", lambda: c("POST", f"/api/rider/orders/{order['id']}/status",
                               json={"status": status, "expected_version": order["version"]}))["order"]
            self.timed("Rider opens the route", lambda: c("GET", f"/api/rider/rounds/{self.live_rid}/deliveries"))

    def office(self):
        c = Client("admin", sys.argv[1])
        while not self.stop.wait(0.25):
            for rid in (self.live_rid, self.planning_rid):
                self.timed("Live", lambda: c("GET", f"/api/admin/rounds/{rid}/live"))

    def guarded(self, work, *args):
        try:
            work(*args)
        except Exception as exc:
            self.errors.append(repr(exc))

    def __enter__(self):
        self.threads = [threading.Thread(target=self.guarded, args=(self.rider, c)) for c in self.riders]
        self.threads.append(threading.Thread(target=self.guarded, args=(self.office,)))
        for t in self.threads:
            t.start()
        return self

    def __exit__(self, *_):
        self.stop.set()
        for t in self.threads:
            t.join()
        if self.errors:
            raise RuntimeError(f"requests failed during the measurement: {self.errors}")


def main() -> int:
    for kind, lat, lng in (("office", 28.695077, 77.214746), ("warehouse", 28.707497, 77.177752)):
        admin("PUT", f"/api/admin/depots/{kind}", json={"version": None, "label": kind.title(), "lat": lat, "lng": lng})
    time.sleep(5)
    begin = uptime()
    time.sleep(10)
    phases.append(("Idle, just installed", begin, uptime()))

    small, small_riders = new_round("small", 20, 2)
    runs = [plan(small, "20 orders, 2 riders, Equal", "equal"), plan(small, "20 orders, 2 riders, Smart", "smart")]
    admin("POST", f"/api/admin/rounds/{small}/issue", json={"plan_version": admin("GET", f"/api/admin/rounds/{small}/plan")["version"]})

    big, _ = new_round("big", 80, 8)
    with Traffic(small, big, small_riders) as calm:
        time.sleep(15)
    with Traffic(small, big, small_riders) as busy:
        for k in range(3):
            runs.append(plan(big, f"80 orders, 8 riders, Equal, run {k + 1}", "equal"))
        runs.append(plan(big, "80 orders, 8 riders, Smart", "smart"))
    begin = uptime()
    time.sleep(10)
    phases.append(("Idle, after all plans", begin, uptime()))

    disk = int(vm("df -m --output=used / | tail -1")) - int(vm("cat /root/disk_before"))
    begin = uptime()
    vm("cd /opt/routewise/deploy && docker compose build --no-cache app >/dev/null 2>&1")
    phases.append(("Update: building while the site runs", begin, uptime()))
    phases.insert(0, ("Installation", float(vm("cat /root/install_start")), float(vm("cat /root/install_end"))))

    samples = [[float(x) for x in line.split("\t")] for line in vm("cat /root/samples.tsv").splitlines() if line.count("\t") == 4]
    print("| | Seconds | Peak memory in use, whole server | Peak swap | CPU, average |\n|---|---|---|---|---|")
    for label, begin, end in phases:
        part = [s for s in samples if begin - 0.6 <= s[0] <= end + 0.6]
        busy_ticks, all_ticks = part[-1][3] - part[0][3], part[-1][4] - part[0][4]
        print(f"| {label} | {end - begin:.0f} | {max(s[1] for s in part):.0f} MB | {max(s[2] for s in part):.0f} MB | {100 * busy_ticks / all_ticks:.0f}% |")

    print("\n| Planning | From the tap to the plan | Road distances | Solver |\n|---|---|---|---|")
    for r in runs:
        print(f"| {r['label']} | **{r['seconds']:.1f} s** | {r['map']:.1f} s | {r['solver']:.1f} s |")

    print("\n| Answer time | Nothing else running: median / slowest | During planning: median / 95% / slowest | Requests during planning |\n|---|---|---|---|")
    for what, slow in busy.times.items():
        free = calm.times[what]
        print(f"| {what} | {statistics.median(free) * 1000:.0f} / {max(free) * 1000:.0f} ms | {statistics.median(slow) * 1000:.0f} / "
              f"{statistics.quantiles(slow, n=20)[18] * 1000:.0f} / {max(slow) * 1000:.0f} ms | {len(slow)} |")

    states = json.loads(vm("docker inspect $(docker ps -aq --filter label=com.docker.compose.oneoff=False)"))
    print("\n| Container | Highest memory, file cache included | Restarts | Killed for memory |\n|---|---|---|---|")
    for c in sorted(states, key=lambda c: c["Name"]):
        peak = int(vm(f"cat /sys/fs/cgroup/system.slice/docker-{c['Id']}.scope/memory.peak")) / 2**20
        print(f"| {c['Name'].strip('/')} | {peak:.0f} MB | {c['RestartCount']} | {'yes' if c['State']['OOMKilled'] else 'no'} |")
    oom = int(vm("sed -n 's/^oom_kill //p' /proc/vmstat"))
    after = vm("free -m | awk '/^Mem/{print $2}'")
    print(f"\n- Processes killed for lack of memory since the start: **{oom}**")
    print(f"- Memory the system sees: {after} MB. CPU: {vm('nproc')} × {vm('sed -n s/^model.name.*:.//p /proc/cpuinfo | head -1')}")
    print(f"- Disk used by RouteWise after the installation, build cache included: {disk / 1024:.1f} GB")
    print("```\n" + vm("docker system df") + "\n" + vm("docker images --format '{{.Repository}}:{{.Tag}} {{.Size}}'") + "\n```")
    return 1 if oom else 0


if __name__ == "__main__":
    sys.exit(main())
