#!/usr/bin/env bash
set -euo pipefail
app_path="$1"
output_dir="$2"
mkdir -p "$output_dir"
bundle_id=$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$app_path/Info.plist")
devices_file=$(mktemp)
# Every simulator/XCTest subprocess has a deadline, including startup itself.
run_bounded() {
  python3 - "$@" <<'PYBOUND'
import os,signal,subprocess,sys
seconds=float(sys.argv[1])
process=subprocess.Popen(sys.argv[2:],start_new_session=True)
try: raise SystemExit(process.wait(timeout=seconds))
except subprocess.TimeoutExpired:
    os.killpg(process.pid,signal.SIGTERM)
    try: process.wait(timeout=5)
    except subprocess.TimeoutExpired: os.killpg(process.pid,signal.SIGKILL)
    print('Native review subprocess exceeded its deadline',file=sys.stderr)
    raise SystemExit(124)
PYBOUND
}
orientation_project=$(ruby apps/mobile/ios/generate_snapshot_runner.rb "$output_dir/orientation-runner")
read -r -a review_destinations <<< "${MAP_SNAPSHOT_DESTINATIONS:-map briefing country event transport transport-map markets}"
capture_failure() {
  python3 - "$device_id" "$output_dir/$prefix$suffix" <<'PY'
import subprocess,sys
device,prefix=sys.argv[1:]
commands=[['xcrun','simctl','io',device,'screenshot',prefix+'-failure.png'],
          ['xcrun','simctl','spawn',device,'log','show','--style','compact','--last','2m','--predicate','process == "Claritas"']]
with open(prefix+'-failure.log','w') as output:
    for command in commands:
        try: subprocess.run(command,stdout=output,stderr=subprocess.STDOUT,timeout=20,check=False)
        except Exception as error: output.write(str(error)+'\n')
PY
}
xcrun simctl list devices available --json > "$devices_file"
while IFS=' ' read -r kind device_id; do
  xcrun simctl boot "$device_id" || true
  run_bounded 300 xcrun simctl bootstatus "$device_id" -b
  xcrun simctl status_bar "$device_id" override --time '9:41' --batteryState charged --batteryLevel 100
  xcrun simctl install "$device_id" "$app_path"
  container_path=$(xcrun simctl get_app_container "$device_id" "$bundle_id" data)
  mkdir -p "$container_path/Documents"
  cp apps/mobile/ios/Tests/Fixtures/MapOverview.json "$container_path/Documents/MapOverview.json"
  cp apps/mobile/ios/Tests/Fixtures/DailyBriefing.json "$container_path/Documents/DailyBriefing.json"
  cp apps/mobile/ios/Tests/Fixtures/WorldContext.json "$container_path/Documents/WorldContext.json"
  last_orientation=""
  for destination in "${review_destinations[@]}"; do
    for appearance in dark light; do
      rm -f "$container_path/Documents/map-review-ready" "$container_path/Documents/map-review-error"
      launch_args=(-qa-map-snapshot)
      suffix=""
      prefix="$kind"
      if [[ "$destination" == briefing ]]; then launch_args+=(-qa-briefing-snapshot); prefix="$kind-briefing"; fi
      if [[ "$destination" == country ]]; then launch_args+=(-qa-country-snapshot); prefix="$kind-country"; fi
      if [[ "$destination" == event ]]; then launch_args+=(-qa-event-snapshot); prefix="$kind-event"; fi
      if [[ "$destination" == transport ]]; then launch_args+=(-qa-transport-snapshot); prefix="$kind-transport"; fi
      if [[ "$destination" == transport-map ]]; then launch_args+=(-qa-transport-snapshot -qa-map-focus); prefix="$kind-transport-map"; fi
      if [[ "$destination" == markets ]]; then launch_args+=(-qa-markets-snapshot); prefix="$kind-markets"; fi
      if [[ "$kind" == ipad && ( "$destination" == country || "$destination" == event ) ]]; then launch_args+=(-qa-landscape); fi
      if [[ "$appearance" == light ]]; then launch_args+=(-qa-map-light); suffix="-light"; fi
      orientation=Portrait
      if [[ "$kind" == ipad && ( "$destination" == country || "$destination" == event ) ]]; then orientation=Landscape; fi
      if [[ "$orientation" != "$last_orientation" ]]; then
        if ! run_bounded 300 xcodebuild test -project "$orientation_project" -scheme MapOrientationTests \
          -destination "platform=iOS Simulator,id=$device_id" -destination-timeout 120 \
          -derivedDataPath "$output_dir/orientation-derived" -parallel-testing-enabled NO \
          -test-timeouts-enabled YES -default-test-execution-time-allowance 180 \
          -only-testing:"MapOrientationTests/MapOrientationTests/test$orientation" CODE_SIGNING_ALLOWED=NO \
          > "$output_dir/$kind-$orientation.log" 2>&1; then
          capture_failure; exit 1
        fi
        last_orientation="$orientation"
      fi
      rm -f "$container_path/Documents/map-review-ready" "$container_path/Documents/map-review-error"
      run_bounded 90 xcrun simctl launch "$device_id" "$bundle_id" "${launch_args[@]}"
      ready=false
      # Cold hosted simulators can spend tens of seconds starting the scene.
      # This bounded bootstrap wait does not change production read budgets.
      for _attempt in $(seq 1 90); do
        if [[ -f "$container_path/Documents/map-review-error" ]]; then cat "$container_path/Documents/map-review-error"; capture_failure; exit 1; fi
        if [[ -f "$container_path/Documents/map-review-ready" ]]; then ready=true; break; fi
        sleep 1
      done
      [[ "$ready" == true ]] || { echo "Native $kind $destination $appearance review was not ready within 90 seconds"; capture_failure; exit 1; }
      sleep 3
      run_bounded 30 xcrun simctl io "$device_id" screenshot "$output_dir/$prefix$suffix.png"
      python3 - "$output_dir/$prefix$suffix.png" "$kind" "$destination" <<'PYDIM'
import struct,sys
path,kind,destination=sys.argv[1:]
with open(path,'rb') as image:
    header=image.read(24)
width,height=struct.unpack('>II',header[16:24])
landscape=kind=='ipad' and destination in ('country','event')
if (width>height)!=landscape:
    raise SystemExit(f'Wrong snapshot orientation: {path} is {width}x{height}')
print(f'Verified native viewport: {path} {width}x{height}')
PYDIM
      run_bounded 30 xcrun simctl terminate "$device_id" "$bundle_id"
    done
  done
  xcrun simctl shutdown "$device_id"
done < <(python3 - "$devices_file" <<'PY'
import json,sys
inventory=json.load(open(sys.argv[1]))['devices']
for kind,prefix in [('iphone','iPhone'),('ipad','iPad')]:
    candidates=[d for runtime,devices in sorted(inventory.items(),reverse=True) if '.iOS-' in runtime for d in devices if d['name'].startswith(prefix)]
    if not candidates: raise SystemExit('Missing '+kind+' simulator')
    print(kind,candidates[0]['udid'])
PY
)
[[ -f "$output_dir/iphone.png" && -f "$output_dir/ipad.png" && -f "$output_dir/iphone-light.png" && -f "$output_dir/ipad-light.png" ]]
[[ -f "$output_dir/iphone-briefing.png" && -f "$output_dir/ipad-briefing.png" && -f "$output_dir/iphone-briefing-light.png" && -f "$output_dir/ipad-briefing-light.png" ]]
[[ -f "$output_dir/iphone-country.png" && -f "$output_dir/ipad-country.png" && -f "$output_dir/iphone-country-light.png" && -f "$output_dir/ipad-country-light.png" ]]
[[ -f "$output_dir/iphone-event.png" && -f "$output_dir/ipad-event.png" && -f "$output_dir/iphone-event-light.png" && -f "$output_dir/ipad-event-light.png" ]]
[[ -f "$output_dir/iphone-transport.png" && -f "$output_dir/ipad-transport.png" && -f "$output_dir/iphone-transport-light.png" && -f "$output_dir/ipad-transport-light.png" ]]
[[ -f "$output_dir/iphone-markets.png" && -f "$output_dir/ipad-markets.png" && -f "$output_dir/iphone-markets-light.png" && -f "$output_dir/ipad-markets-light.png" ]]
[[ -f "$output_dir/iphone-transport-map.png" && -f "$output_dir/ipad-transport-map.png" && -f "$output_dir/iphone-transport-map-light.png" && -f "$output_dir/ipad-transport-map-light.png" ]]
rm -f "$devices_file"
