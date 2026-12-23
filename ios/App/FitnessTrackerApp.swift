import SwiftUI
import UserNotifications

/// The screens are the web app (index.html and js/ in this repository), shown in a web view.
/// What a browser can't do is done here: recording with the phone locked, steps, Apple Health, a heart rate strap.
@main
struct FitnessTrackerApp: App {
    @UIApplicationDelegateAdaptor(Launch.self) private var launch
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            WebScreen()
                .ignoresSafeArea()
                .background(Color("Background").ignoresSafeArea())
        }
        .onChange(of: phase) { _, now in
            guard now == .active else { return }
            Bridge.shared.cameToFront()
        }
    }
}

/// iOS also starts the app in the background, without a window, when the phone has moved. That has to end up here too.
final class Launch: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        #if DEBUG
        Rehearsal.prepare()
        #endif
        try? FileManager.default.removeItem(at: Store.sharing)   // left over when the app was closed over the share sheet
        Recorder.shared.recover()
        AutoRecorder.shared.start()
        Strap.shared.start()
        return true
    }

    /// a walk that was recorded by itself is also announced while the app is open
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions { [.banner] }
}
