#!/bin/sh
# Runs the tests of the iPhone app in the simulator, with a position that moves at running speed. Pictures and words of every step end up in out/.
# Build first: xcodebuild build-for-testing ... -derivedDataPath build   (see .github/workflows/iphone.yml)
ID=com.saikatdas890.fitnesstracker
PHONE=$(xcrun simctl list devices available -j | python3 -c "import json,sys; print([d['udid'] for r,l in json.load(sys.stdin)['devices'].items() if 'iOS' in r for d in l if d['name']=='iPhone 17 Pro'][-1])")
xcrun simctl boot "$PHONE" 2>/dev/null; xcrun simctl bootstatus "$PHONE" -b >/dev/null
xcrun simctl status_bar "$PHONE" override --time 9:41 --batteryState charged --batteryLevel 100 --cellularBars 4
xcrun simctl install "$PHONE" build/Build/Products/Debug-iphonesimulator/FitnessTracker.app
xcrun simctl privacy "$PHONE" grant location "$ID"; xcrun simctl privacy "$PHONE" grant camera "$ID"; xcrun simctl privacy "$PHONE" grant motion "$ID"
# round Cubbon Park in Bengaluru, at 3 m/s
xcrun simctl location "$PHONE" start --speed=3 --interval=1 12.9721,77.5919 12.9745,77.5903 12.9779,77.5908 12.9803,77.5932 12.9790,77.5966 12.9757,77.5975 12.9728,77.5958 12.9721,77.5919 12.9745,77.5903 12.9779,77.5908 12.9803,77.5932 12.9790,77.5966
xcodebuild test-without-building -project ios/FitnessTracker.xcodeproj -scheme FitnessTracker -destination "id=$PHONE" -derivedDataPath build -resultBundlePath build/result.xcresult "$@" 2>&1 | grep -E "Test Case|error:|failed|passed|Executed" ; mkdir -p out
xcrun xcresulttool export attachments --path build/result.xcresult --output-path out/raw >/dev/null 2>&1
python3 - <<'P'
import json, os, shutil
for test in json.load(open('out/raw/manifest.json')):
    for a in test['attachments']:
        name = a.get('suggestedHumanReadableName', a['exportedFileName'])
        if not name[:2].isdigit() and not name.startswith('missing'): continue   # Xcode's own recordings
        shutil.copy('out/raw/' + a['exportedFileName'], 'out/' + name.split('_')[0] + os.path.splitext(a['exportedFileName'])[1])
P
rm -rf out/raw; cp "$(xcrun simctl get_app_container "$PHONE" "$ID" data)/Documents/log.txt" out/log.txt 2>/dev/null; ls out
