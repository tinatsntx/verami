import SwiftUI

struct ReflectionItem: Decodable, Identifiable, Sendable {
    let id: String
    let format: String
    let stem: String
    let allowNotApplicable: Bool
    let options: [String]?
    let optionA: String?
    let optionB: String?
    var labels: [String: String]? = nil
    var choices: [String] {
        if let options, !options.isEmpty { return options }
        if format.hasPrefix("likert5") { return ["Strongly disagree", "Disagree", "Neutral", "Agree", "Strongly agree"] }
        if format == "forced_choice_pair" { return [optionA ?? "Option A", optionB ?? "Option B"] }
        return []
    }
    var isAllocation: Bool { format == "allocation_10" || format == "microtask_allocation_10" }
}
struct ReflectionSession: Decodable, Sendable {
    let sessionId: String
    let item: ReflectionItem?
    let totalItems: Int
    let answered: Int
    let recheckSuggested: Bool
    let completed: Bool
}
struct ReflectionEnvelope: Decodable, Sendable { let session: ReflectionSession }
struct ReflectionAnswer: Encodable, Sendable {
    var value: Int?
    var choice: String?
    var aPoints: Int?
    var notApplicable: Bool?
    var textValue: String?
    enum CodingKeys: String, CodingKey { case value, choice, aPoints, notApplicable }
    func encode(to encoder: Encoder) throws {
        var box = encoder.container(keyedBy: CodingKeys.self)
        if let textValue { try box.encode(textValue, forKey: .value) } else { try box.encodeIfPresent(value, forKey: .value) }
        try box.encodeIfPresent(choice, forKey: .choice); try box.encodeIfPresent(aPoints, forKey: .aPoints); try box.encodeIfPresent(notApplicable, forKey: .notApplicable)
    }
    static func selected(index: Int, item: ReflectionItem) -> ReflectionAnswer {
        if item.format == "forced_choice_pair" || item.format == "scenario_sjt" { return .init(choice: String(UnicodeScalar(65 + index)!)) }
        if item.format.hasPrefix("preference"), item.choices.indices.contains(index) { return .init(textValue: item.choices[index]) }
        return .init(value: index + 1)
    }
}

struct AssessmentView: View {
    var autoStart = false
    @Environment(AppStore.self) private var store
    @State private var session: ReflectionSession?
    @State private var selected: Int?
    @State private var allocation = 5.0
    @State private var startedAt = Date()
    @State private var busy = false
    @State private var error: String?
    @State private var began = false
    @State private var recheckOffered = false
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 25) {
                Eyebrow(text: "A little self-discovery")
                Text("What feels like you?").font(.system(size: 35, design: .default)).tracking(-0.7)
                if let session, session.completed {
                    EmptyState(icon: "leaf", title: "Thank you for sharing.", detail: "Your reflections help us understand what matters to you. There’s no single number that defines a connection.")
                    if session.recheckSuggested && !recheckOffered {
                        Text("A few responses could use a fresh look. If you’d like, you can take a longer reflection when you have a quiet moment.").foregroundStyle(Palette.secondary)
                        PrimaryButton(title: "Take a fresh look") { recheckOffered = true; Task { await start(form: "FULL") } }
                    }
                } else if let session, let item = session.item {
                    VStack(alignment: .leading, spacing: 10) {
                        ProgressView(value: Double(session.answered), total: Double(max(1, session.totalItems))).tint(Palette.interactive)
                        Text("\(session.answered + 1) of \(session.totalItems)").font(.caption).foregroundStyle(Palette.secondary)
                    }
                    Text(item.stem).font(.system(.title2, design: .default)).lineSpacing(5).fixedSize(horizontal: false, vertical: true).accessibilityIdentifier("reflectionQuestion")
                    if item.isAllocation {
                        VStack(alignment: .leading, spacing: 15) {
                            Text(item.optionA ?? item.labels?["A"] ?? "Option A").font(.subheadline)
                            Slider(value: $allocation, in: 0...10, step: 1).tint(Palette.interactive).accessibilityLabel("Points for option A")
                            Text("A: \(Int(allocation)) · B: \(10 - Int(allocation))").font(.headline)
                            Text(item.optionB ?? item.labels?["B"] ?? "Option B").font(.subheadline)
                        }.padding(20).card()
                    } else {
                        ForEach(Array(item.choices.enumerated()), id: \.offset) { index, label in
                            Button { selected = index } label: {
                                HStack { Text(label).font(.body); Spacer(); Image(systemName: selected == index ? "checkmark.circle.fill" : "circle").font(.title3) }.padding(18).foregroundStyle(Palette.ink).background(selected == index ? Palette.softSurface : Palette.card, in: RoundedRectangle(cornerRadius: 18))
                            }.buttonStyle(.plain).accessibilityAddTraits(selected == index ? .isSelected : []).accessibilityIdentifier("reflectionChoice\(index)")
                        }
                    }
                    PrimaryButton(title: "Continue", icon: "arrow.right", loading: busy) { Task { await submit(item.isAllocation ? .init(aPoints: Int(allocation)) : .selected(index: selected ?? 0, item: item)) } }.disabled((selected == nil && !item.isAllocation) || busy).accessibilityIdentifier("continueReflection")
                    if item.allowNotApplicable { Button("This doesn’t apply to me") { Task { await submit(.init(notApplicable: true)) } }.frame(maxWidth: .infinity, minHeight: 44).disabled(busy) }
                } else {
                    Text("A few thoughtful questions about everyday life and relationships. Choose what feels closest to you. There are no perfect answers.").foregroundStyle(Palette.secondary).lineSpacing(5)
                    ConnectionArtwork(compact: true).frame(height: 170).clipShape(RoundedRectangle(cornerRadius: 24))
                    Text("This is a personal reflection, not a clinical assessment. Your answers are private and help shape more thoughtful introductions.").font(.subheadline).foregroundStyle(Palette.secondary)
                    PrimaryButton(title: began ? "Try again" : "Begin your reflections", loading: busy) { Task { await start() } }.accessibilityIdentifier("beginReflections")
                }
                if let error { ErrorNotice(message: error) }
                Text(store.isPreview ? "Preview · sample question only. Answers aren’t stored." : "Take your time. Progress is saved as you go.").font(.caption).foregroundStyle(Palette.secondary)
            }.padding(26)
        }.screen().navigationTitle("Relationship reflections").navigationBarTitleDisplayMode(.inline)
            .task { if autoStart && !began { await start() } }
    }
    private func start(form: String = "QUICK") async {
        busy = true; error = nil; began = true; defer { busy = false }
        if store.isPreview {
            session = .init(sessionId: "preview", item: .init(id: "sample", format: "likert5", stem: "I enjoy discovering new places with someone I care about.", allowNotApplicable: true, options: nil, optionA: nil, optionB: nil), totalItems: 1, answered: 0, recheckSuggested: false, completed: false)
            startedAt = Date(); return
        }
        do { let result: ReflectionEnvelope = try await store.api.request("/v1/rcfa/start", method: "POST", body: APIClient.json(["form": form])); session = result.session; startedAt = Date(); selected = nil }
        catch { self.error = error.localizedDescription }
    }
    private func submit(_ answer: ReflectionAnswer) async {
        guard let current = session, let item = current.item, !busy else { return }
        busy = true; error = nil; defer { busy = false }
        if store.isPreview { session = .init(sessionId: "preview", item: nil, totalItems: 1, answered: 1, recheckSuggested: false, completed: true); return }
        struct Submission: Encodable { let sessionId: String; let itemId: String; let response: ReflectionAnswer; let responseTimeMs: Int }
        do {
            let result: ReflectionEnvelope = try await store.api.request("/v1/rcfa/submit", method: "POST", body: APIClient.json(Submission(sessionId: current.sessionId, itemId: item.id, response: answer, responseTimeMs: max(0, Int(Date().timeIntervalSince(startedAt) * 1000)))))
            session = result.session; selected = nil; allocation = 5; startedAt = Date()
        } catch { self.error = error.localizedDescription }
    }
}
