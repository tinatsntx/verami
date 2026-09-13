import SwiftUI

struct CredentialsView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.scenePhase) private var scenePhase
    @State private var claims: [CredentialClaim] = []
    @State private var loading = false
    @State private var loaded = false
    @State private var error: String?
    @State private var adding = false
    @State private var verifying: CredentialClaim?
    @State private var removing: CredentialClaim?
    @State private var deleting = false
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                Image(systemName: "checkmark.seal").font(.system(size: 38, weight: .light)).foregroundStyle(Palette.primary)
                Text("A little more about you.").font(.title)
                Text("Credentials are optional. Share a school, employer, or license claim and manage its verification here.").foregroundStyle(Palette.secondary)
                Text(CredentialClaim.scopeExplanation).font(.subheadline).padding(18).background(Palette.softSurface, in: RoundedRectangle(cornerRadius: 18))
                if loading && !loaded { ProgressView("Opening your credentials…") }
                if let error { ErrorNotice(message: error) { Task { await refresh() } } }
                if loaded && claims.isEmpty { Text("No credentials added yet.").font(.headline).padding(.vertical, 14) }
                ForEach(claims) { claim in
                    VStack(alignment: .leading, spacing: 14) {
                        Label(claim.type.capitalized, systemImage: claim.icon).font(.subheadline).foregroundStyle(Palette.primary)
                        Text(claim.label).font(.title3).fixedSize(horizontal: false, vertical: true)
                        Label(claim.statusLabel, systemImage: claim.status == "verified" ? "checkmark.circle" : "circle.dashed").font(.subheadline)
                        if let domain = claim.domain { Text(domain).font(.subheadline).foregroundStyle(Palette.secondary) }
                        if let state = claim.licenseState { Text("License region: \(state)").font(.caption) }
                        if let number = claim.licenseNumber { Text("Your private license number: \(number)").font(.caption) }
                        if claim.status == "rejected" { Text("This claim was rejected. Contact support for help, or remove it and add corrected details.").font(.caption).foregroundStyle(Palette.secondary) }
                        if claim.canRequestVerification {
                            Button(claim.status == "pending" ? "Check or resend verification" : "Verify email domain") { verifying = claim }.frame(minHeight: 44).accessibilityIdentifier("verifyCredential-\(claim.id)")
                        }
                        Button("Remove credential", role: .destructive) { removing = claim }.frame(minHeight: 44).disabled(deleting).accessibilityIdentifier("removeCredential-\(claim.id)")
                    }.frame(maxWidth: .infinity, alignment: .leading).padding(22).card()
                }
                Button { adding = true } label: { Label("Add credential", systemImage: "plus").frame(maxWidth: .infinity, minHeight: 50) }.buttonStyle(.borderedProminent).tint(Palette.primary).accessibilityIdentifier("addCredential")
                Button(loading ? "Refreshing…" : "Refresh verification status") { Task { await refresh() } }.frame(minHeight: 44).disabled(loading)
                Text("Open the verification link from your email in the browser. Your status refreshes when you return to Verami.").font(.caption).foregroundStyle(Palette.secondary)
            }.padding(24)
        }.screen().navigationTitle("Trust & credentials").navigationBarTitleDisplayMode(.inline)
            .task(id: store.accountID) { await refresh() }
            .onChange(of: scenePhase) { _, phase in if phase == .active { Task { await refresh() } } }
            .onChange(of: store.liveRevision) { Task { await refresh() } }
            .sheet(isPresented: $adding, onDismiss: { Task { await refresh() } }) { AddCredentialView() }
            .sheet(item: $verifying, onDismiss: { Task { await refresh() } }) { claim in VerifyCredentialView(claim: claim) }
            .confirmationDialog("Remove this credential?", isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }), titleVisibility: .visible) {
                if let claim = removing { Button("Remove credential", role: .destructive) { Task { await remove(claim) } }.accessibilityIdentifier("confirmRemoveCredential") }
            }
    }
    private func refresh() async {
        guard !loading else { return }; loading = true; error = nil; defer { loading = false }
        if store.isPreview { claims = store.previewCredentials; loaded = true; return }
        do { let result: CredentialList = try await store.api.request("/v1/credentials"); claims = result.items; loaded = true }
        catch is CancellationError {} catch { self.error = error.localizedDescription }
    }
    private func remove(_ claim: CredentialClaim) async {
        deleting = true; error = nil; defer { deleting = false }
        if store.isPreview { store.previewCredentials.removeAll { $0.id == claim.id }; await refresh(); return }
        do { let _: OKResponse = try await store.api.request("/v1/credentials/" + APIClient.segment(claim.id), method: "DELETE"); await refresh() }
        catch is CancellationError {} catch { self.error = error.localizedDescription }
    }
}

private struct AddCredentialView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    private enum Field: Hashable { case label, domain, region, number }
    @FocusState private var focus: Field?
    @State private var input = CredentialInput()
    @State private var busy = false
    @State private var error: String?
    @State private var discard = false
    var body: some View {
        NavigationStack {
            Form {
                Section("Your claim") {
                    Picker("Type", selection: $input.type) { Text("Education").tag("education"); Text("Employer").tag("employer"); Text("License").tag("license") }
                    TextField("School, employer, or license name", text: $input.label, axis: .vertical).focused($focus, equals: .label).accessibilityIdentifier("credentialLabel")
                    if input.type == "license" { TextField("Issuing state or region", text: optional(\.licenseState)).focused($focus, equals: .region); TextField("License number (private)", text: optional(\.licenseNumber)).focused($focus, equals: .number).textInputAutocapitalization(.never).autocorrectionDisabled() }
                }
                Section {
                    Toggle("Verify access to an email domain", isOn: Binding(get: { input.method == "domain_email" }, set: { input.method = $0 ? "domain_email" : "self_attested"; if !$0 { input.domain = nil } })).accessibilityIdentifier("credentialDomainVerification")
                    if input.method == "domain_email" { TextField("Email domain, e.g. example.edu", text: optional(\.domain)).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled().focused($focus, equals: .domain).accessibilityIdentifier("credentialDomain") }
                    Text(CredentialClaim.scopeExplanation).font(.caption).foregroundStyle(Palette.secondary)
                } header: { Text("Optional verification") } footer: { Text("Adding a claim does not send an email. You choose when to request verification.") }
                if !input.label.isEmpty, let validation = input.validation { Section { Text(validation).foregroundStyle(Palette.accent) } }
                if let error { Section { ErrorNotice(message: error) } }
            }.scrollDismissesKeyboard(.interactively).scrollContentBackground(.hidden).screen().navigationTitle("Add credential").navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItemGroup(placement: .keyboard) { Spacer(); Button("Done") { focus = nil }.accessibilityIdentifier("credentialKeyboardDone") }
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { if !input.label.isEmpty { discard = true } else { dismiss() } }.disabled(busy) }
                    ToolbarItem(placement: .confirmationAction) { Button(busy ? "Saving…" : "Save") { Task { await save() } }.disabled(busy || input.validation != nil).accessibilityIdentifier("saveCredential") }
                }.interactiveDismissDisabled(!input.label.isEmpty || busy)
                .confirmationDialog("Discard this credential?", isPresented: $discard, titleVisibility: .visible) { Button("Discard changes", role: .destructive) { dismiss() } }
        }
    }
    private func optional(_ key: WritableKeyPath<CredentialInput, String?>) -> Binding<String> { Binding(get: { input[keyPath: key] ?? "" }, set: { input[keyPath: key] = $0.nonEmpty }) }
    private func save() async {
        busy = true; error = nil; defer { busy = false }
        var payload = input
        if payload.type != "license" { payload.licenseState = nil; payload.licenseNumber = nil }
        if store.isPreview { store.previewCredentials.insert(payload.previewClaim(), at: 0); dismiss(); return }
        do { let _: CredentialResponse = try await store.api.request("/v1/credentials", method: "POST", body: APIClient.json(payload)); dismiss() }
        catch is CancellationError {} catch { self.error = error.localizedDescription }
    }
}

private struct VerifyCredentialView: View {
    let claim: CredentialClaim
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var email = ""
    @State private var busy = false
    @State private var result: String?
    @State private var error: String?
    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Text(claim.label).font(.title2)
                    Text(CredentialClaim.scopeExplanation).font(.subheadline).foregroundStyle(Palette.secondary)
                    if let domain = claim.domain { Text("Use an email address at \(domain).") }
                    TextField("Your organization email", text: $email).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled().textContentType(.emailAddress).accessibilityIdentifier("credentialEmail")
                    Text("Your verification address and license number are private account details.").font(.caption)
                    Button(busy ? "Sending…" : "Send verification email") { Task { await send() } }.disabled(busy || !email.contains("@") || result != nil).frame(minHeight: 44).accessibilityIdentifier("sendCredentialVerification")
                }
                if let result { Section { Text(result).accessibilityIdentifier("credentialVerificationResult") } }
                if let error { Section { ErrorNotice(message: error) } }
                Section { Text("Open the link in your email to finish in the browser. If it expires, request a fresh link here. Recent requests have a short resend cooldown.").font(.subheadline) }
            }.scrollDismissesKeyboard(.interactively).scrollContentBackground(.hidden).screen().navigationTitle("Verify email domain").navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Done") { dismiss() }.disabled(busy) } }
                .task { email = claim.verificationEmail ?? "" }
        }
    }
    private func send() async {
        busy = true; error = nil; defer { busy = false }
        if store.isPreview {
            if let index = store.previewCredentials.firstIndex(where: { $0.id == claim.id }) { store.previewCredentials[index].status = "pending" }
            result = "Preview only. No verification email was sent."; return
        }
        do {
            struct Sent: Decodable, Sendable { let alreadyVerified: Bool? }
            let response: Sent = try await store.api.request("/v1/credentials/" + APIClient.segment(claim.id) + "/send-verify", method: "POST", body: APIClient.json(["email": email.trimmingCharacters(in: .whitespacesAndNewlines)]))
            result = response.alreadyVerified == true ? "This email domain is already verified. Close this screen to see its latest status." : "Check your email for the verification link. Your status refreshes when you return."
        } catch is CancellationError {} catch { self.error = error.localizedDescription }
    }
}
