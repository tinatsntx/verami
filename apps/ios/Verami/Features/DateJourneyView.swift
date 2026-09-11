import SwiftUI
import EventKit
import EventKitUI

struct DateJourneyView: View {
    let connection: Connection
    var suggestedActivity: String? = nil
    @Environment(AppStore.self) private var store
    @State private var journey = DateJourney(canPlan: false, plan: nil)
    @State private var loading = true
    @State private var busy = false
    @State private var error: String?
    @State private var editing = false
    @State private var cancelConfirmation = false
    @State private var calendar = false
    @State private var reflection = false
    @State private var haptic = 0
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                HStack { Eyebrow(text: "From hello to a little adventure"); Spacer(); Image(systemName: "sun.max").foregroundStyle(Palette.coral).font(.title) }
                Text("Make a little\nroom for each other.").font(.largeTitle.bold()).tracking(-1).fixedSize(horizontal: false, vertical: true)
                Text("Your plans with \(connection.partnerName)").font(.subheadline).foregroundStyle(Palette.secondary)
                if loading { ProgressView("Opening your date plan…") }
                if let error { ErrorNotice(message: error) { Task { await load() } } }
                if let plan = journey.plan {
                    planCard(plan)
                    if !plan.isCancelled && !plan.isPast && journey.canPlan {
                        if plan.yourResponse != "confirm_interest" { PrimaryButton(title: "These details work for me", loading: busy) { Task { await perform("respond", fields: ["intent": .string("confirm_interest")]) } }.accessibilityIdentifier("acceptDatePlan") }
                        HStack {
                            Button("Suggest a change") { editing = true }.frame(maxWidth: .infinity, minHeight: 48)
                            Menu("More options") {
                                Button("I need another time") { Task { await perform("respond", fields: ["intent": .string("need_different_time")]) } }
                                Button("I’d like more conversation first") { Task { await perform("respond", fields: ["intent": .string("need_more_chat_first")]) } }
                                Button("This plan isn’t for me") { Task { await perform("respond", fields: ["intent": .string("not_interested_in_this_plan")]) } }
                                Button("Cancel this plan", role: .destructive) { cancelConfirmation = true }
                            }.frame(maxWidth: .infinity, minHeight: 48)
                        }
                    }
                    if !plan.isCancelled, let date = plan.startsAt?.isoDate, abs(date.timeIntervalSinceNow) < 86400 {
                        VStack(alignment: .leading, spacing: 14) {
                            SectionHeading(title: "A quick check-in", subtitle: "Keep each other in the loop.")
                            if let check = plan.partnerCheckIn { Text(partnerCheckIn(check)).font(.subheadline).foregroundStyle(Palette.secondary) }
                            Button("We’re still on") { Task { await perform("check_in", fields: ["kind": .string("still_on")]) } }.frame(minHeight: 44)
                            Button("I’m running a little late") { Task { await perform("check_in", fields: ["kind": .string("running_late")]) } }.frame(minHeight: 44)
                            Button("I need to change the time") { Task { await perform("check_in", fields: ["kind": .string("need_new_time")]) } }.frame(minHeight: 44)
                            if plan.yourCheckIn != nil { Label("Your check-in is saved", systemImage: "checkmark.circle").font(.caption) }
                        }.padding(22).card()
                    }
                    if plan.isPast && !plan.isCancelled {
                        VStack(alignment: .leading, spacing: 16) {
                            Eyebrow(text: "Just between you and Verami")
                            Text("How did it feel?").font(.title2)
                            Text("Your notes and ratings stay private. Interest in another date is shared only through the mutual-consent process.").font(.subheadline).foregroundStyle(Palette.secondary)
                            Button(plan.currentUserFeedback == nil ? "Reflect on your date" : "Review your private reflection") { reflection = true }.frame(minHeight: 48).accessibilityIdentifier("dateReflection")
                            if let guidance = plan.outcomeAlignment { Text(guidance.title).font(.headline); Text(guidance.summary).font(.subheadline).foregroundStyle(Palette.secondary) }
                            if let guidance = plan.nextStepAlignment { Text(guidance.title).font(.headline); Text(guidance.summary).font(.subheadline).foregroundStyle(Palette.secondary) }
                            if plan.viewerNextStep?.needsReview == true { Button("I’ve reviewed my next-step guidance") { Task { await perform("review_next_step") } }.frame(minHeight: 44) }
                            if plan.viewerNextStep?.canRespond == true {
                                Menu("What feels right next?") {
                                    Button("Help with another date") { Task { await perform("next_step", fields: ["intent": .string("help_me_plan_second_date")]) } }
                                    Button("More conversation first") { Task { await perform("next_step", fields: ["intent": .string("i_want_more_chat_first")]) } }
                                    Button("I need more time") { Task { await perform("next_step", fields: ["intent": .string("not_ready_yet")]) } }
                                    Button("Help me close kindly") { Task { await perform("next_step", fields: ["intent": .string("help_me_close_kindly")]) } }
                                }.frame(minHeight: 48)
                            }
                        }.padding(22).background(Palette.softSurface, in: RoundedRectangle(cornerRadius: 24))
                    }
                }
                if !loading && (journey.plan == nil || journey.plan?.isCancelled == true || journey.plan?.isPast == true) {
                    if journey.canPlan { PrimaryButton(title: "Suggest a date", icon: "plus") { editing = true }.accessibilityIdentifier("suggestDate") }
                    else { EmptyState(icon: "bubble.left.and.bubble.right", title: "Start with a mutual hello.", detail: "Date planning opens when you both choose to connect.") }
                }
                NavigationLink { ConversationView(destination: .vera, contextConnection: connection, initialDraft: "Help us think of a relaxed first date. Ask about any preferences or availability you don’t know.", initialMode: .planner) } label: { Label("Find an idea with Vera", systemImage: "sparkle").frame(minHeight: 48) }
                Text("A public place, your own way home, and a pace that feels comfortable.").font(.caption).foregroundStyle(Palette.secondary)
            }.padding(24)
        }.screen().navigationTitle("Your date").navigationBarTitleDisplayMode(.inline)
            .disabled(busy).sensoryFeedback(.success, trigger: haptic)
            .task { await load() }.refreshable { await load() }
            .onChange(of: store.liveRevision) { _, _ in Task { await load() } }
            .sheet(isPresented: $editing) { DatePlanEditor(plan: journey.plan, suggestion: suggestedActivity) { activity, venue, date in
                await perform("propose", fields: ["activity": .string(activity), "venue": .string(venue), "startsAt": .string(date.ISO8601Format())])
                return error == nil
            } }
            .sheet(isPresented: $reflection) { if let plan = journey.plan { DateReflection(plan: plan) { fields in await perform("feedback", fields: fields); return error == nil } outcome: { intent in await perform("outcome", fields: ["intent": .string(intent)]); return error == nil } } }
            .sheet(isPresented: $calendar) { if let plan = journey.plan { DateCalendarEditor(plan: plan) } }
            .confirmationDialog("Cancel this date plan? Your connection will see the cancellation.", isPresented: $cancelConfirmation, titleVisibility: .visible) { Button("Cancel date plan", role: .destructive) { Task { await perform("cancel") } } }
    }
    private func planCard(_ plan: JourneyPlan) -> some View {
        VStack(alignment: .leading, spacing: 18) {
            Label(plan.statusTitle, systemImage: plan.sharedStatus == "agreed" ? "checkmark.circle" : plan.isCancelled ? "calendar.badge.minus" : "calendar").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.accent)
            Text(plan.activity ?? "A little time together").font(.title.bold())
            if let date = plan.startsAt?.isoDate { Label(date.formatted(date: .abbreviated, time: .shortened), systemImage: "clock").font(.body); Text(TimeZone.current.abbreviation(for: date) ?? TimeZone.current.identifier).font(.caption).foregroundStyle(Palette.secondary) }
            if let venue = plan.venue { Label(venue, systemImage: "mappin.and.ellipse").font(.body) }
            Text(plan.statusDetail).font(.subheadline).foregroundStyle(Palette.secondary)
            if !plan.isCancelled {
                HStack {
                    if let venue = plan.venue, let url = mapsURL(venue) { Link("Maps", destination: url).frame(maxWidth: .infinity, minHeight: 48) }
                    if plan.sharedStatus == "agreed" { Button("Calendar") { calendar = true }.frame(maxWidth: .infinity, minHeight: 48) }
                }
            }
        }.padding(24).background(Palette.coralSurface, in: RoundedRectangle(cornerRadius: 26)).accessibilityIdentifier("sharedDatePlan")
    }
    private func mapsURL(_ venue: String) -> URL? { var url = URLComponents(string: "https://maps.apple.com/"); url?.queryItems = [URLQueryItem(name: "q", value: venue)]; return url?.url }
    private func partnerCheckIn(_ kind: String) -> String { kind == "still_on" ? "\(connection.partnerName) says you’re still on." : kind == "running_late" ? "\(connection.partnerName) is running a little late." : "\(connection.partnerName) needs another time." }
    private func load() async {
        guard !busy else { return }; error = nil
        defer { loading = false }
        if store.isPreview { journey = store.previewDateJourneys[connection.id] ?? DateJourney(canPlan: true, plan: nil); return }
        let account = store.accountID
        do {
            let result: DateJourney = try await store.api.request("/v1/me/matches/\(connection.id)/journey")
            guard account == store.accountID, store.phase == .member, !Task.isCancelled else { return }; journey = result
        } catch is CancellationError {} catch { self.error = error.localizedDescription; if case APIError.server(404, _) = error { journey = .init(canPlan: false, plan: nil) } }
    }
    private func perform(_ action: String, fields: [String: JSONValue] = [:]) async {
        guard !busy else { return }; busy = true; error = nil; defer { busy = false }
        var payload = fields; payload["action"] = .string(action); payload["planId"] = journey.plan.map { .string($0.id) } ?? .null; payload["updatedAt"] = journey.plan.map { .string($0.updatedAt) } ?? .null
        if store.isPreview {
            if action == "propose" { journey.plan = JourneyPlan(id: UUID().uuidString, updatedAt: Date().ISO8601Format(), status: "confirmed", sharedStatus: "awaiting_response", activity: fields["activity"]?.string, venue: fields["venue"]?.string, startsAt: fields["startsAt"]?.string, isPast: false, yourResponse: "confirm_interest") }
            if action == "cancel" { journey.plan?.sharedStatus = "cancelled" }
            if action == "respond" { journey.plan?.yourResponse = fields["intent"]?.string; if fields["intent"]?.string == "need_different_time" { journey.plan?.sharedStatus = "change_requested" } }
            if action == "check_in" { journey.plan?.yourCheckIn = fields["kind"]?.string }
            store.previewDateJourneys[connection.id] = journey; haptic += 1; return
        }
        let account = store.accountID
        do {
            let result: DateJourney = try await store.api.request("/v1/me/matches/\(connection.id)/journey", method: "POST", body: APIClient.json(payload))
            guard account == store.accountID, store.phase == .member else { return }; journey = result; haptic += 1
            await store.refresh()
        } catch { self.error = error.localizedDescription }
    }
}
