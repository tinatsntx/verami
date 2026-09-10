import SwiftUI

struct BlockedMembersView: View {
    struct Member: Decodable, Identifiable, Sendable { let id: String; let name: String }
    struct Response: Decodable, Sendable { let items: [Member] }
    @Environment(AppStore.self) private var store
    @State private var members: [Member] = []
    @State private var loading = false
    @State private var error: String?
    @State private var selected: Member?
    var body: some View {
        List {
            Section { Text("Blocking stops introductions and messages between you. Unblocking does not automatically reopen a conversation.").font(.subheadline).foregroundStyle(Palette.secondary) }
            if loading { ProgressView("Loading…") }
            if let error { ErrorNotice(message: error) { Task { await load() } } }
            if members.isEmpty && !loading { Text(store.isPreview ? "No blocked members in this preview." : "You haven’t blocked anyone.").foregroundStyle(Palette.secondary) }
            ForEach(members) { member in HStack { Avatar(name: member.name, size: 38); Text(member.name); Spacer(); Button("Unblock") { selected = member }.frame(minHeight: 44) } }
        }.scrollContentBackground(.hidden).screen().navigationTitle("Blocked members").navigationBarTitleDisplayMode(.inline)
            .task { await load() }
            .confirmationDialog("Unblock this member?", isPresented: Binding(get: { selected != nil }, set: { if !$0 { selected = nil } })) {
                if let member = selected { Button("Unblock \(member.name)") { Task { await unblock(member) } } }
            }
    }
    private func load() async {
        guard !store.isPreview else { return }; loading = true; error = nil; defer { loading = false }
        do { let result: Response = try await store.api.request("/v1/member-blocks"); members = result.items } catch { self.error = error.localizedDescription }
    }
    private func unblock(_ member: Member) async {
        do { let _: OKResponse = try await store.api.request("/v1/member-blocks/" + APIClient.segment(member.id), method: "DELETE"); members.removeAll { $0.id == member.id }; selected = nil }
        catch { self.error = error.localizedDescription }
    }
}
