import SwiftUI

struct VeraCardReview: View {
    @State var card: VeraActionCard
    let connection: Connection?
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var approved = false
    @State private var error: String?
    @State private var busy = false
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    Eyebrow(text: "Make it yours")
                    Text("A starting point.\nYour voice.").font(.largeTitle)
                    TextField("Your words", text: $card.text, axis: .vertical).lineLimit(4...12).padding(18).card().accessibilityIdentifier("veraSuggestionText")
                        .onChange(of: card.text) { _, text in if text.count > 400 { card.text = String(text.prefix(400)) }; approved = false }
                    Text("Check that this feels true to you. Nothing is shared or changed until you choose the next step and confirm it.").font(.subheadline).foregroundStyle(Palette.secondary)
                    if let error { ErrorNotice(message: error) }
                    if !approved { PrimaryButton(title: "Use my edited suggestion", loading: busy) { Task { await approve() } }.disabled(card.text.nonEmpty == nil) }
                    if approved {
                        if card.kind == "message_draft", let connection {
                            NavigationLink("Open conversation with this draft") { ConversationView(destination: .connection(connection), initialDraft: card.text) }.frame(minHeight: 48)
                        } else if card.kind == "plan_idea", let connection {
                            NavigationLink("Shape this into a date proposal") { DateJourneyView(connection: connection, suggestedActivity: card.text) }.frame(minHeight: 48)
                        } else if card.kind == "profile_draft", var profile = store.profile {
                            let edited = { profile.bio = card.text; return profile }()
                            NavigationLink("Review your profile") { ProfileEditor(profile: edited) }.frame(minHeight: 48)
                        } else {
                            Text(card.kind == "message_draft" ? "Choose a connection in Vera before preparing a message." : card.kind == "plan_idea" ? "Bring this idea to your connection’s date plan and choose a place and time together." : "Take what feels helpful. There’s no pressure to act.").foregroundStyle(Palette.secondary)
                        }
                    }
                }.padding(24)
            }.screen().navigationTitle("From Vera, for you").navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Done") { dismiss() } } }
        }
    }
    private func approve() async {
        busy = true; error = nil; defer { busy = false }
        do {
            if !store.isPreview {
                let _: OKResponse = try await store.api.request("/v1/agent/concierge/feedback", method: "POST", body: APIClient.json(["trackingId": card.trackingId, "suggestionId": card.id, "outcome": "edited"]))
            }
            approved = true
        } catch { self.error = error.localizedDescription }
    }
}
