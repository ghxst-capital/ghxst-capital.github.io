"""Install the loopback-only Mac connection for the hosted tracker."""
import argparse
import os
import plistlib
import shutil
import subprocess
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--gh-config", type=Path, help="Directory for the authenticated GitHub CLI profile.")
args = parser.parse_args()
home = Path.home()
root = Path(__file__).resolve().parents[1]
install = home / "Library/Application Support/Ghxst Capital"
logs = home / "Library/Logs/Ghxst Capital"
agents = home / "Library/LaunchAgents"
for directory in (install / "scripts", logs, agents):
    directory.mkdir(parents=True, exist_ok=True)
node, gh = shutil.which("node"), shutil.which("gh")
if not node or not gh:
    raise SystemExit("Install Node.js and GitHub CLI first.")
env = {"GHXST_GH": gh}
if args.gh_config:
    env["GH_CONFIG_DIR"] = str(args.gh_config.resolve())
owner = subprocess.check_output([gh,"api","user","--jq",".login"],env={**os.environ,**env},text=True).strip()
expected = subprocess.check_output([node, "--input-type=module", "-e", "import { OWNER } from './site/config.mjs'; process.stdout.write(OWNER)"], cwd=root, text=True)
if owner != expected:
    raise SystemExit("The GitHub login and the tracker owner must match.")
shutil.copytree(root / "site", install / "site", dirs_exist_ok=True)
shutil.copy2(root / "scripts/mac-connection.mjs", install / "scripts/mac-connection.mjs")
shutil.copy2(root / "scripts/paired-window.mjs", install / "scripts/paired-window.mjs")
label = "com.ghxst.portfolio-connection"
plist = agents / (label+".plist")
plist.write_bytes(plistlib.dumps({"Label":label,"ProgramArguments":[node,str(install/"scripts/mac-connection.mjs")],"RunAtLoad":True,"KeepAlive":True,"ThrottleInterval":10,"EnvironmentVariables":env,"StandardOutPath":str(logs/"connection.log"),"StandardErrorPath":str(logs/"connection-error.log")}))
domain = f"gui/{os.getuid()}"
probe=subprocess.run(["launchctl","print",domain+"/"+label],capture_output=True)
if probe.returncode==0:
    subprocess.run(["launchctl","bootout",domain+"/"+label],check=True)
subprocess.run(["launchctl","bootstrap",domain,str(plist)],check=True)
print("Mac connection installed. Open http://127.0.0.1:47361/open")
