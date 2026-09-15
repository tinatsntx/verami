import SwiftUI

struct TodayView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dynamicTypeSize) private var typeSize
    @ScaledMetric(relativeTo: .largeTitle) private var headingSize = 32
    @State private var featuredProfile: Profile?
    private var connection: Connection? {
        let connections = store.dashboard?.messages.matches ?? []
        return connections.first { $0.unread && !$0.introWindowClosed } ?? connections.first { !$0.introWindowClosed } ?? connections.first
    }
    private var nextAction: NextBestAction? {
        store.dashboard?.nextBestActions?.filter { $0.category != "membership" }.min { $0.priority < $1.priority }
    }
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                HStack {
                    VeramiWordmark(size: 30).accessibilityIdentifier("todayWordmark")
                    Spacer()
                    Button { store.tab = .you } label: { Avatar(name: store.firstName, size: 42) }.accessibilityLabel("Your profile")
                }.padding(.top, 10)
                VStack(alignment: .leading, spacing: 8) {
                    Eyebrow(text: Date.now.formatted(.dateTime.weekday(.wide).month(.wide).day()))
                    Text(store.needsSetup ? "A good place\nto begin." : "A little possibility,\n\(store.firstName).").font(.system(size: headingSize, weight: .bold)).tracking(-0.8).fixedSize(horizontal: false, vertical: true)
                    Text(connection == nil ? "There’s no need to rush a good connection." : "Make time for the person, one conversation at a time.").font(.subheadline).foregroundStyle(Palette.secondary)
                }
                if let error = store.error { ErrorNotice(message: error) { Task { await store.refresh() } } }
                if store.needsSetup { SetupCard() }
                else if let nextAction { NextStepCard(action: nextAction) }
                if store.loading && store.dashboard == nil {
                    ProgressView("Opening your day…").frame(maxWidth: .infinity).padding(40)
                }
                if let connection {
                    spotlight(connection, primary: !store.needsSetup && nextAction == nil)
                } else if !store.loading && !store.needsSetup {
                    VStack(spacing: 16) {
                        EmptyState(icon: "leaf", title: "A little room for possibility.", detail: "We’ll let you know when a thoughtful introduction is ready. Your preferences help us understand who you’d like to meet.")
                        if store.isPreview || store.configuration?.preferencesEnabled == true {
                            NavigationLink("Revisit your preferences") { PreferencesView() }.buttonStyle(VeramiActionStyle(prominent: false))
                        }
                    }
                }
                NavigationLink {
                    ConversationView(destination: .vera, contextConnection: connection, initialDraft: connection.map { "Help me find a thoughtful way to continue my conversation with \($0.partnerName)." }, initialMode: connection == nil ? .coach : .comms)
                } label: {
                    HStack(alignment: .top, spacing: 14) {
                        Image(systemName: "sparkle").font(.title2).foregroundStyle(Palette.interactive).frame(width: 46, height: 46).background(Palette.softSurface, in: Circle())
                        VStack(alignment: .leading, spacing: 6) {
                            Text("A little help from Vera").font(.headline)
                            Text(connection == nil ? "Talk through what you’re looking for." : "Find your words. Stay yourself.").font(.subheadline).foregroundStyle(Palette.secondary)
                        }
                        Spacer(minLength: 0)
                        Image(systemName: "chevron.right").font(.caption).padding(.top, 8)
                    }.padding(20).card()
                }.buttonStyle(.plain).accessibilityIdentifier("askVera")
                Button { store.tab = .you } label: {
                    HStack(spacing: 14) {
                        Image(systemName: "person.crop.circle").font(.title2).foregroundStyle(Palette.interactive)
                        VStack(alignment: .leading, spacing: 4) {
                            Text("Keep your story current").font(.subheadline.weight(.semibold))
                            Text("\(store.dashboard?.profileReadinessPercent ?? 0)% of your profile is complete").font(.caption).foregroundStyle(Palette.secondary)
                        }
                        Spacer(minLength: 0)
                        Image(systemName: "arrow.up.right").font(.subheadline)
                    }.padding(.vertical, 8).frame(minHeight: 52).contentShape(Rectangle())
                }.buttonStyle(.plain).accessibilityLabel("Complete your profile")
                Text("A thoughtful pace. A real connection.").font(.caption).foregroundStyle(Palette.secondary).frame(maxWidth: .infinity).padding(.vertical, 8)
            }.padding(.horizontal, 22).padding(.bottom, 24)
        }.screen().toolbar(.hidden, for: .navigationBar)
            .refreshable { await store.refresh() }
            .task(id: "\(store.accountID)-\(connection?.id ?? "")") {
                featuredProfile = nil
                guard let connection else { return }
                if store.isPreview { featuredProfile = PreviewContent.profile(for: connection); return }
                let account = store.accountID
                do {
                    let result: ProfileEnvelope = try await store.api.request("/v1/me/matches/\(APIClient.segment(connection.id))/profile")
                    guard account == store.accountID, !Task.isCancelled else { return }
                    featuredProfile = result.profile
                } catch {}
            }
            .navigationDestination(for: Connection.self) { ConnectionDetailView(connection: $0) }
    }
    private func spotlight(_ connection: Connection, primary: Bool) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            ZStack(alignment: .bottomLeading) {
                ProfileArtwork(profile: featuredProfile, fallbackPhoto: connection.photos?.first)
                LinearGradient(colors: [.clear, .black.opacity(0.72)], startPoint: .center, endPoint: .bottom)
                VStack(alignment: .leading, spacing: 5) {
                    Text(connection.partnerName + (featuredProfile?.age.map { ", \($0)" } ?? "")).font(.title.bold())
                    if let location = featuredProfile?.location.nonEmpty { Label(location, systemImage: "mappin").font(.subheadline) }
                }.foregroundStyle(.white).padding(22)
            }.frame(height: typeSize.isAccessibilitySize ? 320 : 285).clipped()
                .overlay(alignment: .topLeading) { Pill(text: connection.lastMessage == nil ? "An introduction for you" : "Your conversation", icon: connection.lastMessage == nil ? "sparkle" : "bubble.left").padding(16) }
            VStack(alignment: .leading, spacing: 16) {
                if let message = connection.lastMessage, message.isYou == false, !connection.introWindowClosed {
                    VStack(alignment: .leading, spacing: 7) {
                        Text("\(connection.partnerName) wrote").font(.caption.weight(.semibold)).foregroundStyle(Palette.secondary)
                        Text("“\(message.text)”").font(.body).lineSpacing(3).lineLimit(typeSize.isAccessibilitySize ? nil : 3)
                    }
                } else {
                    Text(connection.warmIntro?.headline ?? "A new person to get to know.").font(.headline)
                }
                if primary && connection.lastMessage != nil && !connection.introWindowClosed {
                    NavigationLink { ConversationView(destination: .connection(connection)) } label: {
                        Label(connection.unread ? "Reply to \(connection.partnerName)" : "Continue your conversation", systemImage: "arrow.right")
                    }.buttonStyle(VeramiActionStyle()).accessibilityIdentifier("todayPrimaryAction")
                    NavigationLink(value: connection) { Text("Get to know \(connection.partnerName)").font(.subheadline.weight(.medium)).frame(maxWidth: .infinity, minHeight: 44) }.accessibilityIdentifier("todayProfile")
                } else {
                    NavigationLink(value: connection) { Label("Meet \(connection.partnerName)", systemImage: "arrow.right") }.buttonStyle(VeramiActionStyle(prominent: primary)).accessibilityIdentifier("todayPrimaryAction")
                }
            }.padding(20)
        }.background(Palette.card).clipShape(RoundedRectangle(cornerRadius: 26)).overlay(RoundedRectangle(cornerRadius: 26).stroke(Palette.line.opacity(0.6), lineWidth: 1))
    }
}

struct SetupCard: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            SettingsIntro(icon: "person.crop.circle.badge.plus", title: "Let’s start with you.", detail: "Your preferences, a few photos, and verification. We’ll save your place as you go.")
            NavigationLink { OnboardingView() } label: { Label("Continue your profile", systemImage: "arrow.right") }.buttonStyle(VeramiActionStyle()).accessibilityIdentifier("continueProfile")
        }.padding(22).card()
    }
}

struct NextStepCard: View {
    let action: NextBestAction
    @Environment(AppStore.self) private var store
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Eyebrow(text: "Your next step")
            Text(action.title).font(.title2.bold())
            Text(action.detail).font(.subheadline).foregroundStyle(Palette.secondary)
            Group {
                if action.category == "verification" { VerificationLink() }
                else if action.category == "assessment" { NavigationLink(action.ctaLabel) { AssessmentView() } }
                else { Button(action.ctaLabel) { store.tab = action.category == "profile" ? .you : .connections } }
            }.buttonStyle(VeramiActionStyle())
            NavigationLink("Talk it through with Vera") { ConversationView(destination: .vera, initialDraft: action.conciergePrompt, initialMode: VeraMode(rawValue: action.conciergeMode)) }.font(.subheadline).frame(minHeight: 44)
        }.padding(22).card()
    }
}
