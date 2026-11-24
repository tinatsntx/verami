import SwiftUI

enum ConversationDestination {
    case vera, connection(Connection)
    var name: String { if case .connection(let connection) = self { return connection.partnerName }; return "Vera" }
    var isVera: Bool { if case .vera = self { return true }; return false }
}

struct ConversationView: View {
    let destination: ConversationDestination
    var contextConnection: Connection? = nil
    var initialDraft: String? = nil
    var initialMode: VeraMode? = nil
    @State private var mode: VeraMode = .coach
    @State private var cards: [VeraActionCard] = []
    @State private var chosenCard: VeraActionCard?
    @State private var chosenConnectionID = ""
    /// The connection Vera's current cards were written for; the picker may have moved on since.
    @State private var cardsConnectionID = ""
    @Environment(AppStore.self) private var store
    @State private var messages: [Message] = []
    @State private var savedDraft = ConversationDrafts.Draft()
    private var draft: String { get { savedDraft.text } nonmutating set { savedDraft.text = newValue } }
    private var conversationID: String { if case .connection(let connection) = destination { return connection.id }; return "vera" }
    @State private var nextCursor: String?
    @State private var scrolledBack = false
    @State private var scrollRevision = 0
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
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
                    if nextCursor != nil { Button("Earlier messages") { Task { scrolledBack = true; await load(older: true) } }.disabled(loading).frame(maxWidth: .infinity, minHeight: 44) }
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
                    if destination.isVera {
                        ForEach(cards) { card in
                            VStack(alignment: .leading, spacing: 10) {
                                Eyebrow(text: card.kind == "message_draft" ? "A possible opening" : card.kind == "plan_idea" ? "A date idea" : card.kind == "profile_draft" ? "In your words" : "Something to consider")
                                Text(card.text).font(.body).lineSpacing(4)
                                Button("Review & edit") { chosenCard = card }.frame(minHeight: 44)
                                Text("Only you decide what to share.").font(.caption).foregroundStyle(Palette.secondary)
                            }.padding(20).card()
                        }
                    }
                    if sending { Label(destination.isVera ? "Vera is thinking…" : "Sending…", systemImage: "ellipsis").font(.caption).foregroundStyle(Palette.secondary) }
                    if savedDraft.pendingText != nil && !sending {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("Waiting to send").font(.headline)
                            Text(savedDraft.pendingText ?? "").font(.subheadline)
                            HStack(spacing: 18) {
                                Button("Retry this message") { Task { await send() } }.disabled(!canCompose).frame(minHeight: 44)
                                Button("Don’t send", role: .destructive) { discardPending() }.frame(minHeight: 44)
                            }
                            Text("Retry keeps the same message identifier, so it won’t send twice.").font(.caption).foregroundStyle(Palette.secondary)
                        }.padding(18).card()
                    }
                    if scrolledBack { Button("Latest messages") { scrolledBack = false; scrollRevision += 1; Task { await load() } }.frame(maxWidth: .infinity, minHeight: 44) }
                    Color.clear.frame(height: 1).id("bottom")
                }.padding(24)
            }.scrollDismissesKeyboard(.interactively)
                .onScrollPhaseChange { _, phase in if phase == .interacting { scrolledBack = true } }
                .onChange(of: scrollRevision) { _, _ in withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) { scroll.scrollTo("bottom", anchor: .bottom) } }
                .onChange(of: composing) { _, isFocused in if isFocused { withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) { scroll.scrollTo("bottom", anchor: .bottom) } } }
                .refreshable { await load() }
        }.screen().navigationTitle(destination.isVera ? "Your concierge" : destination.name).navigationBarTitleDisplayMode(.inline)
            .safeAreaInset(edge: .bottom) { composer }
            .toolbar {
                if case .connection(let connection) = destination {
                    ToolbarItem(placement: .topBarTrailing) { NavigationLink { DateJourneyView(connection: connection) } label: { Image(systemName: "calendar") }.accessibilityLabel("Your date plan") }
                    ToolbarItem(placement: .topBarLeading) { NavigationLink { ConversationView(destination: .vera, contextConnection: connection, initialMode: .comms) } label: { Image(systemName: "sparkle") }.accessibilityLabel("Ask Vera about this connection") }
                }
                if case .connection = destination { ToolbarItem(placement: .topBarTrailing) { Button { showReport = true } label: { Image(systemName: "shield") }.accessibilityLabel("Safety and reporting") } }
            }
            .sheet(isPresented: $showReport) { if case .connection(let connection) = destination { ReportView(connection: connection) } }
            .task(id: store.accountID) {
                guard !store.accountID.isEmpty else { return }
                if !store.isPreview { savedDraft = store.drafts.read(account: store.accountID, conversation: conversationID) }
                if draft.isEmpty, let initialDraft { draft = String(initialDraft.prefix(destination.isVera ? 2000 : 1000)) }
                if let initialMode { mode = initialMode }
                if let pendingMode = savedDraft.pendingMode, let selectedMode = VeraMode(rawValue: pendingMode) { mode = selectedMode }
                chosenConnectionID = savedDraft.pendingConnectionID ?? contextConnection?.id ?? ""
                await load()
            }
            .sheet(item: $chosenCard) { card in
                VeraCardReview(card: card, connection: contextConnection ?? store.connections.first(where: { $0.id == cardsConnectionID }))
            }
            .onChange(of: savedDraft) { _, _ in persistDraft() }
            .onChange(of: store.liveRevision) { _, _ in Task { await load() } }
            .onChange(of: store.phase) { _, phase in if phase == .welcome { messages = []; savedDraft = .init() } }
    }
    private var veraIntroduction: some View {
        VStack(alignment: .leading, spacing: 20) {
            HStack { Image(systemName: "sparkle").font(.system(size: 32, weight: .light)).frame(width: 66, height: 66).background(Palette.softSurface, in: Circle()); Spacer(); Pill(text: "Your AI concierge") }
            Text("A little guidance.\nA lot more you.").font(.system(size: 35, design: .default)).tracking(-1)
            Text("I’m Vera. Think of me as a thoughtful sounding board for your dating life. You decide what feels right.").font(.subheadline).foregroundStyle(Palette.secondary).lineSpacing(4)
            Picker("What would help?", selection: $mode) { ForEach(VeraMode.allCases) { Text($0.title).tag($0) } }.pickerStyle(.menu).disabled(savedDraft.pendingText != nil).accessibilityIdentifier("veraMode")
            if let contextConnection { Label("Thinking about your connection with \(contextConnection.partnerName)", systemImage: "person.2").font(.caption).foregroundStyle(Palette.secondary) }
            else if !store.connections.isEmpty { Picker("Connection (optional)", selection: $chosenConnectionID) { Text("My dating journey").tag(""); ForEach(store.connections) { Text($0.partnerName).tag($0.id) } }.pickerStyle(.menu).disabled(savedDraft.pendingText != nil) }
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
        Button { mode = icon == "bubble.left" ? .comms : icon == "sun.max" ? .planner : .profile; draft = text; composing = true } label: {
            HStack { Image(systemName: icon).frame(width: 23); Text(text).font(.subheadline); Spacer(); Image(systemName: "arrow.up.right").font(.caption) }.padding(17).frame(maxWidth: .infinity).card()
        }.buttonStyle(.plain)
    }
    private var composer: some View {
        VStack(spacing: 7) {
            HStack(alignment: .bottom, spacing: 10) {
                TextField(destination.isVera ? "Ask Vera anything…" : "A little hello…", text: $savedDraft.text, axis: .vertical)
                    .lineLimit(1...5).focused($composing).padding(.horizontal, 17).padding(.vertical, 14).background(Palette.card, in: RoundedRectangle(cornerRadius: 24)).overlay(RoundedRectangle(cornerRadius: 24).stroke(Palette.line, lineWidth: 1))
                    .accessibilityIdentifier("messageInput").onChange(of: draft) { _, value in let limit = destination.isVera ? 2000 : 1000; if value.count > limit { draft = String(value.prefix(limit)) } }
                Button { Task { await send() } } label: { Image(systemName: "arrow.up").font(.title3.weight(.medium)).foregroundStyle(.white).frame(width: 48, height: 48).background(Palette.primary, in: Circle()) }
                    .disabled((draft.nonEmpty == nil && savedDraft.pendingText == nil) || sending || !canCompose).opacity((draft.nonEmpty == nil && savedDraft.pendingText == nil) || sending || !canCompose ? 0.4 : 1).accessibilityLabel("Send message").accessibilityIdentifier("sendMessage")
            }
            Text(store.isPreview ? "Preview conversations stay on this screen." : store.liveStatus.hasPrefix("Reconnecting") ? store.liveStatus : destination.isVera ? "AI guidance can be imperfect. Your judgment comes first." : "Kindness goes a long way.").font(.caption2).foregroundStyle(Palette.secondary)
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
    private func persistDraft() {
        guard !store.isPreview, store.phase == .member else { return }
        do { try store.drafts.save(savedDraft, account: store.accountID, conversation: conversationID) }
        catch { self.error = "Your draft couldn’t be saved on this device. Keep this conversation open and try again." }
    }
    private func load(older: Bool = false) async {
        guard !loading, !sending else { return }
        let account = store.accountID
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
                let suffix = older ? "&before=\(APIClient.segment(nextCursor ?? ""))" : ""
                let result: ConciergeThread = try await store.api.request("/v1/concierge/thread?limit=100" + suffix)
                guard store.accountID == account, store.phase == .member, !Task.isCancelled else { return }
                messages = Message.merging(messages, result.messages)
                if older || nextCursor == nil && messages.count <= 100 { nextCursor = result.thread.nextCursor }
            } else if case .connection(let connection) = destination {
                let path = "/v1/matches/chat/messages?matchId=\(APIClient.segment(connection.id))&limit=100" + (older ? "&before=\(APIClient.segment(nextCursor ?? ""))" : "")
                let result: ChatEnvelope = try await store.api.request(path)
                guard store.accountID == account, store.phase == .member, !Task.isCancelled else { return }
                messages = Message.merging(messages, result.messages.map(\.message)); chat = result.chat
                if older || nextCursor == nil && messages.count <= 100 { nextCursor = result.nextCursor }
                if !older && !scrolledBack, let newest = result.messages.last {
                    let marked: OKResponse? = try? await store.api.request("/v1/me/matches/\(connection.id)/read", method: "POST", body: APIClient.json(["messageId": newest.id]))
                    if marked?.ok == true { await store.conversationRead(connection.id) }
                }
            }
            if !scrolledBack { scrollRevision += 1 }
        } catch is CancellationError {} catch {
            guard account == store.accountID else { return }
            if case APIError.unauthorized = error { await store.signOut() }
            else if case APIError.server(404, _) = error { messages = []; chat = nil; savedDraft = .init(); self.error = "This connection is no longer available." }
            else { self.error = error.localizedDescription }
        }
    }
    private func send() async {
        guard !sending, canCompose else { return }
        let account = store.accountID
        if savedDraft.pendingText == nil { savedDraft.pendingMode = mode.rawValue; savedDraft.pendingConnectionID = chosenConnectionID }
        guard let (text, requestID) = savedDraft.prepare() else { return }
        let requestConnectionID = savedDraft.pendingConnectionID ?? ""
        if !store.isPreview {
            do { try store.drafts.save(savedDraft, account: store.accountID, conversation: conversationID) }
            catch { self.error = "Your message couldn’t be saved for retry. Please try again."; return }
        }
        sending = true; error = nil
        defer { sending = false }
        do {
            if store.isPreview {
                messages.append(Message(id: UUID().uuidString, text: text, isYou: true, createdAt: Date().ISO8601Format()))
                if destination.isVera {
                    cardsConnectionID = requestConnectionID
                    cards = [.init(id: UUID().uuidString, kind: mode == .comms ? "message_draft" : mode == .planner ? "plan_idea" : mode == .profile ? "profile_draft" : "reflection", text: mode == .planner ? "A relaxed coffee and a browse around a local bookshop." : mode == .profile ? "Curious about the world, happiest with a good book and an unhurried walk." : "What’s a little thing that made your week better?", trackingId: "preview", requiresConfirm: true)]
                    messages.append(Message(id: UUID().uuidString, text: "Here’s an example of the kind of guidance I can offer: start with something you’re genuinely curious about. A small, specific question often feels warmer than a perfect opening line. What caught your attention?", isYou: false, createdAt: Date().ISO8601Format())) }
            } else if destination.isVera {
                struct Request: Encodable { let text: String; let mode: String; let clientRequestId: String; let context: [String: String] }
                let result: ConciergeReply = try await store.api.request("/v1/concierge/message", method: "POST", body: APIClient.json(Request(text: text, mode: savedDraft.pendingMode ?? mode.rawValue, clientRequestId: requestID, context: (savedDraft.pendingConnectionID ?? "").isEmpty ? [:] : ["matchId": savedDraft.pendingConnectionID!])))
                guard account == store.accountID, store.phase == .member else { return }
                cards = result.actionCards ?? []; cardsConnectionID = requestConnectionID
                let sentMessage = Message(id: result.requestMessage?.id ?? UUID().uuidString, text: text, isYou: true, createdAt: result.requestMessage?.createdAt ?? Date().ISO8601Format())
                messages = Message.merging(messages, [sentMessage, Message(id: result.threadMessage.id, text: result.assistantText, isYou: false, createdAt: result.threadMessage.createdAt)])
            } else if case .connection(let connection) = destination {
                let result: ChatSent = try await store.api.request("/v1/matches/chat/messages", method: "POST", body: APIClient.json(["email": store.email, "matchId": connection.id, "body": text, "clientRequestId": requestID]))
                guard account == store.accountID, store.phase == .member else { return }
                messages = Message.merging(messages, [result.message.message])
            }
            savedDraft.sent(); composing = false; scrolledBack = false; scrollRevision += 1; persistDraft()
        } catch {
            guard account == store.accountID else { return }
            // These will fail the same way on every retry: the chat window closed (410) or Vera already
            // used this request id (409). Release the message so the composer isn't stuck behind it.
            if case APIError.server(let status, _) = error, [400, 403, 404, 409, 410, 422].contains(status) { clearPending() }
            self.error = error.localizedDescription
        }
    }
    private func clearPending() {
        savedDraft.pendingText = nil; savedDraft.requestID = nil; savedDraft.pendingMode = nil; savedDraft.pendingConnectionID = nil; persistDraft()
    }
    /// Gives up on a message that is waiting to send. Its text goes back to the composer if that is empty.
    private func discardPending() {
        if draft.nonEmpty == nil, let pending = savedDraft.pendingText { draft = pending }
        clearPending()
    }
    private func consent() async {
        guard case .connection(let connection) = destination else { return }
        sending = true; error = nil
        defer { sending = false }
        do {
            struct Consent: Encodable { let email: String; let targetUserId: String; let confirm: Bool }
            struct Response: Decodable, Sendable { let chat: ChatState }
            let response: Response = try await store.api.request("/v1/matches/chat/consent", method: "POST", body: APIClient.json(Consent(email: store.email, targetUserId: connection.partnerId, confirm: true)))
            chat = response.chat
        } catch { self.error = error.localizedDescription }
    }
}
