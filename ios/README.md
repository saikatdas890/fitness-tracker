# The iPhone app

The same screens as the web app, inside an app that can do what a browser can't:

- **Records with the phone locked**, in a pocket or an armband, and speaks your time and pace over your music
- **Goes on in buildings and tunnels**, where the phone's step counter gives the distance
- **Records by itself**, if you turn it on: walks and runs from 10 minutes, even when you forget to start them
- **Shows the run on the lock screen** and in the Dynamic Island
- **Heart rate** from any Bluetooth strap or band, or from a fingertip on the camera
- **Apple Health**, if you turn it on: brings in runs, walks, steps and heart rate from an Apple Watch and other apps, and saves what you record here

It needs iOS 17.5 or later.

## Put it on your iPhone

You need a Mac with Xcode, and an Apple Account. A free one is enough.

1. Install **Xcode** from the Mac App Store and open it once.
2. Download this repository (**Code > Download ZIP**) and open `ios/FitnessTracker.xcodeproj`.
3. In Xcode, open **Settings > Apple Accounts** and add your account.
4. Click **FitnessTracker** at the top of the left column, then **Signing & Capabilities**. Choose your name as the **Team** for the target **FitnessTracker**, and again for **FitnessLive**.
5. Connect the iPhone with a cable. Choose it at the top of the window and press the play button.
6. The first time, the iPhone asks for two things:
   - Turn on **Settings > Privacy & Security > Developer Mode**, and restart.
   - Allow your account under **Settings > General > VPN & Device Management**.

With a free account the app stops opening after 7 days. Connect the iPhone and press play again: what you recorded stays. A paid developer account (99 US dollars a year) makes that a year.

If Xcode says the bundle identifier is taken, change `com.saikatdas890.fitnesstracker` to a name of your own in both targets, and keep `.live` at the end of the second one.

## How recording by itself works

iOS wakes the app when the phone has left the place where it last rested, by about 120 m. The phone's motion chip then says whether you are on foot, and since when. If you are, the recording starts there and then, and the first stretch is filled in as a straight line. It ends after five minutes without moving, or when you get into a car. Shorter ones are thrown away.

This needs your location set to **Always**. Without that, the app still finds walks and runs of the last days when you open it, from the phone's step counter, but without a route.

Swiping the app away in the app switcher tells iOS not to wake it, until you open it again.

## How it is built

The app has no screens of its own. `Store.web` is a copy of the web app, made by the build phase **Copy the web app**, and `WebScreen.swift` shows it. Recording runs in Swift, so it goes on while iOS puts the web view to sleep, and it measures with the same `js/track.js` as the website, which `Engine.swift` runs without a page.

| File | Purpose |
| --- | --- |
| `App/WebScreen.swift` | The web view, and serving the web app's files to it |
| `App/Bridge.swift` | What the screens ask for, and what they are told. The other side is `js/phone.js` |
| `App/Recorder.swift` | Position, steps, height, pauses, and going on after the app was closed |
| `App/StepCounter.swift` | The phone's step counter, for indoor runs, for places without a good position and for the cadence |
| `App/Vault.swift` | Keys for Gemini or Claude, in the Keychain of this iPhone |
| `App/AutoRecorder.swift` | Recording by itself, and looking back at the step counter |
| `App/Engine.swift` | Runs `js/track.js` |
| `App/Health.swift`, `App/Strap.swift`, `App/Voice.swift` | Apple Health, Bluetooth heart rate, speaking |
| `App/LiveCard.swift`, `Live/`, `Shared/` | The card on the lock screen |
| `App/Store.swift` | Finished recordings until the screens have taken them, the one in progress, and a daily backup in the Files app |
| `Tests/`, `UITests/` | Tests. The second records a run in the simulator |

**Actions > iPhone app > Run workflow** builds it on GitHub and records a run in the simulator. The pictures it takes are attached to the run.
