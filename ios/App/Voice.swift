import AVFoundation

/// Says how a run is going. Music gets quieter for a moment and doesn't stop.
final class Voice: NSObject, AVSpeechSynthesizerDelegate {
    private let mouth = AVSpeechSynthesizer()
    override init() { super.init(); mouth.delegate = self }

    func say(_ words: [String]) {
        guard !words.isEmpty else { return }
        let sound = AVAudioSession.sharedInstance()
        do {
            try sound.setCategory(.playback, mode: .voicePrompt, options: [.duckOthers, .interruptSpokenAudioAndMixWithOthers])
            try sound.setActive(true)
        } catch { note("voice: \(error)") }
        for text in words {
            let line = AVSpeechUtterance(string: text)
            line.voice = AVSpeechSynthesisVoice(language: Locale.preferredLanguages.first { $0.hasPrefix("en") } ?? "en-IN") ?? AVSpeechSynthesisVoice(language: "en-GB")
            mouth.speak(line)
        }
    }
    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        guard !synthesizer.isSpeaking else { return }
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}
