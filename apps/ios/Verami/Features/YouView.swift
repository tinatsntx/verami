import SwiftUI

struct YouView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var editor: ProfileEditorItem?
    @State private var confirmSignOut = false
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 26) {
                HStack(alignment: .center, spacing: 20) {
                    Avatar(name: store.firstName, size: 80)
                    VStack(alignment: .leading, spacing: 8) {
                        Eyebrow(text: "Beautifully yourself")
                        Text(store.profile?.displayName ?? store.firstName).font(.system(size: 35, design: .default)).tracking(-0.7)
                        if let location = store.profile?.location, !location.isEmpty { Text(location).font(.subheadline).foregroundStyle(Palette.secondary) }
                    }
                }
                if let profile = store.profile {
                    VStack(alignment: .leading, spacing: 17) {
                        Text(profile.headline?.nonEmpty ?? "Make your profile feel like you.").font(.system(.title2, design: .default))
                        if let bio = profile.bio?.nonEmpty { Text(bio).font(.subheadline).lineSpacing(4).foregroundStyle(Palette.secondary) }
                        Button { editor = .init(profile: profile) } label: { Label("Edit your story", systemImage: "pencil").font(.subheadline.weight(.semibold)).frame(minHeight: 44) }.accessibilityIdentifier("editProfile")
                    }.padding(22).card()
                }
                VStack(alignment: .leading, spacing: 15) {
                    SectionHeading(title: "Trust starts with the little things")
                    verificationRow("Phone verification", complete: store.dashboard?.verification.phoneVerified == true)
                    verificationRow("Profile verification", complete: store.dashboard?.verification.selfieStatus == "approved")
                    Link(destination: URL(string: "https://intake.verami.app/dashboard/verification")!) { Label("Manage verification", systemImage: "arrow.up.right").font(.subheadline).frame(minHeight: 44) }
                }.padding(22).card()
                VStack(spacing: 0) {
                    if store.isPreview || (!store.needsSetup && store.configuration?.preferencesEnabled == true) { NavigationLink { PreferencesView() } label: { settingsRow("Preferences & availability", subtitle: "Make room for what matters now", icon: "slider.horizontal.3") }.accessibilityIdentifier("openPreferences"); Divider().padding(.leading, 60) }
                    if store.needsSetup || store.isPreview { NavigationLink { OnboardingView() } label: { settingsRow("Your beginning", subtitle: "Your profile, preferences, and availability", icon: "sparkles") }.accessibilityIdentifier("openOnboarding"); Divider().padding(.leading, 60) }
                    NavigationLink { PhotosView() } label: { settingsRow("Your photos", subtitle: "A few glimpses of your life", icon: "photo") }
                    Divider().padding(.leading, 60)
                    NavigationLink { AssessmentView() } label: { settingsRow("Relationship reflections", subtitle: "Get to know what matters to you", icon: "leaf") }.accessibilityIdentifier("openReflections")
                    Divider().padding(.leading, 60)
                    NavigationLink { NotificationsView() } label: { settingsRow("Communication settings", subtitle: "Push, email, and SMS guidance", icon: "bell") }.accessibilityIdentifier("openCommunications")
                    Divider().padding(.leading, 60)
                    if store.isPreview || store.configuration?.membershipEnabled == true { NavigationLink { MembershipView() } label: { settingsRow("Membership", subtitle: "Your benefits and existing billing", icon: "heart.text.clipboard") }.accessibilityIdentifier("openMembership"); Divider().padding(.leading, 60) }
                    if store.isPreview || store.configuration?.credentialsEnabled == true { NavigationLink { CredentialsView() } label: { settingsRow("Trust & credentials", subtitle: "Optional education, work, and license claims", icon: "checkmark.seal") }.accessibilityIdentifier("openCredentials"); Divider().padding(.leading, 60) }
                    NavigationLink { PrivacyView() } label: { settingsRow("Privacy & your account", subtitle: "Your information, your choice", icon: "hand.raised") }.accessibilityIdentifier("openPrivacy")
                    Divider().padding(.leading, 60)
                    Link(destination: URL(string: "mailto:support@verami.app")!) { settingsRow("A little help", subtitle: "Talk to the Verami team", icon: "heart.text.clipboard") }
                }.card().buttonStyle(.plain)
                VStack(alignment: .leading, spacing: 10) {
                    HStack { Eyebrow(text: "Your membership"); Spacer(); Pill(text: membershipName) }
                    Text("Meaningful connections start here.").font(.system(.title3, design: .default))
                    Text("Your existing membership travels with your account.").font(.caption).foregroundStyle(Palette.secondary)
                }.padding(22).background(Palette.softSurface, in: RoundedRectangle(cornerRadius: 24))
                Button(store.isPreview ? "Leave preview" : "Sign out") { confirmSignOut = true }.font(.subheadline).frame(maxWidth: .infinity, minHeight: 48).foregroundStyle(Palette.secondary)
                VStack(spacing: 9) { VeramiMark(size: 25); Text("Made with intention. Verami 1.0").font(.caption2) }.foregroundStyle(Palette.secondary).frame(maxWidth: .infinity)
            }.padding(24)
        }.screen().navigationTitle("You").navigationBarTitleDisplayMode(.inline)
            .sheet(item: $editor) { item in ProfileEditor(profile: item.profile) }
            .confirmationDialog(store.isPreview ? "Leave this preview?" : "Sign out of Verami?", isPresented: $confirmSignOut, titleVisibility: .visible) { Button(store.isPreview ? "Leave preview" : "Sign out") { Task { await store.signOut() } } }
    }
    private var membershipName: String { switch store.dashboard?.membership.tier { case "FOUNDING": "Founding member"; case "MEMBER": "Verified member"; default: "Free Core" } }
    private func verificationRow(_ title: String, complete: Bool) -> some View {
        HStack { Label(title, systemImage: complete ? "checkmark.seal" : "circle.dashed"); Spacer(); Text(complete ? "Complete" : "To do").font(.caption).foregroundStyle(Palette.secondary) }.font(.subheadline)
    }
    private func settingsRow(_ title: String, subtitle: String, icon: String) -> some View {
        Group {
            if typeSize.isAccessibilitySize {
                VStack(alignment: .leading, spacing: 12) {
                    Label(title, systemImage: icon).font(.subheadline.weight(.medium))
                    Text(subtitle).font(.caption).foregroundStyle(Palette.secondary)
                }.fixedSize(horizontal: false, vertical: true)
            } else {
                HStack(spacing: 15) {
                    Image(systemName: icon).font(.title3).frame(width: 27)
                    VStack(alignment: .leading, spacing: 5) { Text(title).font(.subheadline.weight(.medium)); Text(subtitle).font(.caption).foregroundStyle(Palette.secondary) }
                    Spacer(minLength: 2)
                    Image(systemName: "chevron.right").font(.caption)
                }
            }
        }.foregroundStyle(Palette.ink).padding(20).frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
    }

}
private struct ProfileEditorItem: Identifiable { let id = UUID(); let profile: Profile }

struct ProfileEditor: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State var profile: Profile
    @State private var busy = false
    @State private var error: String?
    var body: some View {
        NavigationStack {
            Form {
                Section { Text("The best version of your profile is the one that sounds like you.").font(.system(.title3, design: .default)).listRowBackground(Palette.softSurface) }
                Section("The essentials") {
                    TextField("Display name", text: $profile.displayName).textContentType(.givenName).accessibilityIdentifier("displayName")
                    TextField("Pronouns (optional)", text: binding(\.pronouns))
                    TextField("City", text: binding(\.city)).textContentType(.addressCity)
                    TextField("State", text: binding(\.state)).textInputAutocapitalization(.characters).textContentType(.addressState)
                }
                Section("In your words") {
                    TextField("A little headline", text: binding(\.headline), axis: .vertical).lineLimit(1...3)
                    TextField("What are you looking for?", text: binding(\.lookingFor), axis: .vertical).lineLimit(1...3)
                    TextField("Your story", text: binding(\.bio), axis: .vertical).lineLimit(4...8).accessibilityIdentifier("profileBio")
                    Text("\(profile.bio?.count ?? 0)/1000 characters").font(.caption).foregroundStyle(Palette.secondary)
                }
                if let error { Section { ErrorNotice(message: error) } }
                if store.isPreview { Section { Text("You’re editing a sample profile. Changes stay in this preview.").font(.caption).foregroundStyle(Palette.secondary) } }
            }.scrollContentBackground(.hidden).screen().navigationTitle("Your story").navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() }.disabled(busy) }
                    ToolbarItem(placement: .confirmationAction) { Button(busy ? "Saving…" : "Save") { Task { await save() } }.disabled(busy || profile.displayName.nonEmpty == nil || profile.displayName.count > 60 || (profile.bio?.count ?? 0) > 1000).accessibilityIdentifier("saveProfile") }
                }.interactiveDismissDisabled(busy)
        }
    }
    private func binding(_ keyPath: WritableKeyPath<Profile, String?>) -> Binding<String> { Binding(get: { profile[keyPath: keyPath] ?? "" }, set: { profile[keyPath: keyPath] = $0.nonEmpty }) }
    private func save() async { busy = true; error = nil; defer { busy = false }; do { try await store.saveProfile(profile); dismiss() } catch { self.error = error.localizedDescription } }
}
