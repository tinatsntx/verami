import SwiftUI
import EventKit
import EventKitUI

struct DatePlanEditor: View {
    let plan: JourneyPlan?
    let suggestion: String?
    let save: (String, String, Date) async -> Bool
    @Environment(\.dismiss) private var dismiss
    @State private var activity = ""
    @State private var venue = ""
    @State private var date = Date().addingTimeInterval(86400)
    @State private var busy = false
    @State private var failed = false
    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Text("A thoughtful invitation.").font(.title2)
                    Text("Pick something comfortable and a public meeting place. Your connection reviews every new proposal or change.").font(.subheadline).foregroundStyle(Palette.secondary)
                }
                Section("The idea") {
                    TextField("Coffee, a walk, a bookstore…", text: $activity, axis: .vertical).lineLimit(2...4).accessibilityIdentifier("dateActivity")
                    TextField("Public place and address", text: $venue, axis: .vertical).lineLimit(2...4).accessibilityIdentifier("dateVenue")
                }
                Section("A time that could work") {
                    DatePicker("Date and time", selection: $date, in: Date()...Date().addingTimeInterval(365 * 86400), displayedComponents: [.date, .hourAndMinute])
                    Text("Shown in your iPhone’s time zone. Both members see the same moment in their local time.").font(.caption).foregroundStyle(Palette.secondary)
                }
                if failed { Section { Text("The proposal couldn’t be saved. Close this sheet to review the error and refresh the latest plan before trying again.").foregroundStyle(Palette.accent) } }
                Section { PrimaryButton(title: "Share this proposal", loading: busy) {
                    Task { busy = true; failed = false; let success = await save(activity.trimmingCharacters(in: .whitespacesAndNewlines), venue.trimmingCharacters(in: .whitespacesAndNewlines), date); busy = false; if success { dismiss() } else { failed = true } }
                }.disabled(activity.nonEmpty == nil || venue.nonEmpty == nil || activity.count > 120 || venue.count > 160 || date <= Date()).accessibilityIdentifier("shareDateProposal") }
            }.scrollContentBackground(.hidden).screen().navigationTitle("A little time together").navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() }.disabled(busy) } }
                .interactiveDismissDisabled(busy)
                .task { activity = String((suggestion ?? plan?.activity ?? "").prefix(120)); venue = plan?.venue ?? ""; if let proposed = plan?.startsAt?.isoDate, proposed > Date() { date = proposed } }
        }
    }
}

struct DateCalendarEditor: UIViewControllerRepresentable {
    let plan: JourneyPlan
    @Environment(\.dismiss) private var dismiss
    func makeCoordinator() -> Coordinator { Coordinator(dismiss: dismiss) }
    func makeUIViewController(context: Context) -> EKEventEditViewController {
        let controller = EKEventEditViewController()
        let store = EKEventStore()
        controller.eventStore = store
        let event = EKEvent(eventStore: store)
        event.title = plan.activity ?? "A little time together"
        event.location = plan.venue; event.startDate = plan.startsAt?.isoDate ?? Date(); event.endDate = event.startDate.addingTimeInterval(3600)
        event.notes = "Your plan in Verami. Check the app for any changes before you go."
        controller.event = event; controller.editViewDelegate = context.coordinator
        return controller
    }
    func updateUIViewController(_ controller: EKEventEditViewController, context: Context) {}
    @MainActor final class Coordinator: NSObject, @preconcurrency EKEventEditViewDelegate {
        let dismiss: DismissAction
        init(dismiss: DismissAction) { self.dismiss = dismiss }
        func eventEditViewController(_ controller: EKEventEditViewController, didCompleteWith action: EKEventEditViewAction) { dismiss() }
    }
}
