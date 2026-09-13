import SwiftUI

struct OnboardingView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.scenePhase) private var scenePhase
    @State private var draft = IntakeDraft()
    @State private var step = 0
    @State private var loaded = false
    @State private var busy = false
    @State private var error: String?
    @State private var saveMessage: String?
    @State private var submitted = false
    @State private var savedDraft: IntakeDraft?
    private let steps = ["account", "basics", "location", "preferences", "dealbreakers", "media", "review"]
    private let titles = ["A good place to begin", "Come as you are", "Make room in real life", "Your kind of connection", "What matters to you", "A few glimpses of your life", "This is your story"]
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                if submitted {
                    EmptyState(icon: "checkmark.seal", title: "A lovely beginning.", detail: "Your profile is submitted. Next, a few private reflections help us make more thoughtful introductions.")
                    NavigationLink { AssessmentView(autoStart: true) } label: { Label("Continue to your reflections", systemImage: "arrow.right").frame(minHeight: 54) }.accessibilityIdentifier("onboardingReflections")
                } else if !loaded {
                    if let error { ErrorNotice(message: error) { Task { await load() } } } else { ProgressView("Opening your saved progress…") }
                } else {
                    HStack { Eyebrow(text: "Your beginning"); Spacer(); Text("\(step + 1) of \(steps.count)").font(.caption).foregroundStyle(Palette.secondary) }
                    ProgressView(value: Double(step + 1), total: Double(steps.count)).tint(Palette.interactive)
                    Text(titles[step]).font(.largeTitle.bold()).fixedSize(horizontal: false, vertical: true)
                    fields
                    if let error { ErrorNotice(message: error) }
                    if let saveMessage { Label(saveMessage, systemImage: "checkmark.circle").font(.caption).foregroundStyle(Palette.secondary).accessibilityIdentifier("draftSaved") }
                    PrimaryButton(title: step == 6 ? "Submit my profile" : "Save & continue", icon: "arrow.right", loading: busy) { Task { await advance() } }.accessibilityIdentifier("onboardingContinue")
                    HStack {
                        if step > 0 { Button("Back") { step -= 1; error = nil }.frame(minHeight: 44) }
                        Spacer()
                        Button("Save for later") { Task { await save() } }.frame(minHeight: 44).accessibilityIdentifier("saveIntakeDraft")
                    }.disabled(busy)
                    Text(store.isPreview ? "Preview · sample answers stay on this device while this preview is open." : "Your progress is saved securely to your account. You can return anytime.").font(.caption).foregroundStyle(Palette.secondary)
                }
            }.padding(24)
        }.screen().navigationTitle("Your beginning").navigationBarTitleDisplayMode(.inline)
            .task { await load() }
            .task(id: draft) {
                guard loaded, draft != savedDraft, !submitted else { return }
                do { try await Task.sleep(for: .seconds(1.2)); try Task.checkCancellation(); await save(quietly: true) } catch {}
            }
            .onChange(of: scenePhase) { _, phase in if phase == .active, loaded, steps[step] == "media" { Task { await store.refresh() } } }
    }
    @ViewBuilder private var fields: some View {
        switch steps[step] {
        case "account":
            Text(draft.string("account.email")).font(.headline)
            Text("Your sign-in belongs to you. Phone and identity checks help protect the community.").foregroundStyle(Palette.secondary)
            Toggle("I consent to phone verification messages", isOn: bool("account.otpConsent")).tint(Palette.interactive)
        case "basics":
            field("Your name", "basics.displayName", id: "intakeName")
            field("Birthday (YYYY-MM-DD)", "basics.birthdate", id: "intakeBirthday")
            field("Pronouns (optional)", "basics.pronouns")
            choice("What are you looking for?", path: "basics.relationshipIntent", options: [("long_term", "A lasting relationship"), ("casual", "Something casual"), ("exploring", "Exploring what feels right")])
        case "location":
            field("City", "location.city", id: "intakeCity")
            field("State or region", "location.state")
            field("Time zone", "location.availability.timezone")
            TagChoices(title: "When do you tend to have room?", options: ["Weekday evenings", "Weekend mornings", "Weekend afternoons", "Weekend evenings"], selected: strings("location.availability.typicalWeek"))
            choice("A comfortable date budget", path: "location.availability.budget", options: [("$", "$"), ("$$", "$$"), ("$$$", "$$$"), ("$$$$", "$$$$")])
        case "preferences":
            TagChoices(title: "Values you appreciate", options: ["Kindness", "Curiosity", "Honesty", "Family", "Growth", "Adventure", "Creativity"], selected: strings("preferences.values"))
            TagChoices(title: "Things you enjoy", options: ["Books", "Coffee", "Cooking", "The outdoors", "Live music", "Art", "Travel"], selected: strings("preferences.interests"))
            Stepper("Youngest preferred age: \(age("preferences.ageMin", fallback: 25).wrappedValue)", value: age("preferences.ageMin", fallback: 25), in: 18...99)
            Stepper("Oldest preferred age: \(age("preferences.ageMax", fallback: 45).wrappedValue)", value: age("preferences.ageMax", fallback: 45), in: 18...99)
        case "dealbreakers":
            Text("These are your stated preferences. We won’t infer them from your reflections.").font(.subheadline).foregroundStyle(Palette.secondary)
            choice("Smoking", path: "dealbreakers.lifestyle.smoking", options: lifestyle)
            choice("Drinking", path: "dealbreakers.lifestyle.drinking", options: lifestyle)
            choice("Children", path: "dealbreakers.lifestyle.wantsKids", options: [("yes", "Want children"), ("no", "Don’t want children"), ("open", "Open to it")])
            TagChoices(title: "Other important boundaries", options: [], selected: strings("dealbreakers.mustNot"))
        case "media":
            ProfileArtwork(profile: store.profile).frame(height: 280).clipShape(RoundedRectangle(cornerRadius: 24))
            NavigationLink { PhotosView() } label: { Label("Choose your profile photos", systemImage: "photo.on.rectangle").frame(minHeight: 48) }
            VerificationLink()
            Text("Finish required checks before submitting. Your verification status comes from Verami’s service.").font(.subheadline).foregroundStyle(Palette.secondary)
        default:
            VStack(alignment: .leading, spacing: 14) {
                ProfileArtwork(profile: previewProfile).frame(height: 240).clipShape(RoundedRectangle(cornerRadius: 18))
                Text(draft.string("basics.displayName")).font(.title.bold())
                Text([draft.string("location.city"), draft.string("location.state")].filter { !$0.isEmpty }.joined(separator: ", ")).foregroundStyle(Palette.secondary)
                FlowPills(values: draft.strings("preferences.values"))
                FlowPills(values: draft.strings("preferences.interests"))
            }.padding(18).card()
            field("Anything else you’d like your matchmaker to know?", "review.notesForMatchmaker")
            Toggle("I consent to using my answers for matchmaking", isOn: bool("review.matchmakingConsent")).tint(Palette.interactive)
            Toggle("I consent to the required verification checks", isOn: bool("review.verificationConsent")).tint(Palette.interactive)
            HStack { Link("Privacy", destination: URL(string: "https://www.verami.app/privacy")!); Spacer(); Link("Terms", destination: URL(string: "https://www.verami.app/terms")!) }.font(.caption)
        }
    }
    private var lifestyle: [(String, String)] { [("no", "No"), ("sometimes", "Sometimes"), ("yes", "Yes")] }
    private var previewProfile: Profile { Profile(displayName: draft.string("basics.displayName"), city: draft.string("location.city"), state: draft.string("location.state"), photos: store.profile?.photos ?? []) }
    private func field(_ title: String, _ path: String, id: String = "") -> some View {
        VStack(alignment: .leading, spacing: 8) { Text(title).font(.subheadline.weight(.medium)); TextField(title, text: Binding(get: { draft.string(path) }, set: { draft.set(path, .string($0)) }), axis: .vertical).textFieldStyle(.roundedBorder).accessibilityIdentifier(id) }
    }
    private func choice(_ title: String, path: String, options: [(String, String)]) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(title).font(.headline)
            ForEach(options, id: \.0) { key, label in
                Button { draft.set(path, .string(key)) } label: {
                    HStack { Text(label); Spacer(); Image(systemName: draft.string(path) == key ? "checkmark.circle.fill" : "circle") }.padding(16).foregroundStyle(Palette.ink).background(draft.string(path) == key ? Palette.softSurface : Palette.card, in: RoundedRectangle(cornerRadius: 16))
                }.buttonStyle(.plain).accessibilityAddTraits(draft.string(path) == key ? .isSelected : [])
            }
        }
    }
    private func bool(_ path: String) -> Binding<Bool> { Binding(get: { draft.bool(path) }, set: { draft.set(path, .bool($0)) }) }
    private func strings(_ path: String) -> Binding<[String]> { Binding(get: { draft.strings(path) }, set: { draft.set(path, .array($0.map(JSONValue.string))) }) }
    private func age(_ path: String, fallback: Int) -> Binding<Int> { Binding(get: { if case .number(let v) = draft.get(path) { return Int(v) }; return fallback }, set: { draft.set(path, .number(Double($0))) }) }
    private func load() async {
        guard !loaded else { return }
        error = nil
        if store.isPreview { draft = store.previewIntake ?? IntakeDraft(email: "preview@example.invalid"); step = store.previewIntakeStep; loaded = true; savedDraft = draft; return }
        do {
            let result: IntakeEnvelope = try await store.api.request("/v1/intake/draft")
            draft = result.draft ?? IntakeDraft(email: store.email.nonEmpty ?? store.profile?.email ?? "")
            step = steps.firstIndex(of: result.currentStep ?? "account") ?? 0
            submitted = result.status == "SUBMITTED"; savedDraft = draft; loaded = true
        } catch { self.error = error.localizedDescription }
    }
    private func save(quietly: Bool = false, nextStep: Int? = nil) async {
        guard !busy, loaded, !submitted else { return }
        busy = true; defer { busy = false }
        let snapshot = draft
        do {
            if store.isPreview { store.previewIntake = snapshot; store.previewIntakeStep = nextStep ?? step }
            else {
                struct Save: Encodable { let draft: IntakeDraft; let currentStep: String }
                let _: IntakeEnvelope = try await store.api.request("/v1/intake/save-draft", method: "POST", body: APIClient.json(Save(draft: snapshot, currentStep: steps[nextStep ?? step])))
            }
            savedDraft = snapshot; saveMessage = store.isPreview ? "Saved in this preview" : "Progress saved"
            if !quietly { error = nil }
        } catch is CancellationError {} catch { self.error = error.localizedDescription }
    }
    private func advance() async {
        guard !busy else { return }
        error = draft.validation(for: steps[step]); guard error == nil else { return }
        if step < 6 { await save(nextStep: step + 1); if savedDraft == draft { step += 1; saveMessage = nil }; return }
        if let missing = steps.compactMap({ draft.validation(for: $0) }).first { error = missing; return }
        busy = true; defer { busy = false }
        if store.isPreview { store.previewIntake = draft; submitted = true; return }
        do {
            let _: OKResponse = try await store.api.request("/v1/intake/submit", method: "POST", body: APIClient.json(draft))
            submitted = true; await store.refresh()
        } catch { self.error = error.localizedDescription }
    }
}

struct TagChoices: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    let title: String
    let options: [String]
    @Binding var selected: [String]
    var limit = 10
    var focusedField: FocusState<String?>.Binding? = nil
    @State private var custom = ""
    private var all: [String] { Array(Set(options + selected)).sorted() }
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(title).font(.headline)
            LazyVGrid(columns: [GridItem(.adaptive(minimum: typeSize.isAccessibilitySize ? 260 : 125), alignment: .leading)], alignment: .leading) {
                ForEach(all, id: \.self) { value in
                    Button { if selected.contains(value) { selected.removeAll { $0 == value } } else if selected.count < limit { selected.append(value) } } label: {
                        Label(displayValue(value), systemImage: selected.contains(value) ? "checkmark.circle.fill" : "plus.circle").font(.subheadline).padding(10).frame(maxWidth: .infinity, alignment: .leading).background(selected.contains(value) ? Palette.softSurface : Palette.card, in: RoundedRectangle(cornerRadius: 14))
                    }.buttonStyle(.plain).accessibilityAddTraits(selected.contains(value) ? .isSelected : [])
                }
            }
            HStack { customField.textFieldStyle(.roundedBorder); Button("Add") { if let value = custom.trimmingCharacters(in: .whitespacesAndNewlines).nonEmpty, !selected.contains(value), selected.count < limit { selected.append(String(value.prefix(80))); custom = "" } }.frame(minHeight: 44).disabled(custom.nonEmpty == nil || selected.count >= limit) }
        }
    }
    private func displayValue(_ value: String) -> String {
        switch value { case "monogamous": "Monogamous"; case "non_monogamous": "Non-monogamous"; case "open": "Open relationship"; case "exploring": "Exploring"; default: value }
    }
    @ViewBuilder private var customField: some View {
        if let focusedField { TextField("Add your own", text: $custom).accessibilityLabel("Add to " + title.lowercased()).focused(focusedField, equals: "custom_" + title) }
        else { TextField("Add your own", text: $custom).accessibilityLabel("Add to " + title.lowercased()) }
    }
}

struct VerificationLink: View {
    @State private var showBrowser = false
    var body: some View {
        Button { showBrowser = true } label: { Label("Complete verification", systemImage: "checkmark.shield").frame(minHeight: 48) }
            .sheet(isPresented: $showBrowser) { MemberBrowser(url: URL(string: "https://intake.verami.app/dashboard/verification")!) }
    }
}
