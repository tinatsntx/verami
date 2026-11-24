import XCTest
@testable import Verami

final class IntakeTests: XCTestCase {
    func testRoundTripPreservesWebsiteAnswersOutsideNativeEditor() throws {
        let source = Data(#"{"account":{"email":"member@example.com"},"basics":{"heightCm":172,"genderIdentities":["woman"]},"location":{"coordinates":{"latitude":30.2,"longitude":-97.7}},"preferences":{"politicsConsent":true,"politicalLeaning":"moderate"},"dealbreakers":{},"media":{},"review":{}}"#.utf8)
        var draft = try JSONDecoder().decode(IntakeDraft.self, from: source)
        draft.set("basics.displayName", .string("Alex"))
        draft.set("location.availability.typicalWeek", .array([.string("Weekend evenings")]))
        let output = try JSONDecoder().decode(IntakeDraft.self, from: JSONEncoder().encode(draft))
        XCTAssertEqual(output.get("basics.heightCm"), .number(172))
        XCTAssertEqual(output.get("location.coordinates.latitude"), .number(30.2))
        XCTAssertTrue(output.bool("preferences.politicsConsent"))
        XCTAssertEqual(output.string("basics.displayName"), "Alex")
        XCTAssertEqual(output.strings("location.availability.typicalWeek"), ["Weekend evenings"])
    }
    func testAgeBoundaryAndInvalidDatesCannotAdvance() {
        let now = ISO8601DateFormatter().date(from: "2026-09-10T12:00:00Z")!
        var draft = IntakeDraft(email: "member@example.com")
        draft.set("basics.displayName", .string("Alex")); draft.set("basics.relationshipIntent", .string("long_term"))
        for birthday in ["2026-02-30", "2008-09-11", "2030-01-01", ""] {
            draft.set("basics.birthdate", .string(birthday)); XCTAssertNotNil(draft.validation(for: "basics", now: now))
        }
        draft.set("basics.birthdate", .string("2008-09-10")); XCTAssertNil(draft.validation(for: "basics", now: now))
    }
    func testConsentIsNeverAssumedAndAgeRangesMustBeOrdered() {
        var draft = IntakeDraft(email: "member@example.com")
        XCTAssertNotNil(draft.validation(for: "account")); XCTAssertNotNil(draft.validation(for: "review"))
        draft.set("preferences.ageMin", .number(50)); draft.set("preferences.ageMax", .number(30))
        XCTAssertNotNil(draft.validation(for: "preferences"))
        draft.set("preferences.ageMax", .number(60)); XCTAssertNil(draft.validation(for: "preferences"))
    }
    @MainActor func testPreviewDraftIsClearedAtSignOut() async {
        let store = AppStore(); store.startPreview(); store.previewIntake = IntakeDraft(email: "preview@example.invalid"); store.previewIntakeStep = 4
        await store.signOut(); XCTAssertNil(store.previewIntake); XCTAssertEqual(store.previewIntakeStep, 0)
    }
}
