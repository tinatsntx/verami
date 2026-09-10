import SwiftUI

struct TodayView: View {
    @Environment(AppStore.self) private var store
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 26) {
                HStack(alignment: .center) {
                    HStack(spacing: 7) { VeramiMark(size: 28); Text("verami").font(.system(size: 30, design: .serif)).tracking(-1) }
                    Spacer()
                    Button { store.tab = .you } label: { Avatar(name: store.firstName, size: 43) }.accessibilityLabel("Your profile")
                }.padding(.top, 12)
                VStack(alignment: .leading, spacing: 10) {
                    Eyebrow(text: Date.now.formatted(.dateTime.weekday(.wide).month(.wide).day()))
                    Text("Make room for\nsomething real, \(store.firstName).").font(.system(size: 37, design: .serif)).tracking(-1.2).fixedSize(horizontal: false, vertical: true)
                    Text("Good connections start with a little intention.").font(.subheadline).foregroundStyle(Palette.secondary)
                }
                if let error = store.error { ErrorNotice(message: error) { Task { await store.refresh() } } }
                if store.needsSetup { SetupCard() }
                if store.loading && store.dashboard == nil { ProgressView("Finding your place…").frame(maxWidth: .infinity).padding(30) }
                if let connection = store.connections.first {
                    NavigationLink(value: connection) { featured(connection) }.buttonStyle(.plain)
                } else if !store.loading && !store.needsSetup {
                    EmptyState(icon: "leaf", title: "Good things take intention.", detail: "Your introductions will arrive here. In the meantime, help Vera get to know what matters to you.")
                }
                Button { store.tab = .vera } label: {
                    HStack(alignment: .top, spacing: 16) {
                        Image(systemName: "sparkle").font(.title2).frame(width: 48, height: 48).background(Palette.sage, in: Circle())
                        VStack(alignment: .leading, spacing: 7) {
                            Text("A little help from Vera").font(.system(.title3, design: .serif))
                            Text("An opening line, a date idea, or a fresh perspective. I’m here for you.").font(.subheadline).foregroundStyle(Palette.secondary).multilineTextAlignment(.leading)
                            Text("Let’s talk  ↗").font(.subheadline.weight(.semibold)).padding(.top, 4)
                        }
                    }.padding(22).card()
                }.buttonStyle(.plain).accessibilityIdentifier("askVera")
                VStack(alignment: .leading, spacing: 14) {
                    SectionHeading(title: "A little more you")
                    HStack(spacing: 18) {
                        ZStack {
                            Circle().stroke(Palette.line, lineWidth: 5)
                            Circle().trim(from: 0, to: CGFloat(min(100, max(0, store.dashboard?.profileReadinessPercent ?? 0))) / 100).stroke(Palette.ink, style: StrokeStyle(lineWidth: 5, lineCap: .round)).rotationEffect(.degrees(-90))
                            Image(systemName: "leaf").font(.title3)
                        }.frame(width: 46, height: 46).accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 4) {
                            Text("Your story is taking shape").font(.subheadline.weight(.medium))
                            Text("\(store.dashboard?.profileReadinessPercent ?? 0)% of your profile is complete").font(.caption).foregroundStyle(Palette.secondary)
                        }
                        Spacer(minLength: 0)
                        Button { store.tab = .you } label: { Image(systemName: "arrow.up.right").frame(width: 44, height: 44) }.accessibilityLabel("Complete your profile")
                    }.padding(18).card()
                }
                HStack { Spacer(); Image(systemName: "sun.max"); Text("Less scrolling. More living."); Spacer() }.font(.caption).foregroundStyle(Palette.secondary).padding(.vertical, 8)
            }.padding(.horizontal, 24).padding(.bottom, 26)
        }.screen().toolbar(.hidden, for: .navigationBar)
            .refreshable { await store.refresh() }
            .navigationDestination(for: Connection.self) { ConnectionDetailView(connection: $0) }
    }
    private func featured(_ connection: Connection) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            ConnectionArtwork(compact: true).frame(height: 150).overlay(alignment: .topLeading) { Pill(text: "A thoughtful introduction", icon: "sparkle").padding(18) }
            VStack(alignment: .leading, spacing: 13) {
                HStack {
                    Text("Meet \(connection.partnerName)").font(.system(size: 29, design: .serif)).tracking(-0.6)
                    Spacer()
                    Image(systemName: "arrow.up.right").font(.title3)
                }
                Text(connection.warmIntro?.headline ?? "A new connection to explore.").font(.subheadline).foregroundStyle(Palette.secondary)
                Rectangle().fill(Palette.line).frame(height: 1)
                Label("See what brought you together", systemImage: "heart").font(.caption.weight(.medium))
            }.padding(22)
        }.background(Palette.card).clipShape(RoundedRectangle(cornerRadius: 26)).overlay(RoundedRectangle(cornerRadius: 26).stroke(Palette.line.opacity(0.6), lineWidth: 1))
    }
}

struct SetupCard: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            SectionHeading(title: "Let’s start with you.", subtitle: "Complete your location, profile, and verification on Verami to unlock your introductions. Your progress stays with your account.")
            Link(destination: URL(string: "https://intake.verami.app/intake/account")!) {
                Label("Continue setting up your profile", systemImage: "arrow.up.right").font(.subheadline.weight(.semibold)).frame(minHeight: 44)
            }
        }.padding(22).card()
    }
}
