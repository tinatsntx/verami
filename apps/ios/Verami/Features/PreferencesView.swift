import SwiftUI

struct PreferencesView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var original: MemberPreferences?
    @State private var edited = MemberPreferences(settings: [:], revision: "")
    @State private var busy = false
    @State private var error: String?
    @State private var notice: String?
    @State private var discard = false
    @State private var conflict: MemberPreferences?
    @FocusState private var focusedField: String?
    private var changed: Bool { original.map { !edited.changes(from: $0).isEmpty } ?? false }
    var body: some View {
        Form {
            Section {
                Text("Your kind of connection").font(.title2.bold())
                Text("Make space for what matters now. These preferences help shape future introductions; your existing conversations and date plans stay in place.").foregroundStyle(Palette.secondary)
            }.listRowBackground(Palette.softSurface)
            if original != nil {
                PreferenceFields(edited: $edited, focusedField: $focusedField)
            } else if error == nil { ProgressView("Opening your preferences…") }
            if let error { Section { ErrorNotice(message: error) { Task { await load() } } } }
            if let latest = conflict {
                Section("Review the latest version") {
                    Text("Another device saved changes. Your draft is still here. Review the latest settings before making your changes again.")
                    Button("Load latest settings") { original = latest; edited = latest; conflict = nil; error = nil; persist() }
                }
            }
        }.scrollDismissesKeyboard(.interactively).scrollContentBackground(.hidden).screen().navigationTitle("Preferences & availability").navigationBarTitleDisplayMode(.inline)
            .safeAreaInset(edge: .top) { if let notice { Label(notice, systemImage: "checkmark.circle").font(.subheadline).padding(12).frame(maxWidth: .infinity).background(Palette.softSurface).accessibilityIdentifier("preferencesNotice") } }
            .navigationBarBackButtonHidden().disabled(busy)
            .toolbar {
                ToolbarItemGroup(placement: .keyboard) { Spacer(); Button("Done") { focusedField = nil }.accessibilityIdentifier("preferencesKeyboardDone") }
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { focusedField = nil; if changed { discard = true } else { dismiss() } } }
                ToolbarItem(placement: .confirmationAction) { Button(busy ? "Saving…" : "Save") { Task { await save() } }.disabled(busy || !changed || edited.validation != nil || conflict != nil).accessibilityIdentifier("savePreferences") }
            }
            .confirmationDialog("Discard your unsaved changes?", isPresented: $discard, titleVisibility: .visible) {
                Button("Discard changes", role: .destructive) { do { try store.preferenceDrafts.remove(account: store.accountID); dismiss() } catch { self.error = "Your draft couldn’t be removed. Please try again." } }
                Button("Keep editing", role: .cancel) {}
            }
            .sensoryFeedback(.success, trigger: notice) { _, value in value?.localizedCaseInsensitiveContains("saved") == true }
            .task(id: store.accountID) { await load() }
            .onChange(of: edited) { _, _ in persist() }
    }
    private func persist() {
        guard let original, !store.isPreview else { return }
        do { if changed { try store.preferenceDrafts.save(.init(original: original, edited: edited), account: store.accountID) } else { try store.preferenceDrafts.remove(account: store.accountID) } }
        catch { self.error = "Your draft couldn’t be saved on this device. Keep this screen open and try saving again." }
    }
    private func load() async {
        guard original == nil else { return }
        error = nil
        if store.isPreview { edited = store.previewPreferences; original = edited; return }
        do {
            if let draft = try store.preferenceDrafts.read(account: store.accountID) { original = draft.original; edited = draft.edited; notice = "Your unsaved draft is ready to finish."; return }
            let result: MemberPreferences = try await store.api.request("/v1/me/preferences")
            original = result; edited = result
        } catch is CancellationError {} catch { self.error = error.localizedDescription }
    }
    private func save() async {
        guard let original, edited.validation == nil else { return }
        focusedField = nil
        busy = true; error = nil; notice = nil; defer { busy = false }
        if store.isPreview { store.previewPreferences = edited; self.original = edited; notice = "Saved in this preview"; return }
        struct Update: Encodable { let revision: String; let changes: [String: JSONValue] }
        do {
            let result: MemberPreferences = try await store.api.request("/v1/me/preferences", method: "PATCH", body: APIClient.json(Update(revision: original.revision, changes: edited.changes(from: original))))
            self.original = result; edited = result
            try store.preferenceDrafts.remove(account: store.accountID)
            notice = "Your preferences are saved."; await store.refresh()
        } catch is CancellationError {} catch {
            self.error = error.localizedDescription
            if case APIError.server(409, _) = error { conflict = try? await store.api.request("/v1/me/preferences") }
        }
    }
}

private struct PreferenceFields: View {
    @Binding var edited: MemberPreferences
    var focusedField: FocusState<String?>.Binding
    var body: some View {
        Section("Your connection") {
            choice("Looking for", "relationshipIntent", [("long_term", "A lasting relationship"), ("casual", "Something casual"), ("exploring", "Exploring")])
            tags("Relationship styles", "relationshipStyles", ["monogamous", "non_monogamous", "open", "exploring"])
            number("Youngest preferred age", "ageMin"); hint("ageMin"); number("Oldest preferred age", "ageMax"); hint("ageMax")
            tags("Values", "values", ["Kindness", "Curiosity", "Honesty", "Family", "Growth"])
            tags("Interests", "interests", ["Books", "Coffee", "Cooking", "The outdoors", "Live music"])
        }
        Section("Room in real life") {
            text("City", "city"); text("State or region", "state"); text("Postal code", "postalCode")
            number("Travel distance (km)", "willingToTravelKm"); hint("willingToTravelKm")
            text("Time zone", "timezone"); hint("timezone")
            Text("For example, America/Chicago. Travel distance can be 0–500 km.").font(.caption).foregroundStyle(Palette.secondary)
            tags("Usual availability", "typicalWeek", ["Weekday evenings", "Weekend mornings", "Weekend afternoons", "Weekend evenings"], limit: 10)
            choice("Date budget", "budget", [("$", "$"), ("$$", "$$"), ("$$$", "$$$"), ("$$$$", "$$$$")])
        }
        Section("What matters to you") {
            choice("Smoking", "smoking", lifestyle); choice("Drinking", "drinking", lifestyle)
            choice("Children", "wantsKids", [("yes", "Want children"), ("no", "Don’t want children"), ("open", "Open to it")])
            tags("Important boundaries", "mustNot", []); tags("Safety preferences", "safety", [])
        }
        Section("Political preferences · optional") {
            Toggle("Use my political preferences for matching", isOn: Binding(get: { edited.settings["politicsConsent"] == .bool(true) }, set: { if $0 { edited.settings["politicsConsent"] = .bool(true) } else { edited.withdrawPoliticalConsent() } })).tint(Palette.interactive)
            Text("Your choice. Turning this off removes these preferences from matching.").font(.caption).foregroundStyle(Palette.secondary)
            if edited.settings["politicsConsent"] == .bool(true) {
                choice("Your leaning", "politicalLeaning", [("conservative", "Conservative"), ("moderate", "Moderate"), ("liberal", "Liberal"), ("other", "Another description"), ("prefer_not", "Prefer not to say")])
                choice("Importance", "politicalImportance", [("not_important", "Not important"), ("somewhat", "Somewhat important"), ("important", "Important"), ("dealbreaker", "A dealbreaker")])
                choice("Open to different views", "politicalOpenness", [("yes", "Yes"), ("maybe", "Maybe"), ("no", "No"), ("prefer_not", "Prefer not to say")]); hint("politicsConsent")
            }
        }
    }
    @ViewBuilder private func hint(_ key: String) -> some View { if let message = edited.validation(for: key) { Text(message).font(.caption).foregroundStyle(Palette.accent) } }
    private var lifestyle: [(String, String)] { [("no", "No"), ("sometimes", "Sometimes"), ("yes", "Yes")] }
    private func text(_ title: String, _ key: String) -> some View {
        VStack(alignment: .leading) { Text(title).font(.subheadline); TextField(title, text: Binding(get: { edited.string(key) }, set: { edited.settings[key] = $0.isEmpty ? .null : .string($0) })).textInputAutocapitalization(.never).autocorrectionDisabled().focused(focusedField, equals: key).accessibilityIdentifier("preference_\(key)") }
    }
    private func number(_ title: String, _ key: String) -> some View {
        VStack(alignment: .leading) { Text(title).font(.subheadline); TextField("Not set", text: Binding(get: { if case .number(let n) = edited.settings[key] { return n.formatted(.number.grouping(.never).precision(.fractionLength(0))) }; return edited.string(key) }, set: { edited.settings[key] = $0.isEmpty ? .null : Double($0).map(JSONValue.number) ?? .string($0) })).keyboardType(.numberPad).focused(focusedField, equals: key).accessibilityIdentifier("preference_\(key)") }
    }
    private func choice(_ title: String, _ key: String, _ options: [(String, String)]) -> some View {
        Picker(title, selection: Binding(get: { edited.string(key) }, set: { edited.settings[key] = $0.isEmpty ? .null : .string($0) })) {
            Text("Not set").tag(""); ForEach(options, id: \.0) { Text($0.1).tag($0.0) }
        }
    }
    private func tags(_ title: String, _ key: String, _ options: [String], limit: Int = 20) -> some View {
        TagChoices(title: title, options: options, selected: Binding(get: { edited.strings(key) }, set: { edited.settings[key] = .array($0.map(JSONValue.string)) }), limit: limit, focusedField: focusedField)
    }
}
