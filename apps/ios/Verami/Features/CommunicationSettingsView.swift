import SwiftUI

struct NotificationsView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.scenePhase) private var scenePhase
    @State private var settings = CommunicationSettings()
    private var coordinator: NotificationCoordinator { .shared }
    private var pushAvailable: Bool { store.isPreview || store.configuration?.pushEnabled == true }
    private var emailAvailable: Bool { store.isPreview || store.configuration?.emailPreferencesEnabled == true }
    var body: some View {
        @Bindable var settings = settings
        Form {
            Section {
                Image(systemName: "bell.badge").font(.largeTitle).foregroundStyle(Palette.primary)
                Text("Stay close, on your terms.").font(.title2)
                Text("Each channel saves separately. Push previews keep names and message content private.").foregroundStyle(Palette.secondary)
            }
            if pushAvailable {
                Section("On your iPhone") {
                    Group {
                        Toggle("Allow Verami notifications", isOn: $settings.push.enabled)
                        Toggle("Messages", isOn: $settings.push.messages)
                        Toggle("Introductions", isOn: $settings.push.introductions)
                        Toggle("Date plans", isOn: $settings.push.plans)
                    }.disabled(settings.pushBusy || !settings.pushLoaded)
                    if !store.isPreview && coordinator.authorization == .denied {
                        Text("Push is off in iPhone Settings. Email preferences can still be saved below.").font(.subheadline)
                        Link("Open iPhone Settings", destination: URL(string: UIApplication.openSettingsURLString)!)
                    }
                    if let error = settings.pushError { ErrorNotice(message: error) }
                    if let result = settings.pushResult { Text(result).font(.subheadline).accessibilityIdentifier("pushSaveResult") }
                    if settings.pushLoaded {
                        Button(settings.pushBusy ? "Saving…" : "Save push preferences") { Task { await savePush() } }.disabled(settings.pushBusy).accessibilityIdentifier("savePushPreferences")
                    } else { Button("Load push preferences") { Task { await settings.loadPush(api: store.api) } }.disabled(settings.pushBusy) }
                }
            }
            if emailAvailable {
                Section {
                    Toggle("Launch news", isOn: $settings.email.launch).disabled(settings.emailBusy || settings.savedEmail == nil || (!settings.email.canSubscribe && !settings.email.launch)).accessibilityIdentifier("launchEmails")
                    Toggle("Product updates", isOn: $settings.email.product).disabled(settings.emailBusy || settings.savedEmail == nil || (!settings.email.canSubscribe && !settings.email.product)).accessibilityIdentifier("productEmails")
                    if settings.savedEmail != nil && !settings.email.canSubscribe { Text("Verify your account email and resolve any pending deletion before subscribing. You can still turn optional emails off.").font(.caption) }
                    if let error = settings.emailError { ErrorNotice(message: error) }
                    if let result = settings.emailResult { Text(result).font(.subheadline).accessibilityIdentifier("emailSaveResult") }
                    if settings.savedEmail != nil {
                        Button(settings.emailBusy ? "Saving…" : "Save email preferences") { Task { await saveEmail() } }.disabled(settings.emailBusy).accessibilityIdentifier("saveEmailPreferences")
                        Button("Unsubscribe from all optional emails") { Task { await saveEmail(unsubscribeAll: true) } }.disabled(settings.emailBusy).accessibilityIdentifier("unsubscribeAllEmails")
                    } else { Button("Load email preferences") { Task { await settings.loadEmail(api: store.api) } }.disabled(settings.emailBusy) }
                } header: { Text("Optional emails") } footer: { Text("These choices cover launch and product emails. Essential account, verification, and safety messages are separate.") }
            }
            Section("Text messages") {
                Text("Reply STOP to a Verami text to stop SMS messages. Reply HELP for assistance. Manage SMS with the sending number; these email and push controls do not change your SMS consent.").font(.subheadline)
            }
        }.scrollContentBackground(.hidden).screen().navigationTitle("Communications").navigationBarTitleDisplayMode(.inline)
            .sensoryFeedback(.success, trigger: settings.emailResult) { _, value in value != nil }
            .sensoryFeedback(.success, trigger: settings.pushResult) { _, value in value != nil }
            .task(id: store.accountID) { await load() }
            .onChange(of: store.liveRevision) { Task { await load() } }
            .onChange(of: scenePhase) { _, phase in if phase == .active && !store.isPreview { Task { await load() } } }
    }
    private func load() async {
        if store.isPreview {
            settings.push = store.previewPush; settings.pushLoaded = true; settings.savedPush = settings.push
            settings.email = store.previewEmail; settings.savedEmail = store.previewEmail; return
        }
        // Independent tasks let email remain usable when a device channel is unavailable.
        await withTaskGroup(of: Void.self) { group in
            if pushAvailable { group.addTask { await coordinator.refresh(); await settings.loadPush(api: store.api) } }
            if emailAvailable { group.addTask { await settings.loadEmail(api: store.api) } }
        }
    }
    private func saveEmail(unsubscribeAll: Bool = false) async {
        if store.isPreview {
            if unsubscribeAll { settings.email.launch = false; settings.email.product = false }
            store.previewEmail = settings.email; settings.savedEmail = settings.email
            settings.emailResult = unsubscribeAll ? "Unsubscribed in this preview. No real email preferences changed." : "Email preferences saved in this preview."; return
        }
        await settings.saveEmail(api: store.api, unsubscribeAll: unsubscribeAll)
    }
    private func savePush() async {
        if store.isPreview { store.previewPush = settings.push; settings.pushResult = "Push preferences saved in this preview."; return }
        settings.pushBusy = true; settings.pushError = nil; settings.pushResult = nil
        defer { settings.pushBusy = false }
        do {
            var denied = false
            if settings.push.enabled { denied = try await !coordinator.request(); if denied { settings.push.enabled = false } }
            settings.push = try await store.api.request("/v1/mobile/notifications", method: "PUT", body: APIClient.json(settings.push))
            settings.savedPush = settings.push
            await store.registerNotificationDevice()
            settings.pushResult = denied ? "Saved with push off. Enable notifications in iPhone Settings to receive them." : "Push preferences saved."
        } catch is CancellationError {} catch { settings.pushError = error.localizedDescription }
    }
}
