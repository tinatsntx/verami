import SwiftUI

struct PrivacyView: View {
    @Environment(AppStore.self) private var store
    @State private var showDelete = false
    @State private var exportBusy = false
    @State private var exportMessage: String?
    @State private var exportFile: URL?
    @State private var error: String?
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                Image(systemName: "hand.raised").font(.system(size: 35, weight: .light)).padding(20).background(Palette.softSurface, in: Circle())
                Text("Your trust matters.").font(.system(size: 35, design: .default)).tracking(-1)
                Text("You decide what you share. You can request a copy of your information or ask us to delete your account from here.").foregroundStyle(Palette.secondary).lineSpacing(4)
                VStack(alignment: .leading, spacing: 18) {
                    Label("Your session is stored in the iPhone’s Keychain.", systemImage: "lock")
                    Label("Conversations and profile details are loaded securely when you need them.", systemImage: "shield")
                    Label("Your relationship reflections support introductions. They aren’t a diagnosis.", systemImage: "leaf")
                }.font(.subheadline).foregroundStyle(Palette.secondary).padding(22).card()
                PrimaryButton(title: "Request a copy of my data", icon: "arrow.down.document", loading: exportBusy) { Task { await exportData() } }.accessibilityIdentifier("requestExport")
                if let exportMessage { Text(exportMessage).font(.subheadline).padding(18).background(Palette.softSurface, in: RoundedRectangle(cornerRadius: 18)).accessibilityIdentifier("exportConfirmation") }
                if let exportFile { ShareLink(item: exportFile) { Label("Save or share your data", systemImage: "square.and.arrow.up").frame(minHeight: 44) } }
                NavigationLink("Blocked members") { BlockedMembersView() }.frame(minHeight: 44)
                if let error { ErrorNotice(message: error) }
                Link("Read our privacy policy ↗", destination: URL(string: "https://www.verami.app/privacy")!).frame(minHeight: 44)
                Link("Read our terms ↗", destination: URL(string: "https://www.verami.app/terms")!).frame(minHeight: 44)
                Divider()
                Button("Delete my account", role: .destructive) { showDelete = true }.frame(maxWidth: .infinity, minHeight: 48).accessibilityIdentifier("deleteAccount")
            }.padding(26)
        }.screen().navigationTitle("Privacy & your account").navigationBarTitleDisplayMode(.inline)
            .onDisappear { if let exportFile { try? FileManager.default.removeItem(at: exportFile); self.exportFile = nil } }
            .sheet(isPresented: $showDelete) { DeleteAccountView() }
    }
    private func exportData() async {
        exportBusy = true; error = nil
        defer { exportBusy = false }
        if store.isPreview { exportMessage = "In your real account, this requests an export of your personal data. No request was sent from this preview."; return }
        do {
            let proof: DataEnvelope<ReauthProof> = try await store.api.request("/v1/account/deletion-requests/reauth", method: "POST", body: APIClient.json(["intent": "export"]))
            let result: DataEnvelope<ExportJob> = try await store.api.request("/v1/account/deletion-export", method: "POST", body: APIClient.json([String: String]()), headers: proof.data.headers)
            if let token = result.data.downloadToken, result.data.status == "ready" {
                let data = try await store.api.data("/v1/account/deletion-export/download/" + APIClient.segment(token))
                let file = FileManager.default.temporaryDirectory.appendingPathComponent("Verami-data-" + UUID().uuidString + ".json")
                try data.write(to: file, options: [.atomic, .completeFileProtection])
                if let previous = exportFile { try? FileManager.default.removeItem(at: previous) }
                exportFile = file; exportMessage = "Your data is ready. Save a copy somewhere private."
            } else { exportMessage = "Your export is being prepared. Request it again shortly to collect it." }
        } catch { self.error = error.localizedDescription }
    }
}

struct DataEnvelope<T: Decodable & Sendable>: Decodable, Sendable { let data: T }
struct ReauthProof: Decodable, Sendable {
    let timestamp: Int64
    let signature: String
    var headers: [String: String] { ["X-Session-Reauth": String(timestamp), "X-Session-Reauth-Signature": signature] }
}
struct ExportJob: Decodable, Sendable { let status: String; let downloadToken: String? }
struct DeletionState: Decodable, Sendable { let status: String; let phase: String; let gracePeriodHours: Int; let executableAt: String? }

struct DeleteAccountView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var confirmation = ""
    @State private var busy = false
    @State private var state: DeletionState?
    @State private var error: String?
    @State private var previewMessage: String?
    @State private var finalConfirmation = false
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    SectionHeading(title: "You’re in control.", subtitle: "Deleting your account removes your profile and personal data, subject to the retention rules in our privacy policy. Some records may need to be kept for active payments, safety, or legal obligations.")
                    Text("Type DELETE to request account deletion.").font(.subheadline)
                    TextField("DELETE", text: $confirmation).textInputAutocapitalization(.characters).autocorrectionDisabled().padding(18).card().accessibilityIdentifier("deleteConfirmation")
                    if let state {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("Request \(state.phase.replacingOccurrences(of: "_", with: " "))").font(.headline)
                            if let date = state.executableAt?.isoDate { Text("Eligible for processing: \(date.formatted(date: .abbreviated, time: .shortened))") }
                            Text("Grace period: \(state.gracePeriodHours) hours.")
                        }.font(.subheadline).padding(18).background(Palette.softSurface, in: RoundedRectangle(cornerRadius: 18))
                    }
                    if let previewMessage { Text(previewMessage).font(.subheadline).foregroundStyle(Palette.secondary).accessibilityIdentifier("previewDeletionResult") }
                    if let error { ErrorNotice(message: error) }
                    Button(role: .destructive) { finalConfirmation = true } label: { Text(busy ? "Requesting…" : "Request account deletion").font(.body.weight(.semibold)).frame(maxWidth: .infinity, minHeight: 54) }.buttonStyle(.bordered)
                        .disabled(confirmation.trimmingCharacters(in: .whitespacesAndNewlines) != "DELETE" || busy || state != nil)
                    Text(store.memberMembership?.deletionGuidance ?? "Review any existing subscription separately before deleting your account. If your billing provider is unclear, contact support@verami.app.").font(.caption).foregroundStyle(Palette.secondary)
                    if !store.isPreview, let url = store.memberMembership?.managementLink { Link("Manage existing billing in PayPal", destination: url).frame(minHeight: 44) }
                }.padding(26)
            }.task { await store.refreshMembership() }.screen().navigationTitle("Account deletion").navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() }.disabled(busy) } }
                .confirmationDialog("Request deletion of your Verami account?", isPresented: $finalConfirmation, titleVisibility: .visible) { Button("Request deletion", role: .destructive) { Task { await delete() } } }
                .interactiveDismissDisabled(busy)
        }
    }
    private func delete() async {
        busy = true; error = nil
        defer { busy = false }
        if store.isPreview { previewMessage = "This is a preview. No account was deleted and no request was sent."; return }
        do {
            let proof: DataEnvelope<ReauthProof> = try await store.api.request("/v1/account/deletion-requests/reauth", method: "POST", body: APIClient.json(["confirmText": confirmation]))
            let response: DataEnvelope<DeletionState> = try await store.api.request("/v1/account/deletion-requests", method: "POST", body: APIClient.json([String: String]()), headers: proof.data.headers)
            state = response.data
        } catch { self.error = error.localizedDescription }
    }
}

struct ReportView: View {
    let connection: Connection
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var reason = "Inappropriate behavior"
    @State private var details = ""
    @State private var busy = false
    @State private var result: String?
    @State private var error: String?
    @State private var confirmBlock = false
    var body: some View {
        NavigationStack {
            Form {
                Section { Text("Your comfort comes first. Reports are reviewed by our team.").font(.system(.title3, design: .default)) }
                Section("Report \(connection.partnerName)") {
                    Picker("Reason", selection: $reason) { ForEach(["Inappropriate behavior", "Fake profile", "Harassment", "Spam or solicitation", "Something else"], id: \.self) { Text($0) } }
                    TextField("Anything else you’d like us to know?", text: $details, axis: .vertical).lineLimit(4...8)
                    Text("\(details.count)/500 characters").font(.caption)
                    Button(busy ? "Submitting…" : "Submit report") { Task { await report() } }.disabled(busy || details.count > 500 || result != nil).frame(minHeight: 44)
                }
                Section { Button("Block \(connection.partnerName)", role: .destructive) { confirmBlock = true }.disabled(busy).frame(minHeight: 44) } footer: { Text("Blocking prevents future messages and introductions between you.") }
                if let result { Section { Text(result).foregroundStyle(Palette.ink).accessibilityIdentifier("reportResult") } }
                if let error { Section { ErrorNotice(message: error) } }
                Section { Text("If you’re in immediate danger, contact local emergency services.").font(.caption).foregroundStyle(Palette.secondary) }
            }.scrollContentBackground(.hidden).screen().navigationTitle("Safety & support").navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Done") { dismiss() }.disabled(busy) } }
                .confirmationDialog("Block \(connection.partnerName)?", isPresented: $confirmBlock, titleVisibility: .visible) { Button("Block this person", role: .destructive) { Task { await block() } } }
        }
    }
    private func report() async {
        busy = true; error = nil; defer { busy = false }
        if store.isPreview { result = "Preview only. No report was sent."; return }
        do {
            struct ReportResult: Decodable, Sendable { let ok: Bool; let reference: String? }
            let response: ReportResult = try await store.api.request("/v1/reports", method: "POST", body: APIClient.json(["targetType": "profile", "targetId": connection.partnerId, "reason": reason, "details": details]))
            result = "Thank you. Your report was received." + (response.reference.map { " Reference: \($0)." } ?? "")
        } catch { self.error = error.localizedDescription }
    }
    private func block() async {
        busy = true; error = nil; defer { busy = false }
        if store.isPreview { result = "Preview only. No one was blocked."; return }
        do {
            let _: OKResponse = try await store.api.request("/v1/member-blocks", method: "POST", body: APIClient.json(["targetUserId": connection.partnerId]))
            result = "This person has been blocked."
            await store.refresh()
        } catch { self.error = error.localizedDescription }
    }
}
