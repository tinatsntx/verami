import SwiftUI

struct MembershipView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.scenePhase) private var scenePhase
    var body: some View {
        Form {
            if let membership = store.memberMembership {
                Section {
                    SettingsIntro(icon: "heart.text.clipboard", title: membership.name, detail: "Your benefits and existing membership, in one place.")
                    Pill(text: membership.statusLabel, icon: "heart")
                }.listRowBackground(Color.clear)
                Section("Included with your account") {
                    ForEach(membership.benefits, id: \.self) { Label($0, systemImage: "checkmark").fixedSize(horizontal: false, vertical: true) }
                    Label("Up to \(membership.photoLimit) profile photos", systemImage: "photo.on.rectangle")
                }
                Section("Existing billing") {
                    Text(membership.providerLabel)
                    if let source = membership.source { Text("Access source: \(source.capitalized)").font(.subheadline).foregroundStyle(Palette.secondary) }
                    if let date = membership.nextBillingAt?.isoDate { Text("Next billing: \(date.formatted(date: .abbreviated, time: .omitted))") }
                    if let date = membership.expiresAt?.isoDate { Text("Access through: \(date.formatted(date: .abbreviated, time: .omitted))") }
                    if !store.isPreview, let url = membership.managementLink {
                        Link(destination: url) { Label("Manage in PayPal", systemImage: "arrow.up.right") }.frame(minHeight: 44)
                        Text("Choose Verami in your automatic payments to cancel or update your payment method. We’ll refresh your status when you return; provider changes may take a little time.").font(.caption).foregroundStyle(Palette.secondary)
                    } else { Text(membership.deletionGuidance).font(.caption).foregroundStyle(Palette.secondary) }
                }
                if membership.refreshStatus == "unavailable" { Section { Text("PayPal couldn’t be reached. These are your last saved details. Retry to check for updates.").foregroundStyle(Palette.secondary) } }
            } else if store.membershipLoading { Section { ProgressView("Checking your membership…") } }
            if let error = store.membershipError { Section { ErrorNotice(message: error) } }
            Section { Button(store.membershipLoading ? "Refreshing…" : "Refresh membership") { Task { await store.refreshMembership() } }.disabled(store.membershipLoading).frame(minHeight: 44) }
            if store.isPreview { Section { Text("Sample membership. This preview has no billing account.").font(.caption) } }
        }.scrollContentBackground(.hidden).screen().navigationTitle("Membership").navigationBarTitleDisplayMode(.inline)
            .task { await store.refreshMembership() }
            .onChange(of: scenePhase) { _, phase in if phase == .active { Task { await store.refreshMembership() } } }
            .onChange(of: store.liveRevision) { Task { await store.refreshMembership() } }
    }
}
