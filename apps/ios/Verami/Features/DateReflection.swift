import SwiftUI

struct DateReflection: View {
    let plan: JourneyPlan
    let save: ([String: JSONValue]) async -> Bool
    let outcome: (String) async -> Bool
    @Environment(\.dismiss) private var dismiss
    @State private var connection = 0
    @State private var logistics = 0
    @State private var safety = 0
    @State private var notes = ""
    @State private var interest = ""
    @State private var intent = ""
    @State private var busy = false
    @State private var failed = false
    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Text("A moment, just for you.").font(.title2)
                    Text("Your notes and ratings are private. Your connection never sees this form. Second-date guidance follows mutual consent.").font(.subheadline).foregroundStyle(Palette.secondary)
                }
                Section("What happened?") {
                    Picker("Your experience", selection: $intent) {
                        Text("Choose when you’re ready").tag("")
                        Text("We met, and I’m interested").tag("happened_and_interested")
                        Text("We met, and I’m not sure").tag("happened_not_sure")
                        Text("We met, and I won’t continue").tag("happened_not_continuing")
                        Text("We didn’t meet; I’d like to try again").tag("did_not_happen_need_recovery")
                        Text("We didn’t meet; I won’t continue").tag("did_not_happen_not_continuing")
                        Text("I’d like guidance").tag("need_concierge_help")
                        Text("I felt unsafe").tag("felt_unsafe")
                    }.pickerStyle(.menu)
                }
                Section("Optional private reflection") {
                    rating("Connection", selection: $connection)
                    rating("How the plan worked", selection: $logistics)
                    rating("How safe you felt", selection: $safety)
                    Picker("Interest in another date", selection: $interest) { Text("Choose").tag(""); Text("Yes").tag("yes"); Text("Maybe").tag("maybe"); Text("No").tag("no") }
                    TextField("Anything you’d like Verami to know?", text: $notes, axis: .vertical).lineLimit(4...8).onChange(of: notes) { _, value in if value.count > 500 { notes = String(value.prefix(500)) } }
                    Text("If you add a rating, complete all three and the interest question so we understand your reflection.").font(.caption).foregroundStyle(Palette.secondary)
                }
                if failed { Section { Text("Your follow-up couldn’t be completed. Your saved answers remain private. Close this sheet and refresh before trying again.").foregroundStyle(Palette.accent) } }
                Section { PrimaryButton(title: "Save my private follow-up", loading: busy) { Task { await submit() } }.disabled(intent.isEmpty || partialRatings).accessibilityIdentifier("saveDateReflection") }
            }.scrollContentBackground(.hidden).screen().navigationTitle("After your date").navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Done") { dismiss() }.disabled(busy) } }.interactiveDismissDisabled(busy)
                .task { connection = plan.currentUserFeedback?.connection ?? 0; logistics = plan.currentUserFeedback?.logistics ?? 0; safety = plan.currentUserFeedback?.feltSafe ?? 0; notes = plan.currentUserFeedback?.notes ?? ""; interest = plan.currentUserFeedback?.followUpInterest ?? ""; intent = plan.viewerOutcomeResolution?.intent ?? "" }
        }
    }
    private var wantsRatings: Bool { connection > 0 || logistics > 0 || safety > 0 || !interest.isEmpty || !notes.isEmpty }
    private var partialRatings: Bool { wantsRatings && (connection == 0 || logistics == 0 || safety == 0 || interest.isEmpty) }
    private func rating(_ title: String, selection: Binding<Int>) -> some View { Picker(title, selection: selection) { Text("Choose").tag(0); ForEach(1...5, id: \.self) { Text("\($0) of 5").tag($0) } } }
    private func submit() async {
        busy = true; failed = false; defer { busy = false }
        if wantsRatings {
            let saved = await save(["followUpInterest": .string(interest), "connection": .number(Double(connection)), "logistics": .number(Double(logistics)), "feltSafe": .number(Double(safety)), "notes": .string(notes)])
            if !saved { failed = true; return }
        }
        if await outcome(intent) { dismiss() } else { failed = true }
    }
}
