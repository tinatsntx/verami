import SwiftUI

enum ConversationDestination {
    case vera, connection(Connection)
    var name: String { if case .connection(let connection) = self { return connection.partnerName }; return "Vera" }
    var isVera: Bool { if case .vera = self { return true }; return false }
}

struct ConversationView: View {
    let destination: ConversationDestination
    @Environment(AppStore.self) private var store
    @State private var messages: [Message] = []
    @State private var draft = ""
    @State private var loading = false
    @State private var sending = false
    @State private var error: String?
    @State private var chat: ChatState?
    @State private var showReport = false
    @FocusState private var composing: Bool
    private var canCompose: Bool { destination.isVera || store.isPreview || chat?.canChat == true }
    var body: some View {
        ScrollViewReader { scroll in
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    if destination.isVera { veraIntroduction }
                    if loading { ProgressView("Opening your conversation…").frame(maxWidth: .infinity).padding() }
                    if let error { ErrorNotice(message: error) { Task { await load() } } }
                    if !destination.isVera && !canCompose { consentCard }
                    if messages.isEmpty && !destination.isVera && !loading {
                        VStack(alignment: .leading, spacing: 12) {
                            Eyebrow(text: "A small place to start")
                            if case .connection(let connection) = destination {
                                Text(connection.warmIntro?.conversationStarter ?? "What’s something that made your week a little better?").font(.system(.title2, design: .default)).lineSpacing(3)
                                Button("Use this opening") { draft = connection.warmIntro?.conversationStarter ?? "What’s something that made your week a little better?"; composing = true }.font(.subheadline.weight(.semibold)).frame(minHeight: 44)
                            }
                        }.padding(22).card()
                    }
                    ForEach(messages) { message in
                        HStack {
                            if message.isYou { Spacer(minLength: 36) }
                            VStack(alignment: .leading, spacing: 6) {
                                Text(message.text).font(.body).lineSpacing(4).textSelection(.enabled)
                                if let date = message.createdAt.isoDate { Text(date.formatted(date: .omitted, time: .shortened)).font(.caption2).opacity(0.65) }
                            }.padding(17).foregroundStyle(message.isYou ? Color.white : Palette.ink)
                                .background(message.isYou ? Palette.primary : Palette.card, in: RoundedRectangle(cornerRadius: 20))
                            if !message.isYou { Spacer(minLength: 36) }
                        }.id(message.id).accessibilityIdentifier("message-\(message.id)")
                    }
                    if sending { Label(destination.isVera ? "Vera is thinking…" : "Sending…", systemImage: "ellipsis").font(.caption).foregroundStyle(Palette.secondary) }
                    Color.clear.frame(height: 1).id("bottom")
                }.padding(24)
            }.scrollDismissesKeyboard(.interactively)
                .onChange(of: messages.count) { _, _ in withAnimation { scroll.scrollTo("bottom", anchor: .bottom) } }
                .onChange(of: composing) { _, isFocused in if isFocused { withAnimation { scroll.scrollTo("bottom", anchor: .bottom) } } }
                .refreshable { await load() }
        }.screen().navigationTitle(destination.isVera ? "Your concierge" : destination.name).navigationBarTitleDisplayMode(.inline)
            .safeAreaInset(edge: .bottom) { composer }
            .toolbar {
                if case .connection = destination { ToolbarItem(placement: .topBarTrailing) { Button { showReport = true } label: { Image(systemName: "shield") }.accessibilityLabel("Safety and reporting") } }
            }
            .sheet(isPresented: $showReport) { if case .connection(let connection) = destination { ReportView(connection: connection) } }
            .task { await load() }
    }
    private var veraIntroduction: some View {
        VStack(alignment: .leading, spacing: 20) {
            HStack { Image(systemName: "sparkle").font(.system(size: 32, weight: .light)).frame(width: 66, height: 66).background(Palette.softSurface, in: Circle()); Spacer(); Pill(text: "Your AI concierge") }
            Text("A little guidance.\nA lot more you.").font(.system(size: 35, design: .default)).tracking(-1)
            Text("I’m Vera. Think of me as a thoughtful sounding board for your dating life. You decide what feels right.").font(.subheadline).foregroundStyle(Palette.secondary).lineSpacing(4)
            if messages.isEmpty {
                VStack(spacing: 10) {
                    suggestion("Help me start a conversation", icon: "bubble.left")
                    suggestion("Let’s plan a lovely first date", icon: "sun.max")
                    suggestion("Help my profile feel more like me", icon: "leaf")
                }
            }
        }.padding(.bottom, 10)
    }
    private func suggestion(_ text: String, icon: String) -> some View {
        Button { draft = text; composing = true } label: {
            HStack { Image(systemName: icon).frame(width: 23); Text(text).font(.subheadline); Spacer(); Image(systemName: "arrow.up.right").font(.caption) }.padding(17).frame(maxWidth: .infinity).card()
        }.buttonStyle(.plain)
    }
    private var composer: some View {
        VStack(spacing: 7) {
            HStack(alignment: .bottom, spacing: 10) {
                TextField(destination.isVera ? "Ask Vera anything…" : "A little hello…", text: $draft, axis: .vertical)
                    .lineLimit(1...5).focused($composing).padding(.horizontal, 17).padding(.vertical, 14).background(Palette.card, in: RoundedRectangle(cornerRadius: 24)).overlay(RoundedRectangle(cornerRadius: 24).stroke(Palette.line, lineWidth: 1))
                    .accessibilityIdentifier("messageInput").onChange(of: draft) { _, value in if value.count > 2000 { draft = String(value.prefix(2000)) } }
                Button { Task { await send() } } label: { Image(systemName: "arrow.up").font(.title3.weight(.medium)).foregroundStyle(.white).frame(width: 48, height: 48).background(Palette.primary, in: Circle()) }
                    .disabled(draft.nonEmpty == nil || sending || !canCompose).opacity(draft.nonEmpty == nil || sending || !canCompose ? 0.4 : 1).accessibilityLabel("Send message").accessibilityIdentifier("sendMessage")
            }
            Text(store.isPreview ? "Preview conversations stay on this screen." : destination.isVera ? "AI guidance can be imperfect. Your judgment comes first." : "Kindness goes a long way.").font(.caption2).foregroundStyle(Palette.secondary)
        }.padding(.horizontal, 20).padding(.top, 12).padding(.bottom, 8).background(Palette.canvas)
    }
    private var consentCard: some View {
        VStack(alignment: .leading, spacing: 14) {
            SectionHeading(title: chat?.windowClosed == true ? "This conversation has closed." : "A hello, when you’re both ready.", subtitle: chat?.youConfirmed == true ? "You’ve said yes. Messaging opens when you both agree." : "You choose who you talk to. Let us know if you’d like to connect.")
            if chat?.windowClosed != true && chat?.youConfirmed != true {
                PrimaryButton(title: "I’d like to connect", loading: sending) { Task { await consent() } }
            }
        }.padding(22).card()
    }
    private func load() async {
        guard !loading, !sending else { return }
        error = nil; loading = true
        defer { loading = false }
        if store.isPreview {
            if messages.isEmpty, case .connection(let connection) = destination, let last = connection.lastMessage {
                messages = [Message(id: last.id, text: last.text, isYou: false, createdAt: last.createdAt)]
            }
            return
        }
        do {
            if destination.isVera {
                let result: ConciergeThread = try await store.api.request("/v1/concierge/thread?limit=100")
                messages = result.messages
            } else if case .connection(let connection) = destination {
                let path = "/v1/matches/chat/messages?email=\(APIClient.segment(store.dashboard?.user.email ?? ""))&matchId=\(APIClient.segment(connection.id))&limit=100"
                let result: ChatEnvelope = try await store.api.request(path)
                messages = result.messages.map(\.message); chat = result.chat
            }
        } catch is CancellationError {} catch { self.error = error.localizedDescription }
    }
    private func send() async {
        guard let text = draft.trimmingCharacters(in: .whitespacesAndNewlines).nonEmpty, !sending, canCompose else { return }
        sending = true; error = nil
        defer { sending = false }
        do {
            if store.isPreview {
                messages.append(Message(id: UUID().uuidString, text: text, isYou: true, createdAt: Date().ISO8601Format()))
                if destination.isVera { messages.append(Message(id: UUID().uuidString, text: "Here’s an example of the kind of guidance I can offer: start with something you’re genuinely curious about. A small, specific question often feels warmer than a perfect opening line. What caught your attention?", isYou: false, createdAt: Date().ISO8601Format())) }
            } else if destination.isVera {
                let result: ConciergeReply = try await store.api.request("/v1/concierge/message", method: "POST", body: APIClient.json(["text": text, "mode": "coach"]))
                messages.append(Message(id: UUID().uuidString, text: text, isYou: true, createdAt: Date().ISO8601Format()))
                messages.append(Message(id: result.threadMessage.id, text: result.assistantText, isYou: false, createdAt: result.threadMessage.createdAt))
            } else if case .connection(let connection) = destination {
                let result: ChatSent = try await store.api.request("/v1/matches/chat/messages", method: "POST", body: APIClient.json(["email": store.dashboard?.user.email ?? "", "matchId": connection.id, "body": text]))
                messages.append(result.message.message)
            }
            if draft.trimmingCharacters(in: .whitespacesAndNewlines) == text { draft = ""; composing = false }
        } catch { self.error = error.localizedDescription }
    }
    private func consent() async {
        guard case .connection(let connection) = destination else { return }
        sending = true; error = nil
        defer { sending = false }
        do {
            struct Consent: Encodable { let email: String; let targetUserId: String; let confirm: Bool }
            struct Response: Decodable, Sendable { let chat: ChatState }
            let response: Response = try await store.api.request("/v1/matches/chat/consent", method: "POST", body: APIClient.json(Consent(email: store.dashboard?.user.email ?? "", targetUserId: connection.partnerId, confirm: true)))
            chat = response.chat
        } catch { self.error = error.localizedDescription }
    }
}
