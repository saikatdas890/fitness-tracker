import ActivityKit
import SwiftUI
import WidgetKit

@main
struct RunLive: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: RunCard.self) { context in
            Card(kind: context.attributes.kind, now: context.state)
                .activityBackgroundTint(Color.black.opacity(0.72))
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            let now = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) { Number(now.far, now.unit).padding(.leading, 4) }
                DynamicIslandExpandedRegion(.trailing) { Clock(now: now).font(.title2.bold()).multilineTextAlignment(.trailing).padding(.trailing, 4) }
                DynamicIslandExpandedRegion(.bottom) { HStack { Number(now.pace, "/\(now.unit)", small: true); Spacer(); if now.heart > 0 { Heart(now.heart) } }.padding(.horizontal, 4) }
            } compactLeading: {
                Image(systemName: context.attributes.kind == "walk" ? "figure.walk" : "figure.run").foregroundStyle(.green)
            } compactTrailing: {
                Text(now.far).monospacedDigit().foregroundStyle(.green)
            } minimal: {
                Image(systemName: context.attributes.kind == "walk" ? "figure.walk" : "figure.run").foregroundStyle(.green)
            }
        }
    }
}

private struct Card: View {
    let kind: String, now: RunCard.ContentState
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Label(now.paused ? "Paused" : kind == "walk" ? "Walk" : "Run", systemImage: kind == "walk" ? "figure.walk" : "figure.run").font(.subheadline.weight(.semibold)).foregroundStyle(now.paused ? .orange : .green)
                Spacer()
                if now.heart > 0 { Heart(now.heart) }
            }
            /* a running clock takes all the room it can get, so each number has a third */
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Number(now.far, now.unit).frame(maxWidth: .infinity, alignment: .leading)
                Clock(now: now).font(.system(size: 28, weight: .bold)).multilineTextAlignment(.center).frame(maxWidth: .infinity)
                Number(now.pace, "/\(now.unit)").frame(maxWidth: .infinity, alignment: .trailing)
            }
        }
        .padding(16)
        .foregroundStyle(.white)
    }
}
private struct Clock: View {
    let now: RunCard.ContentState
    var body: some View {
        /* it counts by itself, so the card doesn't have to be redrawn every second */
        Group { if now.paused { Text(now.time) } else { Text(timerInterval: now.zero...now.zero.addingTimeInterval(86400), countsDown: false) } }.monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)
    }
}
private struct Number: View {
    let value: String, unit: String, small: Bool
    init(_ value: String, _ unit: String, small: Bool = false) { self.value = value; self.unit = unit; self.small = small }
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 3) {
            Text(value).font(small ? .title3.bold() : .system(size: 28, weight: .bold)).monospacedDigit().minimumScaleFactor(0.6)
            Text(unit).font(.footnote.weight(.medium)).opacity(0.7)
        }.lineLimit(1)
    }
}
private struct Heart: View {
    let bpm: Int
    init(_ bpm: Int) { self.bpm = bpm }
    var body: some View { Label("\(bpm)", systemImage: "heart.fill").font(.subheadline.weight(.semibold)).monospacedDigit().foregroundStyle(.red) }
}
